// Reset on a site an older seed loaded (one-atlas-armd, 15 Dec): the demo comes back as a fresh seed has it. Daily
// headcounts on, the story day's crew evidence waiting on QA with its trail on the bill, door codes on, and items
// deleted in Jira gone from the app and from Teamwork Graph, with the count said once.
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { CONNECTION_KEY } from '../src/service/graphSync';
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
  const old = older ? await makeOlderSite(svc, store, jira, admin) : { deleted: [], orphans: [] };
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
    items: (await m.store.listSnags()).length,
  };
}

describe('Reset the demo on a site an older seed loaded', () => {
  it('gives what a fresh site gives: headcount on, the evidence waiting on QA, the bill trail, the graph count', async () => {
    const fresh = await site(false);
    expect(await resetInBatches(fresh.run)).toBeNull();
    const want = await story(fresh);
    expect(want).toMatchObject({ doorCodes: true, headcountOn: true, canReview: true, story: { notSeen: 2, state: 'waiting', evidence: [['waiting', 5]] }, trail: ['waiting'], graphItems: 27, items: 27 });

    const m = await site(true);
    // Before: headcounts off, no evidence, three deleted items still here and five extra graph records.
    expect((await m.store.getSettings()).crewMusters).toBe(false);
    expect((await m.svc.graphStatus(admin)).ok && (await m.svc.graphStatus(admin) as { data: { items: number } }).data.items).toBe(32);
    const removed: number[] = [];
    expect(await resetInBatches(m.run, undefined, undefined, (n) => removed.push(n))).toBeNull();
    expect(removed).toEqual([5]);
    expect(await story(m)).toEqual(want);
    for (const k of [...m.old.deleted, ...m.old.orphans]) expect(await m.store.getMeta(`twg:item:${k}`)).toBeUndefined();
    // A second reset has nothing more to remove.
    removed.length = 0;
    expect(await resetInBatches(m.run, undefined, undefined, (n) => removed.push(n))).toBeNull();
    expect(removed).toEqual([]);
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

  it('a site with headcounts and door codes as the seed left them writes no settings for them', async () => {
    const m = await site(false);
    const before = await m.store.getSettings();
    await m.svc.resetDemo(admin, { from: 0, count: 5 });
    const after = await m.store.getSettings();
    expect([after.crewMusters, after.doorCodes]).toEqual([before.crewMusters, before.doorCodes]);
  });
});
