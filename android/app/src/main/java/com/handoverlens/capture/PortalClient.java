package com.handoverlens.capture;

import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The JSM customer REST API, as the signed-in crew member or resident (their Atlassian email and API token). Only
 * /rest/servicedeskapi paths: what a customer with no Jira seat may call on their own requests
 * (docs/contractor-phone-contract.md, section 2).
 */
final class PortalClient {
    static final String REPORT_TYPE = "Report a problem in my home";
    private final String base, auth;

    PortalClient(String site, String email, String token) {
        String s = site.trim().replaceAll("/+$", "");
        base = s.startsWith("http") ? s : "https://" + s;
        auth = "Basic " + Base64.encodeToString((email.trim() + ":" + token.trim()).getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
    }

    /** One of the person's requests: the fields the phone shows. */
    static final class Req {
        final String key, serviceDeskId, requestTypeId, summary, description, statusCategory, web;
        final long created, changed;
        Req(String key, String serviceDeskId, String requestTypeId, String summary, String description, String statusCategory, String web, long created, long changed) {
            this.key = key; this.serviceDeskId = serviceDeskId; this.requestTypeId = requestTypeId; this.summary = summary; this.description = description;
            this.statusCategory = statusCategory; this.web = web; this.created = created; this.changed = changed;
        }
    }

    static final java.util.regex.Pattern KEY = java.util.regex.Pattern.compile("[A-Z][A-Z0-9_]*-[1-9][0-9]*");
    static final java.util.regex.Pattern ID = java.util.regex.Pattern.compile("[0-9]{1,12}");

    /** Requests the person raised or takes part in (crews are participants on their repair requests). */
    List<Req> myRequests(boolean openOnly) throws java.io.IOException {
        HttpURLConnection c = open("/rest/servicedeskapi/request?requestOwnership=ALL_REQUESTS&requestStatus=" + (openOnly ? "OPEN_REQUESTS" : "ALL_REQUESTS") + "&limit=50", "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new JiraClient.HttpError(c.getResponseCode());
        List<Req> out = new ArrayList<>();
        try {
            JSONArray values = new JSONObject(res).optJSONArray("values");
            for (int i = 0; values != null && i < values.length(); i++) {
                Req r = req(values.getJSONObject(i));
                if (r != null) out.add(r);
            }
        } catch (org.json.JSONException e) { throw new java.io.IOException("Unreadable answer from the portal", e); }
        return out;
    }

    static Req req(JSONObject o) {
        String key = o.optString("issueKey");
        if (!KEY.matcher(key).matches()) return null; // keys go into URLs: only a request key
        String summary = "", description = "";
        JSONArray fields = o.optJSONArray("requestFieldValues");
        for (int k = 0; fields != null && k < fields.length(); k++) {
            JSONObject f = fields.optJSONObject(k);
            if (f == null) continue;
            Object v = f.opt("value");
            if ("summary".equals(f.optString("fieldId")) && v instanceof String) summary = (String) v;
            if ("description".equals(f.optString("fieldId")) && v instanceof String) description = (String) v;
        }
        JSONObject st = o.optJSONObject("currentStatus");
        JSONObject links = o.optJSONObject("_links");
        long created = o.optJSONObject("createdDate") == null ? 0 : o.optJSONObject("createdDate").optLong("epochMillis");
        long changed = st == null || st.optJSONObject("statusDate") == null ? created : st.optJSONObject("statusDate").optLong("epochMillis");
        return new Req(key, o.optString("serviceDeskId"), o.optString("requestTypeId"), summary, description, st == null ? "" : st.optString("statusCategory"),
                links == null ? null : links.optString("web", null), created, changed);
    }

    /** Public comments on a request, oldest first: {body, mine ("true" when the signed-in person wrote it)}. */
    List<String[]> comments(String key, String myAccountId) throws java.io.IOException {
        if (!KEY.matcher(key).matches()) throw new IllegalArgumentException("not a request key");
        HttpURLConnection c = open("/rest/servicedeskapi/request/" + key + "/comment?public=true&limit=100", "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new JiraClient.HttpError(c.getResponseCode());
        List<String[]> out = new ArrayList<>();
        try {
            JSONArray values = new JSONObject(res).optJSONArray("values");
            for (int i = 0; values != null && i < values.length(); i++) {
                JSONObject v = values.getJSONObject(i);
                JSONObject a = v.optJSONObject("author");
                out.add(new String[]{v.optString("body"), String.valueOf(a != null && myAccountId != null && myAccountId.equals(a.optString("accountId")))});
            }
        } catch (org.json.JSONException e) { throw new java.io.IOException("Unreadable answer from the portal", e); }
        return out;
    }

    /** The service desk and request type ids of "Report a problem in my home", or null when this portal has none. */
    String[] reportType() throws java.io.IOException {
        HttpURLConnection c = open("/rest/servicedeskapi/servicedesk?limit=50", "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new JiraClient.HttpError(c.getResponseCode());
        try {
            JSONArray desks = new JSONObject(res).optJSONArray("values");
            for (int i = 0; desks != null && i < desks.length(); i++) {
                String sd = desks.getJSONObject(i).optString("id");
                if (!ID.matcher(sd).matches()) continue;
                HttpURLConnection t = open("/rest/servicedeskapi/servicedesk/" + sd + "/requesttype?limit=100", "GET");
                String tr = read(t);
                if (t.getResponseCode() >= 300) continue;
                JSONArray types = new JSONObject(tr).optJSONArray("values");
                for (int k = 0; types != null && k < types.length(); k++) {
                    JSONObject ty = types.getJSONObject(k);
                    if (REPORT_TYPE.equalsIgnoreCase(ty.optString("name")) && ID.matcher(ty.optString("id")).matches()) return new String[]{sd, ty.optString("id")};
                }
            }
        } catch (org.json.JSONException e) { throw new java.io.IOException("Unreadable answer from the portal", e); }
        return null;
    }

    /** Raises the resident's report; returns its key. */
    String raise(String serviceDeskId, String requestTypeId, String summary, String description) throws Exception {
        JSONObject body = new JSONObject().put("serviceDeskId", serviceDeskId).put("requestTypeId", requestTypeId)
                .put("requestFieldValues", new JSONObject().put("summary", summary).put("description", description));
        HttpURLConnection c = open("/rest/servicedeskapi/request", "POST");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, body.toString().getBytes(StandardCharsets.UTF_8));
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new JiraClient.HttpError(c.getResponseCode());
        String key = new JSONObject(res).optString("issueKey");
        if (!KEY.matcher(key).matches()) throw new java.io.IOException("No request key came back");
        return key;
    }

    /** The photo as a temporary file, then attached with the comment that carries the SSF1 line (one comment). */
    void attachWithComment(String serviceDeskId, String key, byte[] jpeg, String fileName, String comment) throws Exception {
        java.util.Map<String, byte[]> one = new java.util.LinkedHashMap<>();
        one.put(fileName, jpeg);
        attachWithComment(serviceDeskId, key, one, comment);
    }

    /** Every photo (file name to JPEG) as temporary files in one call, then all attached with the one comment. */
    void attachWithComment(String serviceDeskId, String key, java.util.Map<String, byte[]> files, String comment) throws Exception {
        if (!ID.matcher(serviceDeskId).matches() || !KEY.matcher(key).matches()) throw new IllegalArgumentException("not a request");
        String boundary = "ssf" + System.currentTimeMillis();
        HttpURLConnection c = open("/rest/servicedeskapi/servicedesk/" + serviceDeskId + "/attachTemporaryFile", "POST");
        c.setRequestProperty("X-Atlassian-Token", "no-check");
        c.setRequestProperty("X-ExperimentalApi", "opt-in");
        c.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        for (java.util.Map.Entry<String, byte[]> f : files.entrySet()) {
            b.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"" + f.getKey() + "\"\r\nContent-Type: image/jpeg\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            b.write(f.getValue());
            b.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        b.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        write(c, b.toByteArray());
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new JiraClient.HttpError(c.getResponseCode());
        JSONArray tmp = new JSONObject(res).optJSONArray("temporaryAttachments");
        JSONArray ids = new JSONArray();
        for (int i = 0; tmp != null && i < tmp.length(); i++) {
            String tid = tmp.getJSONObject(i).optString("temporaryAttachmentId", null);
            if (tid != null) ids.put(tid);
        }
        if (ids.length() != files.size()) throw new java.io.IOException("The photo was not taken by the portal");
        JSONObject body = new JSONObject().put("temporaryAttachmentIds", ids).put("public", true)
                .put("additionalComment", new JSONObject().put("body", comment));
        HttpURLConnection a = open("/rest/servicedeskapi/request/" + key + "/attachment", "POST");
        a.setRequestProperty("Content-Type", "application/json");
        write(a, body.toString().getBytes(StandardCharsets.UTF_8));
        read(a);
        if (a.getResponseCode() >= 300) throw new JiraClient.HttpError(a.getResponseCode());
    }

    /** A public comment with no photo (an answer of Yes, or a numbers-only correction). */
    void comment(String key, String body) throws Exception {
        if (!KEY.matcher(key).matches()) throw new IllegalArgumentException("not a request key");
        HttpURLConnection c = open("/rest/servicedeskapi/request/" + key + "/comment", "POST");
        c.setRequestProperty("Content-Type", "application/json");
        write(c, new JSONObject().put("body", body).put("public", true).toString().getBytes(StandardCharsets.UTF_8));
        read(c);
        if (c.getResponseCode() >= 300) throw new JiraClient.HttpError(c.getResponseCode());
    }

    /** Who am I (the account id the server sees as the comment author). Works for a customer with an Atlassian account. */
    String myAccountId() throws java.io.IOException {
        HttpURLConnection c = open("/rest/api/3/myself", "GET");
        String res = read(c);
        if (c.getResponseCode() >= 300) throw new JiraClient.HttpError(c.getResponseCode());
        try { return new JSONObject(res).optString("accountId", null); } catch (org.json.JSONException e) { return null; }
    }

    /** The request in the portal: the link the API gives when it is on this site, else the portal's own path. */
    String webUrl(Req r) {
        if (r.web != null && r.web.startsWith(base + "/")) return r.web;
        return base + "/servicedesk/customer/portal/" + r.serviceDeskId + "/" + r.key;
    }

    String portalsUrl() { return base + "/servicedesk/customer/portals"; }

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
