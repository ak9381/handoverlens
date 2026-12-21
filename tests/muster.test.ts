// Daily crew muster: the site engineer's headcount per work order per day. Labour on the bill check is the lower of
// the crew claimed that day and the crew seen on site; a day with no muster certifies nothing, and says so.
import { describe, expect, it } from 'vitest';
import { labourDayLine, labourDays, siteDay, checkMuster, type Muster } from '../src/core/muster';
import { billStatement, type BillRow } from '../src/core/bill';
import type { WorkOrder } from '../src/core/types';
import { SEED_SNAGS } from '../src/seed/demodev';
import { jpeg, makeService } from './helpers';

const me = { accountId: 'akash' };
const VARIANCE = `HL-${SEED_SNAGS.findIndex((s) => s.claim) + 1}`;
const row = (r: Partial<BillRow>): BillRow => ({ issueKey: 'HL-1', unitId: 'A-01-101', room: 'Bath', seq: 1, day: '2026-12-01', recordedAt: '2026-12-01T14:00:00.000Z', status: 'within', ...r });
const muster = (day: string, headcount: number, woId = 'WO-1'): Muster => ({ key: `${woId}#${day}`, woId, day, headcount, recordedBy: 'qa', recordedAt: `${day}T13:00:00.000Z` });
const wo: WorkOrder = { woId: 'WO-1', contractorName: 'Acme', trade: 'Plumbing', discipline: 'plumbing', tower: 'A', floorFrom: 1, floorTo: 2, labourRate: 300 };

describe('labour by day (core)', () => {
  it('certified is the lower of claimed and seen on site, and within the allowance unless accepted', () => {
    const waiting = row({ crewClaimed: 5, crewAllowed: 2, crewAccepted: 2, crewOver: 3, status: 'waiting' });
    const [d] = labourDays([waiting], [muster('2026-12-01', 3)]);
    expect(d).toMatchObject({ day: '2026-12-01', claimed: 5, seen: 3, certified: 2, notSeen: 2, overAllowance: 1, noMuster: false });
    const [acc] = labourDays([{ ...waiting, crewAccepted: 5, crewOver: 0, status: 'accepted' }], [muster('2026-12-01', 3)]);
    expect(acc).toMatchObject({ claimed: 5, seen: 3, certified: 3, notSeen: 2, overAllowance: 0 });
    // Two steps the same day add up; the muster caps them.
    const [two] = labourDays([row({ crewClaimed: 2, crewAccepted: 2 }), row({ seq: 2, crewClaimed: 2, crewAccepted: 2 })], [muster('2026-12-01', 3)]);
    expect(two).toMatchObject({ claimed: 4, seen: 3, certified: 3, notSeen: 1 });
    expect(two.steps).toEqual([{ issueKey: 'HL-1', seq: 1 }, { issueKey: 'HL-1', seq: 2 }]);
  });

  it('a day with steps and no muster is not certified, and is labelled', () => {
    const [d] = labourDays([row({ crewClaimed: 2, crewAccepted: 2 })], []);
    expect(d).toMatchObject({ claimed: 2, certified: 0, noMuster: true });
    expect(d.seen).toBeUndefined();
    const s = billStatement(wo, [row({ crewClaimed: 2, crewAccepted: 2 })], {}, 'USD', []);
    expect(s.labour).toMatchObject({ claimed: 2, certified: 0, noMuster: 2 });
    expect(s.amounts).toMatchObject({ claimed: 600, certified: 0, withheld: 600 });
    // Step rows carry no labour amount when labour is by day (no double count).
    expect(s.rows[0].claimedAmount).toBeUndefined();
  });

  it('musters off: the old fallback, each step is one day of its crew', () => {
    const s = billStatement(wo, [row({ crewClaimed: 2, crewAccepted: 2 })]);
    expect(s.labour).toBeUndefined();
    expect(s.rows[0].claimedAmount).toBe(600);
  });

  it('the site day follows the rules time zone; crew count is a whole number', () => {
    expect(siteDay('2026-12-02T03:00:00.000Z', 'America/Chicago')).toBe('2026-12-01');
    expect(siteDay('2026-12-02T03:00:00.000Z', 'UTC')).toBe('2026-12-02');
    expect(checkMuster({ headcount: 3 })).toEqual({ ok: true, headcount: 3 });
    expect(checkMuster({ headcount: 0 }).ok).toBe(true);
    expect(checkMuster({ headcount: 2.5 }).ok).toBe(false);
    expect(checkMuster({ headcount: '' }).ok).toBe(false);
    expect(checkMuster({ headcount: 1, names: 'Sam, Lee' }).ok).toBe(false);
    expect(checkMuster({ headcount: 2, names: 'Sam, Lee' })).toEqual({ ok: true, headcount: 2, names: ['Sam', 'Lee'] });
  });
});

