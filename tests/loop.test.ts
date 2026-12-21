// The review loop: a phone event that waits on a decision tells the reviewer with a Jira comment that mentions them.
// Notifying is after the commit and never undoes or fails the event. The item's thread reads from the audit log.
import { describe, expect, it } from 'vitest';
import { cameBack, jpeg, makeService, portalVideo, sendVideo } from './helpers';
import { SEED_ACTORS, SEED_NAMES } from '../src/seed/demodev';
import type { Role } from '../src/core/types';

const admin = { accountId: 'akash' };
const ray = { accountId: 'ray' };
const ROLES: Record<string, Role> = { akash: 'qa', qa2: 'approver', wit: 'qa', meg: 'approver', ray: 'contractor' };

/** A real project: people with their own roles, Ray of AquaSeal on the portal for HL-3. */
async function team() {
  const ctx = makeService();
  await ctx.svc.seedDemo(admin, {});
  ctx.jira.links.set('DCP-1', 'HL-3');
  await ctx.store.putSettings({ ...(await ctx.store.getSettings()), demoMode: false, roleMap: ROLES, companyMap: { ray: 'AquaSeal Contractors' }, portalCompanyMap: { ray: 'AquaSeal Contractors' } });
  return ctx;
}
const step = (ctx: Awaited<ReturnType<typeof team>>, seq: number, extra: Record<string, unknown> = {}) =>
  ctx.svc.portalRecordStep(ray, { requestKey: 'DCP-1', seq, dataUrl: jpeg(`loop-${seq}-${Math.random()}`), ...extra });
const audit = async (ctx: Awaited<ReturnType<typeof team>>, key: string, action: string) => (await ctx.store.listAudit(key)).filter((a) => a.action === action);

