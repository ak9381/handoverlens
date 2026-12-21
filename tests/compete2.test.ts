// The 17 Dec competitor review: the claim check shows what Accept releases and keeps a reason when money moves.
import { describe, expect, it } from 'vitest';
import { overAllowance } from '../src/core/claim';
import { askDueDay, askLine, heldSentence } from '../src/core/crewMoney';
import { PROOF_ASK } from '../src/core/rules';
import { causeOf } from '../static/building/src/vpMath';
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

describe('5. the ask has a name and a due date, and no money moves', () => {
  it('the due day is PROOF_ASK working days after the ask (weekends skipped)', () => {
    expect(PROOF_ASK.workingDays).toBe(2);
    expect(askDueDay('2026-12-16')).toBe('2026-12-18');
    expect(askDueDay('2026-12-18')).toBe('2026-12-22');
    expect(askDueDay('2026-12-16', 5)).toBe('2026-12-23');
    expect(askLine({ askedOn: '2026-12-16', askDue: '2026-12-18', askedBy: 'Lee Park' }, 'AquaSeal')).toBe('Lee Park asked AquaSeal Dec 16. Due Dec 18.');
    expect(askLine({ askedOn: '2026-12-16', askDue: '2026-12-18', askLate: true }, 'AquaSeal')).toBe('Asked AquaSeal Dec 16. Late: was due Dec 18.');
    expect(heldSentence({ reason: 'proof_missing', amount: 650, seq: 6, askDue: '2026-12-18' })).toBe('$650 waits for the step 6 photo, due Dec 18');
  });

  it('the held piece names who asked and the due day, turns late after it, and the sheet totals never move', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'approver' });
    const before = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    const r = await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const piece = async () => {
      const s = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
      if (!s.ok || !before.ok) throw new Error('sheet');
      expect(s.data.sheet.totals).toEqual(before.data.sheet.totals);
      return s.data.money.units.flatMap((u) => u.pieces).find((p) => p.issueKey === 'HL-19' && p.reason === 'proof_missing')!;
    };
    const p = await piece();
    expect(p).toMatchObject({ askedOn: r.data.askedOn, askDue: askDueDay(r.data.askedOn) });
    expect(p.askedBy).toBeTruthy();
    expect(p.askLate).toBeUndefined();
    m.wait(6 * 24 * 3600_000);
    expect((await piece()).askLate).toBe(true);
    // The crew's job carries the due day too.
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-19' });
    const crew = await m.svc.crewMoney(me);
    expect(crew.ok && crew.data.jobs['HL-19'].pieces.find((x) => x.reason === 'proof_missing')?.askDue).toBe(askDueDay(r.data.askedOn));
  });
});

describe('2. the owner sees the next visit while the repair is open', () => {
  it('the crew access request is the next visit on the owner card, without the internal asked-on date', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect((await m.svc.needAccess(me, { issueKey: 'HL-3', when: 'Fri Dec 18, 9 to 11 am' })).ok).toBe(true);
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    const tv = await m.svc.tenantView(me);
    if (!tv.ok) throw new Error(JSON.stringify(tv));
    expect(tv.data.snags.find((s) => s.ref === 'HL-3')?.nextVisit).toBe('Fri Dec 18, 9 to 11 am');
    // Nothing else carries one.
    expect(tv.data.snags.filter((s) => s.nextVisit)).toHaveLength(1);
  });
});

describe('3. the VP: the cause under the sentence, the small sample said as a count', () => {
  const g = (stepNo: number, keys: string[]) => ({ procedureId: 'MS-WP-03', stepNo, stepName: 'Lay the mortar bed, retile, grout', keys });
  const base = (byStep: ReturnType<typeof g>[], n: number) => ({ contractors: [{ byStep }] as never, numbers: { comebacks: { n, text: '', sources: [] } } as never, discrepancies: [] });
  it('names the step most comebacks failed at, with the Rovo question; "most" only above half', () => {
    const c = causeOf(base([g(3, ['HL-25']), g(8, ['HL-19', 'HL-23', 'HL-24'])], 5));
    expect(c?.text).toBe('Most items that came back failed at step 8, lay the mortar bed, retile, grout (3 of 5).');
    expect(c?.ask).toMatch(/^Why did MS-WP-03 step 8 come back on HL-19, HL-23, HL-24/);
    // rovo.open sends the prompt at once: the button says it asks now.
    expect(c?.button).toBe('Ask Vera now: why does step 8 come back?');
    expect(causeOf(base([g(8, ['HL-19', 'HL-23'])], 5))?.text).toBe('2 of 5 items that came back failed at step 8, lay the mortar bed, retile, grout.');
    expect(causeOf(base([g(8, ['HL-19'])], 5))).toBeNull();
  });

  it('the seeded VP sentence says 5 of 8 (under 10 closed), with the cause and the question for Rovo', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'vp' as never });
    const r = await m.svc.getVpSummary(me, {});
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.rework.rate).toBe('5 of 8');
    expect(causeOf(r.data)?.ask).toBe('Why did MS-WP-03 step 8 come back on HL-19, HL-23 and HL-24, and who decided what on each? Cite the decisions.');
  });
});
