package com.handoverlens.capture;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.regex.Pattern;

/**
 * "Waiting on me": the items whose next decision is the signed-in person's. SmartSnagFix writes the indexed issue
 * property handoverlens.waiting (account ids, the role word, an ISO time); the phone finds them with JQL as the
 * signed-in user, so Jira's own browse permission applies.
 */
final class Waiting {
    static final String PROP = "handoverlens.waiting";
    static final int MAX = 30;
    private static final Pattern PROJECT = Pattern.compile("[A-Z][A-Z0-9_]{0,9}");
    static final Pattern ISSUE = Pattern.compile("[A-Z][A-Z0-9_]{0,9}-[1-9][0-9]{0,8}");

    /** One row: key, the decision word, where, since when (millis, 0 if unknown) and the raise photo's attachment id. */
    static final class Row {
        final String key, word, place, thumbId;
        final long since;
        Row(String key, String word, String place, long since, String thumbId) { this.key = key; this.word = word; this.place = place; this.since = since; this.thumbId = thumbId; }
    }

    /**
     * The JQL, built only from a project key that came from the loaded project list and has a project key's shape,
     * so nothing else can reach the query. The search aliases are the jira:entityProperty module's (manifest).
     */
    static String jql(String projectKey, Units.Catalog loaded) {
        return "project = \"" + loadedKey(projectKey, loaded) + "\" AND ssfWaitingWho = currentUser() ORDER BY ssfWaitingSince ASC";
    }

    /** The key, if it is the loaded SmartSnagFix project's and has a project key's shape; else it throws. */
    static String loadedKey(String projectKey, Units.Catalog loaded) {
        if (loaded == null || !loaded.fromJira || projectKey == null || !loaded.projectKey.equals(projectKey) || !PROJECT.matcher(projectKey).matches())
            throw new IllegalArgumentException("not a loaded project key");
        return projectKey;
    }

    /** The decision word for the property's waitingOn (the web's words: Triage, Video check, Check, Sign). */
    static String word(String waitingOn) {
        switch (waitingOn == null ? "" : waitingOn) {
            case "triage": return "Triage";
            case "witness": return "Video check";
            case "sign": return "Sign";
            default: return "Check"; // claim, headcount, check
        }
    }

    /** The count on the camera screen: the list's length, "30+" at the cap. */
    static String count(int n) { return n >= MAX ? MAX + "+" : String.valueOf(n); }

    /** "12 min", "2 h", "10 d"; empty when the time is unknown. */
    static String age(long since, long now) {
        if (since <= 0) return "";
        long min = Math.max(0, (now - since) / 60000);
        if (min < 60) return min + " min";
        if (min < 24 * 60) return min / 60 + " h";
        return min / (24 * 60) + " d";
    }

    /** The age in words for TalkBack: "1 day", "2 hours". */
    static String spoken(String age) {
        String[] p = age.split(" ");
        if (p.length != 2) return age;
        String unit = p[1].equals("min") ? "minute" : p[1].equals("h") ? "hour" : "day";
        return p[0] + " " + unit + (p[0].equals("1") ? "" : "s");
    }

    /** The property's since: an ISO instant, or a plain date; 0 when it is neither. */
    static long parseSince(String s) {
        if (s == null || s.isEmpty()) return 0;
        try { return Instant.parse(s).toEpochMilli(); } catch (Exception ignored) { }
        try { return LocalDate.parse(s.length() > 10 ? s.substring(0, 10) : s).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(); } catch (Exception ignored) { }
        return 0;
    }

    /** The place from a capture's summary "[Unit 0101, Kitchen] words"; else the summary itself. */
    static String place(String summary) {
        if (summary == null) return "";
        int end = summary.indexOf(']');
        if (summary.startsWith("[") && end > 1) return summary.substring(1, end);
        return summary.length() > 48 ? summary.substring(0, 47) + "…" : summary;
    }
}
