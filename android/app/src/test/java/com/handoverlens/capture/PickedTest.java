package com.handoverlens.capture;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.Test;

/** The gallery rules: the EXIF time as src/core/exif.ts reads it, and when a picked step photo is marked. */
public class PickedTest {
    private static final ZoneId CHICAGO = ZoneId.of("America/Chicago");

    @Test public void originalWithItsOffset() {
        assertEquals("2026-12-14T15:30:00Z", Picked.exifTime("2026:12:14 09:30:00", "-06:00", null, null, ZoneOffset.UTC));
    }

    @Test public void noOffsetIsThisPhonesLocalTime() {
        assertEquals("2026-12-14T15:30:00Z", Picked.exifTime("2026:12:14 09:30:00", null, null, null, CHICAGO));
        assertEquals("2026-12-14T15:30:00Z", Picked.exifTime("2026:12:14 09:30:00", "bad", null, null, CHICAGO));
    }

    @Test public void digitizedOnlyWhenNoOriginal() {
        assertEquals("2026-12-14T10:00:00Z", Picked.exifTime(null, null, "2026:12:14 11:00:00", "+01:00", ZoneOffset.UTC));
        // Original present but broken: like the server, Digitized is not tried.
        assertNull(Picked.exifTime("garbage", null, "2026:12:14 11:00:00", "+01:00", ZoneOffset.UTC));
    }

    @Test public void unreadableTimesAreNull() {
        assertNull(Picked.exifTime(null, null, null, null, ZoneOffset.UTC));
        assertNull(Picked.exifTime("0000:00:00 00:00:00", null, null, null, ZoneOffset.UTC));
        assertNull(Picked.exifTime("2026-12-14 09:30:00", null, null, null, ZoneOffset.UTC));
        assertNull(Picked.exifTime("2026:13:40 09:30:00", null, null, null, ZoneOffset.UTC));
    }

    @Test public void markedWhenOlderThanTheStepOrNoTime() {
        long opened = Instant.parse("2026-12-15T08:00:00Z").toEpochMilli();
        assertTrue(Picked.marked(null, opened));
        assertTrue(Picked.marked("2026-12-14T15:30:00Z", opened));
        assertTrue(Picked.marked("2026-12-15T07:49:59Z", opened));
        assertTrue(Picked.marked("not a time", opened));
        // Within the server's 10 minutes of clock lag, or after the step opened: not marked.
        assertFalse(Picked.marked("2026-12-15T07:55:00Z", opened));
        assertFalse(Picked.marked("2026-12-15T09:00:00Z", opened));
        // Open time unknown: only a missing time marks it.
        assertFalse(Picked.marked("2020-01-01T00:00:00Z", 0));
        assertTrue(Picked.marked(null, 0));
    }

    @Test public void openTimeFromTheCardElseTheRequest() {
        assertEquals(Instant.parse("2026-12-15T08:00:00Z").toEpochMilli(), Picked.openedMs("2026-12-15T08:00:00Z", 5));
        assertEquals(5, Picked.openedMs(null, 5));
        assertEquals(5, Picked.openedMs("soon", 5));
        assertEquals(0, Picked.openedMs("", -1));
    }

    @Test public void wordsOnTheEvidence() {
        assertEquals("Photo picked from the gallery, taken Dec 14, 2026, 9:30 AM.", Picked.words("2026-12-14T15:30:00Z", CHICAGO));
        assertEquals("Photo picked from the gallery. It has no capture time.", Picked.words(null, CHICAGO));
    }

    @Test public void pickedBlockKeepsTheServerLine() {
        String body = PhoneBlock.step("abc12345", 3, true, "2026-12-14T15:30:00Z", null, null, null, null, null, null, null, "done");
        String out = PhoneBlock.picked(body, "Photo picked from the gallery. It has no capture time.", true);
        String[] l = out.split("\n");
        assertEquals("Step 3 sent from the SmartSnagFix phone app. Photo picked from the gallery. It has no capture time.", l[0]);
        assertEquals("SSF1 step; id abc12345; step 3; photo ssf-abc12345.jpg; taken 2026-12-14T15:30:00Z; picked gallery", l[1]);
        assertEquals("Said: done", l[2]);
        assertEquals(body, PhoneBlock.picked(body, null, true));
    }
}
