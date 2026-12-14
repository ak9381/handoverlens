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
        if (screen != null && (screen.startsWith("reports") || screen.startsWith("recheck"))) { showReports(screen); return; }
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
            run++; check(b.savedLabel().equals(u.label + ", " + u.rooms[1]), "label shown before the property loads");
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
            run++; check(Waiting.place("[Unit 0101, Kitchen] Cracked tile").equals("Unit 0101, Kitchen"), "place from a capture summary");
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

            // My reports: the JQL only from the loaded, validated key; the fallback for sites without the status index.
            run++; check("project = \"HL\" AND ssfRaisedBy = currentUser() ORDER BY updated DESC".equals(Reports.jql("HL", hl)), "reports JQL for HL");
            run++; check("project = \"HL\" AND labels = handoverlens-capture AND reporter = currentUser() ORDER BY updated DESC".equals(Reports.fallbackJql("HL", hl)), "reports fallback JQL for HL");
            run++; check(reportsRefused(evil, new Units.Catalog(evil, "x", new ArrayList<>(), true)) && reportsRefused("HL", new Units.Catalog("HL", "demo", new ArrayList<>(), false))
                    && reportsRefused("XY", hl) && reportsRefused(null, hl), "no reports JQL from a key that is not the loaded project's");
            run++; check("Open".equals(Reports.word("open")) && "Being fixed".equals(Reports.word("fixing")) && "Ready to sign".equals(Reports.word("ready"))
                    && "Proven".equals(Reports.word("proven")) && "Came back".equals(Reports.word("came_back")) && "No defect".equals(Reports.word("no_defect"))
                    && Reports.word("bogus") == null && Reports.word(null) == null, "status words from the property");
            run++; check("Open".equals(Reports.wordFromCategory("new")) && "Being fixed".equals(Reports.wordFromCategory("indeterminate"))
                    && "Proven".equals(Reports.wordFromCategory("done")) && "Open".equals(Reports.wordFromCategory(null)), "status words from the Jira category");
            Reports.Row proven = new Reports.Row("HL-57", "Proven", "Unit 0101, Kitchen", "A-01-0101", "Kitchen", now - 3 * 86400_000L, now - 3600_000L, "1", "2");
            Reports.Row open1 = new Reports.Row("HL-60", "Open", "Unit 0101, Bath", "A-01-0101", "Bath", now - 60_000L, now - 60_000L, null, null);
            Reports.Row ready = new Reports.Row("HL-58", "Ready to sign", "Unit 0102, Kitchen", "A-01-0102", "Kitchen", now - 3 * 86400_000L + 60_000L, now - 7200_000L, null, null);
            Reports.Row noUnit = new Reports.Row("HL-9", "Proven", "Hall", null, null, now, now, null, null);
            run++; check("Waiting on you".equals(Reports.shown(proven, java.util.Collections.singleton("HL-57"))) && "Proven".equals(Reports.shown(proven, java.util.Collections.singleton("HL-1")))
                    && "Proven".equals(Reports.shown(proven, null)), "Waiting on you wins over the status word");
            run++; check(proven.recheckable() && ready.recheckable() && !open1.recheckable() && !noUnit.recheckable(), "Re-check only on Proven and Ready to sign with a known place");
            java.time.ZoneId utc = java.time.ZoneOffset.UTC;
            List<Reports.Row> mixed = new ArrayList<>();
            mixed.add(proven); mixed.add(open1); mixed.add(ready);
            java.util.Map<java.time.LocalDate, List<Reports.Row>> days = Reports.byDay(mixed, utc);
            List<java.time.LocalDate> keys = new ArrayList<>(days.keySet());
            run++; check(keys.size() == 2 && keys.get(0).isAfter(keys.get(1)) && days.get(keys.get(0)).size() == 1 && days.get(keys.get(0)).get(0) == open1
                    && days.get(keys.get(1)).get(0) == proven && days.get(keys.get(1)).get(1) == ready, "grouped by raised day, newest day first, order kept");
            run++; check("Tue Dec 8, 7 items".equals(Reports.dayTitle(java.time.LocalDate.of(2026, 12, 8), 7)) && "Tue Dec 8, 1 item".equals(Reports.dayTitle(java.time.LocalDate.of(2026, 12, 8), 1)), "day title");
            Units.Catalog demo = Units.demo();
            run++; check("Unit 0101, Kitchen".equals(Reports.place("A-01-0101", "Kitchen", "[A-01-0101 · Kitchen] x", demo))
                    && "A-01-0101, Balcony".equals(Reports.place("Z-9", "Balcony", "[A-01-0101 · Balcony] x", demo))
                    && "Unit 0101, Kitchen".equals(Reports.place(null, null, "[Unit 0101, Kitchen] x", null)), "place from the unit list, else the summary without a middle dot");
            run++; check(JiraClient.time("2026-12-14T10:00:00.000+0530") == java.time.Instant.parse("2026-12-14T04:30:00Z").toEpochMilli() && JiraClient.time("x") == 0, "Jira times parse");

            // Re-check payload: the capture plus recheckOf, verdict and hazard; only an item key of this project.
            JSONObject rc = Reports.recheck(JiraClient.capture("A-01-0101", "Kitchen", "Joint still open", 0.3, 0.6), "HL", "HL-57", "not_fixed", true);
            run++; check("HL-57".equals(rc.getString("recheckOf")) && "not_fixed".equals(rc.getString("verdict")) && rc.getBoolean("hazard")
                    && "A-01-0101".equals(rc.getString("unitId")) && "Kitchen".equals(rc.getString("room")) && rc.getDouble("pointX") == 0.3 && !rc.has("trade"), "re-check payload fields");
            JSONObject ok = Reports.recheck(JiraClient.capture("A-01-0101", "Kitchen", "Dry and sealed", 0.3, 0.6), "HL", "HL-57", "still_fixed", false);
            run++; check("still_fixed".equals(ok.getString("verdict")) && !ok.getBoolean("hazard"), "still fixed payload");
            boolean allRefused = true;
            for (String[] bad : new String[][]{{"XY-5", "not_fixed"}, {"HL-0", "not_fixed"}, {"HL-5\" OR", "not_fixed"}, {null, "not_fixed"}, {"HL-5", "done"}, {"HL-5", null}, {"HLX-5", "not_fixed"}}) {
                try { Reports.recheck(new JSONObject(), "HL", bad[0], bad[1], false); allRefused = false; } catch (IllegalArgumentException e) { }
            }
            run++; check(allRefused, "re-check refused for another project's key, a bad key or no verdict");
            run++; check("Sent. HL-57 will be re-checked.".equals(MainActivity.recheckSentTitle("HL-57")), "re-check sent words");

            // Point and speak: made-up hands, 5 frames a second.
            List<Point.Sample> steady = new ArrayList<>();
            for (int k = 0; k < 10; k++) {
                boolean still = k >= 2 && k <= 6;
                float x = still ? 0.5f + (k % 2) * 0.01f : 0.1f + k * 0.08f;
                steady.add(new Point.Sample(k * 200L, hand(x, 0.5f, x, 0.55f), k == 4 ? 50 : 10 + k));
            }
            int[] w = Point.steadyWindow(steady);
            run++; check(w != null && w[0] == 2 && w[1] == 6, "steady fingertip for 0.8 s is a point");
            Point.Choice pc = Point.choose(steady);
            run++; check(pc.found && pc.index == 4 && Math.abs(pc.px - 0.5) < 1e-6 && Math.abs(pc.py - 0.45) < 1e-6, "sharpest frame of the point, pin one segment past the tip");
            List<Point.Sample> moving = new ArrayList<>();
            for (int k = 0; k < 9; k++) moving.add(new Point.Sample(k * 200L, hand(0.1f + k * 0.05f, 0.5f, 0.1f + k * 0.05f, 0.55f), k == 4 ? 99 : k == 8 ? 200 : 1));
            Point.Choice m = Point.choose(moving);
            run++; check(Point.steadyWindow(moving) == null && !m.found && m.px < 0 && m.index == 4, "no point: the sharpest middle frame, no pin");
            List<Point.Sample> brief = new ArrayList<>();
            for (int k = 0; k < 6; k++) brief.add(new Point.Sample(k * 200L, k == 2 || k == 3 ? hand(0.5f, 0.5f, 0.5f, 0.55f) : hand(0.1f * k, 0.9f, 0.1f * k, 0.95f), 1));
            run++; check(Point.steadyWindow(brief) == null, "a 0.2 s pause is not a point");
            List<Point.Sample> gap = new ArrayList<>();
            for (int k = 0; k < 6; k++) gap.add(new Point.Sample(k * 200L, k == 2 ? null : hand(0.5f, 0.5f, 0.5f, 0.55f), 1));
            int[] g = Point.steadyWindow(gap);
            run++; check(g != null && g[0] == 3 && g[1] == 5, "a frame with no hand breaks the point");
            List<Point.Sample> two = new ArrayList<>();
            for (int k = 0; k < 12; k++) two.add(new Point.Sample(k * 200L, k < 3 ? hand(0.2f, 0.2f, 0.2f, 0.25f) : hand(0.7f, 0.7f, 0.7f, 0.75f), 1));
            int[] t2 = Point.steadyWindow(two);
            run++; check(t2 != null && t2[0] == 3 && t2[1] == 11, "the longest point wins");
            List<Point.Sample> covered = new ArrayList<>();
            for (int k = 0; k < 4; k++) {
                float[] h = hand(0.5f, 0.5f, 0.5f, 0.55f);
                if (k == 1) { h[2 * 4] = 0.5f; h[2 * 4 + 1] = 0.45f; } // the thumb tip over the spot
                covered.add(new Point.Sample(k * 200L, h, k == 1 ? 90 : k == 2 ? 60 : 5));
            }
            run++; check(Point.choose(covered).index == 2, "a frame where the hand covers the spot is passed over");
            double[] edge = Point.pin(hand(0.02f, 0.5f, 0.06f, 0.5f));
            run++; check(edge[0] == 0 && Math.abs(edge[1] - 0.5) < 1e-6, "the pin stays inside the frame");
            int[] flat = new int[100], checker = new int[100];
            for (int k = 0; k < 100; k++) { flat[k] = 128; checker[k] = ((k / 10 + k % 10) % 2) * 255; }
            run++; check(Point.sharpness(flat, 10, 10) == 0 && Point.sharpness(checker, 10, 10) > 1000, "sharpness: flat is 0, a checker is high");
            run++; check(Point.choose(new ArrayList<>()) == null, "no frames: nothing chosen");
            android.util.Size clip = MainActivity.pickClip(new android.util.Size[]{new android.util.Size(1920, 1080), new android.util.Size(1280, 720), new android.util.Size(960, 720), new android.util.Size(640, 480)});
            run++; check(clip.getWidth() == 1280 && clip.getHeight() == 720, "the clip is 720p at most");
            run++; check(pc.found && !m.found, "pointFound is set from the choice");

            // The sampled frame is drawn through the preview's matrix, as the screen shows it.
            android.graphics.Bitmap raw = android.graphics.Bitmap.createBitmap(50, 100, android.graphics.Bitmap.Config.ARGB_8888);
            raw.eraseColor(0xFF0000FF);
            new android.graphics.Canvas(raw).drawRect(0, 0, 10, 100, paint(0xFFFF0000));
            android.graphics.Bitmap same = MainActivity.asSeen(raw.copy(raw.getConfig(), true), new android.graphics.Matrix(), 0.5f);
            android.graphics.Matrix zoom = new android.graphics.Matrix();
            zoom.setScale(2, 1, 50, 100);
            android.graphics.Bitmap zoomed = MainActivity.asSeen(raw, zoom, 0.5f);
            run++; check(same.getPixel(5, 50) == 0xFFFF0000 && zoomed.getPixel(5, 50) == 0xFF0000FF && zoomed.getPixel(40, 50) == 0xFF0000FF, "the frame follows the preview's matrix");

            // MediaPipe runs on this phone (its model loads from the APK) and finds no hand in a blank frame.
            boolean ran;
            try (com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker h = com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker.createFromOptions(c,
                    com.google.mediapipe.tasks.vision.handlandmarker.HandLandmarker.HandLandmarkerOptions.builder()
                            .setBaseOptions(com.google.mediapipe.tasks.core.BaseOptions.builder().setModelAssetPath("hand_landmarker.task").build())
                            .setRunningMode(com.google.mediapipe.tasks.vision.core.RunningMode.IMAGE).setNumHands(1).build())) {
                android.graphics.Bitmap blank = android.graphics.Bitmap.createBitmap(360, 800, android.graphics.Bitmap.Config.ARGB_8888);
                blank.eraseColor(0xFFB8B2A6);
                ran = h.detect(new com.google.mediapipe.framework.image.BitmapImageBuilder(blank).build()).landmarks().isEmpty();
            } catch (Throwable t) { ran = false; failed.add("MediaPipe: " + t); }
            run++; check(ran, "MediaPipe hand landmarker runs and sees no hand in a blank frame");
            // Its usage logger has no backend to send to (the manifest removes it).
            android.content.pm.ServiceInfo si = pm.getServiceInfo(new android.content.ComponentName(c, "com.google.android.datatransport.runtime.backends.TransportBackendDiscovery"), android.content.pm.PackageManager.GET_META_DATA);
            boolean backend = false;
            if (si.metaData != null) for (String k : si.metaData.keySet()) backend |= k.startsWith("backend:");
            run++; check(!backend, "no usage-logging backend is registered");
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
                    set(a, "sentPlace", "Unit 0101, Kitchen");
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

    private static android.graphics.Paint paint(int color) {
        android.graphics.Paint p = new android.graphics.Paint();
        p.setColor(color);
        return p;
    }

    /** A made-up hand: the fingertip and the joint below it where given, every other landmark well below them. */
    private static float[] hand(float tipX, float tipY, float dipX, float dipY) {
        float[] h = new float[42];
        for (int k = 0; k < 21; k++) { h[2 * k] = tipX; h[2 * k + 1] = Math.min(1f, tipY + 0.15f + k * 0.005f); }
        h[2 * Point.TIP] = tipX; h[2 * Point.TIP + 1] = tipY;
        h[2 * Point.DIP] = dipX; h[2 * Point.DIP + 1] = dipY;
        return h;
    }

    private static boolean reportsRefused(String key, Units.Catalog cat) {
        try { Reports.jql(key, cat); return false; } catch (IllegalArgumentException e) { }
        try { Reports.fallbackJql(key, cat); return false; } catch (IllegalArgumentException e) { return true; }
    }

    /**
     * Shows My reports and the re-check screens with sample rows (no network, nothing sent):
     * -e screen reports | reports-offline | recheck-camera | recheck-pin | recheck-words | recheck-sent.
     */
    private void showReports(String which) {
        Bundle out = new Bundle();
        try {
            android.content.Intent i = new android.content.Intent(getTargetContext(), MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity a = (MainActivity) startActivitySync(i);
            long now = System.currentTimeMillis(), day = 86400_000L;
            List<Reports.Row> rows = new ArrayList<>();
            rows.add(new Reports.Row("HL-64", "Open", "Unit 0101, Kitchen", "A-01-0101", "Kitchen", now - 2 * 3600_000L, now - 2 * 3600_000L, "s1", "s1"));
            rows.add(new Reports.Row("HL-61", "Being fixed", "Unit 0101, Bath", "A-01-0101", "Bath", now - 2 * 3600_000L - 60_000L, now - 3 * 3600_000L, "s2", "s2"));
            rows.add(new Reports.Row("HL-29", "Ready to sign", "Unit 1204, Master bath", "A-12-1204", "Master bath", now - 6 * day, now - day, "s3", "s1"));
            rows.add(new Reports.Row("HL-14", "Proven", "Unit 1204, Kitchen", "A-12-1204", "Kitchen", now - 6 * day, now - 6 * day, "s2", "s3"));
            rows.add(new Reports.Row("HL-10", "Came back", "Unit 1401, Hall bath", "A-14-1401", "Hall bath", now - 9 * day, now - 2 * day, null, null));
            List<Waiting.Row> waiting = new ArrayList<>();
            waiting.add(new Waiting.Row("HL-61", "Check", "Unit 0101, Bath", now - 3600_000L, "s2"));
            java.util.Map<String, android.graphics.Bitmap> tiles = new java.util.HashMap<>();
            int[] tones = {0xFFB4B4B4, 0xFF7D7D7D, 0xFFCCCCCC};
            for (int k = 0; k < 3; k++) {
                android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(64, 64, android.graphics.Bitmap.Config.ARGB_8888);
                b.eraseColor(tones[k]);
                tiles.put("s" + (k + 1), b);
            }
            android.graphics.Bitmap photo = android.graphics.Bitmap.createBitmap(600, 800, android.graphics.Bitmap.Config.ARGB_8888);
            photo.eraseColor(0xFFB8B2A6);
            runOnMainSync(() -> {
                try {
                    set(a, "sample", true);
                    set(a, "reportRows", rows);
                    set(a, "waitingRows", waiting);
                    set(a, "reportsError", which.equals("reports-offline") ? "Not updated: no connection." : null);
                    java.lang.reflect.Field f = MainActivity.class.getDeclaredField("thumbs");
                    f.setAccessible(true);
                    ((java.util.Map<String, android.graphics.Bitmap>) f.get(a)).putAll(tiles);
                    String screen = "REPORTS";
                    if (which.startsWith("recheck")) {
                        set(a, "recheck", rows.get(3));
                        set(a, "bmp", photo);
                        set(a, "px", which.equals("recheck-camera") ? -1.0 : 0.55);
                        set(a, "py", which.equals("recheck-camera") ? -1.0 : 0.45);
                        set(a, "verdict", "not_fixed");
                        set(a, "noteText", which.equals("recheck-pin") ? "" : "Half the joint by the sink is still open");
                        set(a, "hazard", which.equals("recheck-words") ? Boolean.FALSE : null);
                        set(a, "status", which.equals("recheck-camera") ? "Frame the same spot as the small photo." : "");
                        screen = which.equals("recheck-camera") ? "CAMERA" : which.equals("recheck-pin") ? "PIN" : which.equals("recheck-words") ? "RECHECK" : "SENT";
                        if (which.equals("recheck-sent")) {
                            set(a, "recheck", null);
                            set(a, "sentKey", args.getString("key")); // none: no key is shown
                            set(a, "sentUrl", "about:blank");
                            set(a, "sentPlace", "Unit 1204, Kitchen");
                            set(a, "sentRecheckOf", "HL-14");
                            set(a, "sentHazard", args.getString("hazard") != null);
                        }
                    }
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), screen));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(20000);
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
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
                rows.add(new Waiting.Row("HL-61", "Triage", "Unit 0101, Kitchen", now - 2 * 3600_000L, "s1"));
                rows.add(new Waiting.Row("HL-29", "Witness", "Unit 1204, Bath", now - 86400_000L, "s2"));
                rows.add(new Waiting.Row("HL-10", "Check", "Unit 1401, Hall bath", now - 10 * 86400_000L, "s3"));
                rows.add(new Waiting.Row("HL-3", "Sign", "Unit 0302, Master bath", now - 3 * 86400_000L, null));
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
                    set(a, "waitingError", which.equals("waiting-offline") ? "No signal, so try again." : null);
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
