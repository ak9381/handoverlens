// "Watch the repair": the timeline from the chain and its audit rows (src/core/replay.ts), and who may read it.
// Values checked 14 Dec on the seeded demo: HL-14 (closed) came back as HL-19 (5 of 8 steps recorded).
import { describe, expect, it } from 'vitest';
import { buildReplay, chainKeys, impliedAudit, type Replay, type ReplayItem } from '../src/core/replay';
import { loadDemo, resetInBatches } from '../static/building/src/demoLoad';
import { demoPlanPoint, demoPlanRoomPoint } from '../src/seed/demoPlan';
import { makeService } from './helpers';

const me = { accountId: 'akash' };
const data = <T>(r: { ok: true; data: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data;
};
async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}
const BANNED = /[–—·]|\breal\b/i;

describe('chainKeys', () => {
  const snags = [
    { issueKey: 'HL-1', raisedAt: '2026-11-01' },
    { issueKey: 'HL-5', raisedAt: '2026-11-09', comebackOf: 'HL-2' },
    { issueKey: 'HL-2', raisedAt: '2026-11-05', comebackOf: 'HL-1' },
    { issueKey: 'HL-3', raisedAt: '2026-11-04' },
  ];
  it('runs from the first visit to the last comeback, from any item on the chain', () => {
    expect(chainKeys(snags, 'HL-2')).toEqual(['HL-1', 'HL-2', 'HL-5']);
    expect(chainKeys(snags, 'HL-5')).toEqual(['HL-1', 'HL-2', 'HL-5']);
    expect(chainKeys(snags, 'HL-3')).toEqual(['HL-3']);
    expect(chainKeys(snags, 'HL-9')).toEqual([]);
  });
  it('stops on a loop instead of running for ever', () => {
    expect(chainKeys([{ issueKey: 'A-1', raisedAt: '1', comebackOf: 'A-2' }, { issueKey: 'A-2', raisedAt: '2', comebackOf: 'A-1' }], 'A-1').sort()).toEqual(['A-1', 'A-2']);
  });
});

describe('buildReplay', () => {
  const item: ReplayItem = {
    snag: { issueKey: 'X-1', unitId: 'U', room: 'Bath', raisedAt: 't0', raisedBy: 'q', pinX: 2, pinY: 0.25 },
    audit: [
      { key: 'X-1#3', issueKey: 'X-1', at: '2026-01-01T03:00:00Z', actor: 'c:contractor', action: 'stage_witness_pending', detail: { seq: 5, stepId: 'P#5' } },
      { key: 'X-1#1', issueKey: 'X-1', at: '2026-01-01T01:00:00Z', actor: 'q:qa', action: 'raised' },
      { key: 'X-1#2', issueKey: 'X-1', at: '2026-01-01T02:00:00Z', actor: 'a:approver', action: 'plan_approved' },
      { key: 'X-1#4', issueKey: 'X-1', at: '2026-01-01T04:00:00Z', actor: 'q:qa', action: 'reviewer_notified' },
      { key: 'X-1#5', issueKey: 'X-1', at: '2026-01-01T05:00:00Z', actor: 'w:witness', action: 'signed' },
    ],
    records: [{ key: 'r', issueKey: 'X-1', seq: 5, attempt: 1, stepId: 'P#5', pinRoom: 'Bath', reading: 0, readingUnit: 'psi drop', recordedBy: 'c:contractor', recordedAt: '2026-01-01T03:00:00Z', pass: true, crew: 2, photoKey: 'ph' }],
    steps: [{ stepId: 'P#5', stepNo: 5, name: 'Pressure test', limit: { op: '<=', value: 1.5, unit: 'psi drop' } }],
  };
  const names: Record<string, string> = { 'q:qa': 'Paula Nash (the site engineer)', 'c:contractor': 'Ray Kim (contractor)', 'a:approver': 'Morgan Shaw (approver)', 'w:witness': 'Aaron Price (witness)' };
  it('sorts by time, leaves notices out and words a step as the caption says it', () => {
    const r = buildReplay('X-1', [item], { owner: false, nameOf: (a) => names[a] });
    expect(r.events.map((e) => [e.kind, e.state])).toEqual([['reported', 'open'], ['plan_approved', 'fixing'], ['step_recorded', 'fixing'], ['signed', 'proven']]);
    expect(r.events[2]).toMatchObject({ stepNo: 5, name: 'Pressure test', crew: 2, photoKey: 'ph', reading: '0 psi drop', limit: '1.5', label: "Ray Kim's crew of 2 recorded step 5: 0 psi drop, limit 1.5." });
    expect(r.events[0].label).toBe('Paula Nash reported it in the Bath.');
    expect(r.spots).toEqual([{ issueKey: 'X-1', room: 'Bath', x: 1, y: 0.25 }]);
  });
  it('an owner reads roles: no names, step names, readings or crew', () => {
    const r = buildReplay('X-1', [item], { owner: true, nameOf: (a) => names[a] });
    const text = JSON.stringify(r);
    for (const n of ['Paula', 'Ray', 'Morgan', 'Aaron', 'Pressure test', 'psi']) expect(text).not.toContain(n);
    expect(r.events.every((e) => e.crew === undefined && e.name === undefined && e.reading === undefined)).toBe(true);
    expect(r.events[2].label).toBe('The contractor recorded repair step 5 with a photo.');
    expect(r.events[3].label).toBe('The site engineer signed it off as proven.');
  });
});

