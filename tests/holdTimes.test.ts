// Every hold or cure time written in a procedure step is timed, not only one a procedure change tightened: the next step
// can't be recorded until it has run, and a timed last step holds Done (sign-off and Jira's validator) until it has run.
import { describe, expect, it } from 'vitest';
import { makeService, photo, procedure, sendVideo } from './helpers';
import { evaluateGate, holdBefore, shortGateMessage } from '../src/core/gate';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { PROCEDURES, SEED_SNAGS } from '../src/seed/demodev';
import type { FixPlan, Rca, Role, Snag, StageRecord } from '../src/core/types';

const WP = procedure('MS-WP-03');
const T0 = Date.parse('2026-12-10T15:00:00Z');
const at = (min: number) => new Date(T0 + min * 60_000).toISOString();
const snag: Snag = { issueKey: 'X-1', unitId: 'u', room: 'Bath', discipline: 'plumbing', rawText: 'x', state: 'in_progress', raisedBy: 'q', raisedAt: at(-600), woId: 'W' };
const rca: Rca = { issueKey: 'X-1', method: 'm', causeClass: 'workmanship', note: 'n', status: 'confirmed', recordedBy: 'c', recordedAt: at(-500), confirmedBy: 'q', confirmedAt: at(-400) };
// A plan whose last stage is the 24 h ponding test (step 7), as a page ending on a cure or flood test would be.
const plan: FixPlan = { issueKey: 'X-1', procedureId: 'MS-WP-03', pageId: WP.pageId, pageVersion: '3', proposedBy: 'q', proposalSource: 'user', status: 'approved', approvedBy: 'a', approvedAt: at(-300), stages: [{ seq: 1, stepId: 'MS-WP-03#7' }] };
const ponding = (min: number): StageRecord => ({ key: 'X-1#1#1', issueKey: 'X-1', seq: 1, attempt: 1, stepId: 'MS-WP-03#7', photoKey: 'p', pinRoom: 'Bath', recordedBy: 'c', recordedAt: at(min), pass: true, reading: 0.02, witnessBy: 'w', witnessAt: at(min + 30), witnessDecision: 'witnessed' });
const input = { snag, rca, plan, records: [ponding(0)], procedure: { ...WP, steps: WP.steps.filter((s) => s.stepNo === 7) } };

describe('a timed last step holds Done until its time has run', () => {
  it('an hour in, the gate refuses with the time left; after 24 h it allows', () => {
    const g = evaluateGate(input, { now: at(60) });
    expect(g.allowed).toBe(false);
    expect(g.missing).toEqual([expect.objectContaining({ code: 'HELD_TOO_SHORT', seq: 1, why: 'on its 24 h hold, 23.0 h left', citation: expect.objectContaining({ stepNo: 7 }) })]);
    expect(shortGateMessage('X-1', g)).toBe("Can't close X-1: step 1 on its 24 h hold, 23.0 h left. Open the punch item in SmartSnagFix.");
    expect(evaluateGate(input, { now: at(24 * 60 - 10) }).missing[0].why).toBe('on its 24 h hold, 10 min left');
    expect(evaluateGate(input, { now: at(24 * 60) }).allowed).toBe(true);
  });
  it('without the time now (the record path deciding the state), the chain counts as complete', () => {
    expect(evaluateGate(input).allowed).toBe(true);
  });
});

describe('the next step waits for the hold before it', () => {
  const full: FixPlan = { ...plan, stages: WP.steps.map((s, i) => ({ seq: i + 1, stepId: s.stepId })) };
  const rec = (seq: number, min: number): StageRecord => ({ key: `X-1#${seq}#1`, issueKey: 'X-1', seq, attempt: 1, stepId: `MS-WP-03#${seq}`, photoKey: 'p', pinRoom: 'Bath', recordedBy: 'c', recordedAt: at(min), pass: true });
  it('step 6 opens 15 min after the pressure test, step 8 24 h after the ponding test; untimed steps never wait', () => {
    const c = { snag, rca, plan: full, records: [rec(5, 0)], procedure: WP };
    expect(holdBefore(c, 6, at(10))).toEqual({ seq: 5, period: '15 min', left: '5 min', leftMs: 5 * 60_000 });
    expect(holdBefore(c, 6, at(15))).toBeUndefined();
    expect(holdBefore({ ...c, records: [rec(7, 0)] }, 8, at(60))).toMatchObject({ seq: 7, period: '24 h', left: '23.0 h' });
    expect(holdBefore({ ...c, records: [rec(3, 0)] }, 4, at(1))).toBeUndefined();
    expect(holdBefore(c, 1, at(0))).toBeUndefined();
  });
});

// ---------- the service: the record path, the sign-off and Jira's validator ----------
const me = { accountId: 'akash' };

async function setup() {
  const ctx = makeService({ waitHolds: false });
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role, issueKey?: string) => expect((await ctx.svc.setActingRole(me, { role, issueKey })).ok).toBe(true);
  return { ...ctx, as };
}

