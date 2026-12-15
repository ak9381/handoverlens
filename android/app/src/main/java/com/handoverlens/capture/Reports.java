package com.handoverlens.capture;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.json.JSONObject;

/**
 * "My reports": every item the signed-in person raised, newest change first, grouped by the day it was raised.
 * SmartSnagFix writes the indexed property handoverlens.status (word, raisedBy, unitId, room); until a site has it,
 * the phone reads its own captures (label and reporter) and takes the word from Jira's status category.
 */
final class Reports {
    static final String PROP = "handoverlens.status", CAPTURE = "handoverlens.capture";
    static final int MAX = 50;

    /** One row. word is the item's own status word; the screen puts "Waiting on you" over it when that applies. */
    static final class Row {
        final String key, word, place, unitId, room, thumbId, proofId;
        final long raised, changed;
        /** The capture's own words (for Call 911 on a fire or gas report); empty when the item was not raised on a phone. */
        String words = "";
        Row(String key, String word, String place, String unitId, String room, long raised, long changed, String thumbId, String proofId) {
            this.key = key; this.word = word; this.place = place; this.unitId = unitId; this.room = room;
            this.raised = raised; this.changed = changed; this.thumbId = thumbId; this.proofId = proofId;
        }
        /** Re-check only what someone claims is done, and only where the phone knows the unit and room to send. */
        boolean recheckable() { return ("Proven".equals(word) || "Ready to sign".equals(word)) && unitId != null && !unitId.isEmpty() && room != null && !room.isEmpty(); }
    }

    /** Every channel, once the server writes handoverlens.status (aliases from the manifest's hl-status-index). */
    static String jql(String projectKey, Units.Catalog loaded) {
        return "project = \"" + Waiting.loadedKey(projectKey, loaded) + "\" AND ssfRaisedBy = currentUser() ORDER BY updated DESC";
    }

    /** Before that: the person's own phone captures (Jira records them as reporter, since they use their own token). */
    static String fallbackJql(String projectKey, Units.Catalog loaded) {
        return "project = \"" + Waiting.loadedKey(projectKey, loaded) + "\" AND labels = handoverlens-capture AND reporter = currentUser() ORDER BY updated DESC";
    }

    /**
     * "Unit 0101, Kitchen": the unit's name from the loaded list when the stored id is in it; else the summary's place
     * (older captures wrote "A-01-0101 · Balcony", so the middle dot becomes a comma).
     */
    static String place(String unitId, String room, String summary, Units.Catalog loaded) {
        if (loaded != null && unitId != null && room != null && !room.isEmpty())
            for (Units.Unit u : loaded.units) if (u.id.equals(unitId)) return u.label + ", " + room;
        return Waiting.place(summary).replace(" · ", ", ");
    }

    /** The server's word. */
    static String word(String w) {
        switch (w == null ? "" : w) {
            case "open": return "Open";
            case "fixing": return "Being fixed";
            case "ready": return "Ready to sign";
            case "proven": return "Proven";
            case "came_back": return "Came back";
            case "no_defect": return "No defect";
            default: return null;
        }
    }

    /** Jira's status category, only while the property is missing: it cannot tell Ready to sign or Came back apart. */
    static String wordFromCategory(String categoryKey) {
        switch (categoryKey == null ? "" : categoryKey) {
            case "indeterminate": return "Being fixed";
            case "done": return "Proven";
            default: return "Open";
        }
    }

    /** The word on screen: Waiting on you wins when the item is also in Waiting on me. */
    static String shown(Row r, Set<String> waiting) { return waiting != null && waiting.contains(r.key) ? "Waiting on you" : r.word; }

    /** Rows by the local day they were raised, newest day first; rows keep their order inside a day. */
    static Map<LocalDate, List<Row>> byDay(List<Row> rows, ZoneId zone) {
        List<Row> sorted = new ArrayList<>(rows);
        sorted.sort((a, b) -> day(b, zone).compareTo(day(a, zone))); // stable, so the newest change stays first
        Map<LocalDate, List<Row>> out = new LinkedHashMap<>();
        for (Row r : sorted) out.computeIfAbsent(day(r, zone), d -> new ArrayList<>()).add(r);
        return out;
    }

    private static LocalDate day(Row r, ZoneId zone) { return Instant.ofEpochMilli(Math.max(0, r.raised)).atZone(zone).toLocalDate(); }

    /** "Tue Dec 8, 7 items". */
    static String dayTitle(LocalDate d, int n) {
        return d.format(DateTimeFormatter.ofPattern("EEE MMM d", Locale.US)) + ", " + n + (n == 1 ? " item" : " items");
    }

    /**
     * The re-check fields added to a capture's handoverlens.capture property. The key must be an item key of the
     * loaded project; the server checks the rest (same project, same unit and room, the sender's role).
     */
    static JSONObject recheck(JSONObject capture, String projectKey, String recheckOf, String verdict, boolean hazard) throws Exception {
        if (recheckOf == null || !Waiting.ISSUE.matcher(recheckOf).matches() || !recheckOf.startsWith(projectKey + "-")) throw new IllegalArgumentException("not an item of this project");
        if (!"not_fixed".equals(verdict) && !"still_fixed".equals(verdict)) throw new IllegalArgumentException("no verdict");
        return capture.put("recheckOf", recheckOf).put("verdict", verdict).put("hazard", hazard);
    }
}
