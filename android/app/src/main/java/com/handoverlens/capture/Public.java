package com.handoverlens.capture;

import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.net.Uri;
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
 * Public mode (no sign-in): the photo look and the fixer list from our Worker, and the rules the screens follow.
 * The contract is docs/public-phone-contract.md; the iPhone app follows the same one. What leaves the phone: the
 * photo (768 px at most, with the mark drawn on), the words and the ZIP. The Worker and Workers AI keep none of it.
 */
final class Public {
    static final String BASE = "https://handoverlens-auditor.told-you-so.workers.dev";
    static final int MAX_PX = 768, MAX_ROUNDS = 3;

    // Every sentence public mode shows, in one place, so the check for ranking words reads them all.
    static final String START_TITLE = "SmartSnagFix", START_LEAD = "Point at a problem at home, say what is wrong, and see who nearby can fix it.",
            SIGN_IN = "Sign in", SIGN_IN_WHO = "For staff, crew and residents of a builder on SmartSnagFix.",
            GET_HELP = "Get help with a problem at home", GET_HELP_WHO = "No account and no sign-in.",
            ZIP_TITLE = "Your ZIP code", ZIP_LEAD = "We use it to list fixers near you. It stays on this phone.", ZIP_SAVE = "Save my ZIP",
            ZIP_BAD = "Type the 5 digits of your ZIP code, like 78701.",
            WORDS_HINT = "For example: water stain on the ceiling under the bathroom", LOOK = "Look at it", LOOKING = "Looking",
            LABEL = "What we see (a suggestion)", ASK_SAY = "Or say your answer", ANSWER = "Send my answer", FIND = "Find a fixer",
            WARRANTY_TITLE = "Is the home under a builder warranty?", WARRANTY_LEAD = "A new home often is, for the first year or longer.",
            YES = "Yes", NO = "No", NOT_SURE = "Not sure",
            BUILDER_TITLE = "Report it to your builder first", BUILDER_LEAD = "The builder fixes defects under the warranty at no cost to you. Send them the photo and what you saw.",
            BUILDER_SHARE = "Send the photo to my builder",
            NOTE = "Results come from fixers who joined SmartSnagFix. We have not checked them.",
            CHECK_LICENSE = "Check the license", CHECK_BOARD = "Check a license with the state board", CALL = "Call", EMAIL = "Email", MAPS = "Search Google Maps",
            ATTACH_ASK = "Send the photo with the email?", ATTACH = "Attach the photo", NO_ATTACH = "Without the photo",
            CHANGE_ZIP = "Change ZIP", FICTIONAL = "Fictional, for the demo.", CALL_911 = "Call 911";

    static String[] allWords() {
        return new String[]{START_TITLE, START_LEAD, SIGN_IN, SIGN_IN_WHO, GET_HELP, GET_HELP_WHO, ZIP_TITLE, ZIP_LEAD, ZIP_SAVE, ZIP_BAD, WORDS_HINT, LOOK, LOOKING,
                LABEL, ASK_SAY, ANSWER, FIND, WARRANTY_TITLE, WARRANTY_LEAD, YES, NO, NOT_SURE, BUILDER_TITLE, BUILDER_LEAD, BUILDER_SHARE, NOTE, CHECK_LICENSE,
                CHECK_BOARD, CALL, EMAIL, MAPS, ATTACH_ASK, ATTACH, NO_ATTACH, CHANGE_ZIP, FICTIONAL, CALL_911, fixersTitle("78701"), noneNear("78701"),
                safetyLine("fire"), safetyLine("gas"), safetyLine("electric"), safetyLine("water"), safetyLine("structure")};
    }

    /** The person chooses: no word ranks one fixer over another. */
    static boolean ranks(String s) {
        return s != null && s.toLowerCase(java.util.Locale.US).matches("(?s).*\\b(best|recommended|recommend|top|top-rated|#1|number one|preferred|trusted|verified|vetted)\\b.*");
    }

    static String fixersTitle(String zip) { return "Who can fix this near " + zip; }
    static String noneNear(String zip) { return "No fixer who joined SmartSnagFix covers " + zip + " for this yet."; }

