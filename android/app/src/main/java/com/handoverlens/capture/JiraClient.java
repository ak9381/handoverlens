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
final class JiraClient {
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
        JSONObject capture = capture(unit, room, text, px, py);
        String summary = "[" + unitLabel + " · " + room + "] " + (text.length() > 80 ? text.substring(0, 80) + "…" : text);
        JSONObject doc = new JSONObject().put("type", "doc").put("version", 1).put("content", new JSONArray().put(
                new JSONObject().put("type", "paragraph").put("content", new JSONArray().put(new JSONObject().put("type", "text").put("text", text + "\n\nCaptured on the SmartSnagFix Capture app.")))));
        JSONObject fields = new JSONObject().put("project", new JSONObject().put("key", project)).put("issuetype", new JSONObject().put("name", "Task"))
                .put("summary", summary).put("description", doc).put("labels", new JSONArray().put("handoverlens-capture"));
        JSONObject body = new JSONObject().put("fields", fields).put("properties", new JSONArray().put(new JSONObject().put("key", "handoverlens.capture").put("value", capture)));
        HttpURLConnection c = open("/rest/api/3/issue", "POST");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, body.toString().getBytes(StandardCharsets.UTF_8));
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new Exception("Jira said " + c.getResponseCode() + ": " + res.substring(0, Math.min(200, res.length())));
        return new JSONObject(res).getString("key");
    }

    void attach(String issueKey, byte[] jpeg) throws Exception {
        String boundary = "hl" + System.currentTimeMillis();
        HttpURLConnection c = open("/rest/api/3/issue/" + issueKey + "/attachments", "POST");
        c.setRequestProperty("X-Atlassian-Token", "no-check");
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        b.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"capture.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        b.write(jpeg);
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

    /** The item in Jira, where the Rovo chat (and the SmartSnagFix agent) is one tap away. */
    String browseUrl(String issueKey) { return base + "/browse/" + issueKey; }

    /** Signed-in check: who am I on this site. */
    String whoami() throws Exception {
        HttpURLConnection c = open("/rest/api/3/myself", "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new Exception("Sign-in failed (" + c.getResponseCode() + "). Check the site, email and API token.");
        return new JSONObject(res).optString("displayName", "you");
    }

    private HttpURLConnection open(String path, String method) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(base + path).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("Authorization", auth);
        c.setRequestProperty("Accept", "application/json");
        return c;
    }

    private static void write(HttpURLConnection c, byte[] data) throws Exception {
        c.setDoOutput(true);
        try (OutputStream o = c.getOutputStream()) { o.write(data); }
    }

    private static String read(HttpURLConnection c) throws Exception {
        InputStream in = c.getResponseCode() >= 300 ? c.getErrorStream() : c.getInputStream();
        if (in == null) return "";
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
        return b.toString("UTF-8");
    }
}
