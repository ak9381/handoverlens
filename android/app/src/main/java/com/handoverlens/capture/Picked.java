package com.handoverlens.capture;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * A photo chosen from the gallery instead of taken now (docs/contractor-phone-contract.md, section 6). Its time is
 * the photo's own EXIF capture time, never the moment it was picked. Pure Java, so the JVM tests run it.
 */
final class Picked {
    /** A phone's clock can lag the server's: the server's 10 minutes (src/core/exif.ts), so both sides agree. */
    static final long SKEW_MS = 10 * 60_000L;
    private static final Pattern DATE = Pattern.compile("^(\\d{4}):(\\d{2}):(\\d{2}) (\\d{2}):(\\d{2}):(\\d{2})$");
    private static final Pattern OFFSET = Pattern.compile("^[+-]\\d{2}:\\d{2}$");
    private static final DateTimeFormatter SHOWN = DateTimeFormatter.ofPattern("MMM d, yyyy, h:mm a", Locale.US);
    private Picked() { }

    /**
     * The capture time as an ISO instant, from DateTimeOriginal, else DateTimeDigitized, each with its own offset tag.
     * Without an offset it is this phone's local time. Null when there is no readable time. Mirrors exifCapturedAt in
     * src/core/exif.ts.
     */
    static String exifTime(String original, String offsetOriginal, String digitized, String offsetDigitized, ZoneId local) {
        boolean orig = original != null;
        String date = orig ? original.trim() : digitized == null ? "" : digitized.trim();
        String off = orig ? offsetOriginal : offsetDigitized;
        Matcher m = DATE.matcher(date);
        if (!m.matches() || "0000".equals(m.group(1))) return null;
        try {
            LocalDateTime t = LocalDateTime.of(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3)),
                    Integer.parseInt(m.group(4)), Integer.parseInt(m.group(5)), Integer.parseInt(m.group(6)));
            Instant at = off != null && OFFSET.matcher(off.trim()).matches() ? t.atOffset(ZoneOffset.of(off.trim())).toInstant() : t.atZone(local).toInstant();
            return at.toString();
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Crew step evidence: marked "picked from gallery" when it has no capture time, or was taken before the step
     * opened. Not a block: the gate and QA decide. openedMs 0 means the open time is not known: only a missing time marks it.
     */
    static boolean marked(String takenAt, long openedMs) {
        if (takenAt == null) return true;
        try { return openedMs > 0 && Instant.parse(takenAt).toEpochMilli() < openedMs - SKEW_MS; }
        catch (Exception e) { return true; }
    }

    /** The line on the evidence: "Photo picked from the gallery, taken Dec 14, 2026, 9:30 AM." */
    static String words(String takenAt, ZoneId zone) {
        if (takenAt == null) return "Photo picked from the gallery. It has no capture time.";
        try { return "Photo picked from the gallery, taken " + SHOWN.format(Instant.parse(takenAt).atZone(zone)) + "."; }
        catch (Exception e) { return "Photo picked from the gallery. It has no capture time."; }
    }

    /** The step open time from the card ("opened" ISO), else the request's created time, else 0 (unknown). */
    static long openedMs(String cardOpened, long requestCreated) {
        if (cardOpened != null && !cardOpened.isEmpty()) {
            try { return Instant.parse(cardOpened).toEpochMilli(); } catch (Exception ignored) { }
        }
        return Math.max(0, requestCreated);
    }
}
