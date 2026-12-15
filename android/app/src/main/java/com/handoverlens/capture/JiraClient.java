package com.handoverlens.capture;

import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Raises the capture as a Jira issue in the SmartSnagFix project, as the signed-in person (their own API token).
 * The unit, room, words and marked point travel as the handoverlens.capture property in the create call,
 * so SmartSnagFix can route it the moment it exists. The photo follows as an attachment.
 */
final class JiraClient implements Walk.Jira {
    private final String base;
    private final String auth;

    JiraClient(String site, String email, String token) {
        String s = site.trim().replaceAll("/+$", "");
        base = s.startsWith("http") ? s : "https://" + s;
        auth = "Basic " + Base64.encodeToString((email.trim() + ":" + token.trim()).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
    }

    /**
     * The handoverlens.capture property. No trade: the phone doesn't ask for one; SmartSnagFix drafts it from the
     * words and holds the item for QA triage, where QA confirms it.
     */
    static JSONObject capture(String unit, String room, String text, double px, double py) throws Exception {
        return new JSONObject().put("unitId", unit).put("room", room).put("text", text).put("pointX", px).put("pointY", py);
    }

    /** unitLabel is the name people know (Unit 0101) for the summary; unit is the stored id SmartSnagFix routes by. */
    String raise(String project, String unit, String unitLabel, String room, String text, double px, double py) throws Exception {
        return raise(project, unitLabel + ", " + room, capture(unit, room, text, px, py), text, null);
    }

    /** The largest clip the app uploads. */
    static final long CLIP_MAX = 5_000_000;

    /**
     * Any capture: the place for the summary, the property (a plain capture or a re-check), the words, and the line
     * under them in the description (null: the usual one).
     */
    @Override
    public String raise(String project, String where, JSONObject capture, String text, String footer) throws Exception {
        JSONObject fields = new JSONObject().put("project", new JSONObject().put("key", project)).put("issuetype", new JSONObject().put("name", "Task"))
                .put("summary", summary(where, text)).put("description", description(text, footer)).put("labels", new JSONArray().put("handoverlens-capture"));
        JSONObject body = new JSONObject().put("fields", fields).put("properties", new JSONArray().put(new JSONObject().put("key", "handoverlens.capture").put("value", capture)));
        HttpURLConnection c = open("/rest/api/3/issue", "POST");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, body.toString().getBytes(StandardCharsets.UTF_8));
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new Exception("Jira said " + c.getResponseCode() + ": " + res.substring(0, Math.min(200, res.length())));
        return new JSONObject(res).getString("key");
    }

    static String summary(String where, String text) { return "[" + where + "] " + (text.length() > 80 ? text.substring(0, 80) + "…" : text); }

    static JSONObject description(String text, String footer) throws Exception {
        return new JSONObject().put("type", "doc").put("version", 1).put("content", new JSONArray().put(
                new JSONObject().put("type", "paragraph").put("content", new JSONArray().put(new JSONObject().put("type", "text").put("text", text + "\n\n" + (footer == null ? "Captured on the SmartSnagFix Capture app." : footer))))));
    }

