package com.handoverlens.capture;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

/** Walk mode (docs/photo-look-contract.md, section 9) against a fake Jira that records every call. */
public class WalkTest {
    private File files;
    private Walk walk;
    private Fake jira;
    private static final String ME = Walk.account("https://one-site.atlassian.net/", "QA@Example.com");
    private static final byte[] JPEG = {1, 2, 3}, CROP = {4, 5};

    /** Every call as one line; offline makes the next calls fail as no signal would; refuse makes raise refuse. */
    static final class Fake implements Walk.Jira {
        final List<String> calls = new ArrayList<>();
        final List<JSONObject> props = new ArrayList<>();
        boolean offline, refuse;
        int failAfter = -1; // no signal once this many calls went through
        int keys = 0;
        JSONObject look;

        private void gate(String call) throws java.io.IOException {
            if (offline || failAfter == 0) throw new java.net.SocketTimeoutException("no signal");
            if (failAfter > 0) failAfter--;
            calls.add(call);
        }

        @Override public String raise(String project, String where, JSONObject capture, String text, String footer) throws Exception {
            if (refuse) throw new Exception("Jira said 400: unknown unit");
            gate("raise " + where + " " + text);
            props.add(capture);
            return "HL-" + (++keys);
        }
        @Override public void attach(String key, byte[] data, String name, String mime) throws Exception { gate("attach " + key + " " + name); }
        @Override public void putCapture(String key, JSONObject capture) throws Exception { gate("put " + key); props.add(capture); }
        @Override public void editWords(String key, String where, String text, String footer) throws Exception { gate("edit " + key + " " + text); }
        @Override public void withdraw(String key, JSONObject capture) throws Exception { gate("withdraw " + key); props.add(capture); }
        @Override public void markSent(String key) throws Exception { gate("sent " + key); }
        @Override public JSONObject look(String key) throws java.io.IOException { gate("look " + key); return look; }

        int count(String prefix) { int n = 0; for (String c : calls) if (c.startsWith(prefix)) n++; return n; }
    }

    @Before public void setUp() throws Exception {
        files = Files.createTempDirectory("walk").toFile();
        walk = new Walk(files, ME);
        jira = new Fake();
        walk.start("HL", "u1204", "Unit 1204");
    }

    private JSONObject add(String room, String text) throws Exception {
        return walk.add(room, text, 0.4, 0.6, true, false, null, "Captured on the SmartSnagFix Capture app in a walk of Unit 1204.", JPEG, CROP);
    }

