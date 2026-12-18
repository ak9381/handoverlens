// The phone's "Waiting on me" list reads one indexed issue property, handoverlens.waiting, with JQL as the signed-in
// user. The review loop writes it when an event waits on a decision and deletes it when the decision lands. A failed
// or slow write never blocks or undoes the event: it is audited and the daily nudge writes it again.
import { describe, expect, it } from 'vitest';
import { cameBack, jpeg, makeService, sendVideo } from './helpers';
import { LoopDesk, decisionFor } from '../src/service/loop';
import { WAITING_PROP, clearsWait, type WaitingProp } from '../src/core/notify';
import type { Role } from '../src/core/types';

const admin = { accountId: 'akash' };
const ray = { accountId: 'ray' };
const ROLES: Record<string, Role> = { akash: 'approver', wit: 'qa', meg: 'approver', ray: 'contractor' };

async function team() {
  const ctx = makeService();
  await ctx.svc.seedDemo(admin, {});
  ctx.jira.links.set('DCP-1', 'HL-3');
  await ctx.store.putSettings({ ...(await ctx.store.getSettings()), demoMode: false, roleMap: ROLES, companyMap: { ray: 'AquaSeal Contractors' }, portalCompanyMap: { ray: 'AquaSeal Contractors' } });
  return ctx;
}
type Ctx = Awaited<ReturnType<typeof team>>;
const step = (ctx: Ctx, seq: number, extra: Record<string, unknown> = {}) => ctx.svc.portalRecordStep(ray, { requestKey: 'DCP-1', seq, dataUrl: jpeg(`w-${seq}-${Math.random()}`), ...extra });
/** The crew's video of a critical step from the portal: one frame and what he said. The engineer is told with it. */
const video = async (ctx: Ctx, seq: number) => {
  const f = await ctx.svc.portalInspectFrame(ray, { requestKey: 'DCP-1', dataUrl: jpeg(`v-${seq}-${Math.random()}`) });
  if (!f.ok) throw new Error(f.error.message);
  return ctx.svc.portalInspectVideo(ray, { requestKey: 'DCP-1', seq, frames: [f.data.photoKey], transcript: 'Gauge held at 100 psi for 15 minutes.' });
};
const prop = (ctx: Ctx, key = 'HL-3') => ctx.jira.getIssueProperty(key, WAITING_PROP) as Promise<WaitingProp | undefined>;
const audit = async (ctx: Ctx, action: string, key = 'HL-3') => (await ctx.store.listAudit(key)).filter((a) => a.action === action);

