// QA corrects the failed step marked on a comeback after triage: a new mark with a reason, the old one kept in the
// mark's history and the audit, the grouping rules on the new mark, and nobody told again.
import { describe, expect, it } from 'vitest';
import { cameBack, makeService } from './helpers';
import type { Role } from '../src/core/types';

const me = { accountId: 'akash' };
const other = { accountId: 'meera-real' };
const WHY = 'Opened again: the grout at the joint had cracked; the AC pan above was dry';

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role, issueKey?: string) => expect((await ctx.svc.setActingRole(me, { role, issueKey })).ok).toBe(true);
  await ctx.svc.setActingRole(other, { role: 'approver' });
  return { ...ctx, as };
}
const groups = async (ctx: Awaited<ReturnType<typeof setup>>) => {
  const pat = await ctx.svc.comebackPatterns(me, { procedure: 'MS-WP-03' });
  if (!pat.ok) throw new Error(JSON.stringify(pat));
  return pat.data.procedures[0].groups.map((g) => [g.stepNo, g.comebacks.map((c) => c.issueKey), g.common]);
};

describe('The site engineer corrects a failed-step mark after triage', () => {
  it('HL-25 moves from step 3 to step 8: the old mark stays in history and the audit, the groups follow, nothing else moves', async () => {
    const ctx = await setup();
    const { svc, store, jira, as } = ctx;
    expect(await groups(ctx)).toEqual([[8, ['HL-19', 'HL-23', 'HL-24'], true], [3, ['HL-25'], false]]);
    const before = { snag: JSON.stringify(await store.getSnag('HL-25')), jira: JSON.stringify(jira.snapshot()), comments: jira.comments.length, records: JSON.stringify(await store.listRecords('HL-25')) };
    await as('qa');
    const r = await svc.correctComebackStep(me, { issueKey: 'HL-25', failedStep: '8', reason: `  ${WHY}  ` });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data).toEqual({ stepId: 'MS-WP-03#8', stepNo: 8, was: 'MS-WP-03#3' });

    // The mark: the new step and reason now, the seeded one kept with who changed it, when and why.
    const mark = (await store.getMeta<Record<string, { stepId: string; note: string; was?: unknown[] }>>('comebackSteps'))!['HL-25'];
    expect(mark).toMatchObject({ stepId: 'MS-WP-03#8', note: WHY, by: 'akash:qa', was: [{ stepId: 'MS-WP-03#3', note: 'The wrong source was opened: the stain comes from the AC drain pan above, not the plumbing', sample: 'comeback-decoy-1', changedBy: 'akash:qa', changedAt: expect.any(String), reason: WHY }] });
    expect((await store.listAudit('HL-25')).find((a) => a.action === 'comeback_step_corrected')).toMatchObject({ actor: 'akash:qa', detail: { from: 'MS-WP-03#3', to: 'MS-WP-03#8', reason: WHY, comebackOf: 'HL-22', fromNote: expect.stringMatching(/^The wrong source/) } });
    const chain = await svc.getSnagChain(me, { issueKey: 'HL-25' });
    expect(chain.ok && chain.data.comeback).toMatchObject({ marked: { stepNo: 8, note: WHY }, was: [{ stepNo: 3, reason: WHY, changedBy: expect.any(String) }] });

    // The grouping rules read the current mark only: four at step 8, no decoy left at step 3.
    expect(await groups(ctx)).toEqual([[8, ['HL-19', 'HL-23', 'HL-24', 'HL-25'], true]]);

    // Nothing else moves, so the contractor is not told again: the item, its steps, Jira (issues, statuses, comments).
    expect(JSON.stringify(await store.getSnag('HL-25'))).toBe(before.snag);
    expect(JSON.stringify(await store.listRecords('HL-25'))).toBe(before.records);
    expect(JSON.stringify(jira.snapshot())).toBe(before.jira);
    expect(jira.comments.length).toBe(before.comments);

    // Corrected again: both earlier marks stay, oldest first.
    expect((await svc.correctComebackStep(me, { issueKey: 'HL-25', failedStep: 'MS-WP-03#7', reason: 'The ponding test was cut short' })).ok).toBe(true);
    const twice = (await store.getMeta<Record<string, { stepId: string; was: { stepId: string }[] }>>('comebackSteps'))!['HL-25'];
    expect([twice.stepId, ...twice.was.map((w) => w.stepId)]).toEqual(['MS-WP-03#7', 'MS-WP-03#3', 'MS-WP-03#8']);
  });

  it('refuses: not the site engineer, a comeback still waiting for triage, the same step, no reason, a step of another procedure, not a comeback', async () => {
    const ctx = await setup();
    const { svc, store, as } = ctx;
    const msg = async (p: object) => {
      const r = await svc.correctComebackStep(me, { issueKey: 'HL-25', failedStep: '8', reason: WHY, ...p });
      return r.ok ? 'ok' : `${r.error.code}: ${r.error.message}`;
    };
    for (const role of ['contractor', 'approver'] as Role[]) {
      await as(role, 'HL-25');
      expect(await msg({})).toBe('FORBIDDEN_ROLE: The site engineer corrects the failed step on a comeback. Switch to Site engineer.');
    }
    await as('qa');
    expect(await msg({ failedStep: '3' })).toBe('VALIDATION: Step 3 is already the marked step. Pick a different one.');
    expect(await msg({ reason: 'no' })).toBe('VALIDATION: Give a short reason for the change (5 to 200 characters).');
    expect(await msg({ failedStep: 'MS-EL-02#4' })).toMatch(/^VALIDATION: MS-EL-02#4 is not a step of MS-WP-03/);
    expect(await msg({ issueKey: 'HL-3' })).toBe('VALIDATION: HL-3 is not a comeback.');
    // A comeback still waiting: QA marks it at triage instead.
    const key = await cameBack(ctx, 'A-05-0504', 'HL-8', 'The outlet is dead again');
    await as('qa');
    expect(await msg({ issueKey: key, failedStep: '4' })).toBe('INVALID_STATE: Mark the failed step when you review it.');
    // Nothing changed by any refusal.
    expect((await store.getMeta<Record<string, { stepId: string }>>('comebackSteps'))!['HL-25'].stepId).toBe('MS-WP-03#3');
  });

  it('a draft that cites a comeback the site engineer moved since can no longer be approved', async () => {
    const ctx = await setup();
    const { svc, as } = ctx;
    await as('qa');
    const d = await svc.proposeProcedureChange(me, { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', comebackKeys: 'HL-19,HL-23,HL-24', reading: 'All three came back at the shower wall joint.' });
    if (!d.ok) throw new Error(JSON.stringify(d));
    expect((await svc.correctComebackStep(me, { issueKey: 'HL-23', failedStep: '7', reason: 'The ponding test was cut short' })).ok).toBe(true);
    const r = await svc.decideProcedureChange(other, { id: d.data.id, decision: 'approve' });
    expect(!r.ok && r.error).toMatchObject({ code: 'CONFLICT', message: 'The site engineer corrected the failed step on HL-23 since this draft, so it no longer cites one group. Reject this one and ask again; nothing changed.' });
    expect((await svc.decideProcedureChange(other, { id: d.data.id, decision: 'reject' })).ok).toBe(true);
  });
});