    /** A walk's Send: the capture property as it now stands (docs/photo-look-contract.md, section 9.5). */
    @Override
    public void putCapture(String issueKey, JSONObject capture) throws Exception {
        if (!Waiting.ISSUE.matcher(issueKey).matches()) throw new IllegalArgumentException("not an item key");
        HttpURLConnection c = open("/rest/api/3/issue/" + issueKey + "/properties/handoverlens.capture", "PUT");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, capture.toString().getBytes(StandardCharsets.UTF_8));
        read(c);
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
    }

    /** Words edited in the walk's review: the summary and description in the format the item was raised with. */
    @Override
    public void editWords(String issueKey, String where, String text, String footer) throws Exception {
        if (!Waiting.ISSUE.matcher(issueKey).matches()) throw new IllegalArgumentException("not an item key");
        JSONObject body = new JSONObject().put("fields", new JSONObject().put("summary", summary(where, text)).put("description", description(text, footer)));
        HttpURLConnection c = open("/rest/api/3/issue/" + issueKey, "PUT");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, body.toString().getBytes(StandardCharsets.UTF_8));
        read(c);
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
    }

    /**
     * A row taken out in the walk's review, after it was raised: the property says withdrawn, then the label (the label
     * edit is the issue event the server sees). No delete: on a site only admins may delete issues. Both are safe to repeat.
     */
    @Override
    public void withdraw(String issueKey, JSONObject capture) throws Exception {
        putCapture(issueKey, capture);
        addLabel(issueKey, "handoverlens-withdrawn");
    }

    /** A kept row after Send: the label edit is the issue event the server sees (a property write fires none). Safe to repeat. */
    @Override
    public void markSent(String issueKey) throws Exception {
        addLabel(issueKey, "handoverlens-sent");
    }

    private void addLabel(String issueKey, String label) throws Exception {
        if (!Waiting.ISSUE.matcher(issueKey).matches()) throw new IllegalArgumentException("not an item key");
        JSONObject body = new JSONObject().put("update", new JSONObject().put("labels", new JSONArray().put(new JSONObject().put("add", label))));
        HttpURLConnection c = open("/rest/api/3/issue/" + issueKey, "PUT");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, body.toString().getBytes(StandardCharsets.UTF_8));
        read(c);
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
    }

    @Override
    public void attach(String issueKey, byte[] data, String name, String mime) throws Exception {
        String boundary = "hl" + System.currentTimeMillis();
        HttpURLConnection c = open("/rest/api/3/issue/" + issueKey + "/attachments", "POST");
        c.setRequestProperty("X-Atlassian-Token", "no-check");
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        b.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + name + "\"\r\nContent-Type: " + mime + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        b.write(data);
        b.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        write(c, b.toByteArray());
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new Exception("Photo upload failed (" + c.getResponseCode() + "): " + res.substring(0, Math.min(200, res.length())));
    }

    /**
     * Finds the SmartSnagFix project (the one with the handoverlens.units property) and reads its units and rooms.
     * Returns null when none is found, so the app can fall back to its built-in demo list.
     */
    Units.Catalog loadUnits() throws Exception {
        HttpURLConnection c = open("/rest/api/3/project/search?maxResults=50", "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) return null;
        JSONArray projects = new JSONObject(res).optJSONArray("values");
        if (projects == null) return null;
        for (int i = 0; i < projects.length(); i++) {
            String key = projects.getJSONObject(i).optString("key");
            JSONObject idx = property(key, "handoverlens.units");
            if (idx == null) continue;
            JSONArray rooms = idx.getJSONArray("rooms");
            java.util.List<Units.Unit> units = new java.util.ArrayList<>();
            for (int k = 0; k < idx.optInt("chunks", 1); k++) {
                JSONObject chunk = property(key, "handoverlens.units." + k);
                if (chunk == null) continue;
                JSONArray rows = chunk.getJSONArray("units");
                for (int r = 0; r < rows.length(); r++) {
                    JSONArray row = rows.getJSONArray(r);
                    JSONArray rr = rooms.getJSONArray(row.getInt(2));
                    String[] names = new String[rr.length()];
                    for (int n = 0; n < rr.length(); n++) names[n] = rr.getString(n);
                    String flat = row.getString(1);
                    units.add(new Units.Unit(row.getString(0), flat.matches("\\d+.*") ? "Unit " + flat : flat, names));
                }
            }
            if (!units.isEmpty()) return new Units.Catalog(key, idx.optString("name", key), units, true);
        }
        return null;
    }

    private JSONObject property(String project, String key) throws Exception {
        HttpURLConnection c = open("/rest/api/3/project/" + project + "/properties/" + key, "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) return null;
        return new JSONObject(res).optJSONObject("value");
    }

    /** A refusal from Jira, kept apart from no signal (any other IOException): 401 means sign in again, 400 not set up. */
    static final class HttpError extends java.io.IOException {
        final int code;
        HttpError(int code) { super("Jira said " + code); this.code = code; }
    }

    /**
     * The items waiting on the signed-in person in the loaded SmartSnagFix project, oldest first, at most 30.
     * One call; the camera screen's count is this list's size.
     */
    java.util.List<Waiting.Row> waitingOnMe(Units.Catalog loaded) throws java.io.IOException {
        String jql = Waiting.jql(loaded.projectKey, loaded);
        HttpURLConnection c = open("/rest/api/3/search/jql?jql=" + java.net.URLEncoder.encode(jql, "UTF-8")
                + "&fields=summary,attachment&properties=" + Waiting.PROP + "&maxResults=" + Waiting.MAX, "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
        java.util.List<Waiting.Row> out = new java.util.ArrayList<>();
        try {
            JSONArray issues = new JSONObject(res).optJSONArray("issues");
            for (int i = 0; issues != null && i < issues.length(); i++) {
                JSONObject is = issues.getJSONObject(i);
                String key = is.optString("key");
                if (!Waiting.ISSUE.matcher(key).matches()) continue; // the key goes into a URL: only an item key
                JSONObject f = is.optJSONObject("fields");
                JSONObject props = is.optJSONObject("properties");
                JSONObject w = props == null ? null : props.optJSONObject(Waiting.PROP);
                out.add(new Waiting.Row(key, Waiting.word(w == null ? null : w.optString("waitingOn")),
                        Waiting.place(f == null ? null : f.optString("summary")), Waiting.parseSince(w == null ? null : w.optString("since")),
                        firstPhoto(f == null ? null : f.optJSONArray("attachment"))));
            }
        } catch (org.json.JSONException e) {
            throw new java.io.IOException("Unreadable answer from Jira", e);
        }
        return out;
    }

    /** The raise photo: the earliest image attachment. */
    private static String firstPhoto(JSONArray atts) { return photo(atts, true); }

    /** The earliest or the latest image attachment (the latest is the last proof photo). */
    private static String photo(JSONArray atts, boolean earliest) {
        String id = null, at = null;
        for (int i = 0; atts != null && i < atts.length(); i++) {
            JSONObject a = atts.optJSONObject(i);
            if (a == null || !a.optString("mimeType").startsWith("image/") || !a.optString("id").matches("[0-9]+")) continue;
            String created = a.optString("created");
            if (at == null || (earliest ? created.compareTo(at) < 0 : created.compareTo(at) >= 0)) { id = a.optString("id"); at = created; }
        }
        return id;
    }

    /**
     * My reports: the indexed status property's JQL first; a 400 (the site has no such alias yet) or an empty answer
     * falls back to the person's own phone captures.
     */
    java.util.List<Reports.Row> myReports(Units.Catalog loaded) throws java.io.IOException {
        java.util.List<Reports.Row> rows;
        try {
            rows = reports(Reports.jql(loaded.projectKey, loaded), loaded);
        } catch (HttpError e) {
            if (e.code != 400) throw e;
            rows = null;
        }
        return rows == null || rows.isEmpty() ? reports(Reports.fallbackJql(loaded.projectKey, loaded), loaded) : rows;
    }

    private java.util.List<Reports.Row> reports(String jql, Units.Catalog loaded) throws java.io.IOException {
        HttpURLConnection c = open("/rest/api/3/search/jql?jql=" + java.net.URLEncoder.encode(jql, "UTF-8")
                + "&fields=summary,attachment,status,created,updated&properties=" + Reports.PROP + "," + Reports.CAPTURE + "&maxResults=" + Reports.MAX, "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
        java.util.List<Reports.Row> out = new java.util.ArrayList<>();
        try {
            JSONArray issues = new JSONObject(res).optJSONArray("issues");
            for (int i = 0; issues != null && i < issues.length(); i++) {
                JSONObject is = issues.getJSONObject(i);
                String key = is.optString("key");
                if (!Waiting.ISSUE.matcher(key).matches()) continue; // the key goes into a URL: only an item key
                JSONObject f = is.optJSONObject("fields");
                if (f == null) f = new JSONObject();
                JSONObject props = is.optJSONObject("properties");
                JSONObject st = props == null ? null : props.optJSONObject(Reports.PROP);
                JSONObject cap = props == null ? null : props.optJSONObject(Reports.CAPTURE);
                JSONObject status = f.optJSONObject("status");
                JSONObject cat = status == null ? null : status.optJSONObject("statusCategory");
                String word = st == null ? null : Reports.word(st.optString("word"));
                if (word == null) word = Reports.wordFromCategory(cat == null ? null : cat.optString("key"));
                String unit = st != null && !st.optString("unitId").isEmpty() ? st.optString("unitId") : cap == null ? null : cap.optString("unitId", null);
                String room = st != null && !st.optString("room").isEmpty() ? st.optString("room") : cap == null ? null : cap.optString("room", null);
                long changed = st == null ? 0 : Waiting.parseSince(st.optString("updatedAt"));
                if (changed == 0) changed = time(f.optString("updated"));
                JSONArray atts = f.optJSONArray("attachment");
                out.add(new Reports.Row(key, word, Reports.place(unit, room, f.optString("summary"), loaded), unit, room, time(f.optString("created")), changed, photo(atts, true), photo(atts, false)));
            }
        } catch (org.json.JSONException e) {
            throw new java.io.IOException("Unreadable answer from Jira", e);
        }
        return out;
    }

    /** Jira's own times look like 2026-12-14T10:00:00.000+0530; 0 when unreadable. */
    static long time(String s) {
        try { return java.time.OffsetDateTime.parse(s, java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSZ")).toInstant().toEpochMilli(); }
        catch (Exception e) { return Waiting.parseSince(s); }
    }

    /** A small picture of an attachment, as the signed-in person. */
    byte[] thumbnail(String attachmentId) throws java.io.IOException {
        if (attachmentId == null || !attachmentId.matches("[0-9]+")) throw new java.io.IOException("not an attachment id");
        HttpURLConnection c = open("/rest/api/3/attachment/thumbnail/" + attachmentId, "GET");
        c.setRequestProperty("Accept", "*/*"); // Jira answers image/* with 406
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0 && b.size() < 2_000_000) b.write(buf, 0, n);
            return b.toByteArray();
        }
    }

    /** The item in Jira, where the Rovo chat (and the SmartSnagFix agent) is one tap away. */
    String browseUrl(String issueKey) { return base + "/browse/" + issueKey; }

    /** The same link from the site name alone (no token needed to build a link). */
    static String browseUrl(String site, String issueKey) { return new JiraClient(site, "", "").browseUrl(issueKey); }

    /** The photo read on an item (handoverlens.look), or null while there is none yet (404). */
    @Override
    public JSONObject look(String issueKey) throws java.io.IOException {
        if (!Waiting.ISSUE.matcher(issueKey).matches()) throw new java.io.IOException("not an item key");
        HttpURLConnection c = open("/rest/api/3/issue/" + issueKey + "/properties/" + Look.PROP, "GET");
        String res = read(c);
        if (c.getResponseCode() == 404) return null;
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
        try { return new JSONObject(res).optJSONObject("value"); } catch (org.json.JSONException e) { throw new java.io.IOException("Unreadable answer from Jira", e); }
    }

    /** The engineer's spoken answer to the photo read's question, as the comment the next round starts from. */
    void answerLook(String issueKey, String words) throws Exception {
        if (!Waiting.ISSUE.matcher(issueKey).matches()) throw new IllegalArgumentException("not an item key");
        HttpURLConnection c = open("/rest/api/3/issue/" + issueKey + "/comment", "POST");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, Look.answerBody(words).toString().getBytes(StandardCharsets.UTF_8));
        read(c);
        if (c.getResponseCode() >= 300) throw new HttpError(c.getResponseCode());
    }

    /** Signed-in check: who am I on this site. */
    String whoami() throws Exception {
        HttpURLConnection c = open("/rest/api/3/myself", "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new Exception("Sign-in failed (" + c.getResponseCode() + "). Check the site, email and API token.");
        return new JSONObject(res).optString("displayName", "you");
    }

    private HttpURLConnection open(String path, String method) throws java.io.IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("Authorization", auth);
        c.setRequestProperty("Accept", "application/json");
        return c;
    }

    private static void write(HttpURLConnection c, byte[] data) throws java.io.IOException {
        c.setDoOutput(true);
        try (OutputStream o = c.getOutputStream()) { o.write(data); }
    }

    private static String read(HttpURLConnection c) throws java.io.IOException {
        InputStream in = c.getResponseCode() >= 300 ? c.getErrorStream() : c.getInputStream();
        if (in == null) return "";
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toString("UTF-8");
    }
}