describe('review loop', () => {
  it('a critical step from the portal: its video, not the record, is one comment mentioning the site engineer, and a notified row', async () => {
    const ctx = await team();
    expect((await step(ctx, 3)).ok).toBe(true);
    expect((await step(ctx, 4)).ok).toBe(true);
    // Steps with nothing to check notify nobody.
    expect(ctx.jira.issueComments).toEqual([]);
    const r = await step(ctx, 5, { reading: 0 });
    expect(r.ok && r.data.status).toBe('witness_pending');
    expect(ctx.jira.issueComments).toEqual([]);
    expect((await portalVideo(ctx.svc, ray, 'DCP-1', 5)).ok).toBe(true);
    expect(ctx.jira.issueComments).toHaveLength(1);
    const [c] = ctx.jira.issueComments;
    expect(c).toMatchObject({ issueKey: 'HL-3', mentions: ['akash', 'wit'] });
    expect(c.text).toContain('(AquaSeal Contractors) sent the video of step 5 on HL-3, Unit');
    expect(c.text).toContain('Pressure test at 100 psi, held 15 min. Video check could not read the video. Decide on the frames and what he said. It waits on your check of the video.');
    expect(c.text).not.toMatch(/[\u2013\u2014]/);
    const [n] = await audit(ctx, 'HL-3', 'reviewer_notified');
    expect(n.detail).toMatchObject({ role: 'qa', accountIds: ['akash', 'wit'], waitingOn: 'witness', seq: 5 });
  });

  it('a crew claim over the allowance mentions the approver, not the site engineer', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    await step(ctx, 5, { reading: 0 });
    await portalVideo(ctx.svc, ray, 'DCP-1', 5);
    expect((await ctx.svc.witnessStage({ accountId: 'wit' }, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' })).ok).toBe(true);
    const r = await step(ctx, 6, { crew: 5, materialQty: 1 });
    expect(r.ok).toBe(true);
    const last = ctx.jira.issueComments.at(-1)!;
    expect(last.mentions).toEqual(['qa2', 'meg']);
    expect(last.text).toContain('It waits on your check of the claim.');
  });

  it('a the site engineer raising an item on a walk notifies nobody', async () => {
    const ctx = await team();
    const r = await ctx.svc.createSnag(admin, { unitId: 'A-13-1302', room: 'Bath', discipline: 'plumbing', rawText: 'Grout cracked at the tub edge' });
    expect(r.ok).toBe(true);
    expect(ctx.jira.issueComments).toEqual([]);
  });

  it('an owner report and a comeback both wait on the site engineer\'s review: the comment on the new item mentions the site engineer', async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    // Demo mode with a role map: the owner is not a person in it, so QA is mentioned.
    await ctx.store.putSettings({ ...(await ctx.store.getSettings()), roleMap: { qa2: 'qa' } });
    const back = await cameBack(ctx, 'A-03-0302', 'HL-1', 'Leaking again at the joint');
    const c = ctx.jira.issueComments.find((x) => x.issueKey === back)!;
    expect(c.mentions).toEqual(['qa2']);
    expect(c.text).toContain('It waits on your triage.');
    expect(c.text).toContain('came back after HL-1 on HL-');
    await ctx.svc.setPersonaView(admin, { persona: 'tenant', unitId: 'A-13-1302' });
    const own = await ctx.svc.tenantRaiseSnag(admin, { room: 'Bath', description: 'Water stain under the sink cabinet' });
    expect(own.ok).toBe(true);
    const o = ctx.jira.issueComments.find((x) => own.ok && x.issueKey === own.data.ref)!;
    expect(o.mentions).toEqual(['qa2']);
  });

  it('demo mode, one account in every role: the signed-in person is mentioned anyway, marked Demo', async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    await ctx.svc.setActingRole(admin, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4]) await ctx.svc.recordStage(admin, { issueKey: 'HL-3', seq, photoKey: (await ctx.svc.uploadPhoto(admin, { issueKey: 'HL-3', dataUrl: jpeg(`d${seq}`) }) as { data: { photoKey: string } }).data.photoKey });
    const p5 = (await ctx.svc.uploadPhoto(admin, { issueKey: 'HL-3', dataUrl: jpeg('d5') }) as { data: { photoKey: string } }).data.photoKey;
    expect((await ctx.svc.recordStage(admin, { issueKey: 'HL-3', seq: 5, photoKey: p5, reading: 0 })).ok).toBe(true);
    await sendVideo(ctx.svc, admin, 'HL-3', 5);
    const [c] = ctx.jira.issueComments;
    expect(c.mentions).toEqual(['akash']);
    expect(c.text.startsWith('One person plays every role here')).toBe(true);
    const [n] = await ctx.store.listAudit('HL-3').then((l) => l.filter((a) => a.action === 'reviewer_notified'));
    expect(n.detail).toMatchObject({ accountIds: ['akash'], demo: true });
  });

  it('demo mode, an owner report: the signed-in person who played the owner is told, marked Demo', async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    await ctx.svc.setPersonaView(admin, { persona: 'tenant', unitId: 'A-13-1302' });
    const own = await ctx.svc.tenantRaiseSnag(admin, { room: 'Bath', description: 'Water stain under the sink cabinet' });
    const c = ctx.jira.issueComments.find((x) => own.ok && x.issueKey === own.data.ref)!;
    expect(c.mentions).toEqual(['akash']);
    expect(c.text.startsWith('One person plays every role here')).toBe(true);
    const n = (await ctx.store.listAudit(c.issueKey)).find((a) => a.action === 'reviewer_notified')!;
    expect(n.detail).toMatchObject({ role: 'qa', accountIds: ['akash'], waitingOn: 'triage', demo: true });
  });

  it('the comment call fails: the step is saved and ok, the audit says so, the daily nudge retries it once', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    const r = await step(ctx, 5, { reading: 0 });
    expect(r.ok && r.data.status).toBe('witness_pending');
    const post = ctx.jira.commentOnIssue.bind(ctx.jira);
    ctx.jira.commentOnIssue = async () => { throw new Error('Jira is down'); };
    expect((await portalVideo(ctx.svc, ray, 'DCP-1', 5)).ok).toBe(true);
    expect((await ctx.store.listRecords('HL-3')).some((x) => x.seq === 5)).toBe(true);
    expect(await audit(ctx, 'HL-3', 'reviewer_notify_failed')).toHaveLength(1);
    expect(await audit(ctx, 'HL-3', 'reviewer_notified')).toHaveLength(0);
    ctx.jira.commentOnIssue = post;
    await ctx.svc.nudgeOverdue();
    expect(ctx.jira.issueComments).toHaveLength(1);
    expect(await audit(ctx, 'HL-3', 'reviewer_notified')).toHaveLength(1);
    await ctx.svc.nudgeOverdue();
    expect(ctx.jira.issueComments).toHaveLength(1);
  });

  it('a failure that lands while the nudge reads the retry queue is kept for the next nudge', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    const post = ctx.jira.commentOnIssue.bind(ctx.jira);
    const down = async () => { throw new Error('Jira is down'); };
    await step(ctx, 5, { reading: 0 });
    ctx.jira.commentOnIssue = down;
    await portalVideo(ctx.svc, ray, 'DCP-1', 5);
    ctx.jira.commentOnIssue = post;
    // Right after the nudge reads the queue, another comment fails and is queued.
    let armed = true;
    const store = ctx.store as unknown as Record<string, (k: string) => Promise<unknown>>;
    for (const m of ['getMeta', 'listMeta']) {
      const orig = store[m].bind(ctx.store);
      store[m] = async (k: string) => {
        const r = await orig(k);
        if (armed && k.startsWith('notifyRetry')) {
          armed = false;
          ctx.jira.commentOnIssue = down;
          await ctx.svc['loop']['send']({ issueKey: 'HL-3', text: 'Late comment', mentions: [], detail: { role: 'qa', accountIds: [], waitingOn: 'sign' } }, true);
          ctx.jira.commentOnIssue = post;
        }
        return r;
      };
    }
    await ctx.svc.nudgeOverdue();
    await ctx.svc.nudgeOverdue();
    expect(ctx.jira.issueComments.map((c) => c.text)).toContain('Late comment');
    expect(ctx.jira.issueComments).toHaveLength(2);
  });
});