describe('waiting property', () => {
  it('a critical step: who is the site engineer (never the actor), the role word, an ISO time and the step; nothing else', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    expect(await prop(ctx)).toBeUndefined();
    expect((await step(ctx, 5, { reading: 0 })).ok).toBe(true);
    // Recording it tells no one: the video comes first.
    expect(await prop(ctx)).toBeUndefined();
    expect((await video(ctx, 5)).ok).toBe(true);
    const p = (await prop(ctx))!;
    expect(p).toEqual({ waitingOn: 'witness', who: ['wit'], since: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/), step: 5 });
    expect(p.who).not.toContain('ray');
  });

  it('approving deletes it', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    await step(ctx, 5, { reading: 0 });
    await video(ctx, 5);
    expect((await ctx.svc.witnessStage({ accountId: 'wit' }, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' })).ok).toBe(true);
    expect(await prop(ctx)).toBeUndefined();
  });

  it('a rejected video check deletes it too', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    await step(ctx, 5, { reading: 0 });
    await video(ctx, 5);
    expect((await ctx.svc.witnessStage({ accountId: 'wit' }, { issueKey: 'HL-3', seq: 5, decision: 'rejected', reason: 'Gauge not shown' })).ok).toBe(true);
    expect(await prop(ctx)).toBeUndefined();
  });

  it('a step with nothing to check leaves a wait on an earlier step alone', async () => {
    expect(clearsWait('stage_verified', 6, { waitingOn: 'witness', who: ['wit'], since: 'x', step: 5 })).toBe(false);
    expect(clearsWait('stage_witnessed', 4, { waitingOn: 'witness', who: ['wit'], since: 'x', step: 5 })).toBe(false);
    expect(clearsWait('stage_witnessed', 5, { waitingOn: 'witness', who: ['wit'], since: 'x', step: 5 })).toBe(true);
    expect(clearsWait('triage_accepted', undefined, { waitingOn: 'triage', who: [], since: 'x' })).toBe(true);
    expect(clearsWait('claim_accepted', 6, { waitingOn: 'witness', who: [], since: 'x', step: 6 })).toBe(false);
    expect(clearsWait('signed', undefined, { waitingOn: 'sign', who: [], since: 'x' })).toBe(true);
  });

  it('a failed write is audited waiting_prop_failed, never undoes the step, and the daily nudge writes it', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    const r = await step(ctx, 5, { reading: 0 });
    expect(r.ok && r.data.status).toBe('witness_pending');
    const put = ctx.jira.setWaitingProperty.bind(ctx.jira);
    ctx.jira.setWaitingProperty = async () => { throw new Error('Jira is down'); };
    expect((await video(ctx, 5)).ok).toBe(true);
    expect((await ctx.store.listRecords('HL-3')).some((x) => x.seq === 5)).toBe(true);
    expect(await audit(ctx, 'waiting_prop_failed')).toHaveLength(1);
    // The comment still went out.
    expect(ctx.jira.issueComments).toHaveLength(1);
    expect(await prop(ctx)).toBeUndefined();
    ctx.jira.setWaitingProperty = put;
    await ctx.svc.nudgeOverdue();
    expect((await prop(ctx))?.who).toEqual(['wit']);
  });

  it('a slow Jira never holds the decision: the write gives up, is audited, and the nudge clears it later', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    await step(ctx, 5, { reading: 0 });
    await video(ctx, 5);
    const was = LoopDesk.propMs;
    LoopDesk.propMs = 20;
    const put = ctx.jira.setWaitingProperty.bind(ctx.jira);
    ctx.jira.setWaitingProperty = () => new Promise(() => undefined);
    try {
      const r = await ctx.svc.witnessStage({ accountId: 'wit' }, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' });
      expect(r.ok).toBe(true);
      expect(await audit(ctx, 'waiting_prop_failed')).toHaveLength(1);
    } finally {
      LoopDesk.propMs = was;
      ctx.jira.setWaitingProperty = put;
    }
    expect((await prop(ctx))?.step).toBe(5);
    await ctx.svc.nudgeOverdue();
    expect(await prop(ctx)).toBeUndefined();
  });

  it('demo mode with one person writes who: [] (no self-mention in the index)', async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    await ctx.svc.setActingRole(admin, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4, 5]) {
      const ph = (await ctx.svc.uploadPhoto(admin, { issueKey: 'HL-3', dataUrl: jpeg(`d${seq}`) }) as { data: { photoKey: string } }).data.photoKey;
      expect((await ctx.svc.recordStage(admin, { issueKey: 'HL-3', seq, photoKey: ph, ...(seq === 5 ? { reading: 0 } : {}) })).ok).toBe(true);
    }
    await sendVideo(ctx.svc, admin, 'HL-3', 5);
    expect(await prop(ctx)).toMatchObject({ waitingOn: 'witness', who: [] });
  });

  it('an owner report waits on QA triage; accepting the triage deletes it', async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    await ctx.store.putSettings({ ...(await ctx.store.getSettings()), roleMap: { qa2: 'qa' } });
    const back = await cameBack(ctx, 'A-03-0302', 'HL-1', 'Leaking again at the joint');
    expect(await prop(ctx as Ctx, back)).toMatchObject({ waitingOn: 'triage', who: ['qa2'] });
    await ctx.svc.setActingRole(admin, { role: 'qa' });
    await ctx.svc.setPersonaView(admin, { persona: 'tenant', unitId: 'A-13-1302' });
    const own = await ctx.svc.tenantRaiseSnag(admin, { room: 'Bath', description: 'Water stain under the sink cabinet' });
    const key = own.ok ? own.data.ref : '';
    expect(await prop(ctx as Ctx, key)).toMatchObject({ waitingOn: 'triage' });
    await ctx.svc.setPersonaView(admin, { persona: 'developer' });
    const t = await ctx.svc.triageSnag(admin, { issueKey: key, decision: 'accept', discipline: 'plumbing', room: 'Bath' });
    expect(t.ok).toBe(true);
    expect(await prop(ctx as Ctx, key)).toBeUndefined();
  });

  it('the in-memory Jira answers the phone JQL: ssfWaitingWho = currentUser(), oldest first', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    await step(ctx, 5, { reading: 0 });
    await video(ctx, 5);
    const q = 'project = "HL" AND ssfWaitingWho = currentUser() ORDER BY ssfWaitingSince ASC';
    expect((await ctx.jira.searchJql(q, 'wit')).map((i) => i.key)).toEqual(['HL-3']);
    expect(await ctx.jira.searchJql(q, 'ray')).toEqual([]);
    expect((await ctx.jira.searchJql(q, 'wit'))[0].properties[WAITING_PROP]).toMatchObject({ waitingOn: 'witness' });
  });
});