async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}
async function wo113(m: ReturnType<typeof makeService>) {
  const r = await m.svc.billStatement(me, { woId: 'WO-113' });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r.data.statements[0];
}

describe('crew muster (service)', () => {
  it('the demo: HL-10 step 6 day reads claimed 5, seen on site 3, allowance 2; certified 2 until an engineer accepts, then 3', async () => {
    const m = await seeded();
    const s = await wo113(m);
    const day = s.labour!.days.find((d) => d.steps.some((x) => x.issueKey === VARIANCE && x.seq === 6))!;
    expect(day).toMatchObject({ claimed: 5, seen: 3, certified: 2, notSeen: 2, overAllowance: 1, noMuster: false });
    expect(s.rows.find((r) => r.issueKey === VARIANCE && r.seq === 6)).toMatchObject({ crewClaimed: 5, crewAllowed: 2, status: 'waiting' });
    // Every other seeded day was mustered honestly: only that day holds money.
    expect(s.labour!.days.filter((d) => d !== day).every((d) => !d.noMuster && d.certified === d.claimed)).toBe(true);
    expect(day.withheldAmount).toBe(3 * 320);
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand to carry tiles' })).ok).toBe(true);
    const after = (await wo113(m)).labour!.days.find((d) => d.day === day.day)!;
    expect(after).toMatchObject({ claimed: 5, seen: 3, certified: 3, notSeen: 2, overAllowance: 0, withheldAmount: 2 * 320 });
  });

  it('The site engineer records today\'s crew count; one per work order per day, an edit keeps the earlier value and an audit entry', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const today = await m.svc.musterToday(me);
    expect(today.ok && today.data.rows.map((r) => r.woId)).toContain('WO-113');
    const a = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 4, names: ['Sam', 'Lee'] });
    expect(a.ok && a.data.muster).toMatchObject({ woId: 'WO-113', headcount: 4, names: ['Sam', 'Lee'] });
    const b = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 3 });
    expect(b.ok && b.data.muster).toMatchObject({ headcount: 3, edits: [{ headcount: 4, names: ['Sam', 'Lee'] }] });
    const all = (await m.store.listMusters('WO-113')).filter((x) => a.ok && x.day === a.data.muster.day);
    expect(all).toHaveLength(1);
    expect((await m.store.listAudit('muster:WO-113')).map((x) => x.action)).toEqual(['muster_recorded', 'muster_edited']);
    const row = (await m.svc.musterToday(me));
    expect(row.ok && row.data.rows.find((r) => r.woId === 'WO-113')?.muster).toMatchObject({ headcount: 3, edits: 1 });
    // Server time decides the day; the payload can't pick another one.
    const sneaky = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 9, day: '2020-01-01' } as never);
    expect(sneaky.ok && sneaky.data.muster.day).toBe(a.ok && a.data.muster.day);
  });

  it('a contractor can never record a muster; an approver is told the site engineer does it; bad input is refused', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const c = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 9 });
    expect(!c.ok && c.error.code).toBe('FORBIDDEN_ROLE');
    expect(!c.ok && c.error.message).toMatch(/contractor can't record/);
    expect((await m.svc.musterToday(me)).ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 3 })).ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'qa' });
    const bad = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: -1 });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    const none = await m.svc.recordMuster(me, { woId: 'WO-999', headcount: 1 });
    expect(!none.ok && none.error.code).toBe('NOT_FOUND');
  });

  it('owners never see or write musters', async () => {
    const m = await seeded();
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    const r = await m.svc.musterToday(me);
    expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
    expect(JSON.stringify(r)).not.toMatch(/AquaSeal|"headcount":/);
    const w = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 3 });
    expect(!w.ok && w.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('a Jira admin turns musters off: labour falls back to one day per step', async () => {
    const m = await seeded();
    expect((await m.svc.setMusters(me, { on: false })).ok).toBe(true);
    const s = await wo113(m);
    expect(s.labour).toBeUndefined();
    expect(s.rows.find((r) => r.issueKey === VARIANCE && r.seq === 6)!.withheldAmount).toBe(3 * 320);
    m.jira.admins = new Set();
    expect((await m.svc.setMusters(me, { on: true })).ok).toBe(false);
  });

  it('the phone card is pre-filled: the last count before today (yesterday), else the crew claimed today, else 0; a saved count wins', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const t0 = await m.svc.musterToday(me);
    if (!t0.ok) throw new Error('musterToday');
    const day = t0.data.day;
    const yesterday = new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const [a, b] = t0.data.rows;
    await m.store.putMuster({ key: `${a.woId}#${yesterday}`, woId: a.woId, day: yesterday, headcount: 4, recordedBy: 'qa', recordedAt: `${yesterday}T13:00:00.000Z` });
    const t1 = await m.svc.musterToday(me);
    const rowOf = (r: typeof t1, woId: string) => (r.ok ? r.data.rows.find((x) => x.woId === woId)! : undefined);
    expect(rowOf(t1, a.woId)?.suggest).toBe(4);
    expect(typeof rowOf(t1, b.woId)?.suggest).toBe('number');
    expect(rowOf(t1, b.woId)?.suggest).toBeGreaterThanOrEqual(0);
    await m.svc.recordMuster(me, { woId: a.woId, headcount: 6 });
    expect(rowOf(await m.svc.musterToday(me), a.woId)?.suggest).toBe(6);
  });

  it('a muster photo is kept once per muster and shows on the bill check day', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const r = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 2, dataUrl: jpeg('crew') });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.muster.photoKey).toBe(`muster/WO-113/${r.data.muster.day}`);
    expect(await m.store.getPhoto(r.data.muster.photoKey!)).toBe(jpeg('crew'));
    const today = await m.svc.musterToday(me);
    expect(today.ok && today.data.rows.find((x) => x.woId === 'WO-113')?.muster?.photo).toBe(true);
    // Saved again without a photo: the photo stays.
    const again = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 3 });
    expect(again.ok && again.data.muster.photoKey).toBe(r.data.muster.photoKey);
    const bad = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 3, dataUrl: 'data:text/plain;base64,aGk=' });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
  });
});

