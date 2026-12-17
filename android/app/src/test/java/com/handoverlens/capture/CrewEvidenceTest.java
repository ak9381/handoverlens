package com.handoverlens.capture;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;
import org.junit.Test;

/** "Show the workers" (docs/contractor-phone-contract.md, section 11) against the fixtures the server writes. */
public class CrewEvidenceTest {
    private static String asset(String name) throws Exception {
        return new String(Files.readAllBytes(new File("src/debug/assets/" + name).toPath()), StandardCharsets.UTF_8);
    }

    @Test public void readsTheLaborLineOfTheCard() throws Exception {
        PhoneBlock.Card c = PhoneBlock.readCard(asset("labor-card-sample.txt"));
        assertNotNull(c);
        assertEquals("HL-10", c.item());
        assertEquals(8, c.steps.size());
        assertEquals(1, c.labor.size());
        Map<String, String> l = c.labor.get(0);
        assertEquals("2026-11-25", l.get("day"));
        assertEquals("2", l.get("notseen"));
        assertEquals("640", l.get("withheld"));
        assertEquals("USD", l.get("currency"));
        assertEquals("rejected", l.get("state"));
        assertEquals("Blurry", l.get("reason"));
        assertTrue(PhoneBlock.canShow(l.get("state")));
        assertEquals(0, PhoneBlock.readCard(asset("job-card-sample.txt")).labor.size());
    }

    @Test public void writesTheCrewCommentByteForByte() throws Exception {
        String note = "Ben and Joe came at 11; after the gate count";
        List<String> names = PhoneBlock.names("Ana Ruiz,  Ben Cole ,Joe Kim, ana ruiz,");
        assertEquals(Arrays.asList("Ana Ruiz", "Ben Cole", "Joe Kim"), names);
        String body = PhoneBlock.crew("c0ffee12ab", "2026-11-25", new String[]{"2026-11-25T16:00:00Z", null}, true, "2026-11-25T12:30:00Z", names, note);
        assertEquals(asset("crew-comment-sample.txt"), body + "\n");
    }

    @Test public void crewLineEdges() {
        String one = PhoneBlock.crew("abcd1234", "2026-12-08", new String[]{null, "2026-12-08T10:00:00Z", null}, false, null, Arrays.asList("Ana;Ruiz", "Ben"), "  ");
        assertEquals("Crew evidence for Dec 8 sent from the SmartSnagFix phone app.\n"
                + "SSF1 crew; id abcd1234; day 2026-12-08; photo ssf-abcd1234.jpg; photo2 ssf-abcd1234-2.jpg; taken2 2026-12-08T10:00:00Z; photo3 ssf-abcd1234-3.jpg; names Ana Ruiz, Ben", one);
        assertEquals("ssf-abcd1234-sheet.jpg", PhoneBlock.sheetName("abcd1234"));
    }

    @Test public void askWordsSingularAndPlural() {
        assertEquals("2 workers not seen on site on Nov 25. Show who worked.", PhoneBlock.askText(2, "2026-11-25"));
        assertEquals("1 worker not seen on site on Dec 8. Show who worked.", PhoneBlock.askText(1, "2026-12-08"));
        assertEquals("$640 is withheld.", PhoneBlock.withheldText("640", "USD"));
        assertEquals("$1,548.50 is withheld.", PhoneBlock.withheldText("1548.5", "USD"));
        assertNull(PhoneBlock.withheldText(null, "USD"));
        assertEquals("Your evidence is with the site engineer for review.", PhoneBlock.laborState("waiting", null));
        assertEquals("Not accepted: Blurry", PhoneBlock.laborState("rejected", "Blurry"));
        assertNull(PhoneBlock.laborState("open", null));
        assertFalse(PhoneBlock.canShow("waiting"));
        assertTrue(PhoneBlock.canShow("open"));
    }

    @Test public void markRuleInThePhonesZone() {
        ZoneId chicago = ZoneId.of("America/Chicago");
        assertNull(PhoneBlock.markText("2026-11-25T16:00:00Z", "2026-11-25", chicago));
        // 03:00 UTC on Nov 26 is still Nov 25 in Chicago, but not in UTC.
        assertNull(PhoneBlock.markText("2026-11-26T03:00:00Z", "2026-11-25", chicago));
        assertEquals("Taken on another day, so it is marked.", PhoneBlock.markText("2026-11-26T03:00:00Z", "2026-11-25", ZoneOffset.UTC));
        assertEquals("Taken on another day, so it is marked.", PhoneBlock.markText("2026-12-15T10:00:00.123Z", "2026-11-25", chicago));
        assertEquals("No capture date, so it is marked.", PhoneBlock.markText(null, "2026-11-25", chicago));
        assertEquals("No capture date, so it is marked.", PhoneBlock.markText("soon", "2026-11-25", chicago));
    }

    @Test public void outboxKeepsEveryPhotoUntilSent() throws Exception {
        File root = Files.createTempDirectory("outbox").toFile();
        Outbox box = new Outbox(root);
        String id = "c0ffee12ab";
        Map<String, byte[]> files = new LinkedHashMap<>();
        files.put(PhoneBlock.crewPhotoName(id, 1), new byte[]{1});
        files.put(PhoneBlock.crewPhotoName(id, 2), new byte[]{2, 2});
        files.put(PhoneBlock.sheetName(id), new byte[]{3, 3, 3});
        box.addFiles(Outbox.item(id, "crew", "DCP-10", "14", "Crew evidence", "Crew evidence for Nov 25"), files);
        assertEquals(1, box.size());
        JSONObject it = box.list().get(0);
        assertEquals(3, it.getJSONArray("files").length());
        assertFalse(it.getBoolean("photo"));
        // No portal to reach (no signal): nothing goes, everything stays.
        assertEquals(0, box.sendAll(null));
        assertEquals(1, box.size());
        assertArrayEquals(new byte[]{2, 2}, box.file("ssf-c0ffee12ab-2.jpg"));
        assertArrayEquals(new byte[]{3, 3, 3}, box.file("ssf-c0ffee12ab-sheet.jpg"));
        box.remove(id);
        assertEquals(0, box.size());
        assertEquals(0, new File(root, "outbox").listFiles().length);
        // Only the item's own file names.
        Map<String, byte[]> bad = new LinkedHashMap<>();
        bad.put("../ssf-c0ffee12ab.jpg", new byte[]{1});
        boolean refused;
        try { box.addFiles(Outbox.item(id, "crew", "DCP-10", "14", "x", "x"), bad); refused = false; } catch (IllegalArgumentException e) { refused = true; }
        assertTrue(refused);
    }
}
