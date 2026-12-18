package com.handoverlens.capture;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.junit.Test;

/** A critical step's video check on the phone: the frames, the SSF1 video line and the card's ask. */
public class VideoCheckTest {
    private static PhoneBlock.Card card() throws Exception {
        return PhoneBlock.readCard(new String(Files.readAllBytes(new File("src/debug/assets/job-card-sample.txt").toPath()), StandardCharsets.UTF_8));
    }

    @Test public void framesFromTheMiddleOfSixPartsCappedAt30s() {
        assertArrayEquals(new long[]{1000, 3000, 5000, 7000, 9000, 11_000}, PhoneBlock.frameTimesMs(12_000, 6));
        assertArrayEquals(new long[]{2500, 7500, 12_500, 17_500, 22_500, 27_500}, PhoneBlock.frameTimesMs(90_000, 6));
    }

    @Test public void theVideoLineMatchesTheServer() {
        assertEquals("ssf-abc12345-f6.jpg", PhoneBlock.frameName("abc12345", 6));
        assertEquals("Video of step 5 sent from the SmartSnagFix phone app.\nSSF1 video; id abc12345; step 5; frames 6\nSaid: held at 100 psi", PhoneBlock.video("abc12345", 5, 6, "held at 100 psi"));
    }

    @Test public void theCardAsksForTheVideoThenTheCrewWaits() throws Exception {
        PhoneBlock.Card c = card();
        assertEquals(5, PhoneBlock.videoAsk(c));
        assertEquals("Record the video of step 5.", PhoneBlock.nextWords(c));
        PhoneBlock.Card sent = PhoneBlock.readCard("SSF1 job; item HL-3; next 0; total 2\nSSF1 card; step 1; state waiting; witness yes; video sent\nSSF1 card; step 2; state locked");
        assertEquals(0, PhoneBlock.videoAsk(sent));
        assertEquals("Wait for the site engineer to check step 1.", PhoneBlock.nextWords(sent));
    }

    @Test public void aRejectedStepSaysTheEngineersReason() throws Exception {
        PhoneBlock.Card c = PhoneBlock.readCard("SSF1 job; item HL-3; next 5; total 8\nSSF1 card; step 5; state redo; witness yes; why Gauge not readable at the end\nSSF1 card; step 6; state locked");
        assertEquals("Site engineer: Gauge not readable at the end", PhoneBlock.redoWords(c.step(5)));
        assertEquals("This step was sent back. Take it again.", PhoneBlock.redoWords(c.step(6)));
    }

    @Test public void sendNeedsFramesAndWords() {
        assertEquals("Record the video first.", Flow.videoGate(0, "did it"));
        assertEquals("Say or type what you did.", Flow.videoGate(6, "  "));
        assertNull(Flow.videoGate(6, "Gauge held at 100 psi"));
    }
}