    @Test public void addsRowsNumberedInOrderAndKeepsThemOnThePhone() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        add("Bath", "Grout missing at the tub");
        List<JSONObject> rows = walk.rows();
        assertEquals(2, rows.size());
        assertEquals(1, rows.get(0).getInt("n"));
        assertEquals(2, rows.get(1).getInt("n"));
        assertEquals("Bath", rows.get(1).getString("room"));
        assertEquals(Walk.STANDARD, rows.get(0).getString("severity"));
        assertNotNull(walk.photo(rows.get(0).getString("id")));
        assertTrue(new File(files, "walk/" + rows.get(0).getString("id") + "-crop.jpg").exists());
        assertTrue(walk.on("u1204"));
        assertFalse(walk.on("u1205"));
    }

    @Test public void uploadsEachRowAsADraftCropFirst() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        Walk.Pass p = walk.work(jira);
        assertFalse(p.offline);
        assertEquals(List.of("raise Unit 1204, Kitchen Cracked tile by the sink", "attach HL-1 crop.jpg", "attach HL-1 capture.jpg"), jira.calls);
        JSONObject c = jira.props.get(0);
        assertEquals("standard", c.getString("severity"));
        assertEquals("draft", c.getJSONObject("walk").getString("state"));
        assertEquals(1, c.getJSONObject("walk").getInt("n"));
        assertEquals(0.4, c.getDouble("pointX"), 1e-9);
        assertFalse(c.has("urgent"));
        assertEquals("HL-1", walk.rows().get(0).getString("key"));
        // A second pass repeats nothing.
        walk.work(jira);
        assertEquals(3, jira.calls.size());
    }

    @Test public void editKeepsTheNewWordsAndSendWritesThemOnce() throws Exception {
        String id = add("Kitchen", "Cracked tile by the sink").getString("id");
        walk.work(jira);
        assertTrue(walk.edit(id, "Cracked tile by the sink, two tiles"));
        assertTrue(walk.severity(id, Walk.URGENT));
        assertEquals(1, walk.send());
        Walk.Pass p = walk.work(jira);
        assertEquals(List.of("1 item sent for Unit 1204."), p.finished);
        assertEquals(1, jira.count("put HL-1"));
        assertEquals(1, jira.count("edit HL-1 Cracked tile by the sink, two tiles"));
        assertEquals(1, jira.count("sent HL-1")); // the label edit the server sees, after the property
        JSONObject sent = jira.props.get(1);
        assertEquals("sent", sent.getJSONObject("walk").getString("state"));
        assertEquals("urgent", sent.getString("severity"));
        assertTrue(sent.getBoolean("urgent"));
        assertEquals("Cracked tile by the sink, two tiles", sent.getString("text"));
        assertNull(walk.current());
        assertFalse(walk.pending());
    }

    @Test public void unchangedWordsAreNotEditedInJira() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        walk.send();
        walk.work(jira);
        assertEquals(0, jira.count("edit"));
        assertEquals(1, jira.count("put HL-1"));
    }

    @Test public void deleteBeforeTheRaiseNeverReachesJira() throws Exception {
        String id = add("Kitchen", "Cracked tile by the sink").getString("id");
        assertTrue(walk.delete(id));
        assertEquals(0, walk.count());
        walk.work(jira);
        assertTrue(jira.calls.isEmpty());
        assertFalse(walk.pending());
    }

    @Test public void removeAfterTheRaiseWithdrawsInJiraAtSendNeverDeletes() throws Exception {
        String keep = add("Kitchen", "Cracked tile by the sink").getString("id");
        String gone = add("Bath", "Not a defect after all").getString("id");
        walk.work(jira);
        walk.delete(gone);
        walk.work(jira);
        assertEquals(0, jira.count("withdraw")); // still in the walk: nothing withdrawn yet
        assertEquals(1, walk.send());
        Walk.Pass p = walk.work(jira);
        assertEquals(1, jira.count("withdraw HL-2"));
        assertEquals("withdrawn", jira.props.get(jira.props.size() - 1).getJSONObject("walk").getString("state"));
        assertEquals(1, jira.count("put HL-1"));
        assertEquals(0, jira.count("put HL-2"));
        assertEquals(0, jira.count("sent HL-2")); // a withdrawn row is never marked sent
        assertEquals(List.of("1 item sent for Unit 1204."), p.finished);
        assertNotNull(keep);
    }

    @Test public void offlineKeepsEverythingAndRetriesWithoutRepeating() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        add("Bath", "Grout missing at the tub");
        jira.failAfter = 2; // the raise and the crop of row 1 go, then the signal drops
        Walk.Pass p = walk.work(jira);
        assertTrue(p.offline);
        assertEquals(2, jira.calls.size());
        assertTrue(walk.pending());
        jira.failAfter = -1;
        walk.work(jira);
        assertEquals(1, jira.count("raise Unit 1204, Kitchen"));
        assertEquals(1, jira.count("attach HL-1 crop.jpg"));
        assertEquals(1, jira.count("attach HL-1 capture.jpg"));
        assertEquals(1, jira.count("raise Unit 1204, Bath"));
        assertEquals(1, jira.count("attach HL-2 capture.jpg"));
        assertFalse(walk.pending());
    }

    @Test public void sendWithNoSignalFinishesLaterAndOnlyOnce() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        add("Bath", "Grout missing at the tub");
        assertEquals(2, walk.send());
        assertNull(walk.current()); // the walk ended at once
        jira.offline = true;
        assertTrue(walk.work(jira).offline);
        jira.offline = false;
        jira.failAfter = 4; // row 1 fully uploaded and its property written, then the signal drops
        walk.work(jira);
        jira.failAfter = -1;
        Walk.Pass p = walk.work(jira);
        assertEquals(List.of("2 items sent for Unit 1204."), p.finished);
        assertEquals(1, jira.count("put HL-1"));
        assertEquals(1, jira.count("put HL-2"));
        assertEquals(2, jira.count("raise"));
        walk.work(jira);
        assertEquals(2, jira.count("put")); // nothing is sent twice
        assertEquals(1, jira.count("sent HL-1"));
        assertEquals(1, jira.count("sent HL-2"));
        assertEquals(0, new File(files, "walk").listFiles((d, n) -> n.endsWith(".jpg") || n.endsWith(".json")).length);
    }

    @Test public void resumesAfterTheAppIsClosed() throws Exception {
        String id = add("Kitchen", "Cracked tile by the sink").getString("id");
        walk.severity(id, Walk.COSMETIC);
        Walk again = new Walk(files, ME); // a new process on the same files
        assertEquals("Unit 1204", again.current().getString("unitLabel"));
        assertEquals(1, again.count());
        assertEquals("cosmetic", again.rows().get(0).getString("severity"));
        assertEquals(2, again.add("Bath", "Grout missing at the tub", 0.5, 0.5, false, true, "2026-12-14T15:30:00Z", "f", JPEG, null).getInt("n"));
        again.work(jira);
        assertEquals(2, jira.count("raise"));
        assertEquals(1, jira.count("attach HL-1 crop.jpg"));
        assertEquals(0, jira.count("attach HL-2 crop.jpg")); // no crop kept for that row
        JSONObject picked = jira.props.get(1);
        assertTrue(picked.getBoolean("picked"));
        assertEquals("2026-12-14T15:30:00Z", picked.getString("capturedAt"));
        assertFalse(picked.getBoolean("pointFound"));
    }

    @Test public void shortWordsWaitAndBlockSend() throws Exception {
        String id = walk.add("Kitchen", "", 0.5, 0.5, false, true, null, "f", JPEG, null).getString("id");
        walk.work(jira);
        assertTrue(jira.calls.isEmpty());
        assertEquals(1, walk.needsWords());
        assertEquals(-1, walk.send());
        assertNotNull(walk.current());
        walk.edit(id, "Scuff on the door");
        assertEquals(0, walk.needsWords());
        walk.work(jira);
        assertEquals(1, jira.count("raise Unit 1204, Kitchen Scuff on the door"));
    }

    @Test public void aHazardReadMakesTheRowUrgentAndKeepsIt() throws Exception {
        String id = add("Kitchen", "Outlet by the sink sparks").getString("id");
        walk.work(jira);
        jira.look = new JSONObject().put("round", 1).put("status", "ready").put("seen", "A scorched outlet.").put("trade", "electrician").put("hazard", true);
        assertFalse(walk.pollLooks(jira, System.currentTimeMillis()));
        JSONObject r = walk.rows().get(0);
        assertEquals("urgent", r.getString("severity"));
        assertTrue(Walk.hazard(r));
        assertFalse(walk.severity(id, Walk.COSMETIC));
        assertEquals("urgent", walk.rows().get(0).getString("severity"));
        // A finished read is not asked again.
        walk.pollLooks(jira, System.currentTimeMillis() + 60_000);
        assertEquals(1, jira.count("look"));
    }

    @Test public void aPendingReadIsPolledOnTheContractSchedule() throws Exception {
        add("Kitchen", "Ceiling stain by the vent");
        walk.work(jira);
        long t0 = walk.rows().get(0).getLong("photoAt");
        jira.look = null; // 404: not started yet
        assertTrue(walk.pollLooks(jira, t0));
        assertTrue(walk.pollLooks(jira, t0 + 500)); // not due yet: 1.5 s
        assertEquals(1, jira.count("look"));
        assertTrue(walk.pollLooks(jira, t0 + 1_600));
        assertEquals(2, jira.count("look"));
        assertFalse(walk.pollLooks(jira, t0 + 130_000)); // past 2 minutes: the last poll, then stop
        assertTrue(walk.rows().get(0).getBoolean("lookDone"));
    }

    @Test public void aRefusalStaysOnTheRowAndTheNextRowGoes() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        jira.refuse = true;
        Walk.Pass p = walk.work(jira);
        assertFalse(p.offline);
        assertTrue(walk.rows().get(0).getString("error").startsWith("Jira said 400"));
        jira.refuse = false;
        walk.work(jira);
        assertEquals("HL-1", walk.rows().get(0).getString("key"));
    }

    @Test public void anEmptyWalkEndsWhenAnotherUnitIsPicked() throws Exception {
        walk.endEmpty();
        assertNull(walk.current());
        walk.start("HL", "u1205", "Unit 1205");
        add("Kitchen", "Cracked tile by the sink");
        walk.endEmpty(); // has a row: stays on
        assertTrue(walk.on("u1205"));
    }

    @Test public void rowsBelongToTheAccountThatMadeThem() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        assertEquals(Walk.account("one-site.atlassian.net", "qa@example.com"), ME);
        Walk other = new Walk(files, Walk.account("one-site.atlassian.net", "lead@example.com"));
        assertNull(other.current());
        assertEquals(0, other.waiting());
        assertFalse(other.pending());
        other.work(jira);
        other.pollLooks(jira, System.currentTimeMillis());
        assertTrue(jira.calls.isEmpty()); // never uploaded under another account
        // Kept: the same account signs in again and they go.
        Walk back = new Walk(files, ME);
        assertEquals(1, back.waiting());
        back.work(jira);
        assertEquals(1, jira.count("raise"));
    }

    @Test public void discardAtSignOutRemovesOnlyThisAccountsRows() throws Exception {
        add("Kitchen", "Cracked tile by the sink");
        Walk other = new Walk(files, Walk.account("one-site.atlassian.net", "lead@example.com"));
        other.start("HL", "u1205", "Unit 1205");
        other.add("Bath", "Grout missing at the tub", 0.5, 0.5, true, false, null, "f", JPEG, null);
        walk.discard();
        assertEquals(0, walk.waiting());
        assertNull(walk.current());
        walk.work(jira);
        assertTrue(jira.calls.isEmpty());
        assertEquals(1, other.waiting());
        assertNotNull(other.current());
    }

    @Test public void signedOutHasNoRows() throws Exception {
        Walk none = new Walk(files, "");
        assertEquals(0, none.waiting());
        none.start("HL", "u1", "Unit 1");
        try { none.add("Kitchen", "Cracked tile by the sink", 0.5, 0.5, true, false, null, "f", JPEG, null); org.junit.Assert.fail("added with no account"); }
        catch (IllegalStateException expected) { }
    }
}
