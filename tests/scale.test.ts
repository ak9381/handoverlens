// Scale inside Forge's 25 s resolver limit: a project with 500 punch items, 300 BOQ lines, a 150-line running bill and
// 90 days of musters. Each request is timed in memory and its store reads are counted (a list of n results counts as
// one read per page of 100, as a KVS query does). Reads, not CPU, are what cost time on a live site.
import { describe, expect, it } from 'vitest';
import type { BillSnapshot } from '../src/service/billing';
import { bigProject, measure } from './bigProject';

describe('scale: 500 punch items, 300 BOQ lines, a 150-line bill, 90 days of musters', () => {
  it('the bill check, a running bill sheet and the BOQ cards stay within a small read budget', async () => {
    const m = await bigProject();
    // The fixture is written straight to the store, as an install from before snapshots: Recalculate builds them once.
    const recalc = await measure(m.tally, () => m.svc.recalcBills(m.me, {}));
    expect(recalc.out.ok && recalc.out.data).toMatchObject({ workorders: 3, items: 500 });
    const bills = await measure(m.tally, () => m.svc.billStatement(m.me, {}));
    if (!bills.out.ok) throw new Error(JSON.stringify(bills.out));
    expect(bills.out.data.statements).toHaveLength(3);
    expect(bills.out.data.boq).toHaveLength(3);
    const sheet = await measure(m.tally, () => m.svc.runningBillSheet(m.me, { woId: 'WO-1', billNo: 'RA-1' }));
    if (!sheet.out.ok) throw new Error(JSON.stringify(sheet.out));
    expect(sheet.out.data.sheet.lines).toHaveLength(150);
    const boq = await measure(m.tally, () => m.svc.boqStatus(m.me, { woId: 'WO-1' }));
    expect(boq.out.ok).toBe(true);
    console.log(`scale reads: recalculate ${recalc.reads} (${recalc.ms.toFixed(0)} ms), bill check ${bills.reads} (${bills.ms.toFixed(0)} ms), RA-1 sheet ${sheet.reads} (${sheet.ms.toFixed(0)} ms), BOQ cards ${boq.reads} (${boq.ms.toFixed(0)} ms)`);
    expect(bills.reads).toBeLessThanOrEqual(20);
    expect(sheet.reads).toBeLessThanOrEqual(20);
    expect(boq.reads).toBeLessThanOrEqual(20);
    expect(bills.ms + sheet.ms + boq.ms).toBeLessThan(5000);
  }, 60_000);

  it('a write updates its work order snapshot in a few reads, and the snapshot matches a full recalculation', async () => {
    const m = await bigProject();
    await m.svc.recalcBills(m.me, {});
    await m.svc.setActingRole(m.me, { role: 'qa' });
    const muster = await measure(m.tally, () => m.svc.recordMuster(m.me, { woId: 'WO-1', headcount: 4 }));
    expect(muster.out.ok).toBe(true);
    // A step on HL-1 (WO-1) changes; the write path refreshes its part and WO-1's snapshot.
    const rec = (await m.base.listRecords('HL-1')).find((r) => r.seq === 6)!;
    await m.base.putRecord({ ...rec, crew: 7, claimFlag: 'over', claimDecision: 'accepted' });
    const write = await measure(m.tally, () => m.svc.publishGate('HL-1'));
    console.log(`scale reads on a write: muster ${muster.reads}, chain write ${write.reads}`);
    expect(muster.reads).toBeLessThanOrEqual(20);
    expect(write.reads).toBeLessThanOrEqual(20);
    const strip = (x?: BillSnapshot) => x && { ...x, at: '' };
    const snap = strip(await m.base.getBillSnapshot<BillSnapshot>('WO-1'));
    expect(snap?.statement.labour?.claimed).toBeGreaterThan(0);
    await m.svc.setActingRole(m.me, { role: 'approver' });
    await m.svc.recalcBills(m.me, { woId: 'WO-1' });
    expect(strip(await m.base.getBillSnapshot<BillSnapshot>('WO-1'))).toEqual(snap);
  }, 60_000);
});