describe('waitingFor: the decision that waits on the caller, from the existing chain and role checks', () => {
  it('the site engineer sees the critical step as his; the contractor waits, as step 6 stays locked', async () => {
    const ctx = await team();
    for (const seq of [3, 4]) await step(ctx, seq);
    await step(ctx, 5, { reading: 0 });
    await video(ctx, 5);
    expect(await ctx.svc.waitingFor({ accountId: 'wit' }, { issueKey: 'HL-3' })).toEqual({ ok: true, data: { decision: 'witness', step: 5, mine: true } });
    expect(await ctx.svc.waitingFor(admin, { issueKey: 'HL-3' })).toEqual({ ok: true, data: { decision: 'witness', step: 5, mine: false } });
    expect(await ctx.svc.waitingFor(ray, { issueKey: 'HL-3' })).toMatchObject({ ok: true, data: { decision: 'witness', step: 5, mine: false } });
    const early = await step(ctx, 6, { crew: 2, materialQty: 1 });
    expect(!early.ok && early.error.message).toMatch(/locked/);
    await ctx.svc.witnessStage({ accountId: 'wit' }, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' });
    const next = await ctx.svc.waitingFor({ accountId: 'wit' }, { issueKey: 'HL-3' });
    expect(next.ok && next.data).toEqual({ decision: 'record', step: 6, mine: false });
  });

  it("a pending triage is QA's; an unknown item and a caller with no role are refused", async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    await ctx.svc.setPersonaView(admin, { persona: 'tenant', unitId: 'A-13-1302' });
    const own = await ctx.svc.tenantRaiseSnag(admin, { room: 'Bath', description: 'Water stain under the sink cabinet' });
    await ctx.svc.setPersonaView(admin, { persona: 'developer' });
    await ctx.svc.setActingRole(admin, { role: 'qa' });
    const r = await ctx.svc.waitingFor(admin, { issueKey: own.ok ? own.data.ref : '' });
    expect(r.ok && r.data).toEqual({ decision: 'triage', mine: true });
    expect((await ctx.svc.waitingFor(admin, { issueKey: 'HL-999' })).ok).toBe(false);
    await ctx.store.putSettings({ ...(await ctx.store.getSettings()), demoMode: false, roleMap: {} });
    const none = await ctx.svc.waitingFor({ accountId: 'nobody' }, { issueKey: 'HL-3' });
    expect(!none.ok && none.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('the person who did the work is told why, in the words the server refuses with', () => {
    const base = { issueKey: 'HL-3', unitId: 'A-1', room: 'Bath', discipline: 'plumbing', rawText: 'leak', raisedBy: 'qa1', raisedAt: '2026-12-01T00:00:00Z', woId: 'WO-1' };
    const rca = { issueKey: 'HL-3', method: 'm', causeClass: 'workmanship', note: 'n', status: 'recorded', recordedBy: 'meg', recordedAt: 'x' };
    expect(decisionFor({ snag: { ...base, state: 'rca_recorded' }, rca, records: [] } as never, { role: 'qa', actorId: 'meg' })).toEqual({ decision: 'confirm', mine: true, why: 'You recorded this cause, so someone else has to confirm it.' });
    expect(decisionFor({ snag: { ...base, state: 'rca_recorded' }, rca, records: [] } as never, { role: 'qa', actorId: 'qa2' })).toEqual({ decision: 'confirm', mine: true });
    expect(decisionFor({ snag: { ...base, state: 'closed' }, records: [] } as never, { role: 'qa', actorId: 'qa2' })).toBeUndefined();
  });
});
