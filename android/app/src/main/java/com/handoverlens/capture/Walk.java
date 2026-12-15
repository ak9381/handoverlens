package com.handoverlens.capture;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * Walk mode (docs/photo-look-contract.md, section 9): a final walk of one unit, where each capture becomes a row at
 * once and uploads in the background through the outbox (its own folder). Rows are raised in Jira as drafts as they
 * get words, so the photo read can start; "Send N items" writes the final words and severity and withdraws the rows
 * taken out. Everything lives in the app's files, so a walk resumes after the app is closed.
 *
 * The UI thread calls the synchronized edits; one background thread calls work() and pollLooks(), which do the
 * network outside the lock and record each step on the row as it succeeds, so a retry never repeats one.
 */
final class Walk {
    static final String COSMETIC = "cosmetic", STANDARD = "standard", URGENT = "urgent";
    static final int MIN_WORDS = 5;

    /** The Jira calls a walk needs: JiraClient on the phone, a fake in the tests. */
    interface Jira {
        String raise(String project, String where, JSONObject capture, String text, String footer) throws Exception;
        void attach(String key, byte[] data, String name, String mime) throws Exception;
        void putCapture(String key, JSONObject capture) throws Exception;
        void editWords(String key, String where, String text, String footer) throws Exception;
        /** A row taken out after it was raised: walk.state "withdrawn" and the handoverlens-withdrawn label, never a delete (QA may not delete). */
        void withdraw(String key, JSONObject capture) throws Exception;
        /** After a kept row's property says sent: the handoverlens-sent label, the issue event the server sees (a property write fires none). */
        void markSent(String key) throws Exception;
        JSONObject look(String key) throws java.io.IOException;
    }

    /** What one background pass did: walks finished ("6 items sent for Unit 1204."), and why it stopped early. */
    static final class Pass {
        final List<String> finished = new ArrayList<>();
        boolean offline, signIn;
    }

    private final Outbox box;
    private final File head;
    private final String account;

    /**
     * account: who is signed in (account(site, email)). Rows belong to the account that made them: another account
     * never sees, sends or reads them, and they upload again once the same account signs back in.
     */
    Walk(File filesDir, String account) {
        this.account = account == null ? "" : account;
        box = new Outbox(filesDir, "walk");
        // not .json: the outbox lists those as rows; one walk in progress per account
        head = new File(new File(filesDir, "walk"), "current-" + Integer.toHexString(this.account.hashCode()) + ".walk");
    }

    /** The owner of rows: the site and the email, as typed at sign-in, in lower case. */
    static String account(String site, String email) {
        String s = site == null ? "" : site.trim().toLowerCase(java.util.Locale.ROOT).replaceFirst("^https?://", "").replaceAll("/+$", "");
        return s + "|" + (email == null ? "" : email.trim().toLowerCase(java.util.Locale.ROOT));
    }

    /** This account's rows, sent or not; a row from before rows had an owner is nobody's and never goes. */
    private synchronized List<JSONObject> mine() {
        List<JSONObject> out = new ArrayList<>();
        if (account.isEmpty() || account.equals("|")) return out;
        for (JSONObject r : box.list()) if (account.equals(r.optString("account"))) out.add(r);
        return out;
    }

    /** Rows of this account still on the phone (in the walk or waiting to finish). Sign-out asks about them. */
    synchronized int waiting() { return mine().size(); }

    /** Sign-out chose Discard: this account's rows and walk leave the phone; nothing is sent. */
    synchronized void discard() {
        for (JSONObject r : mine()) box.remove(r.optString("id"));
        head.delete();
    }

    // ---------- the walk ----------

    /** The walk in progress: id, project, unitId, unitLabel, next (the next row number); null when none. */
    synchronized JSONObject current() {
        try { return new JSONObject(new String(Files.readAllBytes(head.toPath()), StandardCharsets.UTF_8)); } catch (Exception e) { return null; }
    }

