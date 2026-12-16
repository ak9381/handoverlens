// The 17 Dec second competitor review (COMPETE-PERSONAS-17DEC-B): labels that say what a tap pays and holds, an honest
// comeback headline, one demo clock, the owner's date, the crew door code and agent activity totals.
import { describe, expect, it } from 'vitest';
import { claimLabels } from '../src/core/claim';
import { money } from '../src/core/bill';
import { makeService } from './helpers';

const me = { accountId: 'akash' };
const usd = (n: number) => money(n, 'USD');

async function demo() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}

describe('1. the claim buttons say what they pay and hold', () => {
  it('Accept pays the seen crew and the over-allowance piece; crew not seen stays held', () => {
    expect(claimLabels({ claimed: 5, unit: 'crew', seen: 3 }, { amount: 320, held: 640 }, usd)).toEqual({
      accept: 'Accept: pays 3 seen, $320 over allowance; $640 stays held until crew evidence',
      sendBack: 'Send back: $960 stays held',
    });
    expect(claimLabels({ claimed: 5, unit: 'crew', seen: 3 }, undefined, usd)).toEqual({ accept: 'Accept: pays 3 seen; 2 not seen stay held', sendBack: 'Send back' });
    expect(claimLabels({ claimed: 12, unit: 'kg grout' }, { amount: 40 }, usd).accept).toBe('Accept: pays $40 over allowance');
    expect(claimLabels({ claimed: 12, unit: 'kg grout' }, undefined, usd).accept).toBe('Accept 12 kg grout');
  });

  it("HL-10 step 6: the label's amounts are the bill rules' own, and Accept moves only the over-allowance piece", async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'qa' });
    const c = await m.svc.getSnagChain(me, { issueKey: 'HL-10' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    const rel = c.data.stages.find((s) => s.seq === 6)!.claimRelease!;
    expect(rel.amount).toBeGreaterThan(0);
    expect(rel.held).toBeGreaterThan(0);
    await m.svc.setActingRole(me, { role: 'approver' });
    const before = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Access delay' })).ok).toBe(true);
    await m.svc.setActingRole(me, { role: 'approver' });
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!before.ok || !after.ok) throw new Error('sheet');
    expect(Number((after.data.money.certified - before.data.money.certified).toFixed(2))).toBe(rel.amount);
    expect(after.data.money.byReason.not_seen).toBeGreaterThanOrEqual(rel.held!);
  });
});
