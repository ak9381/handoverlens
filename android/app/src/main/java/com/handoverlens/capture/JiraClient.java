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
 * Raises the capture as a Jira issue in the HandoverLens project, as the signed-in person (their own API token).
 * The unit, room, trade, words and marked point travel as the handoverlens.capture property in the create call,
 * so HandoverLens can route it the moment it exists. The photo follows as an attachment.
 */
final class JiraClient {
    private final String base;
    private final String auth;

    JiraClient(String site, String email, String token) {
        String s = site.trim().replaceAll("/+$", "");
        base = s.startsWith("http") ? s : "https://" + s;
        auth = "Basic " + Base64.encodeToString((email.trim() + ":" + token.trim()).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
    }

    String raise(String project, String unit, String room, String trade, String text, double px, double py) throws Exception {
        JSONObject capture = new JSONObject().put("unitId", unit).put("room", room).put("trade", trade).put("text", text).put("pointX", px).put("pointY", py);
        String summary = "[" + unit + " · " + room + "] " + (text.length() > 80 ? text.substring(0, 80) + "…" : text);
        JSONObject doc = new JSONObject().put("type", "doc").put("version", 1).put("content", new JSONArray().put(
                new JSONObject().put("type", "paragraph").put("content", new JSONArray().put(new JSONObject().put("type", "text").put("text", text + "\n\nCaptured on the HandoverLens Capture app.")))));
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