describe('on the service', () => {
  it('every DemoDev item satisfies its own hold times, so the demo data never holds itself', async () => {
    const { svc } = await setup();
    let timed = 0;
    for (let i = 1; i <= SEED_SNAGS.length; i++) {
      const r = await svc.getSnagChain(me, { issueKey: `HL-${i}` });
      if (!r.ok) continue;
      expect(r.data.gate.missing.filter((m) => m.code === 'HELD_TOO_SHORT'), `HL-${i}`).toEqual([]);
      if (r.data.stages.some((s) => s.record && s.step?.limit?.period)) timed++;
    }
    expect(timed).toBeGreaterThan(5);
  });

  it('a page whose last step is a 24 h cure: Ready to sign, but the witness and Jira are refused with the time left until it has run', async () => {
    const { svc, store, confluence, jira, as, wait } = await setup();
    // The approving engineer's page ends on a 24 h flood test of the finished floor (a test with a hold, like step 7).
    const pageId = (await store.getSettings()).procedurePageIds!['MS-WP-03'];
    const page = confluence.pages.get(pageId)!;
    const def = PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!;
    const last = { ...def.steps[7], name: 'Flood test the finished floor', kind: 'test' as const, witness: false, evidence: 'Photo of the marked water level at start and after 24 h', limit: { op: '<=' as const, value: 0.08, unit: 'in', period: '24 h' } };
    page.body = renderProcedurePage({ ...def, steps: [...def.steps.slice(0, 7), last] });
    const parsed = parseProcedurePage(page.body, { pageId, title: page.title, version: page.version, url: page.url });
    if (!parsed.ok) throw new Error(parsed.error);
    await store.putProcedureCache(parsed.procedure);

    await as('qa');
    const c = await svc.createSnag(me, { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Seepage at the shower wall joint, wall wet outside the bath' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    const key = c.data.issueKey;
    await as('contractor', key);
    expect((await svc.recordRca(me, { issueKey: key, method: 'opened up', causeClass: 'workmanship', note: 'Found on inspection', photoKey: await photo(svc, me, key, 'rca') })).ok).toBe(true);
    await as('qa');
    expect((await svc.reviewRca(me, { issueKey: key, decision: 'confirm', demoOverride: true })).ok).toBe(true);
    await as('approver');
    expect((await svc.reviewPlan(me, { issueKey: key, decision: 'approve', demoOverride: true })).ok).toBe(true);
    const readings: Record<number, number> = { 5: 0, 7: 0.02, 8: 0.01 };
    const rec = async (seq: number) => {
      await as('contractor', key);
      return svc.recordStage(me, { issueKey: key, seq, photoKey: await photo(svc, me, key, `s${seq}`), reading: readings[seq], crew: 1, materialQty: 1 });
    };
    const witness = async (seq: number) => {
      await as('contractor', key);
      await sendVideo(svc, me, key, seq);
      await as('qa');
      expect((await svc.witnessStage(me, { issueKey: key, seq, decision: 'witnessed', demoOverride: true })).ok).toBe(true);
    };
    for (let seq = 1; seq <= 5; seq++) expect((await rec(seq)).ok).toBe(true);
    // Step 6 stays locked until the site engineer approves step 5's video (the hold check has its own tests above).
    const locked = await rec(6);
    expect(!locked.ok && locked.error.message).toMatch(/locked/);
    await witness(5);
    wait(15 * 60_000);
    expect((await rec(6)).ok).toBe(true);
    expect((await rec(7)).ok).toBe(true);
    await witness(7);
    const early8 = await rec(8);
    expect(!early8.ok && early8.error.message).toMatch(/^Step 8 opens when step 7's 24 h hold has run: \d+\.\d h left\.$/);
    wait(24 * 3_600_000);
    expect((await rec(8)).ok).toBe(true);
    // A crew claim the rules sampled (1 in 5, by item and step) waits for someone on site to count it.
    const chain = await svc.getSnagChain(me, { issueKey: key });
    for (const st of chain.ok ? chain.data.stages.filter((x) => x.status === 'headcount_pending') : []) {
      await as('qa');
      expect((await svc.confirmCrew(me, { issueKey: key, seq: st.seq, crewSeen: 1, demoOverride: true })).ok).toBe(true);
    }
    expect((await store.getSnag(key))?.state).toBe('chain_complete');

    // The last step's own 24 h: the witness can't sign and Jira refuses Done, both with the time left.
    await as('qa');
    const sign = await svc.signAndClose(me, { issueKey: key, demoOverride: true });
    expect(!sign.ok && sign.error).toMatchObject({ code: 'GATE_BLOCKED', message: expect.stringMatching(/^Can't close .*: step 8 on its 24 h hold, 2\d\.\d h left\.$/) });
    const v = await svc.validateClose(key);
    expect(v).toEqual({ result: false, errorMessage: expect.stringMatching(/step 8 on its 24 h hold, 2\d\.\d h left\. Open the punch item in SmartSnagFix\.$/) });
    expect(await jira.transition(key, 'done')).toBe(false);
    const why = await svc.explainBlock(me, { issueKey: key });
    expect(why.ok && why.data.explanationText).toMatch(/Step 8, flood test the finished floor: on its 24 h hold, .* left\. \[MS-WP-03, step 8\]/);

    wait(24 * 3_600_000);
    expect((await svc.validateClose(key)).errorMessage).toMatch(/no site engineer has signed/);
    const signed = await svc.signAndClose(me, { issueKey: key, demoOverride: true });
    expect(signed.ok && signed.data.state).toBe('closed');
  });
});