    static boolean validZip(String zip) { return zip != null && zip.trim().matches("[0-9]{5}"); }

    /** Fixed rules, never the model's words; the same table as the Worker. 911 only for fire (smoke, sparks) and gas. */
    static String safetyLine(String hazard) {
        if (hazard == null) return "";
        switch (hazard) {
            case "fire": return "Get everyone out now and call 911.";
            case "gas": return "Leave the home now and call 911 from outside. Do not switch anything on or off.";
            case "electric": return "Make it safe first. Switch off the breaker for that area and keep away from it.";
            case "water": return "Make it safe first. Turn off the water at the main valve.";
            case "structure": return "Make it safe first. Keep everyone away from that area.";
            default: return "";
        }
    }

    static boolean calls911(String hazard) { return "fire".equals(hazard) || "gas".equals(hazard); }

    // src/core/hazard.ts HAZARD_SIGNS, copied word for word (SelfCheck pins the cases): sparks, burning, smoke, gas.
    static final java.util.regex.Pattern HAZARD_SIGNS = java.util.regex.Pattern.compile(
            "\\b(spark(s|ed|ing)?|burn(ing|t|ed)?( smell)?|scorch(ed|ing)?|smell(s)? of (gas|burning|smoke)|gas (leak|smell)|smoke(?! (alarm|detector))|smoking)\\b",
            java.util.regex.Pattern.CASE_INSENSITIVE);

    /** A shown hazard that is fire or gas in anyone's words (the person's or the read's) gets the Call 911 button. */
    static boolean fireOrGas(String... words) {
        for (String w : words) if (w != null && HAZARD_SIGNS.matcher(w).find()) return true;
        return false;
    }

    /**
     * The red Call 911 button: opens the dialer with 911 typed in (ACTION_DIAL), so the person presses call, never
     * this app. Added full width to the parent; the caller decides when it shows.
     */
    static android.widget.Button call911(android.app.Activity a, android.view.ViewGroup parent, int heightDp) {
        float d = a.getResources().getDisplayMetrics().density;
        android.widget.Button b = new android.widget.Button(a);
        b.setText(CALL_911);
        b.setAllCaps(false);
        b.setTextSize(20);
        b.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        b.setTextColor(MainActivity.ON_ACCENT);
        android.graphics.drawable.GradientDrawable g = new android.graphics.drawable.GradientDrawable();
        g.setCornerRadius(2 * d);
        g.setColor(MainActivity.REFUSED);
        b.setBackground(g);
        b.setStateListAnimator(null);
        b.setElevation(0);
        b.setMinHeight(Math.round(heightDp * d));
        b.setContentDescription("Call 911. Opens the dialer.");
        b.setOnClickListener(v -> {
            try { a.startActivity(dial("911")); }
            catch (Exception e) { android.widget.Toast.makeText(a, "This phone cannot open the dialer. Call 911.", android.widget.Toast.LENGTH_LONG).show(); }
        });
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(-1, Math.round(heightDp * d));
        lp.topMargin = Math.round(10 * d);
        parent.addView(b, lp);
        return b;
    }

    /**
     * The look request: round 1 carries the photo and where the finger pointed (0..1, or negative for none); rounds 2
     * and 3 carry the first reading and the answers so far, and no photo.
     */
    static JSONObject lookPayload(byte[] jpeg, double px, double py, String seen, String words, String zip, int round, List<String[]> answers) throws Exception {
        if (!validZip(zip)) throw new IllegalArgumentException(ZIP_BAD);
        if (round < 1 || round > MAX_ROUNDS || answers.size() != round - 1) throw new IllegalArgumentException("round " + round);
        JSONObject o = new JSONObject().put("words", words == null ? "" : words.trim()).put("zip", zip.trim()).put("round", round);
        if (round == 1) {
            if (jpeg == null) throw new IllegalArgumentException("no photo");
            o.put("image", "data:image/jpeg;base64," + Base64.encodeToString(jpeg, Base64.NO_WRAP));
            if (px >= 0 && py >= 0 && px <= 1 && py <= 1) o.put("pin", new JSONObject().put("x", px).put("y", py));
        } else {
            if (seen == null || seen.trim().isEmpty()) throw new IllegalArgumentException("no first reading");
            o.put("seen", seen.trim());
            JSONArray a = new JSONArray();
            for (String[] qa : answers) a.put(new JSONObject().put("q", qa[0]).put("a", qa[1]));
            o.put("answers", a);
        }
        return o;
    }

