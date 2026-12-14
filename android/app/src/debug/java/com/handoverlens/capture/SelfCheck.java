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
            run++; check(MainActivity.INK == 0xFF1E1F21 && MainActivity.ACCENT == 0xFF1E4E8C && MainActivity.GROUND == 0xFFEFECE5 && MainActivity.RAISED == 0xFFFCFBF8, "palette is the web's tokens");
            run++; check(MainActivity.sentTitle("HL-61").equals("HL-61 sent"), "sent title shows the server's key");
            for (String k : new String[]{null, "", "HL-0", "HL-", "hl-3", "HL-03"})
                { run++; check(MainActivity.sentTitle(k).equals("Sending") && !(MainActivity.sentTitle(k) + " ").contains("-0 "), "sent title for " + k + " is Sending"); }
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

    private void check(boolean ok, String what) { if (!ok) failed.add(what); }
}
