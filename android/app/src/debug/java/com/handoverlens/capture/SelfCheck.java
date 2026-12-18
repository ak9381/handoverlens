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

    /** How long a shown screen stays up: 20 s, or -e hold <ms> to walk on from it by hand (the process ends after). */
    private long hold() { return Long.parseLong(args.getString("hold", "20000")); }

    @Override
    public void onStart() {
        if ("sent".equals(args.getString("screen"))) { showSent(); return; }
        String screen = args.getString("screen");
        if (screen != null && screen.startsWith("waiting")) { showWaiting(screen); return; }
        if (screen != null && (screen.startsWith("reports") || screen.startsWith("recheck"))) { showReports(screen); return; }
        if (screen != null && screen.startsWith("public")) { showPublic(screen); return; }
        if (screen != null && screen.startsWith("look")) { showLook(screen); return; }
        if (screen != null && screen.startsWith("walk")) { showWalk(screen); return; }
        if (screen != null && (screen.startsWith("crew") || screen.startsWith("resident"))) { showPortal(screen.replaceFirst("^resident", "home")); return; }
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
            Ui.load(c);
            for (int col : Ui.palette()) white |= col == 0xFFFFFFFF;
            run++; check(!white, "palette has no pure white");
            boolean blue = false;
            for (int col : Ui.palette()) { int r = (col >> 16) & 0xFF, g = (col >> 8) & 0xFF, bl = col & 0xFF; blue |= bl > r + 40 && bl > g + 20; }
            run++; check(!blue, "palette has no blue field");
            android.content.res.Configuration day = new android.content.res.Configuration(c.getResources().getConfiguration()), night = new android.content.res.Configuration(day);
            day.uiMode = (day.uiMode & ~android.content.res.Configuration.UI_MODE_NIGHT_MASK) | android.content.res.Configuration.UI_MODE_NIGHT_NO;
            night.uiMode = (night.uiMode & ~android.content.res.Configuration.UI_MODE_NIGHT_MASK) | android.content.res.Configuration.UI_MODE_NIGHT_YES;
            Context lc = c.createConfigurationContext(day), dc = c.createConfigurationContext(night);
            run++; check(lc.getColor(R.color.ink) == 0xFF13171A && lc.getColor(R.color.bg) == 0xFFE9EDEF && lc.getColor(R.color.open) == 0xFFB3261E && lc.getColor(R.color.verified) == 0xFF2F6B45, "light palette is the drawing sheet's tokens");
            run++; check(dc.getColor(R.color.ink) == 0xFFDDE2E5 && dc.getColor(R.color.bg) == 0xFF111416, "dark palette is the sheet's negative");
            run++; check(Ui.HEAVY != android.graphics.Typeface.DEFAULT_BOLD && Ui.MONO != android.graphics.Typeface.MONOSPACE, "Atkinson Hyperlegible Next and Mono load");
            run++; check(MainActivity.sentTitle("HL-61").equals("HL-61 is sent."), "sent title shows the server's key");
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
            run++; check(Waiting.word("triage").equals("Triage") && Waiting.word("witness").equals("Video check") && Waiting.word("sign").equals("Sign")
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
            run++; check("Your re-check is sent. HL-57 will be checked again.".equals(MainActivity.recheckSentTitle("HL-57")), "re-check sent words");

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

            // Public mode: the ZIP check, the look payload, the safety rules, and no ranking words anywhere.
            for (String z : new String[]{"78701", " 10001 "}) { run++; check(Public.validZip(z), "valid ZIP " + z); }
            for (String z : new String[]{null, "", "7870", "787011", "7870a", "78 01"}) { run++; check(!Public.validZip(z), "bad ZIP " + z); }
            android.graphics.Bitmap big = android.graphics.Bitmap.createBitmap(1280, 720, android.graphics.Bitmap.Config.ARGB_8888);
            big.eraseColor(0xFFB8B2A6);
            byte[] small = Public.forLook(big, 0.5, 0.5);
            android.graphics.BitmapFactory.Options bo = new android.graphics.BitmapFactory.Options();
            bo.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeByteArray(small, 0, small.length, bo);
            run++; check(bo.outWidth == 768 && bo.outHeight == 432 && small.length < 150_000 && (small[0] & 0xFF) == 0xFF && (small[1] & 0xFF) == 0xD8, "the look photo is a JPEG of 768 px at most, under 150 KB");
            JSONObject l1 = Public.lookPayload(small, 0.5, 0.25, null, " Stain on the ceiling ", "78701", 1, new ArrayList<>());
            run++; check(l1.getString("image").startsWith("data:image/jpeg;base64,") && "Stain on the ceiling".equals(l1.getString("words")) && "78701".equals(l1.getString("zip"))
                    && l1.getInt("round") == 1 && !l1.has("answers") && l1.getJSONObject("pin").getDouble("x") == 0.5 && l1.length() == 5, "round 1 payload: photo, where the finger pointed, words, ZIP, round, nothing else");
            run++; check(!Public.lookPayload(small, -1, -1, null, "x", "78701", 1, new ArrayList<>()).has("pin"), "no pin when the person did not point");
            List<String[]> qa = new ArrayList<>();
            qa.add(new String[]{"Is it still dripping?", "Yes"});
            JSONObject l2 = Public.lookPayload(null, -1, -1, "A stain.", "Stain", "78701", 2, qa);
            run++; check(!l2.has("image") && !l2.has("pin") && "A stain.".equals(l2.getString("seen")) && l2.getJSONArray("answers").length() == 1 && "Yes".equals(l2.getJSONArray("answers").getJSONObject(0).getString("a")), "round 2 payload: text only, with the answer");
            boolean refusedPayload = true;
            for (Object[] bad : new Object[][]{{"7870", 1, 0}, {"78701", 4, 3}, {"78701", 2, 0}, {"78701", 0, 0}}) {
                List<String[]> sofar = new ArrayList<>();
                for (int k = 0; k < (int) bad[2]; k++) sofar.add(new String[]{"q", "a"});
                try { Public.lookPayload(small, -1, -1, "A stain.", "x", (String) bad[0], (int) bad[1], sofar); refusedPayload = false; } catch (IllegalArgumentException e) { }
            }
            try { Public.lookPayload(null, -1, -1, null, "x", "78701", 1, new ArrayList<>()); refusedPayload = false; } catch (IllegalArgumentException e) { }
            try { Public.lookPayload(null, -1, -1, null, "x", "78701", 2, qa); refusedPayload = false; } catch (IllegalArgumentException e) { }
            run++; check(refusedPayload, "bad ZIP, bad round, missing answers, no photo in round 1 or no first reading later are refused");
            run++; check(Public.safetyLine("electric").equals("Make it safe first. Switch off the breaker for that area and keep away from it.")
                    && Public.safetyLine("water").equals("Make it safe first. Turn off the water at the main valve.")
                    && Public.safetyLine("none").isEmpty() && Public.safetyLine(null).isEmpty() && Public.safetyLine("lava").isEmpty(), "safety lines from the table");
            for (String h : new String[]{"none", "fire", "gas", "electric", "water", "structure"}) {
                boolean says911 = Public.safetyLine(h).contains("911");
                run++; check(says911 == (h.equals("fire") || h.equals("gas")), "911 only for fire and gas: " + h);
            }
            JSONObject r1 = new JSONObject().put("round", 1).put("status", "ready").put("question", "Q?");
            run++; check(Look.stale(r1, 1) && !Look.stale(r1, 0) && !Look.stale(new JSONObject().put("round", 2).put("status", "pending"), 1), "after an answer, the answered round is stale and polling goes on");
            run++; check("A plumber job near 78701".equals(Public.subject("plumber", "78701")) && "An electrician job near 78701".equals(Public.subject("electrician", "78701"))
                    && "an HVAC".equals(Public.an("HVAC")) && "a roofer".equals(Public.an("roofer")), "a or an before the trade");
            // The mark on the look photo: about 1/14 of the width across, as the iPhone (radius width / 28).
            run++; check(Public.markRadius(768) == 768 / 28f, "mark ring radius matches the iPhone");
            Public.Read rd = new Public.Read("A stain.", "plumber", "plumber", "water", "", null);
            run++; check(rd.safety.equals(Public.safetyLine("water")), "the read shows the rule line, never the model's words");
            for (String line : Public.allWords()) { run++; check(!Public.ranks(line) && !line.contains("\u00b7") && !line.contains("\u2014") && !line.contains("\u2013"), "no ranking words or banned marks: " + line); }
            run++; check(Public.ranks("The best plumber") && Public.ranks("Recommended") && Public.ranks("top rated fixers") && !Public.ranks("Stop the leak"), "the ranking check catches ranking words");
            Public.Fixer fictional = new Public.Fixer("Leakwise Plumbing", "plumber", 3.2, "SAMPLE-PLU-0301", "TX", null, "512-555-0110", null, null, true);
            Public.Fixer joined = new Public.Fixer("Austin Pipe Co", "plumber", -1, "M-1", "TX", null, null, "a@b.example", "2026-12", false);
            run++; check("plumber, 3.2 miles".equals(fictional.line("plumber")) && "Fictional, for the demo.".equals(fictional.sinceLine())
                    && "plumber".equals(joined.line("plumber")) && "On SmartSnagFix since Dec 2026".equals(joined.sinceLine()), "fixer row lines");
            String body = Public.mailBody("Leakwise Plumbing", "Stain on the ceiling", rd, qa, "78701");
            run++; check(body.contains("What we see (a suggestion): A stain.") && body.contains("Is it still dripping? Yes") && body.contains("78701") && !Public.ranks(body), "the email carries the read, labelled a suggestion");
            run++; check("tel:5125550110".equals(String.valueOf(Public.dial("512-555-0110").getData())) && android.content.Intent.ACTION_DIAL.equals(Public.dial("1").getAction()), "Call opens the dialer, never calls by itself");
            android.content.Intent noPhoto = Public.mail("a@b.example", "s", "b", null);
            run++; check(android.content.Intent.ACTION_SENDTO.equals(noPhoto.getAction()) && !noPhoto.hasExtra(android.content.Intent.EXTRA_STREAM), "Email without the photo carries no photo");
            android.content.Intent withPhoto = Public.mail("a@b.example", "s", "b", PhotoProvider.uri());
            android.content.Intent inner = withPhoto.getParcelableExtra(android.content.Intent.EXTRA_INTENT);
            run++; check(inner != null && PhotoProvider.uri().equals(inner.getParcelableExtra(android.content.Intent.EXTRA_STREAM)), "Email with the photo attaches it");
            Public.Fixers parsed = Public.fixersOf(new JSONObject("{\"fixers\":[{\"name\":\"A\",\"trades\":[\"plumber\"],\"miles\":2.5,\"licence\":\"L\",\"licenceState\":\"TX\",\"phone\":\"512-555-0110\",\"fictional\":true}],\"note\":\"n\",\"mapsUrl\":\"https://www.google.com/maps/search/?api=1&query=x\",\"tradeLabel\":\"plumber\"}"));
            run++; check(parsed.rows.size() == 1 && parsed.rows.get(0).miles == 2.5 && parsed.rows.get(0).email == null && parsed.rows.get(0).fictional && "plumber".equals(parsed.tradeLabel), "fixer list parses");
            Public.Read pr = Public.Read.of(new JSONObject("{\"seen\":\"S\",\"trade\":\"electrician\",\"tradeLabel\":\"electrician\",\"hazard\":\"fire\",\"safety\":\"ignored\",\"question\":\"Q?\",\"choices\":[\"Yes\",\"No\"]}"));
            run++; check(pr.safety.equals(Public.safetyLine("fire")) && pr.choices.size() == 2 && "Q?".equals(pr.question), "read parses; the safety line is the phone's own rule");
            run += crewAndHomeChecks(c);
            run += lookChecks();
            run += flowChecks(c);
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
            android.graphics.Bitmap b = sample("tile-crack");
            runOnMainSync(() -> {
                try {
                    set(a, "bmp", b);
                    set(a, "px", 0.5);
                    set(a, "py", 0.56);
                    set(a, "noteText", "Cracked tile by the sink");
                    set(a, "sentKey", args.getString("key", "HL-62")); // -e key none: the title reads "Sending"
                    set(a, "sentUrl", "about:blank");
                    set(a, "sentPlace", "Unit 0101, Kitchen");
                    set(a, "sentAt", java.time.Instant.now().toString());
                    set(a, "sample", true);
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), "SENT"));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(hold());
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    /** The camera bar's unit and room for a demo screen, in prefs of their own, so the phone's own pick stays. */
    private void samplePlace(MainActivity a, String unitLabel, String room) throws Exception {
        Units.Catalog cat = Units.demo();
        Place p = new Place(getTargetContext(), "place-sample");
        for (Units.Unit u : cat.units) if (u.label.equals(unitLabel)) p.set(u, room);
        set(a, "place", p);
        set(a, "catalog", cat);
    }

    /** Thumbs s1 to s6, so one item shows one photo on every demo screen: HL-62, HL-61, HL-29, HL-10, HL-3, HL-14. */
    private static final String[] SAMPLE_TILES = {"tile-crack", "ceiling-stain", "floor-tile", "bath-fan", "seep", "gas-stove"};

    /** My reports for every demo screen: one status, one date and one photo per key. */
    private static List<Reports.Row> sampleReports(long now) {
        long h = 3600_000L, day = 24 * h;
        List<Reports.Row> rows = new ArrayList<>();
        rows.add(new Reports.Row("HL-62", "Open", "Unit 0101, Kitchen", "A-01-0101", "Kitchen", now - 2 * h, now - 2 * h, "s1", "s1"));
        rows.add(new Reports.Row("HL-61", "Being fixed", "Unit 0101, Hall bath", "A-01-0101", "Hall bath", now - 5 * h, now - 3 * h, "s2", "s2"));
        rows.add(new Reports.Row("HL-29", "Ready to sign", "Unit 1204, Master bath", "A-12-1204", "Master bath", now - 6 * day, now - day, "s3", "s3"));
        rows.add(new Reports.Row("HL-14", "Proven", "Unit 1204, Kitchen", "A-12-1204", "Kitchen", now - 6 * day, now - 6 * day, "s6", "s6"));
        rows.add(new Reports.Row("HL-10", "Came back", "Unit 1401, Hall bath", "A-14-1401", "Hall bath", now - 9 * day, now - 2 * day, "s4", "s4"));
        return rows;
    }

    /** Waiting on me, timed from the same changes as My reports. */
    private static List<Waiting.Row> sampleWaiting(long now) {
        long h = 3600_000L, day = 24 * h;
        List<Waiting.Row> rows = new ArrayList<>();
        rows.add(new Waiting.Row("HL-61", "Triage", "Unit 0101, Hall bath", now - 3 * h, "s2"));
        rows.add(new Waiting.Row("HL-29", "Sign", "Unit 1204, Master bath", now - day, "s3"));
        rows.add(new Waiting.Row("HL-10", "Check", "Unit 1401, Hall bath", now - 2 * day, "s4"));
        rows.add(new Waiting.Row("HL-3", "Video check", "Unit 1204, Master bath", now - 3 * day, "s5"));
        return rows;
    }

    private static void set(Object o, String field, Object v) throws Exception {
        java.lang.reflect.Field f = MainActivity.class.getDeclaredField(field);
        f.setAccessible(true);
        f.set(o, v);
    }

    /**
     * An AI sample photo (made with Google Gemini, fictional) from the debug assets, samples/sample-<name>.jpg, with
     * "AI sample" written into the picture so it reads as a sample wherever it shows. Grey if the file is missing.
     */
    private android.graphics.Bitmap sample(String name) { return sample(name, false); }

    /** thumb: a larger label lower down, so it still shows in a small square crop. */
    private android.graphics.Bitmap sample(String name, boolean thumb) {
        android.graphics.Bitmap b = null;
        try (java.io.InputStream in = getTargetContext().getAssets().open("samples/sample-" + name + ".jpg")) {
            android.graphics.Bitmap d = android.graphics.BitmapFactory.decodeStream(in);
            // The bottom 8% holds the image maker's sparkle mark, so it is cut off.
            if (d != null) b = android.graphics.Bitmap.createBitmap(d, 0, 0, d.getWidth(), (int) (d.getHeight() * 0.92f)).copy(android.graphics.Bitmap.Config.ARGB_8888, true);
        } catch (Exception e) { }
        if (b == null) {
            b = android.graphics.Bitmap.createBitmap(600, 800, android.graphics.Bitmap.Config.ARGB_8888);
            b.eraseColor(0xFFB8B2A6);
            return b;
        }
        android.graphics.Paint t = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        t.setColor(0xFFFFFFFF);
        t.setTextSize(b.getWidth() / (thumb ? 7f : 28f));
        t.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        // Caption size in the top right corner, clear of the stamp on the lower edge; thumbs keep it large to survive the crop.
        float w = t.measureText("AI sample"), h = t.getTextSize() * 1.5f, x = thumb ? (b.getWidth() - w) / 2 : b.getWidth() - w - 24, y = thumb ? b.getHeight() * 0.6f : 12;
        android.graphics.Canvas cv = new android.graphics.Canvas(b);
        cv.drawRect(x - 12, y, x + w + 12, y + h, paint(0xA8000000));
        cv.drawText("AI sample", x, y + h * 0.72f, t);
        return b;
    }

    /** Thumbs s1, s2, ... from the named samples. */
    private java.util.Map<String, android.graphics.Bitmap> sampleTiles(String... names) {
        java.util.Map<String, android.graphics.Bitmap> tiles = new java.util.HashMap<>();
        for (int k = 0; k < names.length; k++) tiles.put("s" + (k + 1), sample(names[k], true));
        return tiles;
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
            List<Reports.Row> rows = sampleReports(now);
            List<Waiting.Row> waiting = sampleWaiting(now);
            java.util.Map<String, android.graphics.Bitmap> tiles = sampleTiles(SAMPLE_TILES);
            android.graphics.Bitmap photo = sample("gas-stove");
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
                        set(a, "px", which.equals("recheck-camera") ? -1.0 : 0.22);
                        set(a, "py", which.equals("recheck-camera") ? -1.0 : 0.56);
                        set(a, "verdict", "not_fixed");
                        set(a, "noteText", which.equals("recheck-pin") ? "" : "The front left burner still will not light");
                        set(a, "hazard", which.equals("recheck-danger") ? Boolean.FALSE : null);
                        set(a, "askDanger", which.equals("recheck-danger"));
                        set(a, "status", which.equals("recheck-camera") ? "Frame the same spot as the small photo." : "");
                        screen = which.equals("recheck-camera") ? "CAMERA" : which.equals("recheck-pin") ? "PIN" : which.equals("recheck-words") || which.equals("recheck-danger") ? "RECHECK" : "SENT";
                        if (which.equals("recheck-sent")) {
                            set(a, "recheck", null);
                            set(a, "sentKey", args.getString("key", "HL-63")); // -e key none: no key is shown
                            set(a, "sentUrl", "about:blank");
                            set(a, "sentPlace", "Unit 1204, Kitchen");
                            set(a, "sentAt", java.time.Instant.now().toString());
                            set(a, "sentRecheckOf", "HL-14");
                            set(a, "sentHazard", args.getString("hazard") != null);
                            if ("fire".equals(args.getString("hazard"))) set(a, "noteText", "Sparks and a burning smell at the outlet by the sink");
                        }
                    }
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), screen));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(hold());
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    /**
     * Shows public mode's screens with sample data (no network, nothing sent, the saved site untouched):
     * -e screen public-start | public-zip | public-words | public-read | public-read-fire | public-read-last |
     * public-warranty | public-builder | public-fixers | public-none. The fixers are the fictional DemoDev ones.
     */
    private void showPublic(String which) {
        Bundle out = new Bundle();
        try {
            android.content.Intent i = new android.content.Intent(getTargetContext(), MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity a = (MainActivity) startActivitySync(i);
            boolean fire = which.equals("public-read-fire");
            android.graphics.Bitmap photo = sample(fire ? "outlet-scorched" : "ceiling-stain");
            Public.Read read = fire
                    ? new Public.Read("Black scorch marks around a wall outlet, and the cover plate is melted at one corner.", "electrician", "electrician", "fire", "", null)
                    : new Public.Read("A brown water stain on the ceiling, about a foot across, near the light fixture.", "plumber", "plumber", "water",
                    which.equals("public-read-last") ? "" : "Is it still dripping, or is it dry to the touch?", java.util.Arrays.asList("Still dripping", "Dry", "Not sure"));
            List<String[]> answers = new ArrayList<>();
            if (which.equals("public-read-last")) { answers.add(new String[]{"Is it still dripping, or is it dry to the touch?", "Still dripping"}); answers.add(new String[]{"Is there a bathroom above it?", "Yes"}); }
            Public.Fixers list = new Public.Fixers();
            list.note = which.equals("public-none") ? Public.NOTE : "Results come from fixers who joined SmartSnagFix. We have not checked them. DemoDev fixers are fictional, for the demo.";
            list.tradeLabel = "plumber";
            list.mapsUrl = "https://www.google.com/maps/search/?api=1&query=plumber+near+78701";
            list.licenceUrl = "https://tsbpe.texas.gov/find-a-licenseregistration/";
            if (!which.equals("public-none")) {
                list.rows.add(new Public.Fixer("Leakwise Plumbing", "plumber", 2.6, "SAMPLE-PLU-0301", "TX", list.licenceUrl, "512-555-0110", "demo-fixer-1@example.com", null, true));
                list.rows.add(new Public.Fixer("Pipewren Plumbing", "plumber", 5.9, "SAMPLE-PLU-0302", "TX", list.licenceUrl, "512-555-0111", "demo-fixer-2@example.com", null, true));
            }
            String screen = which.equals("public-start") ? "START" : which.equals("public-zip") ? "P_ZIP" : which.equals("public-words") ? "P_WORDS"
                    : which.startsWith("public-read") ? "P_READ" : which.equals("public-warranty") ? "P_WARRANTY" : which.equals("public-builder") ? "P_BUILDER" : "P_FIXERS";
            runOnMainSync(() -> {
                try {
                    set(a, "sample", true);
                    set(a, "publicMode", !screen.equals("START"));
                    set(a, "zip", which.equals("public-zip") ? "" : "78701");
                    set(a, "bmp", photo);
                    set(a, "px", fire ? 0.48 : 0.53);
                    set(a, "py", fire ? 0.41 : 0.44);
                    set(a, "noteText", "Water stain on the ceiling under the bathroom");
                    set(a, "status", "");
                    set(a, "read", which.equals("public-words") ? null : read);
                    java.lang.reflect.Field af = MainActivity.class.getDeclaredField("answers");
                    af.setAccessible(true);
                    ((List<String[]>) af.get(a)).clear();
                    ((List<String[]>) af.get(a)).addAll(answers);
                    set(a, "fixerList", list);
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), screen));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(hold());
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
     * The rows are fictional DemoDev items; the thumbs are AI sample photos.
     */
    private void showWaiting(String which) {
        Bundle out = new Bundle();
        try {
            android.content.Intent i = new android.content.Intent(getTargetContext(), MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity a = (MainActivity) startActivitySync(i);
            long now = System.currentTimeMillis();
            List<Waiting.Row> rows = which.equals("waiting") ? sampleWaiting(now) : new ArrayList<>();
            java.util.Map<String, android.graphics.Bitmap> tiles = sampleTiles(SAMPLE_TILES);
            runOnMainSync(() -> {
                try {
                    set(a, "sample", true);
                    set(a, "waitingRows", rows);
                    set(a, "myName", "Dana Ortiz");
                    set(a, "waitingError", which.equals("waiting-offline") ? "No signal, so try again." : null);
                    java.lang.reflect.Field f = MainActivity.class.getDeclaredField("thumbs");
                    f.setAccessible(true);
                    ((java.util.Map<String, android.graphics.Bitmap>) f.get(a)).putAll(tiles);
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), "WAITING"));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(hold());
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    private void check(boolean ok, String what) { if (!ok) failed.add(what); }

    private static String asset(Context c, String name) throws Exception {
        try (java.io.InputStream in = c.getAssets().open(name)) {
            java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
            return b.toString("UTF-8");
        }
    }

    private static boolean same(Double a, Object want) {
        if (want == null || want == JSONObject.NULL) return a == null;
        return a != null && Math.abs(a - ((Number) want).doubleValue()) < 1e-9;
    }

    /** Crews and residents: the spoken parser on the server's own cases, the SSF1 lines, the job card, the photo. */
    private int crewAndHomeChecks(Context c) throws Exception {
        int run = 0;
        org.json.JSONArray cases = new org.json.JSONArray(asset(c, "spoken-cases.json"));
        run++; check(cases.length() >= 40, "at least 40 spoken cases");
        for (int i = 0; i < cases.length(); i++) {
            JSONObject k = cases.getJSONObject(i), st = k.getJSONObject("step"), want = k.getJSONObject("expect");
            JSONObject mat = st.optJSONObject("material"), q = st.optJSONObject("quantity");
            Spoken.Step step = new Spoken.Step(st.has("crewMax") ? st.getInt("crewMax") : null, mat == null ? null : mat.getString("name"), mat == null ? null : mat.getDouble("max"),
                    mat == null ? null : mat.getString("unit"), q == null ? null : q.getString("name"), q == null ? null : q.getString("unit"));
            Spoken.Result r = Spoken.parse(k.getString("said"), step);
            boolean ok = same(r.crew == null ? null : (double) r.crew, want.opt("crew")) && same(r.hours, want.opt("hours")) && same(r.materialQty, want.opt("materialQty")) && same(r.qty, want.opt("qty"));
            run++; check(ok, "spoken \"" + k.getString("said") + "\" gave crew " + r.crew + " hours " + r.hours + " material " + r.materialQty + " qty " + r.qty);
        }
        Spoken.Result conv = Spoken.parse("two liters and three rolls", new Spoken.Step(null, "Membrane", 1.5, "gal", null, null));
        run++; check("2 l".equals(conv.materialFrom) && conv.others.size() == 1 && "roll".equals(conv.others.get(0)[1]), "a converted amount says where it came from; another unit is kept apart");

        // The SSF1 lines, exactly as the server reads them (tests/phone.test.ts round-trips the same shape).
        String step = PhoneBlock.step("abc12345", 6, true, "2026-12-15T10:00:00Z", 3, 2.5, 1.75, "gal", 40.0, null, "4821", "three guys");
        run++; check(step.equals("Step 6 sent from the SmartSnagFix phone app.\nSSF1 step; id abc12345; step 6; photo ssf-abc12345.jpg; taken 2026-12-15T10:00:00Z; crew 3; hours 2.5; material 1.75 gal; qty 40; door 4821\nSaid: three guys"), "step block: " + step);
        run++; check(PhoneBlock.step("abc12345", 2, false, null, null, null, null, null, null, 0.5, null, " ").equals("Step 2 sent from the SmartSnagFix phone app.\nSSF1 step; id abc12345; step 2; reading 0.5"), "step block without a photo or words");
        run++; check(PhoneBlock.answer("abc12345", false, true, "still drips").equals("The owner says it is not fixed.\nSSF1 answer; id abc12345; fixed no; photo ssf-abc12345.jpg\nSaid: still drips"), "answer block");
        run++; check(PhoneBlock.photo("abc12345", null).equals("Photo from the SmartSnagFix phone app.\nSSF1 photo; id abc12345; photo ssf-abc12345.jpg"), "photo block");
        run++; check(PhoneBlock.newId().matches("[a-z0-9]{16}") && !PhoneBlock.newId().equals(PhoneBlock.newId()), "ids are 16 letters and digits, new each time");
        run++; check(PhoneBlock.step("abc12345", 1, false, null, null, null, null, null, null, null, "12;34\n", null).contains("; door 12,34"), "a value never breaks the line");

        // The job card the server writes (the golden file tests/phone.test.ts checks on the server).
        PhoneBlock.Card card = PhoneBlock.readCard(asset(c, "job-card-sample.txt"));
        run++; check(card != null && "HL-3".equals(card.item()) && "Unit 1204, Master bath".equals(card.place()) && card.next() == 0 && card.total() == 8 && card.door() && card.open() && card.steps.size() == 8, "job card head");
        java.util.Map<String, String> six = card == null ? null : card.step(6);
        String[] m = six == null ? null : PhoneBlock.material(six.get("material"));
        run++; check(m != null && "Membrane".equals(m[0]) && "1.5".equals(m[1]) && "gal".equals(m[2]) && "work".equals(six.get("kind")) && "locked".equals(six.get("state")), "step 6 material from the card, locked while step 5 waits");
        Spoken.Step s6 = six == null ? null : PhoneBlock.spokenStep(six);
        run++; check(s6 != null && s6.crewMax == 2 && "Membrane area".equals(s6.qtyName) && "sq ft".equals(s6.qtyUnit), "step 6 allowances for the parser");
        String[] rd = card == null ? null : PhoneBlock.reading(card.step(5).get("reading"));
        run++; check(rd != null && "psi drop".equals(rd[0]) && "max".equals(rd[1]) && "1.5".equals(rd[2]) && "yes".equals(card.step(5).get("witness")), "step 5 reading limit");
        run++; check(PhoneBlock.readCard("SSF1 job\\; item HL-3; next 2; total 2\nSSF1 card; step 2; state next") != null && PhoneBlock.readCard("no card here") == null, "a card is read with escapes; no card is no job");
        run++; check("both coats with the upturn visible".equals(PortalActivity.mustShow("Photo of both coats with the upturn visible")) && "Tester display photo".equals(PortalActivity.mustShow("Tester display photo")), "what the photo must show, without saying photo twice");
        run++; check(PortalActivity.nextAfter(card, 6) == 7 && PortalActivity.nextAfter(card, 8) == 0, "next step after a send");
        run++; check("Record the video of step 5.".equals(PhoneBlock.nextWords(card)), "next step words: the critical step's video first");
        // A critical step's video check (server: src/core/inspection.ts and the SSF1 video line).
        run++; check(PhoneBlock.videoAsk(card) == 5 && PhoneBlock.videoSent(card) == 0, "the card asks for step 5's video");
        long[] ft = PhoneBlock.frameTimesMs(12_000, PhoneBlock.FRAMES);
        run++; check(ft.length == 6 && ft[0] == 1000 && ft[5] == 11_000 && PhoneBlock.frameTimesMs(90_000, 6)[5] == 27_500, "six frames from the middle of six parts, 30 s at most");
        run++; check("ssf-abc12345-f3.jpg".equals(PhoneBlock.frameName("abc12345", 3)) && PhoneBlock.video("abc12345", 5, 6, "held at 100 psi").equals("Video of step 5 sent from the SmartSnagFix phone app.\nSSF1 video; id abc12345; step 5; frames 6\nSaid: held at 100 psi"), "the video line the server reads");
        run++; check("Record the video first.".equals(Flow.videoGate(0, "did it")) && "Say or type what you did.".equals(Flow.videoGate(6, " ")) && Flow.videoGate(6, "did it") == null, "video gate: frames and his words");
        java.time.LocalDate d = java.time.LocalDate.of(2026, 12, 15);
        run++; check("Due in 3 days".equals(PhoneBlock.dueWords("2026-12-18", d)) && "Due today".equals(PhoneBlock.dueWords("2026-12-15", d)) && "1 day overdue".equals(PhoneBlock.dueWords("2026-12-14", d)) && "".equals(PhoneBlock.dueWords("soon", d)), "due words");
        run++; check("Membrane: 2 gal, over the allowance of 1.5 gal, so an engineer checks it.".equals(PhoneBlock.lineWords("Membrane", 2, "gal", 1.5))
                && "Crew: 2, within the allowance of 2.".equals(PhoneBlock.lineWords("Crew", 2, "", 2.0)), "a line against its allowance, in words");
        run++; check("Step 5 sent. Now record its video.".equals(PhoneBlock.sentWords(5, card.step(5), false)) && "Step 6 sent. The site team will check it.".equals(PhoneBlock.sentWords(6, six, false))
                && PhoneBlock.sentWords(6, six, true).startsWith("Step 6 is kept on this phone"), "sent words");

        // Mode: a request with a card makes a crew; otherwise a resident.
        java.util.List<PortalClient.Req> mine = new ArrayList<>();
        mine.add(new PortalClient.Req("DCP-20", "14", "321", "Kitchen: drips", "It drips", "new", null, 0, 0));
        run++; check("home".equals(MainActivity.modeOf(mine)), "no card: a resident");
        mine.add(new PortalClient.Req("DCP-1", "14", "320", "HL-3 repair steps", asset(c, "job-card-sample.txt"), "indeterminate", null, 0, 0));
        run++; check("crew".equals(MainActivity.modeOf(mine)), "a card: a crew");
        JSONObject api = new JSONObject("{\"issueKey\":\"DCP-7\",\"serviceDeskId\":\"14\",\"requestTypeId\":\"321\",\"requestFieldValues\":[{\"fieldId\":\"summary\",\"value\":\"Bath: fan noisy\"},{\"fieldId\":\"description\",\"value\":\"loud\"}],\"currentStatus\":{\"statusCategory\":\"NEW\",\"statusDate\":{\"epochMillis\":5}},\"createdDate\":{\"epochMillis\":3},\"_links\":{\"web\":\"https://x.atlassian.net/servicedesk/customer/portal/14/DCP-7\"}}");
        PortalClient.Req pr = PortalClient.req(api);
        run++; check(pr != null && "Bath: fan noisy".equals(pr.summary) && pr.changed == 5 && "Bath".equals(PortalActivity.roomOf(pr)) && PortalClient.req(new JSONObject("{\"issueKey\":\"../x\"}")) == null, "a request from the customer API; only request keys");
        java.util.List<String[]> cs = new ArrayList<>();
        cs.add(new String[]{"Reported. The site team will inspect it.", "false"});
        cs.add(new String[]{"Proven. Repaired, and signed off. Is it fixed? Open this request to say yes or no.", "false"});
        run++; check(PhoneBlock.readyForOwner(cs) && "Proven".equals(PhoneBlock.statusOf(cs.get(1)[0])), "Proven and unanswered: ask Is it fixed?");
        cs.add(new String[]{PhoneBlock.answer("abc12345", true, false, null), "true"});
        run++; check(!PhoneBlock.readyForOwner(cs), "answered: not asked again");
        String[] rt = PortalActivity.reportText("Kitchen", "water under the sink", true);
        run++; check("Kitchen: water under the sink".equals(rt[0]) && rt[1].contains("Room: Kitchen.") && rt[1].contains("Dangerous right now: yes"), "report text names the room first");

        // The photo: at most 160 KB, upright, a fresh JPEG with no EXIF (no time or place leaves the phone in it).
        android.graphics.Bitmap noisy = android.graphics.Bitmap.createBitmap(1500, 2000, android.graphics.Bitmap.Config.ARGB_8888);
        java.util.Random rnd = new java.util.Random(7);
        int[] px = new int[1500];
        for (int y = 0; y < 2000; y++) { for (int x = 0; x < 1500; x++) px[x] = 0xFF000000 | rnd.nextInt(0xFFFFFF); noisy.setPixels(px, 0, 1500, 0, y, 1500, 1); }
        byte[] fit = Shot.fit(noisy, 90);
        run++; check(fit != null && fit.length <= Shot.MAX_BYTES, "a big noisy photo fits in 160 KB (" + (fit == null ? 0 : fit.length) + ")");
        android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        if (fit != null) android.graphics.BitmapFactory.decodeByteArray(fit, 0, fit.length, o);
        run++; check(o.outWidth > o.outHeight && Math.max(o.outWidth, o.outHeight) <= Shot.MAX_SIDE, "turned on its side and at most 1600 px");
        android.media.ExifInterface ex = fit == null ? null : new android.media.ExifInterface(new java.io.ByteArrayInputStream(fit));
        run++; check(ex != null && ex.getAttribute(android.media.ExifInterface.TAG_DATETIME) == null && !ex.getLatLong(new float[2]), "no EXIF time or place in the sent photo");
        // A photo picked from the gallery: its own EXIF time read on the phone, ready at the size the upload takes.
        java.io.File g = new java.io.File(c.getCacheDir(), "selfcheck-picked.jpg");
        try (java.io.FileOutputStream fo = new java.io.FileOutputStream(g)) { noisy.compress(android.graphics.Bitmap.CompressFormat.JPEG, 95, fo); }
        android.media.ExifInterface w = new android.media.ExifInterface(g.getPath());
        w.setAttribute(android.media.ExifInterface.TAG_DATETIME_ORIGINAL, "2026:12:14 09:30:00");
        w.setAttribute("OffsetTimeOriginal", "-06:00");
        w.saveAttributes();
        Object[] pk = Shot.picked(c.getContentResolver(), android.net.Uri.fromFile(g));
        run++; check(pk != null && "2026-12-14T15:30:00Z".equals(pk[1]), "a picked photo keeps its EXIF time: " + (pk == null ? null : pk[1]));
        run++; check(pk != null && ((byte[]) pk[0]).length <= Shot.MAX_BYTES && Shot.MAX_BYTES <= 172_000, "a picked photo is sent under PHONE_MAX_PHOTO_BYTES");
        run++; check(pk != null && Shot.exifAt((byte[]) pk[0]) == null, "the sent copy of a picked photo has no EXIF");
        run++; check(fit != null && Shot.exifAt(fit) == null, "no EXIF time: none is made up");
        g.delete();
        long opened = java.time.Instant.parse("2026-12-15T08:00:00Z").toEpochMilli();
        run++; check(!Picked.marked("2026-12-15T09:00:00Z", opened) && Picked.marked("2026-12-14T15:30:00Z", opened) && Picked.marked(null, opened) && !Picked.marked("2026-12-15T07:55:00Z", opened), "picked step photo marked when older than the step or with no time");
        String pw = PhoneBlock.picked(step, Picked.words("2026-12-14T15:30:00Z", java.time.ZoneId.of("America/Chicago")), true);
        run++; check(pw.startsWith("Step 6 sent from the SmartSnagFix phone app. Photo picked from the gallery, taken Dec 14, 2026, 9:30 AM.\nSSF1 step; id abc12345;") && pw.contains("; door 4821; picked gallery\nSaid: three guys"), "picked step block: " + pw);
        run++; check(PhoneBlock.picked(step, null, true).equals(step), "a camera photo's block is unchanged");
        String pa = PhoneBlock.picked(PhoneBlock.answer("abc12345", false, true, null), Picked.words(null, java.time.ZoneOffset.UTC), false);
        run++; check(pa.equals("The owner says it is not fixed. Photo picked from the gallery. It has no capture time.\nSSF1 answer; id abc12345; fixed no; photo ssf-abc12345.jpg"), "picked answer block: " + pa);
        android.content.Intent pi = Shot.pickIntent();
        run++; check(("android.provider.action.PICK_IMAGES".equals(pi.getAction()) || android.content.Intent.ACTION_OPEN_DOCUMENT.equals(pi.getAction())) && "image/*".equals(pi.getType())
                && pi.resolveActivity(c.getPackageManager()) != null, "the system photo picker opens: " + pi.getAction());
        // The outbox keeps an item and its photo until it is sent.
        Outbox box = new Outbox(new java.io.File(c.getCacheDir(), "selfcheck-" + System.nanoTime()));
        box.add(Outbox.item("abcd1234ef", "step", "DCP-1", "14", step, "Step 6"), new byte[]{1, 2, 3});
        run++; check(box.size() == 1 && box.photo("abcd1234ef").length == 3 && "DCP-1".equals(box.list().get(0).getString("requestKey")), "outbox keeps the step and its photo");
        box.remove("abcd1234ef");
        run++; check(box.size() == 0 && box.photo("abcd1234ef") == null, "sent: gone from the outbox");
        boolean badId;
        try { box.add(Outbox.item("../x", "step", "DCP-1", "14", step, "x"), null); badId = false; } catch (IllegalArgumentException e) { badId = true; }
        run++; check(badId, "an id that is not letters and digits is refused");

        // Crew evidence (section 11): the labor line on the card, the crew comment byte for byte, the words, the mark.
        PhoneBlock.Card lc = PhoneBlock.readCard(asset(c, "labor-card-sample.txt"));
        java.util.Map<String, String> lab = lc == null || lc.labor.size() != 1 ? null : lc.labor.get(0);
        run++; check(lab != null && "2026-11-25".equals(lab.get("day")) && "2".equals(lab.get("notseen")) && "rejected".equals(lab.get("state")) && "Blurry".equals(lab.get("reason")), "one labor line, rejected, with the reason");
        String crewBody = PhoneBlock.crew("c0ffee12ab", "2026-11-25", new String[]{"2026-11-25T16:00:00Z", null}, true, "2026-11-25T12:30:00Z", PhoneBlock.names("Ana Ruiz, Ben Cole, Joe Kim"), "Ben and Joe came at 11; after the gate count");
        run++; check((crewBody + "\n").equals(asset(c, "crew-comment-sample.txt")), "crew comment byte for byte: " + crewBody);
        run++; check("2 workers not seen on site on Nov 25.".equals(PhoneBlock.askText(2, "2026-11-25")) && "1 worker not seen on site on Nov 25.".equals(PhoneBlock.askText(1, "2026-11-25"))
                && "$640 is withheld.".equals(PhoneBlock.withheldText("640", "USD")), "ask and amount words");
        run++; check(PhoneBlock.markText("2026-11-25T16:00:00Z", "2026-11-25", java.time.ZoneOffset.UTC) == null && "Taken on another day, so it is marked.".equals(PhoneBlock.markText("2026-12-15T10:00:00Z", "2026-11-25", java.time.ZoneOffset.UTC))
                && "No capture date, so it is marked.".equals(PhoneBlock.markText(null, "2026-11-25", java.time.ZoneOffset.UTC)), "crew photo mark");
        java.util.Map<String, byte[]> files = new java.util.LinkedHashMap<>();
        files.put("ssf-c0ffee12ab.jpg", new byte[]{1});
        files.put("ssf-c0ffee12ab-2.jpg", new byte[]{2});
        files.put("ssf-c0ffee12ab-sheet.jpg", new byte[]{3});
        box.addFiles(Outbox.item("c0ffee12ab", "crew", "DCP-10", "14", crewBody, "Crew evidence"), files);
        run++; check(box.size() == 1 && box.list().get(0).getJSONArray("files").length() == 3 && box.file("ssf-c0ffee12ab-sheet.jpg")[0] == 3, "outbox keeps every crew photo");
        box.remove("c0ffee12ab");
        run++; check(box.size() == 0 && box.file("ssf-c0ffee12ab-2.jpg") == null, "sent: every crew photo gone from the outbox");
        return run;
    }

    /** The photo read: crop, metadata, polling, card words, the round limit (docs/photo-look-contract.md). */
    private int lookChecks() throws Exception {
        int run = 0;
        android.graphics.Bitmap frame = android.graphics.Bitmap.createBitmap(1080, 1920, android.graphics.Bitmap.Config.ARGB_8888);
        java.util.Random rnd = new java.util.Random(3);
        int[] row = new int[1080];
        for (int y = 0; y < 1920; y++) { for (int x = 0; x < 1080; x++) row[x] = 0xFF000000 | rnd.nextInt(0xFFFFFF); frame.setPixels(row, 0, 1080, 0, y, 1080, 1); }
        byte[] crop = Look.crop(frame, 0.95, 0.05);
        android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        if (crop != null) android.graphics.BitmapFactory.decodeByteArray(crop, 0, crop.length, o);
        run++; check(crop != null && crop.length <= Look.CROP_MAX_BYTES && o.outWidth == o.outHeight && o.outWidth <= Look.CROP_MAX_SIDE && o.outWidth > 0, "crop.jpg is square, at most 768 px and 170 KB (" + (crop == null ? 0 : crop.length) + " bytes, " + o.outWidth + " px)");
        run++; check(crop != null && crop[0] == (byte) 0xFF && crop[1] == (byte) 0xD8, "crop.jpg is a JPEG");
        android.media.ExifInterface ex = crop == null ? null : new android.media.ExifInterface(new java.io.ByteArrayInputStream(crop));
        run++; check(ex != null && ex.getAttribute(android.media.ExifInterface.TAG_DATETIME) == null && !ex.getLatLong(new float[2]) && ex.getAttribute(android.media.ExifInterface.TAG_MAKE) == null, "crop.jpg carries no EXIF time, place or camera");
        run++; check(Look.crop(frame, -1, -1) == null && Look.crop(null, 0.5, 0.5) == null, "no point, no crop (the server cuts its own)");
        run++; check(Look.nextDelay(0) == 1500 && Look.nextDelay(19_999) == 1500 && Look.nextDelay(20_000) == 5000 && Look.nextDelay(119_999) == 5000 && Look.nextDelay(120_000) == -1, "polls every 1.5 s for 20 s, then 5 s to 2 minutes, then stops");
        long now = java.time.Instant.parse("2026-12-15T10:02:00Z").toEpochMilli();
        JSONObject ready = new JSONObject().put("round", 1).put("seen", "A brown stain on the ceiling where it meets the wall, with paint lifting.").put("trade", "mold-water").put("hazard", false)
                .put("question", "Is it wet to the touch now?").put("answers", new org.json.JSONArray()).put("status", "ready").put("at", "2026-12-15T10:00:04.120Z");
        run++; check("HL-61: A brown stain on the ceiling where it meets the wall, with paint lifting. Trade: mold and water damage. Is it wet to the touch now?".equals(Look.card("HL-61", ready, now)), "ready card: " + Look.card("HL-61", ready, now));
        JSONObject hazard = new JSONObject(ready.toString()).put("hazard", true).put("trade", "electrician").put("seen", "Bare wires hang from an open box").put("question", JSONObject.NULL);
        run++; check("Make it safe first.\nHL-61: Bare wires hang from an open box. Trade: electrician.".equals(Look.card("HL-61", hazard, now)), "hazard card: " + Look.card("HL-61", hazard, now));
        run++; check("HL-61: Reading the photo.".equals(Look.card("HL-61", null, now)) && "HL-61: Reading the photo.".equals(Look.card("HL-61", new JSONObject().put("status", "pending").put("seen", "").put("at", "2026-12-15T10:01:50Z"), now)), "no property or pending: Reading the photo");
        run++; check("HL-61: The photo could not be read. It is saved, and QA will check it.".equals(Look.card("HL-61", new JSONObject().put("status", "error").put("seen", ""), now)), "error before any reading");
        JSONObject r2 = new JSONObject(ready.toString()).put("round", 2).put("status", "pending").put("at", "2026-12-15T10:01:50Z");
        boolean reading = Look.card("HL-61", r2, now).endsWith("\nReading your answer.");
        boolean failed2 = Look.card("HL-61", new JSONObject(r2.toString()).put("status", "error"), now).endsWith("\nYour answer could not be read just now.");
        run++; check(reading && failed2, "a later round keeps the last reading and says its state");
        run++; check("pending".equals(Look.status(new JSONObject().put("status", "thinking").put("at", "2026-12-15T10:01:50Z"), now)) && "error".equals(Look.status(new JSONObject().put("status", "pending").put("at", "2026-12-15T10:00:00Z"), now)), "unknown status is pending; pending over 90 s old is an error");
        run++; check(Look.canAnswer(ready, now, 0) && !Look.canAnswer(ready, now, 1) && !Look.canAnswer(new JSONObject(ready.toString()).put("round", 3), now, 0)
                && !Look.canAnswer(hazard, now, 0) && !Look.canAnswer(r2, now, 0), "answer only a ready question, once, below round 3");
        String text = Look.answerBody("  yes,   it is damp ").getJSONObject("body").getJSONArray("content").getJSONObject(0).getJSONArray("content").getJSONObject(0).getString("text");
        run++; check("SmartSnagFix answer: yes, it is damp".equals(text) && "doc".equals(Look.answerBody("x").getJSONObject("body").getString("type")), "answer comment is ADF with the exact prefix");
        StringBuilder longer = new StringBuilder();
        for (int i = 0; i < 70; i++) longer.append("wet again ");
        String cut = Look.answerBody(longer.toString()).getJSONObject("body").getJSONArray("content").getJSONObject(0).getJSONArray("content").getJSONObject(0).getString("text");
        run++; check(cut.length() == Look.PREFIX.length() + 1 + Look.ANSWER_MAX, "the answer is cut at 600 characters");
        run++; check("Drywall and painting".equals(Look.tradeWords("drywall-painter")) && "HVAC".equals(Look.tradeWords("hvac")) && "".equals(Look.tradeWords("wizard")), "trades in words");
        return run;
    }

    /** The camera with a photo read card, and My reports with its line (sample reads, nothing sent): -e screen look-ready | look-hazard | look-reading | look-error | look-answer | look-reports. */
    private void showLook(String which) {
        Bundle out = new Bundle();
        try {
            android.content.Intent i = new android.content.Intent(getTargetContext(), MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity a = (MainActivity) startActivitySync(i);
            String now = java.time.Instant.now().toString();
            JSONObject ready = new JSONObject().put("round", 1).put("seen", "A brown stain on the ceiling where it meets the wall, with paint lifting.").put("trade", "mold-water").put("hazard", false)
                    .put("question", "Is it wet to the touch now?").put("status", "ready").put("at", now);
            JSONObject look = which.equals("look-hazard") ? new JSONObject(ready.toString()).put("hazard", true).put("trade", "electrician").put("seen", "Water drips from the stain onto the light fixture below it.").put("question", "Is the power to this room off?")
                    : which.equals("look-reading") ? new JSONObject().put("status", "pending").put("seen", "").put("at", now)
                    : which.equals("look-error") ? new JSONObject().put("status", "error").put("seen", "").put("at", now).put("error", "The photo could not be read just now.")
                    : which.equals("look-answer") ? new JSONObject(ready.toString()).put("round", 2).put("status", "pending")
                    : ready;
            long t = System.currentTimeMillis(), day = 86400_000L;
            List<Reports.Row> rows = sampleReports(t);
            java.util.Map<String, android.graphics.Bitmap> tiles = sampleTiles(SAMPLE_TILES);
            runOnMainSync(() -> {
                try {
                    set(a, "sample", true);
                    if (!which.equals("look-reports")) samplePlace(a, "Unit 0101", "Hall bath");
                    a.looks.put("HL-61", look);
                    a.lookKey = "HL-61";
                    set(a, "reportRows", rows);
                    set(a, "waitingRows", sampleWaiting(t));
                    java.lang.reflect.Field f = MainActivity.class.getDeclaredField("thumbs");
                    f.setAccessible(true);
                    ((java.util.Map<String, android.graphics.Bitmap>) f.get(a)).putAll(tiles);
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), which.equals("look-reports") ? "REPORTS" : "CAMERA"));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(hold());
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    /**
     * Walk mode with sample rows (AI sample photos, a fake Jira in memory, a walk folder of its own in the cache, so the
     * phone's own walk and site are left alone, nothing sent): -e screen walk-review | walk-camera.
     */
    private void showWalk(String which) {
        Bundle out = new Bundle();
        try {
            Context c = getTargetContext();
            java.io.File dir = new java.io.File(c.getCacheDir(), "walk-sample");
            deleteAll(dir);
            Walk w = new Walk(dir, Walk.account("sample.atlassian.net", "qa@example.com"));
            w.start("HL", "A-12-1204", "Unit 1204");
            String[][] rows = {
                    {"tile-crack", "Kitchen", "Cracked tile by the sink", "0.46", "0.52"},
                    {"ceiling-stain", "Master bath", "Stain on the ceiling by the vent", "0.55", "0.35"},
                    {"outlet-scorched", "Kitchen", "Outlet by the stove is burnt", "0.5", "0.45"},
                    {"scuff", "Master bedroom", "", "0.5", "0.5"},
                    {"floor-tile", "Living", "Floor tile sounds hollow by the door", "0.4", "0.6"}};
            for (String[] r : rows) {
                android.graphics.Bitmap b = sample(r[0]);
                java.io.ByteArrayOutputStream jb = new java.io.ByteArrayOutputStream();
                b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, jb);
                double x = Double.parseDouble(r[3]), y = Double.parseDouble(r[4]);
                w.add(r[1], r[2], x, y, !r[2].isEmpty(), r[2].isEmpty(), null, "f", jb.toByteArray(), Look.crop(b, x, y));
            }
            String now = java.time.Instant.now().toString();
            java.util.Map<String, JSONObject> looks = new java.util.HashMap<>();
            looks.put("HL-71", new JSONObject().put("round", 1).put("status", "ready").put("seen", "A wall tile by the sink is cracked from corner to corner.").put("trade", "general-contractor").put("hazard", false).put("question", JSONObject.NULL).put("at", now));
            looks.put("HL-72", new JSONObject().put("round", 1).put("status", "pending").put("seen", "").put("at", now));
            looks.put("HL-73", new JSONObject().put("round", 1).put("status", "ready").put("seen", "The outlet cover is scorched and melted at one socket.").put("trade", "electrician").put("hazard", true).put("question", "Is the power to this outlet off?").put("at", now));
            final int[] made = {70};
            Walk.Jira fake = new Walk.Jira() {
                @Override public String raise(String project, String where, JSONObject capture, String text, String footer) throws Exception {
                    if (made[0] >= 73) throw new java.net.SocketTimeoutException("no signal"); // the last row waits for signal
                    return "HL-" + (++made[0]);
                }
                @Override public void attach(String key, byte[] data, String name, String mime) { }
                @Override public void putCapture(String key, JSONObject capture) { }
                @Override public void editWords(String key, String where, String text, String footer) { }
                @Override public void withdraw(String key, JSONObject capture) { }
                @Override public void markSent(String key) { }
                @Override public JSONObject look(String key) { return looks.get(key); }
            };
            w.work(fake);
            w.pollLooks(fake, System.currentTimeMillis());
            w.severity(w.rows().get(1).getString("id"), Walk.COSMETIC);
            android.content.Intent i = new android.content.Intent(c, MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            MainActivity a = (MainActivity) startActivitySync(i);
            runOnMainSync(() -> {
                try {
                    set(a, "sample", true);
                    set(a, "walk", w);
                    set(a, "walkOffline", true);
                    samplePlace(a, "Unit 1204", "Living");
                    set(a, "waitingRows", new ArrayList<Waiting.Row>());
                    if (which.equals("walk-camera")) set(a, "status", "Added item 5 in Living.");
                    java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
                    show.setAccessible(true);
                    show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), which.equals("walk-camera") ? "CAMERA" : "WALK"));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            Thread.sleep(hold());
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    private static void deleteAll(java.io.File f) {
        java.io.File[] in = f.listFiles();
        if (in != null) for (java.io.File x : in) deleteAll(x);
        f.delete();
    }

    /** The one-question screens on the phone: each Next holds until its part is answered, then moves on; Back steps back. */
    private int flowChecks(Context c) throws Exception {
        int run = 0;
        run++; check(Public.emergency("fire") && Public.emergency("gas") && !Public.emergency("water") && !Public.emergency(null), "Call 911 shows for fire and gas only");
        android.content.Intent dial = Public.dial("911");
        run++; check(android.content.Intent.ACTION_DIAL.equals(dial.getAction()) && "tel:911".equals(String.valueOf(dial.getData())), "Call 911 opens the dialer, it never calls by itself");

        // Crew claim: photo, then numbers (lines until Change the numbers), then the door code with Record.
        android.content.Intent ci = new android.content.Intent(c, PortalActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(PortalActivity.EXTRA_MODE, "crew").putExtra(PortalActivity.EXTRA_SAMPLE, true);
        PortalActivity crew = (PortalActivity) startActivitySync(ci);
        long now = System.currentTimeMillis();
        PortalClient.Req job = new PortalClient.Req("DCP-1", "14", "320", "HL-3 repair steps", asset(c, "job-card-sample.txt"), "indeterminate", null, now, now);
        PhoneBlock.Card card = PhoneBlock.readCard(job.description);
        runOnMainSync(() -> { try {
            ((java.util.Map<String, PhoneBlock.Card>) field(crew, "cards")).put(job.key, card);
            setOn(crew, "job", job);
            setOn(crew, "seq", 6);
            setOn(crew, "bmp", android.graphics.Bitmap.createBitmap(40, 30, android.graphics.Bitmap.Config.ARGB_8888));
            setOn(crew, "jpeg", new byte[]{1});
            setOn(crew, "takenAt", java.time.Instant.now().toString());
            setOn(crew, "heard", "two guys three hours one and a half gallons forty square feet");
            setOn(crew, "crew", 2); setOn(crew, "hours", 3.0); setOn(crew, "material", 1.5); setOn(crew, "qty", 40.0);
            setOn(crew, "editNumbers", false); setOn(crew, "claimPart", 0);
            showPortalScreen(crew, "CLAIM");
        } catch (Exception e) { throw new RuntimeException(e); } });
        run++; check(on(crew, "Retake photo") && on(crew, "Next") && !on(crew, "Say materials and labor"), "claim part 1 is the photo alone");
        tap(crew, "Next");
        run++; check(on(crew, "What went into step 6?") && on(crew, "Change the numbers") && !on(crew, "Less") && !on(crew, "Retake photo"), "claim part 2 reads the numbers as lines");
        tap(crew, "Change the numbers");
        run++; check(on(crew, "Less") && on(crew, "More") && !on(crew, "Change the numbers"), "Change the numbers opens Less and More");
        boolean door = card.door();
        if (door) {
            tap(crew, "Next");
            run++; check(on(crew, "Enter the code on this unit's door") && on(crew, "Record step 6") && !on(crew, "Less"), "claim part 3 is the door code with Record");
            runOnMainSync(() -> { try { java.lang.reflect.Method back = PortalActivity.class.getDeclaredMethod("goBack"); back.setAccessible(true); back.invoke(crew); } catch (Exception e) { throw new RuntimeException(e); } });
            run++; check(on(crew, "What went into step 6?"), "Back steps from the door code to the numbers");
        }
        runOnMainSync(() -> { try { setOn(crew, "crew", null); setOn(crew, "editNumbers", false); setOn(crew, "claimPart", 1); showPortalScreen(crew, "CLAIM"); } catch (Exception e) { throw new RuntimeException(e); } });
        tap(crew, door ? "Next" : "Record step 6");
        run++; check(on(crew, "Say or set the crew on this step.") && on(crew, "What went into step 6?"), "the numbers part holds until the crew is set");

        // Show who worked: crew photos, names, sheet, note and Send.
        PhoneBlock.Card lc = PhoneBlock.readCard(asset(c, "labor-card-sample.txt"));
        runOnMainSync(() -> { try {
            ((java.util.Map<String, PhoneBlock.Card>) field(crew, "cards")).put(job.key, lc);
            java.lang.reflect.Method start = PortalActivity.class.getDeclaredMethod("startEvidence", java.util.Map.class);
            start.setAccessible(true);
            start.invoke(crew, lc.labor.get(0));
        } catch (Exception e) { throw new RuntimeException(e); } });
        run++; check(on(crew, "Show who worked") && on(crew, "Take a crew photo") && !on(crew, "Send the crew evidence"), "evidence part 1 is the crew photos");
        tap(crew, "Next");
        run++; check(on(crew, "Add at least one photo of the crew at work that day."), "evidence holds without a crew photo");
        runOnMainSync(() -> { try { ((List<Object[]>) field(crew, "crewShots")).add(new Object[]{new byte[]{1}, android.graphics.Bitmap.createBitmap(40, 30, android.graphics.Bitmap.Config.ARGB_8888), "2026-11-25T15:00:00Z"}); showPortalScreen(crew, "EVIDENCE"); } catch (Exception e) { throw new RuntimeException(e); } });
        tap(crew, "Next");
        run++; check(on(crew, "Who worked that day?"), "evidence part 2 asks the names");
        tap(crew, "Next");
        run++; check(on(crew, "Name the workers who were on site that day."), "evidence holds without names");
        runOnMainSync(() -> { try { setOn(crew, "workerNames", "Ana Ruiz, Ben Cole"); showPortalScreen(crew, "EVIDENCE"); } catch (Exception e) { throw new RuntimeException(e); } });
        tap(crew, "Next");
        run++; check(on(crew, "Next, without a sheet") && on(crew, "Take a photo of the sheet"), "evidence part 3 is the optional sheet");
        tap(crew, "Next, without a sheet");
        run++; check(on(crew, "Anything to add for the site team?") && on(crew, "Send the crew evidence"), "evidence part 4 is the note with Send");
        runOnMainSync(crew::finish);

        // Resident report: room, then words, then danger.
        android.content.Intent hi = new android.content.Intent(c, PortalActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                .putExtra(PortalActivity.EXTRA_MODE, "home").putExtra(PortalActivity.EXTRA_SAMPLE, true);
        PortalActivity home = (PortalActivity) startActivitySync(hi);
        runOnMainSync(() -> { try {
            setOn(home, "bmp", android.graphics.Bitmap.createBitmap(40, 30, android.graphics.Bitmap.Config.ARGB_8888));
            setOn(home, "room", null); setOn(home, "said", ""); setOn(home, "danger", null); setOn(home, "part", 0);
            showPortalScreen(home, "WORDS");
        } catch (Exception e) { throw new RuntimeException(e); } });
        run++; check(on(home, "Which room is it in?") && on(home, "Hall bath") && !on(home, "Send the report"), "report part 1 is the room, from the unit list");
        tap(home, "Kitchen");
        run++; check(on(home, "What is wrong?") && on(home, "Next") && !on(home, "Which room is it in?"), "a room tap moves to the words");
        tap(home, "Next");
        run++; check(on(home, "Say or type what is wrong, in a few words."), "the words part holds until it has words");
        runOnMainSync(() -> { try { setOn(home, "said", "Water under the kitchen sink"); showPortalScreen(home, "WORDS"); } catch (Exception e) { throw new RuntimeException(e); } });
        tap(home, "Next");
        run++; check(on(home, "Is it dangerous right now?") && on(home, "Send the report"), "report part 3 is danger with Send");
        runOnMainSync(home::finish);

        // Re-check, Not fixed: the words, then danger with Send.
        MainActivity m = (MainActivity) startActivitySync(new android.content.Intent(c, MainActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
        runOnMainSync(() -> { try {
            set(m, "sample", true);
            set(m, "recheck", sampleReports(System.currentTimeMillis()).get(3));
            set(m, "bmp", android.graphics.Bitmap.createBitmap(40, 30, android.graphics.Bitmap.Config.ARGB_8888));
            set(m, "verdict", "not_fixed"); set(m, "askDanger", false); set(m, "noteText", ""); set(m, "hazard", null);
            showMain(m, "RECHECK");
        } catch (Exception e) { throw new RuntimeException(e); } });
        run++; check(on(m, "What is still wrong?") && on(m, "Next") && !on(m, "Send the re-check"), "re-check part 1 is the words");
        tap(m, "Next");
        run++; check(on(m, "Say or type what is still wrong, in a few words.") && on(m, "What is still wrong?"), "re-check words hold until said");
        runOnMainSync(() -> { try { ((android.widget.EditText) field(m, "note")).setText("The front left burner still will not light"); } catch (Exception e) { throw new RuntimeException(e); } }); // typed, as a person would
        tap(m, "Next");
        run++; check(on(m, "Is it dangerous right now?") && on(m, "Send the re-check"), "re-check part 2 is danger with Send");
        // The camera's hint stays away while a read card is up, even when it was the last status.
        runOnMainSync(() -> { try {
            set(m, "recheck", null);
            set(m, "status", MainActivity.IDLE);
            m.looks.put("HL-61", new JSONObject().put("round", 1).put("status", "ready").put("seen", "A brown stain on the ceiling.").put("trade", "mold-water").put("hazard", false).put("question", JSONObject.NULL).put("at", java.time.Instant.now().toString()));
            m.lookKey = "HL-61";
            showMain(m, "CAMERA");
        } catch (Exception e) { throw new RuntimeException(e); } });
        waitForIdleSync();
        run++; check(!on(m, MainActivity.IDLE), "the camera hint hides under a read card");
        runOnMainSync(() -> { try { m.lookKey = null; showMain(m, "CAMERA"); } catch (Exception e) { throw new RuntimeException(e); } });
        waitForIdleSync();
        run++; check(on(m, MainActivity.IDLE) || !((String) field(m, "catalogNote")).isEmpty(), "the camera hint shows with no read card");
        runOnMainSync(m::finish);
        return run;
    }

    private static void showPortalScreen(PortalActivity a, String screen) throws Exception {
        java.lang.reflect.Method show = PortalActivity.class.getDeclaredMethod("show", PortalActivity.Screen.class);
        show.setAccessible(true);
        show.invoke(a, PortalActivity.Screen.valueOf(screen));
    }

    private static void showMain(MainActivity a, String screen) throws Exception {
        java.lang.reflect.Method show = MainActivity.class.getDeclaredMethod("show", Class.forName("com.handoverlens.capture.MainActivity$Screen"));
        show.setAccessible(true);
        show.invoke(a, Enum.valueOf((Class) Class.forName("com.handoverlens.capture.MainActivity$Screen"), screen));
    }

    /** Whether a view with exactly this text is on screen now. */
    private boolean on(android.app.Activity a, String text) {
        boolean[] got = {false};
        runOnMainSync(() -> got[0] = withText(a.getWindow().getDecorView(), text) != null);
        return got[0];
    }

    private void tap(android.app.Activity a, String text) {
        runOnMainSync(() -> { android.view.View v = withText(a.getWindow().getDecorView(), text); if (v != null) v.performClick(); });
        waitForIdleSync();
    }

    private static android.view.View withText(android.view.View v, String text) {
        if (v.getVisibility() != android.view.View.VISIBLE) return null;
        if (v instanceof android.widget.TextView && text.equals(((android.widget.TextView) v).getText().toString())) return v;
        if (v instanceof android.view.ViewGroup) for (int i = 0; i < ((android.view.ViewGroup) v).getChildCount(); i++) {
            android.view.View f = withText(((android.view.ViewGroup) v).getChildAt(i), text);
            if (f != null) return f;
        }
        return null;
    }

    private static void setOn(Object o, String field, Object v) throws Exception {
        java.lang.reflect.Field f = o.getClass().getDeclaredField(field);
        f.setAccessible(true);
        f.set(o, v);
    }

    /**
     * Crew and resident screens with sample data (no network, nothing sent; Send is never pressed):
     * -e screen crew-jobs | crew-job | crew-step | crew-claim | crew-claim-over | crew-sent | crew-labor | crew-evidence | home | home-pin | home-words | home-ask | home-done.
     */
    private void showPortal(String which) {
        Bundle out = new Bundle();
        try {
            Context c = getTargetContext();
            boolean crew = which.startsWith("crew");
            android.content.Intent i = new android.content.Intent(c, PortalActivity.class).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                    .putExtra(PortalActivity.EXTRA_MODE, crew ? "crew" : "home").putExtra(PortalActivity.EXTRA_SAMPLE, true);
            PortalActivity a = (PortalActivity) startActivitySync(i);
            String cardText = asset(c, "job-card-sample.txt");
            long now = System.currentTimeMillis(), day = 86400_000L;
            List<PortalClient.Req> jobs = new ArrayList<>();
            jobs.add(new PortalClient.Req("DCP-1", "14", "320", "HL-3 repair steps", cardText, "indeterminate", null, now - 3 * day, now - day));
            String other = cardText.replace("item HL-3", "item HL-17").replace("unit Unit 1204", "unit Unit 0302").replace("room Master bath", "room Kitchen").replace("next 6", "next 2").replace("due 2026-12-18", "due " + java.time.LocalDate.now().minusDays(2));
            jobs.add(new PortalClient.Req("DCP-4", "14", "320", "HL-17 repair steps", other, "indeterminate", null, now - 5 * day, now - 2 * day));
            java.util.Map<String, PhoneBlock.Card> cards = new java.util.HashMap<>();
            for (PortalClient.Req r : jobs) cards.put(r.key, PhoneBlock.readCard(r.description));
            List<PortalClient.Req> reqs = new ArrayList<>();
            reqs.add(new PortalClient.Req("DCP-20", "14", "321", "Bath: paint scuffed by the door", "", "done", null, now - 9 * day, now - day));
            reqs.add(new PortalClient.Req("DCP-22", "14", "321", "Kitchen: water under the sink", "", "indeterminate", null, now - 2 * day, now - 3 * 3600_000L));
            android.graphics.Bitmap photo = sample(crew ? "membrane" : "under-sink");
            java.util.Map<String, android.graphics.Bitmap> tiles = new java.util.HashMap<>();
            String[] keys = {"DCP-1", "DCP-4", "DCP-20", "DCP-22"}, names = {"seep", "grout-fixed", "scuff", "under-sink"};
            for (int k = 0; k < keys.length; k++) tiles.put(keys[k], sample(names[k], true));
            runOnMainSync(() -> {
                try {
                    a.sampleThumbs.putAll(tiles);
                    setOn(a, "jobs", jobs);
                    ((java.util.Map<String, PhoneBlock.Card>) field(a, "cards")).putAll(cards);
                    setOn(a, "requests", reqs);
                    ((java.util.Map<String, String>) field(a, "words")).put("DCP-20", "Proven");
                    ((java.util.Map<String, String>) field(a, "words")).put("DCP-22", "Being fixed");
                    ((java.util.Set<String>) field(a, "ready")).add("DCP-20");
                    setOn(a, "job", jobs.get(0));
                    setOn(a, "seq", 6);
                    String screen = crew ? "JOBS" : "HOME";
                    switch (which) {
                        case "crew-job": screen = "JOB"; break;
                        case "crew-step": screen = "STEP"; break;
                        case "crew-claim": case "crew-claim-over": case "crew-claim-numbers": case "crew-claim-door":
                            screen = "CLAIM";
                            // the photo part, the numbers part (as heard, or over the allowance), the door code part
                            setOn(a, "claimPart", which.equals("crew-claim") ? 0 : which.equals("crew-claim-door") ? 2 : 1);
                            setOn(a, "bmp", photo);
                            setOn(a, "jpeg", new byte[]{1});
                            setOn(a, "takenAt", java.time.Instant.now().toString());
                            boolean over = which.equals("crew-claim-over");
                            setOn(a, "heard", over ? "three guys three hours two gallons forty square feet" : "two guys three hours one and a half gallons forty square feet");
                            setOn(a, "crew", over ? 3 : 2);
                            setOn(a, "hours", 3.0);
                            setOn(a, "material", over ? 2.0 : 1.5);
                            setOn(a, "qty", 40.0);
                            break;
                        case "crew-claim-picked": screen = "CLAIM"; setOn(a, "bmp", photo); setOn(a, "jpeg", new byte[]{1}); setOn(a, "fromGallery", true); setOn(a, "takenAt", "2026-12-01T16:05:00Z"); break;
                        case "crew-labor": case "crew-evidence": case "crew-evidence-names": case "crew-evidence-sheet": case "crew-evidence-note": {
                            PhoneBlock.Card lc = PhoneBlock.readCard(asset(c, "labor-card-sample.txt"));
                            ((java.util.Map<String, PhoneBlock.Card>) field(a, "cards")).put("DCP-1", lc);
                            if (which.equals("crew-labor")) { screen = "JOB"; break; }
                            screen = "EVIDENCE";
                            setOn(a, "labor", lc.labor.get(0));
                            java.io.ByteArrayOutputStream jb = new java.io.ByteArrayOutputStream();
                            photo.compress(android.graphics.Bitmap.CompressFormat.JPEG, 80, jb);
                            ((List<Object[]>) field(a, "crewShots")).add(new Object[]{jb.toByteArray(), photo, "2026-12-15T10:00:00Z"});
                            setOn(a, "workerNames", "Ana Ruiz, Ben Cole, Joe Kim");
                            setOn(a, "evidencePart", which.endsWith("names") ? 1 : which.endsWith("sheet") ? 2 : which.endsWith("note") ? 3 : 0);
                            break;
                        }
                        case "crew-sent": screen = "SENT"; setOn(a, "bmp", photo); setOn(a, "seq", 6); setOn(a, "takenAt", java.time.Instant.now().toString()); setOn(a, "sentText", PhoneBlock.sentWords(6, cards.get("DCP-1").step(6), false)); break;
                        case "home-pin": screen = "PIN"; setOn(a, "bmp", photo); setOn(a, "px", 0.47); setOn(a, "py", 0.64); break;
                        case "home-words": screen = "WORDS"; setOn(a, "bmp", photo); setOn(a, "room", "Kitchen"); setOn(a, "said", "Water under the kitchen sink, the cabinet floor is wet"); setOn(a, "danger", Boolean.FALSE); setOn(a, "part", 1); break;
                        case "home-room": screen = "WORDS"; setOn(a, "bmp", photo); setOn(a, "room", "Kitchen"); setOn(a, "part", 0); break;
                        case "home-danger": screen = "WORDS"; setOn(a, "bmp", photo); setOn(a, "room", "Kitchen"); setOn(a, "said", "Water under the kitchen sink, the cabinet floor is wet"); setOn(a, "danger", Boolean.FALSE); setOn(a, "part", 2); break;
                        case "home-ask": screen = "ASK"; setOn(a, "asking", reqs.get(0)); break;
                        case "home-done": screen = "DONE"; setOn(a, "bmp", photo); setOn(a, "takenAt", java.time.Instant.now().toString()); setOn(a, "px", 0.47); setOn(a, "py", 0.64); setOn(a, "doneText", "Your report is sent. The site team will look at it."); break;
                        default: break;
                    }
                    java.lang.reflect.Method show = PortalActivity.class.getDeclaredMethod("show", PortalActivity.Screen.class);
                    show.setAccessible(true);
                    show.invoke(a, PortalActivity.Screen.valueOf(screen));
                } catch (Exception e) { throw new RuntimeException(e); }
            });
            // The over-allowance claim is shown scrolled to its material line and Send.

            Thread.sleep(hold());
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "shown\n");
        } catch (Throwable t) {
            out.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "FAIL " + t + "\n");
        }
        finish(0, out);
    }

    private static Object field(Object o, String name) throws Exception {
        java.lang.reflect.Field f = o.getClass().getDeclaredField(name);
        f.setAccessible(true);
        return f.get(o);
    }
}
