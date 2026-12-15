package com.handoverlens.capture;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.json.JSONObject;

/**
 * Steps, answers and reports wait here until the portal has them: one JSON file and its photo per item, in the app's
 * private files. An item leaves only after the portal said yes, so a lost signal never loses a photo. The server
 * records one block id once, so sending again after a lost answer is safe.
 */
final class Outbox {
    private final File dir;

    Outbox(File filesDir) {
        dir = new File(filesDir, "outbox");
        dir.mkdirs();
    }

    /** kind: step, answer, photo or report. label: what the phone says about it ("Step 4, Unit 1204, Master bath"). */
    static JSONObject item(String id, String kind, String requestKey, String serviceDeskId, String comment, String label) throws Exception {
        return new JSONObject().put("id", id).put("kind", kind).put("requestKey", requestKey == null ? "" : requestKey).put("serviceDeskId", serviceDeskId == null ? "" : serviceDeskId)
                .put("comment", comment == null ? "" : comment).put("label", label).put("at", System.currentTimeMillis());
    }

    synchronized void add(JSONObject item, byte[] jpeg) throws Exception {
        String id = item.getString("id");
        if (!id.matches("[a-z0-9]{8,32}")) throw new IllegalArgumentException("bad id");
        if (jpeg != null) Files.write(new File(dir, id + ".jpg").toPath(), jpeg);
        item.put("photo", jpeg != null);
        Files.write(new File(dir, id + ".json").toPath(), item.toString().getBytes(StandardCharsets.UTF_8));
    }

    synchronized List<JSONObject> list() {
        List<JSONObject> out = new ArrayList<>();
        File[] fs = dir.listFiles((d, n) -> n.endsWith(".json"));
        if (fs == null) return out;
        Arrays.sort(fs, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (File f : fs) {
            try { out.add(new JSONObject(new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8))); } catch (Exception ignored) { }
        }
        return out;
    }

    synchronized byte[] photo(String id) {
        try { return Files.readAllBytes(new File(dir, id + ".jpg").toPath()); } catch (Exception e) { return null; }
    }

    synchronized void update(JSONObject item) throws Exception {
        Files.write(new File(dir, item.getString("id") + ".json").toPath(), item.toString().getBytes(StandardCharsets.UTF_8));
    }

    synchronized void remove(String id) {
        new File(dir, id + ".json").delete();
        new File(dir, id + ".jpg").delete();
    }

    int size() { return list().size(); }

    /**
     * Sends what waits, oldest first. Stops at the first failure without signal (the rest would fail the same way);
     * a refusal from the portal is kept with its words and the next item is tried. Returns how many went.
     */
    int sendAll(PortalClient p) {
        int sent = 0;
        for (JSONObject it : list()) {
            try {
                send(p, it);
                keepPhoto(it);
                remove(it.getString("id"));
                sent++;
            } catch (JiraClient.HttpError e) {
                try { it.put("error", e.code == 401 ? "Sign in again: the portal did not accept the token." : "The portal refused it (" + e.code + ")."); update(it); } catch (Exception ignored) { }
                if (e.code == 401) break;
            } catch (Exception e) {
                break; // no signal: keep everything as it is
            }
        }
        return sent;
    }

    /** The latest photo sent on a request, for its row in the lists (the API gives a customer no thumbnail of it). */
    File lastPhoto(String requestKey) { return new File(new File(dir.getParentFile(), "photos"), requestKey + ".jpg"); }

    private void keepPhoto(JSONObject it) {
        try {
            byte[] jpeg = it.optBoolean("photo") ? photo(it.getString("id")) : null;
            String key = it.optString("requestKey");
            if (jpeg == null || !PortalClient.KEY.matcher(key).matches()) return;
            File f = lastPhoto(key);
            f.getParentFile().mkdirs();
            Files.write(f.toPath(), jpeg);
        } catch (Exception ignored) { }
    }

    private void send(PortalClient p, JSONObject it) throws Exception {
        String id = it.getString("id");
        byte[] jpeg = it.optBoolean("photo") ? photo(id) : null;
        if (it.optBoolean("photo") && jpeg == null) throw new IllegalStateException("photo missing");
        if ("report".equals(it.getString("kind"))) {
            // Raised once: the key is kept before the photo goes, so a retry never makes a second request.
            if (it.optString("requestKey").isEmpty()) {
                it.put("requestKey", p.raise(it.getString("serviceDeskId"), it.getString("requestTypeId"), it.getString("summary"), it.getString("description")));
                update(it);
            }
            if (jpeg != null) p.attachWithComment(it.getString("serviceDeskId"), it.getString("requestKey"), jpeg, PhoneBlock.photoName(id), PhoneBlock.picked(PhoneBlock.photo(id, it.optString("taken", null)), it.optString("picked", null), false));
            return;
        }
        if (jpeg != null) p.attachWithComment(it.getString("serviceDeskId"), it.getString("requestKey"), jpeg, PhoneBlock.photoName(id), it.getString("comment"));
        else p.comment(it.getString("requestKey"), it.getString("comment"));
    }
}
