// QA marks the failed step of a comeback at triage: the input the grouping rules read on a real property.
import { describe, expect, it } from 'vitest';
import { cameBack, makeService, photo } from './helpers';
import type { Role } from '../src/core/types';

const me = { accountId: 'akash' };
const SEAL_WORDS = { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', comebackKeys: 'HL-19, HL-23, HL-24', reading: 'All three came back at the shower wall joint after retiling.' };

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role, issueKey?: string) => expect((await ctx.svc.setActingRole(me, { role, issueKey })).ok).toBe(true);
  return { ...ctx, as };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

describe('QA marks the failed step when a comeback is triaged', () => {
  it('the comeback waits for QA: it is not routed until QA picks a step of the pinned procedure and says why', async () => {
    const ctx = await setup();
    const { svc, store, as } = ctx;
    const key = await cameBack(ctx, 'A-05-0504', 'HL-8', 'The outlet is dead again');
    const back = await store.getSnag(key);
    expect(back).toMatchObject({ comebackOf: 'HL-8', triage: 'pending', lane: 'proven' });
    const raw = back!.rawText;
    // The contractor does not see it yet.
    await as('contractor', 'HL-8');
    const q = await svc.contractorQueue(me);
    expect(q.ok && JSON.stringify(q.data)).not.toContain(key);
    // The chain offers the steps of the version HL-8 pinned, for QA to pick from.
    await as('qa');
    const chain = await svc.getSnagChain(me, { issueKey: key });
    expect(chain.ok && chain.data.comeback).toMatchObject({ of: 'HL-8', procedureId: 'MS-EL-02', steps: expect.arrayContaining([{ stepId: 'MS-EL-02#4', stepNo: 4, name: 'Insulation resistance test' }]) });
    expect(chain.ok && chain.data.comeback?.steps).toHaveLength(7);
    expect(chain.ok && chain.data.waitingOn).toBe('QA: mark the step that failed');
    const accept = { issueKey: key, decision: 'accept' as const, discipline: 'electrical', room: 'Living' };
    const none = await svc.triageSnag(me, accept);
    expect(!none.ok && none.error.message).toMatch(/which step failed/);
    const msg = async (extra: object) => ((await svc.triageSnag(me, { ...accept, ...extra })) as { ok: false; error: { message: string } }).error.message;
    expect(await msg({ failedStep: 'MS-WP-03#5', failedReason: 'The test was skipped' })).toMatch(/not a step of MS-EL-02/);
    expect(await msg({ failedStep: '9', failedReason: 'The test was skipped' })).toMatch(/not a step of MS-EL-02/);
    expect(await msg({ failedStep: '4', failedReason: 'no' })).toMatch(/reason/);
    expect(await msg({ failedStep: '4', failedReason: 'x'.repeat(201) })).toMatch(/reason/);
    expect((await store.getSnag(key))!.triage).toBe('pending');
    await as('witness');
    expect(((await svc.triageSnag(me, { ...accept, failedStep: '4', failedReason: 'Insulation test read low' })) as { error: { code: string } }).error.code).toBe('FORBIDDEN_ROLE');
    // QA: step 4 by number, a short reason. Stored on the comeback, audited, the owner's words untouched.
    await as('qa');
    const ok = await svc.triageSnag(me, { ...accept, failedStep: '4', failedReason: '  Insulation test read low; the box was wet  ' });
    if (!ok.ok) throw new Error(JSON.stringify(ok));
    const after = (await store.getSnag(key))!;
    expect(after).toMatchObject({ triage: 'accepted', rawText: raw, woId: 'WO-121' });
    expect((await store.getMeta<Record<string, unknown>>('comebackSteps'))![key]).toMatchObject({ stepId: 'MS-EL-02#4', note: 'Insulation test read low; the box was wet', by: 'akash:qa', at: expect.any(String) });
    expect((await store.listAudit(key)).find((a) => a.action === 'comeback_step_marked')).toMatchObject({ actor: 'akash:qa', detail: { stepId: 'MS-EL-02#4', reason: 'Insulation test read low; the box was wet' } });
    const marked = await svc.getSnagChain(me, { issueKey: key });
    expect(marked.ok && marked.data.comeback?.marked).toMatchObject({ stepId: 'MS-EL-02#4', stepNo: 4, name: 'Insulation resistance test', note: 'Insulation test read low; the box was wet' });
    // It feeds the grouping rules: MS-EL-02 now has this one at step 4 and the seeded decoy at step 5.
    const pat = await svc.comebackPatterns(me, { procedure: 'MS-EL-02' });
    expect(pat.ok && pat.data.procedures[0].groups.map((g) => [g.stepNo, g.comebacks.map((c) => c.issueKey)])).toEqual([[4, [key]], [5, ['HL-26']]]);
    expect(pat.ok && pat.data.procedures[0].groups[0].comebacks[0]).toMatchObject({ ownerWords: raw, note: 'Insulation test read low; the box was wet', comebackOf: 'HL-8' });
  });

  it("Reset DemoDev puts the seeded marks back and keeps QA's marks on comebacks raised on this site", async () => {
    const ctx = await setup();
    const { svc, store, as } = ctx;
    const key = await cameBack(ctx, 'A-05-0504', 'HL-8', 'The outlet is dead again');
    await as('qa');
    expect((await svc.triageSnag(me, { issueKey: key, decision: 'accept', discipline: 'electrical', room: 'Living', failedStep: '4', failedReason: 'Insulation test read low' })).ok).toBe(true);
    expect((await svc.resetDemo(me)).ok).toBe(true);
    const marks = (await store.getMeta<Record<string, { stepId: string }>>('comebackSteps'))!;
    expect(marks[key]).toMatchObject({ stepId: 'MS-EL-02#4' });
    expect(marks['HL-19']).toMatchObject({ stepId: 'MS-WP-03#8' });
  });

  it('the step must be in the version the original item pinned, not a step added later', async () => {
    const ctx = await setup();
    const { svc, as } = ctx;
    await as('qa');
    const d = await svc.proposeProcedureChange(me, SEAL_WORDS);
    if (!d.ok) throw new Error(JSON.stringify(d));
    const other = { accountId: 'meera-real' };
    await svc.setActingRole(other, { role: 'approver' });
    expect((await svc.decideProcedureChange(other, { id: d.data.id, decision: 'approve' })).ok).toBe(true);
    // HL-1 closed on the 8-step version: step 9 did not exist for it.
    const key = await cameBack(ctx, 'A-03-0302', 'HL-1', 'Drain leaks again');
    await as('qa');
    const accept = { issueKey: key, decision: 'accept' as const, discipline: 'plumbing', room: 'Bath' };
    const late = await svc.triageSnag(me, { ...accept, failedStep: 'MS-WP-03#9', failedReason: 'Joint not sealed' });
    expect(!late.ok && late.error.message).toMatch(/not a step of MS-WP-03/);
    expect((await svc.triageSnag(me, { ...accept, failedStep: 'MS-WP-03#5', failedReason: 'Pressure test held too short' })).ok).toBe(true);
  });

  it('a comeback of an item with no procedure (a quick fix) is accepted without a step', async () => {
    const ctx = await setup();
    const { svc, store, as } = ctx;
    await as('qa');
    const quick = await svc.createSnag(me, { unitId: 'A-12-1202', room: 'Living', discipline: 'architectural', rawText: 'Scuffed paint by the door frame' });
    if (!quick.ok) throw new Error(JSON.stringify(quick));
    const k = quick.data.issueKey;
    await as('contractor', k);
    expect((await svc.recordStage(me, { issueKey: k, seq: 1, photoKey: await photo(svc, me, k, 'q1') })).ok).toBe(true);
    const qa2 = { accountId: 'qa-2' };
    await svc.setActingRole(qa2, { role: 'witness' });
    expect((await svc.signAndClose(qa2, { issueKey: k })).ok).toBe(true);
    const key = await cameBack(ctx, 'A-12-1202', k, 'Scuffed again');
    await as('qa');
    const chain = await svc.getSnagChain(me, { issueKey: key });
    expect(chain.ok && chain.data.comeback).toMatchObject({ of: k, steps: [] });
    expect((await svc.triageSnag(me, { issueKey: key, decision: 'accept', discipline: 'architectural', room: 'Living' })).ok).toBe(true);
    expect((await store.getMeta<Record<string, unknown>>('comebackSteps'))?.[key]).toBeUndefined();
  });
});
