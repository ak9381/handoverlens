// Money on the tower: the pay application's dollars by unit and reason always sum back to the sheet's own totals.
import { describe, expect, it } from 'vitest';
import { moneyMap, reasonOf, type MoneyPiece } from '../src/core/moneyMap';
import { makeService } from './helpers';

const me = { accountId: 'akash' };
async function sheetOf(billNo: string) {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  await m.svc.setActingRole(me, { role: 'approver' });
  const r = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return { m, data: r.data };
}
const sum = (list: { amount: number }[]) => Number(list.reduce((n, p) => n + p.amount, 0).toFixed(2));

describe('money on the tower', () => {
  it('WO-113 Pay app #1: $11,681.60 billed is $1,521.60 proven and $10,160 held under four reasons', async () => {
    const { data } = await sheetOf('RA-1');
    const mm = data.money;
    expect(mm).toMatchObject({ billed: 11681.6, certified: 1521.6, hold: 10160 });
    expect(mm.byReason).toEqual({ proven: 1521.6, not_seen: 1440, over_allowance: 720, came_back: 3800, proof_missing: 4200, other: 0 });
    const pieces = mm.units.flatMap((u) => u.pieces);
    expect(sum(pieces)).toBe(mm.billed);
    expect(sum(pieces.filter((p) => p.reason !== 'proven'))).toBe(mm.hold);
    expect(mm.byReason.not_seen + mm.byReason.over_allowance + mm.byReason.came_back + mm.byReason.proof_missing).toBe(mm.hold);
    // Per line the pieces are the line's own amounts.
    for (const l of data.sheet.lines) {
      const mine = pieces.filter((p) => p.lineNo === l.no);
      expect(sum(mine.filter((p) => p.reason === 'proven'))).toBe(l.certifiedAmount);
      expect(sum(mine.filter((p) => p.reason !== 'proven'))).toBe(l.holdAmount);
    }
    // Every piece has a unit, and each unit's sums are its pieces'.
    expect(mm.units.every((u) => !!u.unitId)).toBe(true);
    for (const u of mm.units) expect([u.proven, u.held]).toEqual([sum(u.pieces.filter((p) => p.reason === 'proven')), sum(u.pieces.filter((p) => p.reason !== 'proven'))]);
    const by = (reason: MoneyPiece['reason']) => pieces.find((p) => p.reason === reason)!;
    // The demo's contractor already sent crew evidence: the $1,440 is still held, and it says QA has it to review.
    expect(by('not_seen')).toMatchObject({ amount: 1440, qty: 2, issueKey: 'HL-10', seq: 6, evidence: 'waiting' });
    expect(mm.evidenceWaiting).toBe(1440);
    expect(by('over_allowance')).toMatchObject({ amount: 720, qty: 1, issueKey: 'HL-10', seq: 6 });
    expect(by('came_back')).toMatchObject({ amount: 3800, issueKey: 'HL-14', opens: 'HL-19' });
    expect(by('proof_missing')).toMatchObject({ amount: 4200, issueKey: 'HL-19' });
    expect(by('proof_missing').seq).toBeGreaterThan(0);
    expect(by('came_back').unitId).toBe(by('proof_missing').unitId);
    expect(by('not_seen').unitId).not.toBe(by('came_back').unitId);
  });

  it('Pay app #2 (schedule of values and labor) also sums to its totals', async () => {
    const { data } = await sheetOf('RA-2');
    const pieces = data.money.units.flatMap((u) => u.pieces);
    expect(data.money).toMatchObject({ billed: 11820, certified: 620, hold: 11200 });
    expect(sum(pieces)).toBe(11820);
    expect(sum(Object.entries(data.money.byReason).map(([, amount]) => ({ amount })))).toBe(11820);
    // The measured area and its labor day sit on the unit where the membrane went on; the drain piping line names no unit.
    expect(data.money.units.map((u) => u.unitId)).toEqual(['A-14-1401', undefined]);
  });

  it('certifying changes no amount: the frozen sheet maps to the same dollars', async () => {
    const { m, data } = await sheetOf('RA-1');
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    expect(after.ok && after.data.money.byReason).toEqual(data.money.byReason);
  });

  it('a contractor never sees it and never certifies', async () => {
    const { m } = await sheetOf('RA-1');
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-10' });
    expect((await m.svc.certifyRunningBill(me, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(false);
  });

  it('splits a hold by the quantities in its reasons, cents to the last, and says when crew evidence waits on the site engineer', () => {
    expect(reasonOf('2 not seen on site')).toEqual({ reason: 'not_seen', qty: 2 });
    expect(reasonOf('1 came back as HL-19, held until it is proven')).toEqual({ reason: 'came_back', qty: 1, opens: 'HL-19' });
    expect(reasonOf('billed at $350 per person-day, your rate is $320')).toEqual({ reason: 'other', qty: 0 });
    const line = { no: 1, description: 'Labor', quantity: 3, unit: 'person-day', amount: 100, day: '2026-12-04', kind: 'labour' as const, proven: 0, certifiable: 0, difference: 3, reasons: ['1 not seen on site', '1 over allowance not accepted', '1 no crew count that day'], unitRate: 33.33, certifiableAmount: 0, certified: 0, certifiedAmount: 0, holdAmount: 100 };
    const sheet = { woId: 'W', contractor: 'C', billNo: 'RA-1', currency: 'USD', lines: [line, { ...line, no: 2, noRate: 'no rate' }], totals: { billed: 100, certifiable: 0, certified: 0, hold: 100 }, overrides: 0 };
    const day = { day: '2026-12-04', steps: [{ issueKey: 'HL-1', seq: 2 }], claimed: 3, certified: 0, notSeen: 1, overAllowance: 1, noMuster: false, evidence: [{ id: 'e1', notSeen: 1, photos: [], names: ['A'], at: '2026-12-05T10:00:00Z', channel: 'portal' as const, status: 'waiting' as const }] };
    const mm = moneyMap(sheet, { days: [day], rows: [], items: {} });
    expect(mm.units).toHaveLength(1);
    expect(mm.units[0].unitId).toBeUndefined();
    expect(mm.units[0].pieces.map((p) => [p.reason, p.amount])).toEqual([['not_seen', 33.33], ['over_allowance', 33.33], ['proof_missing', 33.34]]);
    expect(mm.units[0].pieces[0].evidence).toBe('waiting');
    expect([mm.evidenceWaiting, mm.byReason.not_seen + mm.byReason.over_allowance + mm.byReason.proof_missing]).toEqual([33.33, 100]);
  });
});
