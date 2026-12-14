// Contractor scorecard: per contractor and trade, counted from stored punch items and claims only.
// Small numbers stay counts ("1 of 3"), never a percentage. A comeback counts against whoever fixed the original.
import { describe, expect, it } from 'vitest';
import { billStatement } from '../src/core/bill';
import { comebackRate, scorecards } from '../src/core/scorecard';
import type { Snag, WorkOrder } from '../src/core/types';
import { SEED_SNAGS, WORK_ORDERS } from '../src/seed/demodev';
import { makeService } from './helpers';

const me = { accountId: 'akash' };
const key = (i: number) => `HL-${i + 1}`;
const COMEBACK = SEED_SNAGS.findIndex((s) => s.comebackOf !== undefined);

const wo = (woId: string, contractorName: string, discipline = 'plumbing'): WorkOrder => ({ woId, contractorName, trade: 'Plumbing', discipline, tower: 'A', floorFrom: 1, floorTo: 20 });
let n = 0;
const snag = (woId: string, p: Partial<Snag> = {}): Snag => ({ issueKey: `HL-${++n}`, unitId: 'A-01-101', room: 'Bath', discipline: 'plumbing', rawText: 'Leak', state: 'raised', raisedBy: 'qa', raisedAt: '2026-11-01T14:00:00.000Z', woId, ...p });
const closed = (woId: string, days: number, p: Partial<Snag> = {}) => snag(woId, { state: 'closed', signedAt: new Date(Date.parse('2026-11-01T14:00:00.000Z') + days * 86_400_000).toISOString(), ...p });

describe('scorecard (core)', () => {
  it('counts assigned, closed, comebacks and the median days to close; five or more closed shows a percentage', () => {
    const list = [closed('W1', 1), closed('W1', 2), closed('W1', 3), closed('W1', 4), closed('W1', 10), snag('W1')];
    list.push(snag('W1', { comebackOf: list[0].issueKey }));
    const [sc] = scorecards([wo('W1', 'Acme')], list, [], 'USD');
    expect(sc).toMatchObject({ contractor: 'Acme', assigned: 7, closed: 5, comebacks: [{ issueKey: list[6].issueKey, of: list[0].issueKey, unitId: 'A-01-101' }], comebackRate: '20%', medianDaysToClose: 3 });
    expect(sc.line).toBe('5 closed · 1 comeback (20%) · no claims over allowance');
  });

  it('under five closed: counts, not percentages', () => {
    const a = closed('W1', 2);
    const [sc] = scorecards([wo('W1', 'Acme')], [a, closed('W1', 4), closed('W1', 6), snag('W1', { comebackOf: a.issueKey })], [], 'USD');
    expect(sc.comebackRate).toBe('1 of 3');
    expect(sc.line).toContain('1 comeback (1 of 3)');
    expect(sc.line).not.toMatch(/%/);
  });

  it('a comeback counts against the contractor who fixed the original, not the one who fixes it again', () => {
    const orig = closed('W1', 2);
    const back = snag('W2', { comebackOf: orig.issueKey });
    const cards = scorecards([wo('W1', 'First'), wo('W2', 'Second')], [orig, back], [], 'USD');
    expect(cards.find((c) => c.contractor === 'First')!.comebacks).toEqual([{ issueKey: back.issueKey, of: orig.issueKey, unitId: 'A-01-101' }]);
    expect(cards.find((c) => c.contractor === 'Second')!.comebacks).toEqual([]);
  });

  it('claims over allowance by decision, and the withheld amount when the work order has rates', () => {
    const w = { ...wo('W1', 'Acme'), labourRate: 100 };
    const row = (seq: number, status: 'within' | 'waiting' | 'accepted' | 'sent_back', over: number) => ({ issueKey: 'HL-1', unitId: 'A', room: 'Bath', seq, recordedAt: '2026-11-02T00:00:00.000Z', status, crewClaimed: 2 + over, crewAccepted: status === 'accepted' ? 2 + over : 2, crewOver: status === 'accepted' ? 0 : over });
    const st = billStatement(w, [row(1, 'within', 0), row(2, 'accepted', 1), row(3, 'sent_back', 2), row(4, 'waiting', 1)]);
    const [sc] = scorecards([w], [snag('W1')], [st], 'USD');
    expect(sc).toMatchObject({ claimsOver: 3, claimsAccepted: 1, claimsSentBack: 1, claimsWaiting: 1, withheld: 300 });
    expect(sc.line).toContain('3 claims over allowance: 1 accepted, 1 sent back, 1 waiting');
    expect(sc.detail).toContain('$300 withheld');
    const [unpriced] = scorecards([wo('W1', 'Acme')], [snag('W1')], [billStatement(wo('W1', 'Acme'), [row(2, 'sent_back', 1)])], 'USD');
    expect(unpriced.withheld).toBeUndefined();
  });
});