describe('getItemReplay on the seeded demo', () => {
  it('HL-19 plays HL-14 to green, then "Came back as HL-19" turns it red, then amber', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const r = data(await m.svc.getItemReplay(me, { issueKey: 'HL-19' })) as Replay;
    expect(r.focus).toBe('HL-19');
    expect(r.unitId).toBe('A-13-1302');
    expect(r.spots.map((s) => s.issueKey)).toEqual(['HL-14', 'HL-19']);
    const at = r.events.map((e) => e.at);
    expect([...at].sort()).toEqual(at);
    const signed = r.events.findIndex((e) => e.kind === 'signed');
    const back = r.events.findIndex((e) => e.kind === 'came_back');
    expect(r.events[signed]).toMatchObject({ issueKey: 'HL-14', state: 'proven' });
    expect(r.events[back]).toMatchObject({ issueKey: 'HL-19', state: 'open', label: 'Came back as HL-19, so the spot is open again.' });
    expect(back).toBeGreaterThan(signed);
    expect(r.events.at(-1)!.state).toBe('fixing');
    expect(r.events.filter((e) => e.issueKey === 'HL-14' && e.kind === 'step_recorded')).toHaveLength(8);
    const s5 = r.events.find((e) => e.issueKey === 'HL-14' && e.kind === 'step_recorded' && e.stepNo === 5)!;
    expect(s5.label).toMatch(/^Ray Kim recorded step 5: 0 psi drop, limit 1\.5\.$/);
    expect(s5.photoKey).toBe('seed/HL-14/5/b');
    const s2 = r.events.find((e) => e.issueKey === 'HL-14' && e.stepNo === 2)!;
    expect(s2).toMatchObject({ crew: 2, label: "Ray Kim's crew of 2 recorded step 2." });
    for (const e of r.events) {
      expect(e.label).not.toMatch(BANNED);
      expect(e.label.split(' ').length).toBeGreaterThan(2);
    }
    // The same chain from the first visit.
    expect(data(await m.svc.getItemReplay(me, { issueKey: 'HL-14' })).events.length).toBe(r.events.length);
  });

  it('the owner of A-13-1302 reads roles only; another unit is refused', async () => {
    const m = await seeded();
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-13-1302' });
    const r = data(await m.svc.getItemReplay(me, { issueKey: 'HL-19' }));
    expect(JSON.stringify(r)).not.toMatch(/Paula|Ray Kim|Morgan|Aaron|workmanship|psi/);
    expect(r.events.some((e) => e.crew !== undefined)).toBe(false);
    const other = await m.svc.getItemReplay(me, { issueKey: 'HL-10' });
    expect(other.ok).toBe(false);
  });

  it('a contractor reads its own items only; no role at all is refused', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    expect((await m.svc.getItemReplay(me, { issueKey: 'HL-19' })).ok).toBe(true);
    await m.svc.setActingRole(me, { role: 'contractor', company: 'Finecraft Interiors' });
    expect((await m.svc.getItemReplay(me, { issueKey: 'HL-19' })).ok).toBe(false);
    expect((await m.svc.getItemReplay(me, { issueKey: 'HL-999' })).ok).toBe(false);
    // Outside demo mode an account with no role reads nothing.
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false });
    expect((await m.svc.getItemReplay({ accountId: 'nobody-here' }, { issueKey: 'HL-19' })).ok).toBe(false);
  });

  it('the crew portal replays the linked item, read only, for its own company', async () => {
    const m = await seeded();
    await m.jira.linkIssues('DCP-7', 'HL-19');
    const r = data(await m.svc.portalReplay(me, { requestKey: 'DCP-7' }));
    expect(r.focus).toBe('HL-19');
    expect((await m.svc.portalReplay(me, { requestKey: 'DCP-404' })).ok).toBe(false);
  });
});