    /** Starts a walk of this unit, or returns the one already on (the caller ends it first when it is another unit). */
    synchronized JSONObject start(String project, String unitId, String unitLabel) throws Exception {
        JSONObject cur = current();
        if (cur != null) return cur;
        JSONObject w = new JSONObject().put("id", PhoneBlock.newId()).put("project", project).put("unitId", unitId).put("unitLabel", unitLabel).put("next", 1);
        writeHead(w);
        return w;
    }

    synchronized boolean on(String unitId) {
        JSONObject cur = current();
        return cur != null && cur.optString("unitId").equals(unitId);
    }

    /** The rows of the walk in progress that are not deleted, by number. */
    synchronized List<JSONObject> rows() {
        JSONObject cur = current();
        List<JSONObject> out = new ArrayList<>();
        if (cur == null) return out;
        for (JSONObject r : mine()) if (cur.optString("id").equals(r.optString("walk")) && !r.optBoolean("deleted")) out.add(r);
        out.sort((a, b) -> Integer.compare(a.optInt("n"), b.optInt("n")));
        return out;
    }

    synchronized int count() { return rows().size(); }

    /**
     * A capture becomes a row at once. px, py: where the finger pointed (the middle when no finger was found or the
     * photo came from the gallery). footer: the description's last line, kept so a later edit writes the same one.
     */
    synchronized JSONObject add(String room, String text, double px, double py, boolean pointFound, boolean picked, String capturedAt, String footer, byte[] jpeg, byte[] crop) throws Exception {
        JSONObject cur = current();
        if (cur == null) throw new IllegalStateException("no walk");
        int n = cur.optInt("next", 1);
        writeHead(cur.put("next", n + 1));
        String id = PhoneBlock.newId();
        if (account.isEmpty() || account.equals("|")) throw new IllegalStateException("not signed in");
        JSONObject r = new JSONObject().put("id", id).put("kind", "walk").put("account", account).put("walk", cur.getString("id")).put("n", n)
                .put("project", cur.getString("project")).put("unitId", cur.getString("unitId")).put("unitLabel", cur.getString("unitLabel"))
                .put("room", room).put("text", text == null ? "" : text.trim()).put("px", px).put("py", py).put("pointFound", pointFound)
                .put("picked", picked).put("footer", footer).put("severity", STANDARD).put("at", System.currentTimeMillis());
        if (capturedAt != null) r.put("capturedAt", capturedAt);
        if (crop != null) box.putCrop(id, crop);
        box.add(r, jpeg);
        return r;
    }

    synchronized boolean edit(String id, String text) throws Exception {
        JSONObject r = row(id);
        if (r == null) return false;
        box.update(r.put("text", text == null ? "" : text.trim()).put("error", ""));
        return true;
    }

    /** Cosmetic, standard or urgent. A row whose read says hazard stays urgent, as today's hazard does. */
    synchronized boolean severity(String id, String s) throws Exception {
        JSONObject r = row(id);
        if (r == null || !(COSMETIC.equals(s) || STANDARD.equals(s) || URGENT.equals(s))) return false;
        if (hazard(r) && !URGENT.equals(s)) return false;
        box.update(r.put("severity", s));
        return true;
    }

    /** Taken out of the walk: a row never raised just leaves; one already in Jira is withdrawn there at Send. */
    synchronized boolean delete(String id) throws Exception {
        JSONObject r = row(id);
        if (r == null) return false;
        box.update(r.put("deleted", true));
        return true;
    }

    /** The number of the first row still without words, or 0. Send waits for it to be edited or deleted. */
    synchronized int needsWords() {
        for (JSONObject r : rows()) if (!hasWords(r)) return r.optInt("n");
        return 0;
    }

    /**
     * Send N items: every row of the walk (deleted ones too) is marked to finish in the background, and the walk
     * ends at once, so the next one can start. Returns N, or -1 while a row still needs words.
     */
    synchronized int send() throws Exception {
        JSONObject cur = current();
        if (cur == null) return 0;
        if (needsWords() > 0) return -1;
        int n = rows().size();
        for (JSONObject r : mine()) {
            if (cur.optString("id").equals(r.optString("walk"))) box.update(r.put("send", true).put("total", n));
        }
        head.delete();
        return n;
    }

