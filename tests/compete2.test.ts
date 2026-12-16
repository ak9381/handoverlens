// The 17 Dec competitor review: the claim check shows what Accept releases and keeps a reason when money moves.
import { describe, expect, it } from 'vitest';
import { overAllowance } from '../src/core/claim';
import { makeService } from './helpers';

const me = { accountId: 'akash' };

async function demo() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}

describe('1. the claim check: dollars on Accept, a reason above the allowance', () => {
  it('names what Accept releases from the bill rules, and that is what the sheet moves', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'qa' });
    const c = await m.svc.getSnagChain(me, { issueKey: 'HL-10' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    const st = c.data.stages.find((s) => s.seq === 6)!;
    expect(st.status).toBe('claim_pending');
    expect(st.claimRelease?.amount).toBeGreaterThan(0);
    await m.svc.setActingRole(me, { role: 'approver' });
    const before = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Extra area opened' })).ok).toBe(true);
    await m.svc.setActingRole(me, { role: 'approver' });
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!before.ok || !after.ok) throw new Error('sheet');
    expect(Number((after.data.money.certified - before.data.money.certified).toFixed(2))).toBe(st.claimRelease!.amount);
    // Crew not seen on site stays withheld until evidence is reviewed (holdpoint-labor-evidence-15dec).
    expect(after.data.money.byReason.not_seen).toBe(before.data.money.byReason.not_seen);
  });

  it('refuses Accept above the allowance without a reason; a chip is enough', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'qa' });
    const none = await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: ' ' });
    expect(!none.ok && none.error.code).toBe('VALIDATION');
    expect((await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Access delay' })).ok).toBe(true);
  });

  it('a contractor or owner never sees the release amount', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-10' });
    const c = await m.svc.getSnagChain(me, { issueKey: 'HL-10' });
    expect(c.ok && c.data.stages.some((s) => s.claimRelease)).toBe(false);
  });

  it('overAllowance: crew or material above the step, never a claim within it', () => {
    const step = { crewMax: 2, material: { name: 'Grout', unit: 'kg', max: 10 } } as never;
    expect(overAllowance(step, { crew: 3 } as never)).toBe(true);
    expect(overAllowance(step, { crew: 2, materialQty: 10 } as never)).toBe(false);
    expect(overAllowance(step, { crew: 2, materialQty: 10.5 } as never)).toBe(true);
    expect(overAllowance(undefined, { crew: 9 } as never)).toBe(false);
  });
});