    /** The mark is about 1/14 of the width across (the contract, and the iPhone's width / 28 radius). */
    static float markRadius(int width) { return width / 28f; }

    /** The photo for the look: 768 px at most on the long side, the mark drawn where the finger pointed, under 150 KB. */
    static byte[] forLook(Bitmap b, double px, double py) {
        float s = Math.min(1f, (float) MAX_PX / Math.max(b.getWidth(), b.getHeight()));
        Bitmap out = Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * s)), Math.max(1, Math.round(b.getHeight() * s)), true).copy(Bitmap.Config.ARGB_8888, true);
        if (px >= 0 && py >= 0) {
            Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
            ring.setStyle(Paint.Style.STROKE);
            ring.setStrokeWidth(Math.max(3, out.getWidth() / 150f));
            ring.setColor(MainActivity.REFUSED);
            new Canvas(out).drawCircle((float) (px * out.getWidth()), (float) (py * out.getHeight()), markRadius(out.getWidth()), ring);
        }
        int q = 80;
        ByteArrayOutputStream o;
        do {
            o = new ByteArrayOutputStream();
            out.compress(Bitmap.CompressFormat.JPEG, q, o);
            q -= 10;
        } while (o.size() > 150_000 && q > 30);
        return o.toByteArray();
    }

    // ---------- the ZIP, kept on the phone ----------
    static String savedZip(Context c) { return c.getSharedPreferences("public", Context.MODE_PRIVATE).getString("zip", ""); }
    static void saveZip(Context c, String zip) { c.getSharedPreferences("public", Context.MODE_PRIVATE).edit().putString("zip", zip.trim()).apply(); }

    // ---------- what comes back ----------
    static final class Read {
        final String seen, trade, tradeLabel, hazard, safety, question;
        final List<String> choices = new ArrayList<>();
        Read(String seen, String trade, String tradeLabel, String hazard, String question, List<String> choices) {
            this.seen = seen; this.trade = trade; this.tradeLabel = tradeLabel; this.hazard = hazard; this.safety = safetyLine(hazard); this.question = question;
            if (choices != null) this.choices.addAll(choices);
        }
        static Read of(JSONObject j) {
            List<String> ch = new ArrayList<>();
            JSONArray a = j.optJSONArray("choices");
            if (a != null) for (int i = 0; i < a.length() && i < 3; i++) ch.add(a.optString(i));
            return new Read(j.optString("seen"), j.optString("trade", "general-contractor"), j.optString("tradeLabel", "general contractor"), j.optString("hazard", "none"), j.optString("question", ""), ch);
        }
    }

    static final class Fixer {
        final String name, trades, licence, licenceState, licenseUrl, phone, email, since;
        final double miles;
        final boolean fictional;
        Fixer(String name, String trades, double miles, String licence, String licenceState, String licenseUrl, String phone, String email, String since, boolean fictional) {
            this.name = name; this.trades = trades; this.miles = miles; this.licence = licence; this.licenceState = licenceState; this.licenseUrl = licenseUrl;
            this.phone = phone; this.email = email; this.since = since; this.fictional = fictional;
        }
        /** "plumber, 3.2 miles": the trade and the distance only, never a rank. */
        String line(String tradeLabel) { return miles >= 0 ? tradeLabel + ", " + miles + " miles" : tradeLabel; }
        String sinceLine() { return fictional ? FICTIONAL : since == null || since.isEmpty() ? "" : "On SmartSnagFix since " + month(since); }
    }

    static final class Fixers {
        final List<Fixer> rows = new ArrayList<>();
        String note = NOTE, mapsUrl, licenceUrl, tradeLabel;
    }

    /** "2026-12" to "Dec 2026". */
    static String month(String ym) {
        try { return java.time.YearMonth.parse(ym).format(java.time.format.DateTimeFormatter.ofPattern("MMM yyyy", java.util.Locale.US)); }
        catch (Exception e) { return ym; }
    }

    static Fixers fixersOf(JSONObject j) {
        Fixers f = new Fixers();
        f.note = j.optString("note", NOTE);
        f.mapsUrl = j.optString("mapsUrl", null);
        f.licenceUrl = j.optString("licenceUrl", null);
        f.tradeLabel = j.optString("tradeLabel", "");
        JSONArray a = j.optJSONArray("fixers");
        if (a != null) for (int i = 0; i < a.length(); i++) {
            JSONObject x = a.optJSONObject(i);
            if (x == null) continue;
            f.rows.add(new Fixer(x.optString("name"), x.optString("trades"), x.has("miles") ? x.optDouble("miles") : -1, x.optString("licence"), x.optString("licenceState"),
                    x.optString("licenseUrl", null), x.optString("phone", null), x.optString("email", null), x.optString("since", null), x.optBoolean("fictional")));
        }
        return f;
    }

    // ---------- network ----------
    static Read look(JSONObject payload) throws Exception {
        return Read.of(call("POST", "/public/look", payload.toString()));
    }

    static Fixers fixers(String trade, String zip) throws Exception {
        return fixersOf(call("GET", "/public/fixers?trade=" + Uri.encode(trade) + "&zip=" + Uri.encode(zip), null));
    }

    private static JSONObject call(String method, String path, String body) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(BASE + path).openConnection();
        c.setRequestMethod(method);
        c.setConnectTimeout(15_000);
        c.setReadTimeout(45_000);
        c.setRequestProperty("Accept", "application/json");
        if (body != null) {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
        }
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        if (in != null) { byte[] buf = new byte[8192]; int n; while ((n = in.read(buf)) > 0) out.write(buf, 0, n); in.close(); }
        String res = out.toString("UTF-8");
        JSONObject j;
        try { j = new JSONObject(res); } catch (Exception e) { j = new JSONObject(); }
        if (code >= 300) throw new Exception(j.optString("error", "SmartSnagFix could not answer (" + code + "). Try again."));
        return j;
    }

    // ---------- reaching a fixer: the person's own phone and mail apps ----------
    static Intent dial(String phone) { return new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.replaceAll("[^0-9+]", ""))); }

    static String subject(String tradeLabel, String zip) { String a = an(tradeLabel); return Character.toUpperCase(a.charAt(0)) + a.substring(1) + " job near " + zip; }

    /** "a plumber", "an electrician", "an HVAC tech": the article by how the trade is said. */
    static String an(String trade) { return (trade.matches("(?i)[aeiou].*|hvac.*") ? "an " : "a ") + trade; }

    /** The email: what the person said, the read (labelled a suggestion) and their answers; never the address. */
    static String mailBody(String fixer, String words, Read read, List<String[]> answers, String zip) {
        StringBuilder b = new StringBuilder("Hello ").append(fixer).append(",\n\nI have a problem at home near ").append(zip).append(".\n\n");
        if (words != null && !words.trim().isEmpty()) b.append("What I see: ").append(words.trim()).append("\n");
        if (read != null) b.append(LABEL).append(": ").append(read.seen).append("\n");
        for (String[] qa : answers) b.append(qa[0]).append(" ").append(qa[1]).append("\n");
        return b.append("\nCould you take a look? Please reply with when you could come and a price.\n").toString();
    }

    static Intent mail(String email, String subject, String body, Uri photo) {
        if (photo == null) {
            return new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + Uri.encode(email)))
                    .putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, body);
        }
        Intent send = new Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_EMAIL, new String[]{email})
                .putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, body).putExtra(Intent.EXTRA_STREAM, photo)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        return Intent.createChooser(send, "Send the email");
    }
}