    /** Ends a walk with nothing in it (another unit was picked). */
    synchronized void endEmpty() throws Exception {
        if (count() == 0) send();
    }

    synchronized byte[] photo(String id) { return box.photo(id); }

    /** Anything left for the background: a row to raise, a picture to upload, a Send to finish. */
    synchronized boolean pending() {
        for (JSONObject r : mine()) {
            if (!r.optString("error").isEmpty()) continue; // refused: tried again on the next capture, edit or return to the app
            if (r.optBoolean("send")) return true;
            if (r.optBoolean("deleted")) { if (r.optString("key").isEmpty()) return true; continue; }
            if (hasWords(r) && (r.optString("key").isEmpty() || !r.optBoolean("photoSent"))) return true;
        }
        return false;
    }

    static boolean hasWords(JSONObject r) { return r.optString("text").trim().length() >= MIN_WORDS; }

    static boolean hazard(JSONObject r) {
        JSONObject l = r.optJSONObject("look");
        return l != null && l.optBoolean("hazard");
    }

    // ---------- the background ----------

    /**
     * One pass, oldest row first: raise, crop, frame, and for a sent walk the final words and severity (or the
     * withdrawal). No signal stops the pass with everything kept; a refusal stays on its row and the next row is tried.
     */
    Pass work(Jira j) {
        Pass p = new Pass();
        List<JSONObject> all;
        all = mine();
        all.sort((a, b) -> Long.compare(a.optLong("at"), b.optLong("at")));
        for (JSONObject snap : all) {
            String id = snap.optString("id");
            try {
                step(j, id, p);
            } catch (JiraClient.HttpError e) {
                if (e.code == 401) { p.signIn = true; return p; }
                note(id, "Jira said " + e.code + ".");
            } catch (java.io.IOException e) {
                p.offline = true;
                return p;
            } catch (Exception e) {
                note(id, e.getMessage()); // Jira refused it: keep its words on the row, try the next
            }
        }
        return p;
    }

    private void step(Jira j, String id, Pass p) throws Exception {
        JSONObject r = fresh(id);
        if (r == null) return;
        String key = r.optString("key");
        if (r.optBoolean("deleted")) {
            if (!key.isEmpty() && !r.optBoolean("send")) return; // in Jira already: withdrawn there at Send
            if (!key.isEmpty()) j.withdraw(key, capture(r, "withdrawn"));
            leave(r, p);
            return;
        }
        if (!hasWords(r)) return;
        String where = r.getString("unitLabel") + ", " + r.getString("room");
        if (key.isEmpty()) {
            String text = r.getString("text");
            key = j.raise(r.getString("project"), where, capture(r, "draft"), text, r.optString("footer", null));
            final String k = key;
            change(id, x -> x.put("key", k).put("raisedText", text).put("error", ""));
            r = fresh(id);
            if (r == null || r.optBoolean("deleted")) return;
        }
        if (!r.optBoolean("cropSent")) {
            byte[] crop = box.crop(id);
            if (crop != null) {
                // Optional: a refusal only means the server cuts its own square; no signal stops the pass.
                try { j.attach(key, crop, "crop.jpg", "image/jpeg"); } catch (java.io.IOException e) { if (!(e instanceof JiraClient.HttpError)) throw e; } catch (Exception ignored) { }
            }
            change(id, x -> x.put("cropSent", true));
        }
        if (!r.optBoolean("photoSent")) {
            byte[] photo = box.photo(id);
            if (photo == null) throw new IllegalStateException("The photo is missing on this phone.");
            j.attach(key, photo, "capture.jpg", "image/jpeg");
            long now = System.currentTimeMillis();
            change(id, x -> x.put("photoSent", true).put("photoAt", now).put("lookNext", now));
        }
        r = fresh(id);
        if (r == null || !r.optBoolean("send") || r.optBoolean("deleted")) return;
        // Send: every call is safe to repeat, and the row leaves only after all of them.
        if (!r.optBoolean("propSent")) {
            j.putCapture(key, capture(r, "sent"));
            String text = r.getString("text");
            if (!text.equals(r.optString("raisedText"))) j.editWords(key, where, text, r.optString("footer", null));
            change(id, x -> x.put("propSent", true));
        }
        j.markSent(key);
        leave(r, p);
    }