describe('labour day muster photo (core)', () => {
  it('a day carries the muster photo key when the muster has one', () => {
    const [d] = labourDays([row({ crewClaimed: 2, crewAccepted: 2 })], [{ ...muster('2026-12-01', 2), photoKey: 'muster/WO-1/2026-12-01' }]);
    expect(d.musterPhoto).toBe('muster/WO-1/2026-12-01');
    const [e] = labourDays([row({ crewClaimed: 2, crewAccepted: 2 })], [muster('2026-12-01', 2)]);
    expect(e.musterPhoto).toBeUndefined();
  });
});

describe('named roster', () => {
  it('names typed once become the work order roster; ticking names sets who was there; phones stay with site staff', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'qa' });
    const first = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 3, names: ['Sam', 'Lee', 'Ana'], add: [{ name: 'Sam', phone: '+1 555 0100' }, { name: 'Lee' }, { name: 'Ana' }] });
    expect(first.ok).toBe(true);
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')?.roster).toEqual([{ name: 'Sam', phone: '15550100' }, { name: 'Lee' }, { name: 'Ana' }]);
    const today = await m.svc.musterToday(me);
    const row = today.ok ? today.data.rows.find((r) => r.woId === 'WO-113') : undefined;
    expect(row?.roster).toEqual(['Sam', 'Lee', 'Ana']);
    expect(JSON.stringify(today)).not.toContain('15550100');
    // A bad phone is refused; a name ticked that is not on the roster joins it.
    expect((await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 1, names: ['Kim'], add: [{ name: 'Kim', phone: 'call me' }] })).ok).toBe(false);
    const national = await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 1, names: ['Kim'], add: [{ name: 'Kim', phone: '555 555 0100' }] });
    expect(!national.ok && national.error.message).toBe('Add the country code, e.g. +1 555 555 0100');
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')?.roster?.some((x) => x.name === 'Kim')).toBe(false);
    expect((await m.svc.recordMuster(me, { woId: 'WO-113', headcount: 2, names: ['Sam', 'Kim'], add: [{ name: 'kim' }] })).ok).toBe(true);
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')?.roster?.map((x) => x.name)).toEqual(['Sam', 'Lee', 'Ana', 'kim']);
    // Contractors never see the roster's phones on a punch item.
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    const chain = await m.svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(JSON.stringify(chain)).not.toContain('15550100');
  });

  it('the bill shows how many of the crew on site were named', async () => {
    const m = await seeded();
    const before = await wo113(m);
    const day = before.labour!.days.find((d) => d.claimed === 5)!;
    const mu = (await m.store.listMusters('WO-113')).find((x) => x.day === day.day)!;
    await m.store.putMuster({ ...mu, names: ['Sam', 'Lee', 'Ana'] });
    await m.svc.recalcBills(me, { woId: 'WO-113' });
    const after = (await wo113(m)).labour!.days.find((d) => d.day === day.day)!;
    expect(after.named).toBe(3);
    expect(labourDayLine(after)).toBe('claimed 5, seen on site 3, 3 named, procedure allows 2');
  });
});