async function seeded() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}

describe('contractor scorecard (service)', () => {
  it('seeded demo: AquaSeal plumbing counts from the stored items, with the seeded comeback', async () => {
    expect(COMEBACK).toBeGreaterThan(-1);
    const m = await seeded();
    const r = await m.svc.contractorScorecard(me, {});
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const aqua = r.data.cards.find((c) => c.contractor === 'AquaSeal Contractors' && c.discipline === 'plumbing')!;
    // The owner report waiting for QA triage is not assigned to anyone yet.
    const plumbing = SEED_SNAGS.filter((s) => s.discipline === 'plumbing' && !s.ownerReport);
    expect(aqua.woIds.sort()).toEqual(['WO-113', 'WO-114']);
    expect(aqua.assigned).toBe(plumbing.length);
    expect(aqua.closed).toBe(plumbing.filter((s) => s.target === 'closed').length);
    // Every plumbing comeback in the demo (the first, then the four the procedure change reads), in seed order.
    const backs = SEED_SNAGS.map((s, i) => ({ s, i })).filter(({ s }) => s.comebackOf !== undefined && s.discipline === 'plumbing');
    expect(aqua.comebacks).toEqual(backs.map(({ s, i }) => ({ issueKey: key(i), of: key(s.comebackOf!), unitId: s.unitId })));
    expect(aqua.comebackRate).toBe(comebackRate(backs.length, aqua.closed));
    expect(aqua).toMatchObject({ claimsOver: 1, claimsWaiting: 1, claimsAccepted: 0, claimsSentBack: 0 });
    expect(aqua.withheld).toBe(3 * WORK_ORDERS.find((w) => w.woId === 'WO-113')!.labourRate!);
    expect(aqua.medianDaysToClose).toBeGreaterThan(0);
    expect(r.data.ratesNote).toBe('Fictional demo rates');
    // Resolved on the server from a work order or a name.
    const volt = await m.svc.contractorScorecard(me, { woId: 'wo-121' });
    expect(volt.ok && volt.data.cards.map((c) => c.contractor)).toEqual(['VoltLine Electric']);
    const byName = await m.svc.contractorScorecard(me, { contractor: 'aquaseal' });
    expect(byName.ok && byName.data.cards.map((c) => c.contractor)).toEqual(['AquaSeal Contractors']);
    const none = await m.svc.contractorScorecard(me, { contractor: 'Nobody Ltd' });
    expect(!none.ok && none.error.code).toBe('NOT_FOUND');
  });

  it('the comeback is noted in its who-pays draft; who pays still comes from the rule table', async () => {
    const m = await seeded();
    const d = await m.svc.draftPayerFor(me, { issueKey: key(COMEBACK) });
    expect(d.ok && d.data).toMatchObject({ payerKind: 'fixer_own_cost', explanation: expect.stringContaining(`Comeback of ${key(SEED_SNAGS[COMEBACK].comebackOf!)}.`) });
  });

  it('a contractor sees only their own record; owners are refused', async () => {
    const m = await seeded();
    await m.svc.setActingRole(me, { role: 'contractor', company: 'AquaSeal Contractors' });
    const own = await m.svc.contractorScorecard(me, {});
    expect(own.ok && [...new Set(own.data.cards.map((c) => c.contractor))]).toEqual(['AquaSeal Contractors']);
    const other = await m.svc.contractorScorecard(me, { woId: 'WO-121' });
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    const owner = await m.svc.contractorScorecard(me, {});
    expect(!owner.ok && owner.error.code).toBe('FORBIDDEN_ROLE');
  });
});
