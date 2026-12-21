// Reset on a site an older seed loaded (one-atlas-armd, 15 Dec): the demo comes back as a fresh seed has it. Daily
// headcounts on, the story day's crew evidence waiting on QA with its trail on the bill, door codes on, and items
// deleted in Jira gone from the app and from Teamwork Graph, with the count said once.
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { CONNECTION_KEY } from '../src/service/graphSync';
import { graphIds } from '../src/core/graphMap';
import { makeOlderSite } from '../src/service/olderSite';
import { SEED_SNAGS } from '../src/seed/demodev';
import { resetInBatches, type Run } from '../static/building/src/demoLoad';

const admin = { accountId: 'akash' };

async function site(older: boolean) {
  let t = Date.parse('2026-12-15T15:00:00.000Z');
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const graph = new FakeGraph();
  const svc = new HandoverService({ store, jira, confluence: new FakeConfluence(), jiraAdmin: new FakeJiraAdmin(), graph, now: () => new Date((t += 60_000)).toISOString() });
  jira.validator = (k) => svc.validateClose(k);
  await store.putMeta(CONNECTION_KEY, { connectionId: 'conn-1', at: '2026-12-01T00:00:00.000Z' });
  expect((await svc.seedDemo(admin, {})).ok).toBe(true);
  const old = older ? await makeOlderSite(svc, store, jira, admin) : { deleted: [], orphans: [], comeback: '' };
  const run: Run = (name, payload) => (svc as unknown as Record<string, (c: unknown, p: unknown) => Promise<any>>)[name](admin, payload);
  return { svc, store, jira, graph, run, old };
}

/** What the demo story reads after a reset: the switches, QA's headcount and evidence, the bill's trail, the graph. */
async function story(m: Awaited<ReturnType<typeof site>>) {
  const s = await m.store.getSettings();
  const key = s.seedKeys![SEED_SNAGS.findIndex((x) => x.claim?.seen !== undefined)];
  await m.svc.setActingRole(admin, { role: 'qa' });
  const crew = await m.svc.musterToday(admin);
  const ev = await m.svc.laborEvidence(admin, { woId: 'WO-113' });
  const day = ev.ok ? ev.data.days.find((d) => d.issueKeys.includes(key)) : undefined;
  const bill = await m.svc.billStatement(admin, { woId: 'WO-113' });
  const billDay = bill.ok && day ? bill.data.statements[0].labour?.days.find((d) => d.day === day.day) : undefined;
  const graph = await m.svc.graphStatus(admin);
  return {
    doorCodes: s.doorCodes,
    headcountOn: crew.ok && crew.data.on,
    canReview: ev.ok && ev.data.canReview,
    story: day && { notSeen: day.notSeen, state: day.state, evidence: day.evidence.map((e) => [e.status, e.names.length]) },
    trail: billDay?.evidence?.map((e) => e.status),
    graphItems: graph.ok && graph.data.items,
    pending: graph.ok && graph.data.pending,
    items: (await m.store.listSnags()).length,
    scanDraft: ((await m.svc.getScanDraft(admin)) as { data: unknown }).data,
  };
}