describe('decision thread', () => {
  it('HL-19 after seeding: the comeback, its failed step, cause, plan, steps 1 to 5 and the witness, names from the seed', async () => {
    const { svc } = makeService();
    await svc.seedDemo(admin, {});
    const r = await svc.getItemThread(admin, { issueKey: 'HL-19' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const rows = r.data.rows;
    expect(rows.map((x) => x.action)).toEqual([
      'raised', 'comeback_step_marked', 'rca_recorded', 'rca_confirmed', 'plan_proposed', 'plan_approved',
      'stage_verified', 'stage_verified', 'stage_verified', 'stage_verified', 'stage_witness_pending', 'stage_witnessed',
      // The seeded refused close once step 5 was witnessed (steps 6 to 8 still to do).
      'close_refused',
      // The billing engineer's ask for the step 6 photo, five working days back and now late (compete review B).
      'proof_asked',
    ]);
    expect(rows.at(-1)).toMatchObject({ words: 'Asked AquaSeal Contractors for the step 6 photo; no money moved', actor: SEED_NAMES[SEED_ACTORS.approver] });
    expect(rows[0]).toMatchObject({ words: 'Came back after HL-14', actor: SEED_NAMES[SEED_ACTORS.qa] });
    expect(rows[1]).toMatchObject({ words: 'Marked step 8 as failed', evidence: { cite: 'MS-WP-03, step 8' } });
    expect(rows[2].actor).toBe(SEED_NAMES[SEED_ACTORS.contractor]);
    expect(rows[5].actor).toBe(SEED_NAMES[SEED_ACTORS.approver]);
    expect(rows[10]).toMatchObject({ seq: 5, evidence: { reading: '0 psi drop, limit <= 1.5', cite: 'MS-WP-03, step 5' } });
    expect(rows[11].actor).toBe(SEED_NAMES[SEED_ACTORS.witness]);
    expect(r.data.notified).toBeUndefined();
  });

  it('a notified reviewer shows on the thread with when', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    await step(ctx, 5, { reading: 0 });
    await portalVideo(ctx.svc, ray, 'DCP-1', 5);
    const r = await ctx.svc.getItemThread(admin, { issueKey: 'HL-3' });
    expect(r.ok && r.data.notified?.names).toHaveLength(2);
    expect(r.ok && r.data.rows.at(-1)?.words).toMatch(/^Notified .+ \(site engineer\)$/);
  });

  it('a contractor reading another company\'s item gets NOT_FOUND; an owner is refused', async () => {
    const { svc } = makeService();
    await svc.seedDemo(admin, {});
    await svc.setActingRole(admin, { role: 'contractor', company: 'VoltLine Electric' });
    const r = await svc.getItemThread(admin, { issueKey: 'HL-19' });
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
    await svc.setActingRole(admin, { role: 'contractor', company: 'AquaSeal Contractors' });
    expect((await svc.getItemThread(admin, { issueKey: 'HL-19' })).ok).toBe(true);
    await svc.setPersonaView(admin, { persona: 'tenant', unitId: 'A-13-1302' });
    expect((await svc.getItemThread(admin, { issueKey: 'HL-19' })).ok).toBe(false);
  });
});