describe('the unit model data', () => {
  it('the raise photo and a re-check with its photo are events', () => {
    const it0: ReplayItem = {
      snag: { issueKey: 'X-2', unitId: 'U', room: 'Bath', raisedAt: 't0', raisedBy: 'q', photoKey: 'raise-ph' },
      audit: [
        { key: 'X-2#1', issueKey: 'X-2', at: '2026-01-01T01:00:00Z', actor: 'q:qa', action: 'raised' },
        { key: 'X-2#2', issueKey: 'X-2', at: '2026-01-01T02:00:00Z', actor: 'q:qa', action: 'recheck_passed', detail: { photoKey: 'recheck-ph' } },
      ],
      records: [],
      steps: [],
    };
    const staff = buildReplay('X-2', [it0], { owner: false, nameOf: () => 'Paula Nash (the site engineer)' });
    expect(staff.events.map((e) => [e.kind, e.photoKey])).toEqual([['reported', 'raise-ph'], ['rechecked', 'recheck-ph']]);
    expect(staff.events[1].label).toBe('Paula Nash checked it again and found it fixed.');
    expect(buildReplay('X-2', [it0], { owner: true, nameOf: () => 'Paula Nash (the site engineer)' }).events[1].label).toBe('The site engineer checked it again and found it fixed.');
  });

  it('a pin dropped on the drawing comes back to the same spot in its room', () => {
    const at = demoPlanPoint('Bath', 0.3, 0.7, 'A')!;
    const back = demoPlanRoomPoint('Bath', at.x, at.y, 'A')!;
    expect(back.x).toBeCloseTo(0.3, 6);
    expect(back.y).toBeCloseTo(0.7, 6);
    expect(demoPlanRoomPoint('Garage', 0.5, 0.5, 'A')).toBeUndefined();
  });

  it('HL-19 carries every item in its unit as a marker, in its state now', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const r = data(await m.svc.getItemReplay(me, { issueKey: 'HL-19' }));
    expect(r.items!.map((i) => [i.issueKey, i.room, i.state])).toEqual([['HL-14', 'Bath', 'proven'], ['HL-19', 'Bath', 'fixing']]);
    for (const i of r.items!) expect(i.x >= 0 && i.x <= 1 && i.y >= 0 && i.y <= 1).toBe(true);
    expect(data(await m.svc.getUnitItems(me, { unitId: 'A-13-1302' })).items).toEqual(r.items);
  });

  it('the owner reads their own unit only; a contractor reads its own items only', async () => {
    const m = await seeded();
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-13-1302' });
    expect(data(await m.svc.getUnitItems(me, { unitId: 'A-13-1302' })).items.length).toBe(2);
    expect((await m.svc.getUnitItems(me, { unitId: 'A-12-1204' })).ok).toBe(false);
    await m.svc.setPersonaView(me, { persona: 'developer' });
    await m.svc.setActingRole(me, { role: 'contractor', company: 'Finecraft Interiors' });
    expect(data(await m.svc.getUnitItems(me, { unitId: 'A-13-1302' })).items).toEqual([]);
  });
});