describe('Reset the demo on a site an older seed loaded', () => {
  it('gives what a fresh site gives: crew count on, the evidence waiting on the site engineer, the bill trail, the graph count', async () => {
    const fresh = await site(false);
    expect(await resetInBatches(fresh.run)).toBeNull();
    const want = await story(fresh);
    expect(want).toMatchObject({ doorCodes: true, headcountOn: true, canReview: true, story: { notSeen: 2, state: 'waiting', evidence: [['waiting', 5]] }, trail: ['waiting'], graphItems: 27, pending: 0, items: 27, scanDraft: null });

    const m = await site(true);
    // Before: headcounts off, no evidence, three deleted items still here, five extra graph records, the comeback
    // missing from the graph (32 records for 31 items) and the scan banner from a deleted test item.
    expect((await m.store.getSettings()).crewMusters).toBe(false);
    expect((await m.svc.graphStatus(admin)).ok && (await m.svc.graphStatus(admin) as { data: { items: number } }).data.items).toBe(32);
    expect(await m.store.getMeta(`twg:item:${m.old.comeback}`)).toBeUndefined();
    expect((await m.store.listSnags()).length).toBe(31);
    expect(((await m.svc.getScanDraft(admin)) as { data: unknown }).data).toMatchObject({ defect: 'crack in the wall by the window' });
    const removed: number[] = [];
    expect(await resetInBatches(m.run, undefined, undefined, (n) => removed.push(n))).toBeNull();
    expect(removed).toEqual([5]);
    // The same story, plus the kept comeback: 28 punch items and 28 in the graph, nothing waiting to retry.
    expect(await story(m)).toEqual({ ...want, items: 28, graphItems: 28 });
    for (const k of [...m.old.deleted, ...m.old.orphans]) expect(await m.store.getMeta(`twg:item:${k}`)).toBeUndefined();
    for (const x of await m.store.listSnags()) expect(await m.store.getMeta(`twg:item:${x.issueKey}`), x.issueKey).toBeDefined();
    expect(m.graph.objects.has(graphIds.item(m.old.comeback))).toBe(true);
    // The seeded refused closes come back with the reset (the approvals answer reads them), on both sites alike.
    const refusals = async (x: typeof m) => (await Promise.all((await x.store.listSnags()).map((sn) => x.store.listAudit(sn.issueKey)))).flat().filter((e) => e.action === 'close_refused' && (e.detail as { seeded?: boolean }).seeded).length;
    expect(await refusals(m)).toBe(3);
    expect(await refusals(fresh)).toBe(3);
    // The phone capture (HL-21): its photo read's questions and answers and the sample clip, on both sites alike.
    for (const x of [m, fresh]) {
      const key = (await x.store.getSettings()).seedKeys![SEED_SNAGS.findIndex((y) => y.phone)];
      const c = await x.svc.getSnagChain(admin, { issueKey: key });
      if (!c.ok) throw new Error(JSON.stringify(c));
      expect(c.data.snag).toMatchObject({ source: 'field', triage: 'accepted', clip: { attachmentId: 'sample' } });
      expect(c.data.look).toMatchObject({ status: 'ready', model: 'sample', question: null, round: 3 });
      expect(c.data.look!.answers.map((a) => a.q)).toEqual(['Is the stain wet to the touch now?', 'Is the grout or caulk along the tub edge open anywhere?']);
      expect(c.data.clipUrl).toBe('./seed/clip-sample.mp4');
      expect(await x.svc.getClip(admin, { issueKey: key })).toEqual({ ok: true, data: { sampleUrl: './seed/clip-sample.mp4' } });
    }
    // No scan draft or leftover row of a gone item stays; the kept comeback's rows do.
    expect(await m.store.listMeta('scan:')).toEqual([]);
    expect(await m.store.getMeta(`triageDraft:${m.old.deleted[0]}`)).toBeUndefined();
    // A second reset has nothing more to remove.
    removed.length = 0;
    expect(await resetInBatches(m.run, undefined, undefined, (n) => removed.push(n))).toBeNull();
    expect(removed).toEqual([]);
  });

  // Live 16 Dec: Teamwork Graph read 26 after Reset where 28 was expected. The site had lost its first two demo items in
  // Jira (HL-28 and HL-29 there: Rovo counted 12 approved plans and 7 signed, a fresh demo has 14 and 8, and 107
  // decisions is 124 less their 12 and 5). Reset keeps a deleted demo item forgotten, and the kept comeback of the
  // first one stays, so 26 is every punch item the app shows: the graph count and the app agree.
  it('demo items deleted in Jira: the graph count after Reset is the count of punch items the app shows', async () => {
    const m = await site(true);
    const keys = (await m.store.getSettings()).seedKeys!;
    for (const k of keys.slice(0, 2)) {
      m.jira.issues.delete(k);
      expect(await m.svc.forgetDeleted(k)).toBe(true);
    }
    expect(await resetInBatches(m.run)).toBeNull();
    const shown = await m.svc.getPlanView(admin, {});
    const n = shown.ok ? shown.data.units.flatMap((u) => u.snags).length : -1;
    const graph = await m.svc.graphStatus(admin);
    expect(n).toBe(26);
    expect(graph.ok && graph.data).toMatchObject({ items: 26, pending: 0 });
    // Live 16 Dec (967b951): setup said "27 punch items loaded" beside a graph line of 25. Setup says the count here now.
    const setup = await m.svc.getSetup(admin);
    expect(setup.ok && setup.data.items).toBe(26);
    // The kept comeback is a punch item the app shows, with its graph record (no item is left out of the graph).
    expect(shown.ok && shown.data.units.flatMap((u) => u.snags).some((x) => (x as { issueKey?: string }).issueKey === m.old.comeback)).toBe(true);
    for (const x of await m.store.listSnags()) expect(m.graph.objects.has(graphIds.item(x.issueKey)), x.issueKey).toBe(true);
    for (const k of keys.slice(0, 2)) expect(m.graph.objects.has(graphIds.item(k))).toBe(false);
    expect(await m.store.getSnag(m.old.comeback)).toBeDefined();
  });

  // Live 17 Dec (87cbe9b): the confirm and progress said 27 where 25 demo items were left; Agent activity showed no
  // seconds, rows for HL-54 and HL-58 to HL-60 that are no punch items, and one contractor lookup 10 times.
  it('the live site now: Reset counts the demo items here, and Agent activity starts over with timed sample rows', async () => {
    const m = await site(false);
    const old = await makeOlderSite(m.svc, m.store, m.jira, admin, { demoGone: 2 });
    expect(old.demoGone).toHaveLength(2);
    const setup = await m.svc.getSetup(admin);
    expect(setup.ok && setup.data.demoItems).toBe(25);
    // Before: the refusals for keys that are no punch item are not shown; the 10 identical lookups are one row.
    const before = await m.svc.agentActivity(admin);
    if (!before.ok) throw new Error(JSON.stringify(before));
    expect(before.data.rows.filter((r) => r.issueKey && old.demoGone.includes(r.issueKey))).toEqual([]);
    expect(before.data.rows.filter((r) => r.action === 'find-contractors').map((r) => r.times)).toEqual([10]);
    const seen: [number, number][] = [];
    expect(await resetInBatches(m.run, (d, t) => seen.push([d, t]))).toBeNull();
    expect(seen.every(([, t]) => t === 25) && seen.at(-1)![0] === 25).toBe(true);
    const after = await m.svc.agentActivity(admin);
    if (!after.ok) throw new Error(JSON.stringify(after));
    const snags = new Set((await m.store.listSnags()).map((x) => x.issueKey));
    expect(after.data.rows.length).toBeGreaterThanOrEqual(5);
    for (const r of after.data.rows) {
      expect(r.ms, r.action).toBeGreaterThan(0);
      expect(r.sample, r.action).toBe(true);
      if (r.issueKey) expect(snags.has(r.issueKey), r.issueKey).toBe(true);
    }
    expect(after.data.rows.some((r) => r.kind === 'refused')).toBe(true);
    // The sample calls only read: who pays is asked where it is already confirmed, so no draft is saved on a demo item.
    expect(after.data.rows.find((r) => r.action === 'draft-payer')?.summary).toMatch(/^Who pays, already confirmed/);
    // Every stored row is about a punch item (or none): the old ones were cleared, not only hidden.
    for (const { value } of await m.store.listMeta<{ issueKey?: string }>('activity:')) if (value.issueKey) expect(snags.has(value.issueKey), value.issueKey).toBe(true);
  });

  it('a work item deleted in Jira takes its Agent activity rows with it', async () => {
    const m = await site(false);
    const [k] = (await m.store.getSettings()).seedKeys!;
    await m.store.putMeta('activity:0001', { at: '2026-12-16T10:00:00.000Z', action: 'get-snag', issueKey: k, by: 'a', kind: 'ok', summary: 'x', citations: [] });
    m.jira.issues.delete(k);
    expect(await m.svc.forgetDeleted(k)).toBe(true);
    expect(await m.store.getMeta('activity:0001')).toBeUndefined();
  });

  it('Sync now also takes graph records of forgotten items out, and counts only what Jira no longer has', async () => {
    const m = await site(false);
    await m.store.putMeta('twg:item:HL-901', { at: '2026-12-01T00:00:00.000Z' });
    // Still in Jira but no punch item here (a property put away): out of the graph, not counted as deleted in Jira.
    const [kept] = await m.jira.createIssues('HL', 'Task', [{ summary: 'Kept', description: '' }]);
    await m.store.putMeta(`twg:item:${kept}`, { at: '2026-12-01T00:00:00.000Z' });
    const r = await m.svc.syncGraph(admin);
    expect(r.ok && r.data.removedDeleted).toBe(1);
    expect(r.ok && r.data.status.items).toBe(27);
  });

  it('a sweep keeps the record of a live item the item list missed (an index lagging a fresh write)', async () => {
    const m = await site(false);
    const [kept] = (await m.store.listSnags()).map((x) => x.issueKey);
    const list = m.store.listSnags.bind(m.store);
    m.store.listSnags = async () => (await list()).filter((x) => x.issueKey !== kept);
    const r = await m.svc.syncGraph(admin);
    expect(r.ok && r.data.removedDeleted).toBeUndefined();
    expect(await m.store.getMeta(`twg:item:${kept}`)).toBeDefined();
    expect(m.graph.objects.has(graphIds.item(kept))).toBe(true);
  });

  it('a scan draft made on a punch item that has gone is not offered; one on a live item is', async () => {
    const m = await site(false);
    const [live] = (await m.store.listSnags()).map((x) => x.issueKey);
    const [test] = await m.jira.createIssues('HL', 'Task', [{ summary: 'Test', description: '' }]);
    await m.store.putSnag({ ...(await m.store.getSnag(live))!, issueKey: test, cameBackAs: undefined, comebackOf: undefined });
    await m.svc.findContractors(admin, { trade: 'plumbing', defect: 'water at the shower base', issueKey: live });
    expect(((await m.svc.getScanDraft(admin)) as { data: { source?: string } }).data?.source).toBe(live);
    await m.svc.findContractors(admin, { trade: 'drywall', defect: 'crack by the window', issueKey: test });
    expect(((await m.svc.getScanDraft(admin)) as { data: { source?: string } }).data?.source).toBe(test);
    m.jira.issues.delete(test);
    expect(await m.svc.forgetDeleted(test)).toBe(true);
    expect(((await m.svc.getScanDraft(admin)) as { data: unknown }).data).toBeNull();
    // A Jira issue in view that is no punch item is not remembered: the draft is offered.
    await m.svc.findContractors(admin, { trade: 'drywall', defect: 'crack by the window', issueKey: 'HL-999' });
    expect(((await m.svc.getScanDraft(admin)) as { data: { source?: string } }).data).toMatchObject({ defect: 'crack by the window' });
  });

  it('a site with crew counts and door codes as the seed left them writes no settings for them', async () => {
    const m = await site(false);
    const before = await m.store.getSettings();
    await m.svc.resetDemo(admin, { from: 0, count: 5 });
    const after = await m.store.getSettings();
    expect([after.crewMusters, after.doorCodes]).toEqual([before.crewMusters, before.doorCodes]);
  });
});

// Live 17 Dec: neither owner unit the check opened (1204, 1401) could show "Is it fixed?" (both are being fixed). The
// unit the setup tip names has a proven repair waiting for its owner, on a fresh site and on one an older seed left.
import { OWNER_CONFIRM_UNIT } from '../src/seed/demodev';
describe('an owner can answer "Is it fixed?" on the unit the demo names', () => {
  it.each([false, true])('older site: %s', async (older) => {
    const m = await site(older);
    expect((await m.svc.setPersonaView(admin, { persona: 'tenant', unitId: OWNER_CONFIRM_UNIT })).ok).toBe(true);
    const v = await m.svc.tenantView(admin);
    if (!v.ok) throw new Error(JSON.stringify(v));
    expect(v.data.snags.filter((x) => x.canConfirm).length).toBeGreaterThanOrEqual(1);
  });
});
