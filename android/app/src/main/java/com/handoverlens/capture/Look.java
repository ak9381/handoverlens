package com.handoverlens.capture;

import android.graphics.Bitmap;
import java.io.ByteArrayOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * The photo read on a QA capture (docs/photo-look-contract.md): the crop sent first, the polling schedule, and the
 * card's words from the handoverlens.look property. The phone never calls the model; it writes to Jira and reads one
 * property back. Every status is said as it is, never a placeholder answer.
 */
final class Look {
    static final String PROP = "handoverlens.look";
    static final String PREFIX = "SmartSnagFix answer:";
    static final String LABEL = "Photo read (a suggestion)";
    static final int CROP_MAX_SIDE = 768, CROP_MAX_BYTES = 170_000, ANSWER_MAX = 600, MAX_ROUNDS = 3;
    private Look() { }

    /**
     * crop.jpg: a square around the pointed spot, half the frame's short side, at most 768 px and 170 KB. A fresh JPEG,
     * so it carries no EXIF. Null when nothing was pointed at (the server then cuts its own square from the frame).
     */
    static byte[] crop(Bitmap frame, double px, double py) {
        if (frame == null || px < 0 || py < 0) return null;
        int w = frame.getWidth(), h = frame.getHeight();
        int side = Math.max(1, Math.min(w, h) / 2);
        int cx = (int) Math.round(px * w), cy = (int) Math.round(py * h);
        int x = Math.max(0, Math.min(w - side, cx - side / 2)), y = Math.max(0, Math.min(h - side, cy - side / 2));
        Bitmap sq = Bitmap.createBitmap(frame, x, y, side, side);
        int out = Math.min(side, CROP_MAX_SIDE);
        for (int round = 0; round < 5; round++) {
            Bitmap s = Bitmap.createScaledBitmap(sq, out, out, true);
            for (int q = 85; q >= 45; q -= 10) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                s.compress(Bitmap.CompressFormat.JPEG, q, b);
                if (b.size() <= CROP_MAX_BYTES) return b.toByteArray();
            }
            out = out * 3 / 4;
        }
        return null;
    }

    /** The wait before the next poll: 1.5 s for the first 20 s, then 5 s up to 2 minutes; -1: stop. */
    static long nextDelay(long sinceStartMs) {
        if (sinceStartMs < 20_000) return 1_500;
        if (sinceStartMs < 120_000) return 5_000;
        return -1;
    }

    /** pending, ready or error. Unknown is pending; a pending older than 90 s is lost and said as an error. */
    static String status(JSONObject look, long nowMs) {
        if (look == null) return "pending";
        String s = look.optString("status");
        if ("ready".equals(s) || "error".equals(s)) return s;
        long at = Waiting.parseSince(look.optString("at"));
        return at > 0 && nowMs - at > 90_000 ? "error" : "pending";
    }

    static boolean done(JSONObject look, long nowMs) { return !"pending".equals(status(look, nowMs)); }

    /**
     * Right after an answer, Jira still holds the round that was answered until the comment trigger moves it on: that
     * read is stale, so the card keeps "Reading your answer" and polling goes on.
     */
    static boolean stale(JSONObject got, int answeredRound) { return answeredRound > 0 && got.optInt("round", 1) <= answeredRound; }

    /** Answer only on a ready round with a question, below round 3, and once per question. */
    static boolean canAnswer(JSONObject look, long nowMs, int answeredRound) {
        if (look == null || !"ready".equals(status(look, nowMs))) return false;
        int round = look.optInt("round", 1);
        return !look.isNull("question") && !look.optString("question").isEmpty() && round < MAX_ROUNDS && answeredRound < round;
    }

    static String tradeWords(String trade) {
        if (trade == null) return "";
        switch (trade) {
            case "roofer": return "Roofer";
            case "plumber": return "Plumber";
            case "electrician": return "Electrician";
            case "hvac": return "HVAC";
            case "general-contractor": return "General contractor";
            case "drywall-painter": return "Drywall and painting";
            case "mold-water": return "Mold and water damage";
            case "structural-engineer": return "Structural engineer";
            default: return "";
        }
    }

    /** "HL-61: <seen> <Trade>. <question>" (the question only while one is asked). */
    static String line(String key, JSONObject look) {
        String seen = look.optString("seen").trim();
        String trade = tradeWords(look.optString("trade"));
        String q = look.isNull("question") ? "" : look.optString("question").trim();
        StringBuilder b = new StringBuilder(key).append(": ").append(seen);
        if (!seen.isEmpty() && !seen.endsWith(".") && !seen.endsWith("?")) b.append('.');
        if (!trade.isEmpty()) b.append(' ').append(trade).append('.');
        if (!q.isEmpty()) b.append(' ').append(q);
        return b.toString();
    }

    /** The card's text for every state (section 5 of the contract). Lines: hazard, the reading, the state words. */
    static String card(String key, JSONObject look, long nowMs) {
        String st = status(look, nowMs);
        String seen = look == null ? "" : look.optString("seen").trim();
        int round = look == null ? 1 : look.optInt("round", 1);
        boolean hazard = look != null && look.optBoolean("hazard");
        if (seen.isEmpty()) return "pending".equals(st) ? key + ": Reading the photo" : key + ": The photo could not be read. It is saved; QA will check it.";
        String reading = (hazard ? "Make it safe first.\n" : "") + line(key, look);
        if ("pending".equals(st) && round > 1) return reading + "\nReading your answer";
        if ("error".equals(st) && round > 1) return reading + "\nYour answer could not be read just now.";
        return reading;
    }

    /**
     * Call 911 on the card: the person's own words have a fire or gas sign (HAZARD_SIGNS, as the server's isHazard),
     * or the read says danger now and its own sentence has one.
     */
    static boolean calls911(JSONObject look, String words) {
        return look != null && (Public.fireOrGas(words) || look.optBoolean("hazard") && Public.fireOrGas(look.optString("seen")));
    }

    /** The answer comment: ADF, starting with exactly "SmartSnagFix answer: ", at most 600 characters of the words. */
    static JSONObject answerBody(String words) throws Exception {
        String w = words == null ? "" : words.replaceAll("\\s+", " ").trim();
        if (w.isEmpty()) throw new IllegalArgumentException("no answer");
        if (w.length() > ANSWER_MAX) w = w.substring(0, ANSWER_MAX);
        return new JSONObject().put("body", new JSONObject().put("type", "doc").put("version", 1).put("content", new JSONArray().put(
                new JSONObject().put("type", "paragraph").put("content", new JSONArray().put(new JSONObject().put("type", "text").put("text", PREFIX + " " + w))))));
    }
}