describe('every seed path gives a full replay (live 15 Dec: HL-37 and HL-41 played only "reported")', () => {
  it('a demo loaded in parts on a fresh site and reset in batches replays every recorded step, witness and sign-off', async () => {
    const m = makeService();
    m.jiraAdmin.projects.clear();
    m.confluence.spaces = new Set();
    const run = (name: string, p: any) => (name === 'resetDemo' ? m.svc.resetDemo(me, p) : m.svc.setupDemoDev(me, p)) as never;
    expect((await loadDemo(run, () => undefined)).error).toBeUndefined();
    expect(await resetInBatches(run)).toBeNull();
    await m.svc.setActingRole(me, { role: 'qa' });
    const keys = (await m.store.getSettings()).seedKeys!;
    for (const k of keys) {
      const records = await m.store.listRecords(k);
      const r = data(await m.svc.getItemReplay(me, { issueKey: k })) as Replay;
      const mine = r.events.filter((e) => e.issueKey === k);
      expect(mine.filter((e) => e.kind === 'step_recorded').length, k).toBe(records.length);
      expect(mine.filter((e) => e.kind === 'witnessed').length, k).toBe(records.filter((x) => x.witnessDecision === 'witnessed').length);
      const sn = (await m.store.getSnag(k))!;
      if (sn.signedAt) expect(mine.some((e) => e.kind === 'signed'), k).toBe(true);
      // Nothing comes from the fallback on a freshly seeded item: the log has every row.
      const c = { snag: sn, audit: await m.store.listAudit(k), records, rca: await m.store.getRca(k), plan: await m.store.getPlan(k) };
      expect(impliedAudit(c), k).toEqual([]);
      expect(c.audit.filter((a) => /^stage_(verified|witness_pending|headcount_pending)$/.test(a.action)).every((a) => (a.detail as { recordKey?: string }).recordKey), k).toBe(true);
    }
  });

  it('an item seeded before the log had its rows (raised only) still plays from its records: proven, then came back', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const full = data(await m.svc.getItemReplay(me, { issueKey: 'HL-19' })) as Replay;
    // As production stored it on 14 Dec: only the raised rows.
    m.store.audits = m.store.audits.filter((a) => !['HL-14', 'HL-19'].includes(a.issueKey) || a.action === 'raised');
    const r = data(await m.svc.getItemReplay(me, { issueKey: 'HL-19' })) as Replay;
    const kinds = (x: Replay, k: string) => x.events.filter((e) => e.issueKey === k).map((e) => e.kind);
    expect(kinds(r, 'HL-14')).toEqual(kinds(full, 'HL-14'));
    expect(r.events.filter((e) => e.issueKey === 'HL-14' && e.kind === 'step_recorded')).toHaveLength(8);
    const signed = r.events.findIndex((e) => e.kind === 'signed');
    const back = r.events.findIndex((e) => e.kind === 'came_back');
    expect(r.events[signed].state).toBe('proven');
    expect(r.events[back]).toMatchObject({ issueKey: 'HL-19', state: 'open' });
    expect(back).toBeGreaterThan(signed);
    expect(r.events.at(-1)!.state).toBe('fixing');
    const s2 = r.events.find((e) => e.issueKey === 'HL-14' && e.stepNo === 2)!;
    expect(s2).toMatchObject({ crew: 2, label: "Ray Kim's crew of 2 recorded step 2." });
  });

  it('the fallback adds no second event when a live row and its record differ by a moment', () => {
    const rec = { key: 'r', issueKey: 'X-1', seq: 1, attempt: 1, stepId: 'P#1', pinRoom: 'Bath', recordedBy: 'c', recordedAt: '2026-01-01T03:00:00Z', pass: true };
    const audit = [{ key: 'a', issueKey: 'X-1', at: '2026-01-01T03:00:01Z', actor: 'c', action: 'stage_verified', detail: { seq: 1 } }, { key: 'b', issueKey: 'X-1', at: '2026-01-01T01:00:00Z', actor: 'q', action: 'raised' }];
    const snag = { issueKey: 'X-1', unitId: 'U', room: 'Bath', raisedAt: '2026-01-01T01:00:00Z', raisedBy: 'q' };
    expect(impliedAudit({ snag, audit, records: [rec] })).toEqual([]);
    // A reading outside the limit is logged as stage_rejected: not a second "recorded".
    const out = { ...rec, key: 'r0', pass: false, recordedAt: '2026-01-01T02:00:00Z' };
    expect(impliedAudit({ snag, audit: [...audit, { key: 'c', issueKey: 'X-1', at: '2026-01-01T02:00:00Z', actor: 'c', action: 'stage_rejected', detail: { seq: 1 } }], records: [out, rec] })).toEqual([]);
    expect(impliedAudit({ snag, audit: [], records: [out, rec] }).map((a) => a.action)).toEqual(['raised', 'stage_rejected', 'stage_verified']);
  });
});
