package com.handoverlens.capture;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;

/** One question per screen: the parts of each flow and what each part needs before it moves on. */
public class FlowTest {
    private static Spoken.Step step6() throws Exception {
        String card = new String(Files.readAllBytes(new File("src/debug/assets/job-card-sample.txt").toPath()), StandardCharsets.UTF_8);
        PhoneBlock.Card c = PhoneBlock.readCard(card);
        assertNotNull(c);
        return PhoneBlock.spokenStep(c.step(6));
    }

    @Test public void claimPartsRunPhotoNumbersDoor() {
        assertEquals(Arrays.asList(Flow.PHOTO, Flow.NUMBERS, Flow.DOOR), Flow.claimParts(true, true, true));
        assertEquals(Arrays.asList(Flow.PHOTO, Flow.DOOR), Flow.claimParts(true, false, true));
        assertEquals(Collections.singletonList(Flow.NUMBERS), Flow.claimParts(false, true, false)); // numbers sent back: no new photo
        assertEquals(Collections.singletonList(Flow.NUMBERS), Flow.claimParts(false, false, false)); // never empty, so Record shows
    }

    @Test public void numbersPartHoldsUntilCrewAndMaterialAreSet() throws Exception {
        Spoken.Step sp = step6();
        assertNotNull(sp.crewMax);
        assertNotNull(sp.matName);
        assertEquals("Say or set the crew on this step.", Flow.claimNumbersGate(sp, true, null, 1.5, 40.0));
        assertTrue(Flow.claimNumbersGate(sp, true, 2, null, 40.0).endsWith("used, 0 if none."));
        if (sp.qtyName != null) {
            assertNotNull(Flow.claimNumbersGate(sp, true, 2, 1.5, null));
            assertNull(Flow.claimNumbersGate(sp, false, 2, 1.5, null)); // a test step does not ask the area
        }
        assertNull(Flow.claimNumbersGate(sp, true, 2, 1.5, 40.0));
        assertNull(Flow.claimNumbersGate(sp, true, 2, 0.0, 40.0)); // 0 used is an answer
    }

    @Test public void doorCodeIsAskedOnlyWhereTheCardHasOne() {
        assertNull(Flow.doorGate(null));
        assertEquals("Enter the door code from this unit's door.", Flow.doorGate(""));
        assertNull(Flow.doorGate("4821"));
    }

    @Test public void evidenceNeedsAPhotoThenNamesAndTheRestIsOptional() {
        assertEquals("Add at least one photo of the crew at work that day.", Flow.evidenceGate(0, 0, ""));
        assertNull(Flow.evidenceGate(0, 1, ""));
        assertEquals("Name the workers who were on site that day.", Flow.evidenceGate(1, 1, "  "));
        assertNull(Flow.evidenceGate(1, 1, "Ana Ruiz, Ben Cole"));
        assertNull(Flow.evidenceGate(2, 1, "Ana Ruiz")); // the sheet is optional
        assertNull(Flow.evidenceGate(Flow.EVIDENCE_PARTS - 1, 2, "Ana Ruiz")); // the note is optional
        assertEquals(4, Flow.EVIDENCE_PARTS);
    }

    @Test public void residentReportAsksRoomThenWordsThenDanger() {
        assertEquals("Pick the room.", Flow.reportGate(0, null, "", null));
        assertNull(Flow.reportGate(0, "Kitchen", "", null));
        assertEquals("Say or type what is wrong, in a few words.", Flow.reportGate(1, "Kitchen", " wet ", null));
        assertNull(Flow.reportGate(1, "Kitchen", "Water under the sink", null));
        assertEquals("Answer the question: is it dangerous right now?", Flow.reportGate(2, "Kitchen", "Water under the sink", null));
        assertNull(Flow.reportGate(2, "Kitchen", "Water under the sink", Boolean.FALSE));
    }

    @Test public void recheckAsksDangerOnlyWhenNotFixed() {
        assertEquals("Say or type what is still wrong, in a few words.", Flow.recheckGate(true, false, "no", null));
        assertNull(Flow.recheckGate(true, false, "The burner still will not light", null)); // words part moves on
        assertEquals("Answer the question: is it dangerous right now?", Flow.recheckGate(true, true, "The burner still will not light", null));
        assertNull(Flow.recheckGate(true, true, "The burner still will not light", Boolean.TRUE));
        assertEquals("Say or type what you checked, in a few words.", Flow.recheckGate(false, true, "ok", null));
        assertNull(Flow.recheckGate(false, true, "The joint is dry and sealed", null)); // still fixed is never a hazard
    }

    @Test public void residentRoomsComeFromTheUnitList() {
        String[] rooms = Units.residentRooms();
        assertEquals("Other", rooms[rooms.length - 1]);
        assertTrue(Arrays.asList(rooms).containsAll(Arrays.asList("Kitchen", "Bath", "Hall bath", "Master bath", "Bedroom 1", "Living")));
        assertEquals(rooms.length, new java.util.HashSet<>(Arrays.asList(rooms)).size());
    }
}
