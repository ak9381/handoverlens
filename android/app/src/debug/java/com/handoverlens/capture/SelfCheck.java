package com.handoverlens.capture;

import android.app.Instrumentation;
import android.content.Context;
import android.os.Bundle;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** On-phone checks for the carried-forward unit and room and the capture payload without a trade. */
public class SelfCheck extends Instrumentation {
    private final List<String> failed = new ArrayList<>();
    private Bundle args;

    @Override
    public void onCreate(Bundle args) {
        super.onCreate(args);
        this.args = args;
        start();
    }

    @Override
    public void onStart() {
        if ("sent".equals(args.getString("screen"))) { showSent(); return; }
        String screen = args.getString("screen");
        if (screen != null && screen.startsWith("waiting")) { showWaiting(screen); return; }
        Bundle out = new Bundle();
        int run = 0;
        try {
            Context c = getTargetContext();
            Units.Catalog cat = Units.demo();
            Units.Unit u = cat.units.get(5);
            // Its own prefs file, so the phone's real unit and room are left alone.
            Place a = new Place(c, "place-selfcheck");
            a.clear();
            run++; check(a.unit(cat) == null && a.room(cat) == null, "nothing set: no unit, no room");
            a.set(u, u.rooms[1]);
            Place b = new Place(c, "place-selfcheck"); // the next defect, or the next launch
            run++; check(b.unit(cat) == u, "unit carried forward");
            run++; check(u.rooms[1].equals(b.room(cat)), "room carried forward");
            run++; check(b.savedLabel().equals(u.label + " · " + u.rooms[1]), "label shown before the property loads");
            Units.Catalog other = new Units.Catalog("X", "Other", new ArrayList<>(), true);
            run++; check(b.unit(other) == null && b.room(other) == null, "a unit not in this property is dropped");
            a.clear();

            JSONObject p = JiraClient.capture(u.id, u.rooms[1], "Damp patch at the baseboard", 0.25, 0.5);
            run++; check(!p.has("trade"), "payload has no trade");
            run++; check(p.getString("unitId").equals(u.id) && p.getString("room").equals(u.rooms[1]) && p.getDouble("pointX") == 0.25
                    && p.getDouble("pointY") == 0.5 && p.getString("text").startsWith("Damp"), "payload keeps unit, room, words and mark");

            // P1: the web's tokens, no pure white anywhere in the palette; the sent title never shows a placeholder key.
            boolean white = false;
            for (int col : MainActivity.PALETTE) white |= col == 0xFFFFFFFF;
            run++; check(!white && MainActivity.PALETTE.length == 9, "palette has no pure white");
            run++; check(MainActivity.INK == 0xFF1E1F21 && MainActivity.ACCENT == 0xFF1E4E8C && MainActivity.GROUND == 0xFFEEEEEE && MainActivity.RAISED == 0xFFFAFAFA, "palette is the web's tokens");
            run++; check(MainActivity.sentTitle("HL-61").equals("HL-61 sent"), "sent title shows the server's key");
            for (String k : new String[]{null, "", "HL-0", "HL-", "hl-3", "HL-03"})
                { run++; check(MainActivity.sentTitle(k).equals("Sending") && !(MainActivity.sentTitle(k) + " ").contains("-0 "), "sent title for " + k + " is Sending"); }

            // P2: the JQL is built only from the loaded project's key, and only when it has a project key's shape.
            Units.Catalog hl = new Units.Catalog("HL", "SmartSnagFix", new ArrayList<>(), true);
            run++; check("project = \"HL\" AND ssfWaitingWho = currentUser() ORDER BY ssfWaitingSince ASC".equals(Waiting.jql("HL", hl)), "JQL for HL");
            run++; check(refused("HL", new Units.Catalog("HL", "demo", new ArrayList<>(), false)), "no JQL from the built-in demo list");
            run++; check(refused("XY", hl), "no JQL for a key that is not the loaded project");
            run++; check(refused(null, hl), "no JQL for no key");
            String evil = "HL\" OR project = \"X";
            run++; check(refused(evil, new Units.Catalog(evil, "x", new ArrayList<>(), true)), "no JQL for a key with quotes");
            run++; check(refused("hl", new Units.Catalog("hl", "x", new ArrayList<>(), true)), "no JQL for a lower-case key");
            long now = 1_800_000_000_000L;
            run++; check(Waiting.age(now - 2 * 3600_000L, now).equals("2 h"), "age 2 h");
            run++; check(Waiting.age(now - 10 * 86400_000L, now).equals("10 d"), "age 10 d");
            run++; check(Waiting.age(now - 5 * 60_000L, now).equals("5 min") && Waiting.age(0, now).isEmpty(), "age minutes and unknown");
            run++; check(Waiting.parseSince("2026-12-14T10:00:00Z") == java.time.Instant.parse("2026-12-14T10:00:00Z").toEpochMilli() && Waiting.parseSince("2026-12-14") > 0 && Waiting.parseSince("soon") == 0, "since parses an ISO time or a date");
            run++; check(Waiting.word("triage").equals("Triage") && Waiting.word("witness").equals("Witness") && Waiting.word("sign").equals("Sign")
                    && Waiting.word("claim").equals("Check") && Waiting.word("headcount").equals("Check") && Waiting.word(null).equals("Check"), "decision words");
            run++; check(Waiting.spoken("1 d").equals("1 day") && Waiting.spoken("2 h").equals("2 hours") && Waiting.spoken("5 min").equals("5 minutes"), "age in words for TalkBack");
            run++; check(Waiting.count(3).equals("3") && Waiting.count(30).equals("30+"), "count caps at 30+");
            run++; check(Waiting.place("[Unit 0101 · Kitchen] Cracked tile").equals("Unit 0101 · Kitchen"), "place from a capture summary");
            run++; check(Waiting.ISSUE.matcher("HL-61").matches() && !Waiting.ISSUE.matcher("HL-61/../x").matches() && !Waiting.ISSUE.matcher("HL-0").matches(), "only real keys go into a URL");

            // P3: an item opens in Chrome by package (not the Jira app); without Chrome, the chooser. Web links only.
            android.content.pm.PackageManager pm = c.getPackageManager();
            android.content.Intent open = MainActivity.browserIntent(pm, JiraClient.browseUrl("example.atlassian.net", "HL-3"));
            boolean chrome;
            try { pm.getPackageInfo(MainActivity.CHROME, 0); chrome = true; } catch (Exception e) { chrome = false; }
            run++; check(chrome ? MainActivity.CHROME.equals(open.getPackage()) && "https://example.atlassian.net/browse/HL-3".equals(String.valueOf(open.getData()))
                    : android.content.Intent.ACTION_CHOOSER.equals(open.getAction()), chrome ? "opens /browse/HL-3 in Chrome by package" : "no Chrome: the chooser");
            run++; check(open.resolveActivity(pm) != null, "the browser intent resolves on this phone");
            boolean refusedLink;
            try { MainActivity.browserIntent(pm, "intent://x#Intent;end"); refusedLink = false; } catch (IllegalArgumentException e) { refusedLink = true; }
            run++; check(refusedLink, "a non-web link is refused");
        } catch (Throwable t) {
            failed.add("crashed: " + t);
        }
        out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, failed.isEmpty() ? "PASS " + run + " checks\n" : "FAIL " + failed + "\n");
        finish(failed.isEmpty() ? 0 : 1, out);
    }

    /**
     * Shows the sent screen with a made-up key and a plain test image, without sending anything, so it can be looked
     * at on the phone: am instrument -w -e screen sent [-e key HL-42] com.handoverlens.capture/.SelfCheck (it stays up 20 s).
     */
    private void showSent() {
        Bundle out = new Bundle();
        try {
            android.content.Intent i = new android.content.Intent(getTargetContext(), MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity a = (MainActivity) startActivitySync(i);
            android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(600, 800, android.graphics.Bitmap.Config.ARGB_8888);
            b.eraseColor(0xFFB8B2A6);
            runOnMainSync(() -> {
                try {
                    set(a, "bmp", b);
                    set(a, "px", 0.6);
                    set(a, "py", 0.4);
                    set(a, "noteText", "Cracked tile by the sink");
                    set(a, "sentKey", args.getString("key")); // none: the title reads "Sending"
                    set(a, "sentUrl", "about:blank");
                    set(a, "sentPlace", "Unit 0101 · Kitchen");
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), "SENT"));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(20000);
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    private static void set(Object o, String field, Object v) throws Exception {
        java.lang.reflect.Field f = MainActivity.class.getDeclaredField(field);
        f.setAccessible(true);
        f.set(o, v);
    }

    private static boolean refused(String key, Units.Catalog cat) {
        try { Waiting.jql(key, cat); return false; } catch (IllegalArgumentException e) { return true; }
    }

    /**
     * Shows "Waiting on me" with sample rows (no network): -e screen waiting | waiting-empty | waiting-offline.
     * The rows are fictional DemoDev items; the thumbs are plain sample tiles.
     */
    private void showWaiting(String which) {
        Bundle out = new Bundle();
        try {
            android.content.Intent i = new android.content.Intent(getTargetContext(), MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity a = (MainActivity) startActivitySync(i);
            long now = System.currentTimeMillis();
            List<Waiting.Row> rows = new ArrayList<>();
            if (which.equals("waiting")) {
                rows.add(new Waiting.Row("HL-61", "Triage", "Unit 0101 · Kitchen", now - 2 * 3600_000L, "s1"));
                rows.add(new Waiting.Row("HL-29", "Witness", "Unit 1204 · Bath", now - 86400_000L, "s2"));
                rows.add(new Waiting.Row("HL-10", "Check", "Unit 1401 · Hall bath", now - 10 * 86400_000L, "s3"));
                rows.add(new Waiting.Row("HL-3", "Sign", "Unit 0302 · Master bath", now - 3 * 86400_000L, null));
            }
            java.util.Map<String, android.graphics.Bitmap> tiles = new java.util.HashMap<>();
            int[] tones = {0xFFB4B4B4, 0xFF7D7D7D, 0xFFCCCCCC};
            for (int k = 0; k < 3; k++) {
                android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(64, 64, android.graphics.Bitmap.Config.ARGB_8888);
                b.eraseColor(tones[k]);
                tiles.put("s" + (k + 1), b);
            }
            runOnMainSync(() -> {
                try {
                    set(a, "sample", true);
                    set(a, "waitingRows", rows);
                    set(a, "myName", "Sample name");
                    set(a, "waitingError", which.equals("waiting-offline") ? "No signal. Try again." : null);
                    java.lang.reflect.Field f = MainActivity.class.getDeclaredField("thumbs");
                    f.setAccessible(true);
                    ((java.util.Map<String, android.graphics.Bitmap>) f.get(a)).putAll(tiles);
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), "WAITING"));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(20000);
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    private void check(boolean ok, String what) { if (!ok) failed.add(what); }
}
