// A comeback QA routes to a different work order still counts against the contractor who fixed the original, and
// holds the original's lump sum on the original work order's pay application, not on the other one.
import { describe, expect, it } from 'vitest';
import { cameBack, makeService } from './helpers';

const me = { accountId: 'akash' };
const LUMP = (issueKey: string, amount: number) => ({ description: `Leak repair, first visit (lump sum) ${issueKey}`, quantity: 1, unit: 'item', rate: amount, amount, issueKey });

/** HL-1 (AquaSeal, WO-114) comes back; QA finds the tile around it is the problem and routes it to Finecraft (WO-111). */
async function routedElsewhere() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  const key = await cameBack(m, 'A-03-0302', 'HL-1', 'Water at the threshold again');
  await m.svc.setActingRole(me, { role: 'qa' });
  const t = await m.svc.triageSnag(me, { issueKey: key, decision: 'accept', discipline: 'architectural', room: 'Bath', failedStep: '8', failedReason: 'Threshold tile was set loose and let water past' });
  if (!t.ok) throw new Error(JSON.stringify(t));
  expect(t.data.woId).toBe('WO-111');
  await m.svc.setActingRole(me, { role: 'approver' });
  return { ...m, key };
}

describe('the bill sees comebacks across work orders', () => {
  it("the original's work order: its lump sum is held while the comeback on another work order is open", async () => {
    const m = await routedElsewhere();
    expect((await m.svc.importRunningBill(me, { woId: 'WO-114', billNo: 'RA-1', lines: [LUMP('HL-1', 400)] })).ok).toBe(true);
    const r = await m.svc.runningBillSheet(me, { woId: 'WO-114', billNo: 'RA-1' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.sheet.lines[0]).toMatchObject({ issueKey: 'HL-1', kind: 'item', certifiable: 0, holdAmount: 400, reasons: [`1 came back as ${m.key}, held until it is proven`] });
    // It counts on AquaSeal's record, not on Finecraft's, though Finecraft now fixes it.
    const cards = await m.svc.contractorScorecard(me, {});
    if (!cards.ok) throw new Error(JSON.stringify(cards));
    expect(cards.data.cards.find((c) => c.contractor === 'AquaSeal Contractors' && c.discipline === 'plumbing')!.comebacks).toContainEqual({ issueKey: m.key, of: 'HL-1', unitId: 'A-03-0302' });
    expect(cards.data.cards.filter((c) => c.contractor === 'Finecraft Interiors').flatMap((c) => c.comebacks)).toEqual([]);
  });

  it('the work order it was routed to: its own items are not held by it, and the comeback is billed there as its own item', async () => {
    const m = await routedElsewhere();
    // Finecraft bills a closed item of its own and the comeback it now fixes.
    expect((await m.svc.importRunningBill(me, { woId: 'WO-111', billNo: 'RA-1', lines: [LUMP(m.key, 300)] })).ok).toBe(true);
    const r = await m.svc.runningBillSheet(me, { woId: 'WO-111', billNo: 'RA-1' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.sheet.lines[0]).toMatchObject({ issueKey: m.key, kind: 'item', certifiable: 0, reasons: ['1 step not verified'] });
    expect(r.data.sheet.lines[0].reasons.join(' ')).not.toMatch(/came back/);
  });

  it('once the comeback is rejected at triage (not a defect) nothing is held', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const key = await cameBack(m, 'A-03-0302', 'HL-1', 'Water at the threshold again');
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.triageSnag(me, { issueKey: key, decision: 'reject', reason: 'Checked on site: no defect found.' })).ok).toBe(true);
    await m.svc.setActingRole(me, { role: 'approver' });
    expect((await m.svc.importRunningBill(me, { woId: 'WO-114', billNo: 'RA-1', lines: [LUMP('HL-1', 400)] })).ok).toBe(true);
    const r = await m.svc.runningBillSheet(me, { woId: 'WO-114', billNo: 'RA-1' });
    expect(r.ok && r.data.sheet.lines[0]).toMatchObject({ certifiable: 1, holdAmount: 0 });
    const cards = await m.svc.contractorScorecard(me, { woId: 'WO-114' });
    expect(cards.ok && cards.data.cards[0].comebacks.map((c) => c.issueKey)).not.toContain(key);
  });
});