    /** The row is done: its files go, and the last row of a sent walk says how many went. */
    private void leave(JSONObject r, Pass p) {
        String walk = r.optString("walk");
        boolean last;
        synchronized (this) {
            box.remove(r.optString("id"));
            last = true;
            for (JSONObject o : mine()) if (walk.equals(o.optString("walk"))) { last = false; break; }
        }
        int n = r.optInt("total");
        if (last && r.optBoolean("send") && n > 0) p.finished.add(n + (n == 1 ? " item" : " items") + " sent for " + r.optString("unitLabel") + ".");
    }

    /**
     * The photo read of each row whose picture landed, on the contract's schedule (section 3) from that moment.
     * A hazard read makes the row urgent. Returns whether any row is still being read.
     */
    boolean pollLooks(Jira j, long now) {
        List<JSONObject> all;
        all = mine();
        boolean more = false;
        for (JSONObject r : all) {
            String key = r.optString("key");
            if (key.isEmpty() || !r.optBoolean("photoSent") || r.optBoolean("lookDone")) continue;
            if (now < r.optLong("lookNext")) { more = true; continue; }
            JSONObject got;
            try { got = j.look(key); } catch (java.io.IOException e) { return true; } // no signal: try again next time
            long wait = Look.nextDelay(now - r.optLong("photoAt"));
            boolean done = wait < 0 || got != null && Look.done(got, now);
            more |= !done;
            try {
                change(r.optString("id"), x -> {
                    if (got != null) x.put("look", got);
                    if (got != null && got.optBoolean("hazard")) x.put("severity", URGENT);
                    return x.put("lookDone", done).put("lookNext", now + Math.max(0, wait));
                });
            } catch (Exception ignored) { } // a row that cannot be written is read again next time
        }
        return more;
    }

    /** The handoverlens.capture property: today's fields, plus severity and the walk (the server reads them as nothing yet). */
    static JSONObject capture(JSONObject r, String state) throws Exception {
        JSONObject c = new JSONObject().put("unitId", r.getString("unitId")).put("room", r.getString("room")).put("text", r.optString("text").trim())
                .put("pointX", r.optDouble("px")).put("pointY", r.optDouble("py")).put("pointFound", r.optBoolean("pointFound"));
        if (r.optBoolean("picked")) {
            c.put("picked", true);
            if (r.has("capturedAt")) c.put("capturedAt", r.getString("capturedAt"));
        }
        String sev = r.optString("severity", STANDARD);
        c.put("severity", sev);
        if ("sent".equals(state) && URGENT.equals(sev)) c.put("urgent", true);
        return c.put("walk", new JSONObject().put("id", r.optString("walk")).put("row", r.getString("id")).put("n", r.optInt("n")).put("state", state));
    }

    // ---------- files ----------

    private interface Change { JSONObject apply(JSONObject r) throws Exception; }

    private synchronized JSONObject row(String id) {
        for (JSONObject r : mine()) if (id.equals(r.optString("id"))) return r;
        return null;
    }

    private synchronized JSONObject fresh(String id) { return row(id); }

    /** Read, change and write under the lock, so an edit made meanwhile on the screen is kept. */
    private synchronized void change(String id, Change c) throws Exception {
        JSONObject r = row(id);
        if (r != null) box.update(c.apply(r));
    }

    private void note(String id, String error) {
        try { change(id, x -> x.put("error", error == null ? "Jira refused it." : error)); } catch (Exception ignored) { }
    }

    private void writeHead(JSONObject w) throws Exception {
        head.getParentFile().mkdirs();
        Files.write(head.toPath(), w.toString().getBytes(StandardCharsets.UTF_8));
    }
}
