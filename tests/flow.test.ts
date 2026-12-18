import { sampledForHeadcount } from '../src/core/proof';
import { describe, expect, it } from 'vitest';
import { makeService, photo, sendVideo } from './helpers';
import type { Role } from '../src/core/types';
import { railOf } from '../src/service/service';

const me = { accountId: 'akash' };

describe('list rows carry the proof rail', () => {
  it('the plan view and the waiting list give one cell per plan step, from the gate statuses', async () => {
    const { svc } = await setup();
    const chain = await svc.getSnagChain(me, { issueKey: 'HL-3' });
    const view = await svc.getPlanView(me, {});
    const snags = view.ok ? view.data.units.flatMap((u) => u.snags) : [];
    // HL-3: 2 of 8 steps proven, step 3 is the one to record, the rest wait their turn.
    expect(chain.ok && chain.data.stages).toHaveLength(8);
    expect(snags.find((s) => s.issueKey === 'HL-3')?.rail).toEqual(['done', 'done', 'next', 'locked', 'locked', 'locked', 'locked', 'locked']);
    // A closed item is all proven; an item with no plan has no rail at all.
    const closed = snags.find((s) => s.bucket === 'verified' && s.rail);
    expect(closed?.rail?.every((c) => c === 'done')).toBe(true);
    expect(snags.some((s) => s.state === 'raised' && s.rail === undefined)).toBe(true);
    const dash = await svc.getDashboard(me);
    const claim = dash.ok ? dash.data.approvals.find((a) => a.what.startsWith('Check the claim')) : undefined;
    expect(claim?.rail).toHaveLength(8);
    expect(claim?.rail?.[Number(claim.what.match(/step (\d+)/)?.[1]) - 1]).toBe('wait');
    expect(dash.ok && dash.data.approvals.find((a) => a.what === 'Ask SmartSnagFix for a fix plan')?.rail).toBeUndefined();
  });

  it('railOf marks only the first step to record as next', () => {
    expect(railOf([{ status: 'verified' }, { status: 'witness_pending' }, { status: 'open' }, { status: 'open' }, { status: 'locked' }])).toEqual(['done', 'wait', 'next', 'locked', 'locked']);
    expect(railOf([{ status: 'rejected' }, { status: 'open' }])).toEqual(['rejected', 'locked']);
    expect(railOf([])).toEqual([]);
  });
});

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role) => {
    const r = await ctx.svc.setActingRole(me, { role });
    expect(r.ok).toBe(true);
  };
  return { ...ctx, seeded: seeded.data, as };
}

describe('seed', () => {
  it('creates DemoDev data, HL-3 is the wow snag, and is idempotent', async () => {
    const { svc, seeded, jira, confluence } = await setup();
    expect(seeded).toMatchObject({ units: 80, workorders: 8, procedures: 2, snags: 27, wowIssueKey: 'HL-3', alreadySeeded: false });
    expect([...confluence.pages.values()].filter((p) => p.label === 'punchwalk-procedure')).toHaveLength(2);
    const again = await svc.seedDemo(me, {});
    expect(again.ok && again.data.alreadySeeded).toBe(true);
    expect(jira.issues.size).toBe(27);
    const chain = await svc.getSnagChain(me, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.gate.explanationText.split('\n')[0]).toBe("Can't close HL-3: 6 of 8 steps left.");
    const view = await svc.getPlanView(me, {});
    expect(view.ok && view.data.units.find((u) => u.unitId === 'A-12-1204')?.worst).toBe('fixing');
    expect(view.ok && view.data.stats.verified).toBeGreaterThan(3);
    // The judges' start line: the wow item and the video's item, by the keys this site gave them.
    expect(view.ok && view.data).toMatchObject({ wowIssueKey: 'HL-3', storyIssueKey: 'HL-10' });
  });
});

describe('wow moment', () => {
  it('the validator refuses Done for HL-3 and passes non-snag issues', async () => {
    const { svc, jira } = await setup();
    const v = await svc.validateClose('HL-3');
    expect(v.result).toBe(false);
    expect(v.errorMessage).toContain("Can't close HL-3: 6 of 8 steps left");
    expect(await jira.transition('HL-3', 'done')).toBe(false);
    expect((await svc.validateClose('OTHER-1')).result).toBe(true);
  });
});

describe('Flow A golden journey (doc 05)', () => {
  it('runs end to end with one person playing four roles', async () => {
    const { svc, as, jira, confluence, store } = await setup();
    // 1 qa raises
    await as('qa');
    const created = await svc.createSnag(me, { unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', rawText: 'Water stain on wall below shower, damp to touch' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const key = created.data.issueKey;
    expect(created.data.woId).toBe('WO-113');
    expect(jira.issues.get(key)?.description).toContain('Water stain on wall below shower, damp to touch');
    // 2 agent proposes (find-procedure -> get-procedure -> save-proposal)
    const found = await svc.findProcedure({ query: 'bathroom seepage water stain', discipline: 'plumbing' });
    expect(found.ok && found.data.candidates[0].procedureId).toBe('MS-WP-03');
    const pageId = found.ok ? found.data.candidates[0].pageId : '';
    const bad = await svc.saveProposal(me, { issueKey: key, pageId, stepIds: 'MS-WP-03#1,MS-WP-03#99', causeClass: 'workmanship', causeNote: 'x' });
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    // The plan was built from the procedure the moment it was raised; a bad proposal never replaces it.
    expect((await store.getPlan(key))?.agentNote).toMatch(/Matches MS-WP-03/);
    const dropped = await svc.saveProposal(me, { issueKey: key, pageId, stepIds: '1,2,3,4,5,6,8', causeClass: 'workmanship', causeNote: 'x' });
    expect(!dropped.ok && dropped.error.message).toContain('MS-WP-03#7');
    const prop = await svc.saveProposal(me, { issueKey: key, pageId, stepIds: '1,2,3,4,5,6,7,8', causeClass: 'workmanship', causeNote: 'Stain below shower matches wet-area leak.' });
    expect(prop.ok && prop.data).toMatchObject({ status: 'proposed', stageCount: 8 });
    // 3 contractor records cause, 4 tries to confirm
    await as('contractor');
    const upload = await svc.uploadPhoto(me, { issueKey: key, dataUrl: 'data:image/jpeg;base64,AAAA' });
    expect(upload.ok).toBe(true);
    expect((await svc.recordRca(me, { issueKey: key, method: 'moisture reading', causeClass: 'workmanship', note: 'Grout gap at shower tray', photoKey: await photo(svc, me, key, 'a') })).ok).toBe(true);
    const self = await svc.reviewRca(me, { issueKey: key, decision: 'confirm' });
    expect(!self.ok && self.error.code).toBe('SOD_VIOLATION');
    expect(!self.ok && self.error.message).toContain('You recorded this cause');
    // 5 qa confirms
    await as('qa');
    // demo mode: the duty check runs on the person, so the real refusal comes first, then the logged override
    const demoRefusal = await svc.reviewRca(me, { issueKey: key, decision: 'confirm' });
    expect(!demoRefusal.ok && (demoRefusal.error.details as { demoOverride?: boolean })?.demoOverride).toBe(true);
    expect((await svc.reviewRca(me, { issueKey: key, decision: 'confirm', demoOverride: true })).ok).toBe(true);
    // the proposer (qa) cannot approve; approver tries to remove step 7 (refused), then approves
    await as('approver');
    const rm = await svc.reviewPlan(me, { issueKey: key, decision: 'approve', removals: [{ seq: 7, reason: 'not needed' }], demoOverride: true });
    expect(!rm.ok && rm.error.code).toBe('VALIDATION');
    const ap = await svc.reviewPlan(me, { issueKey: key, decision: 'approve', demoOverride: true });
    expect(ap.ok && ap.data.state).toBe('plan_approved');
    expect(jira.issues.get(key)?.status).toBe('In Progress');
    // wow inside the flow: contractor tries to close with nothing recorded
    await as('contractor');
    const early = await svc.requestClose(me, { issueKey: key });
    expect(early.ok && early.data.allowed).toBe(false);
    expect((await svc.signAndClose(me, { issueKey: key })).ok).toBe(false);
    // 8-9 stages; stage 3 locked before 2
    const locked = await svc.recordStage(me, { issueKey: key, seq: 3, photoKey: await photo(svc, me, key, 'locked3') });
    expect(!locked.ok && locked.error.message).toContain('locked');
    const readings: Record<number, number> = { 5: 0.0, 7: 0.02 };
    for (let seq = 1; seq <= 8; seq++) {
      const r = await svc.recordStage(me, { issueKey: key, seq, photoKey: await photo(svc, me, key, String(seq)), reading: readings[seq], crew: 2, materialQty: 1 });
      expect(r.ok).toBe(true);
      // Hold points wait for the witness; a crew claim sampled 1 in 5 waits for someone else's headcount.
      if (r.ok) expect(r.data.status).toBe(seq === 5 || seq === 7 ? 'witness_pending' : sampledForHeadcount(key, seq) && [2, 6, 8].includes(seq) ? 'headcount_pending' : 'verified');
      if (seq === 5) {
        // contractor can't approve own stage
        const w = await svc.witnessStage(me, { issueKey: key, seq: 5, decision: 'witnessed' });
        expect(!w.ok && w.error.code).toBe('SOD_VIOLATION');
      }
      // A critical step: the contractor's video, then the site engineer approves before the next step opens.
      if (seq === 5 || seq === 7) {
        await sendVideo(svc, me, key, seq);
        await as('qa');
        expect((await svc.witnessStage(me, { issueKey: key, seq, decision: 'witnessed', demoOverride: true })).ok).toBe(true);
        await as('contractor');
      }
    }
    // reused photo refused
    const reuse = await svc.recordStage(me, { issueKey: key, seq: 8, photoKey: await photo(svc, me, key, '1') });
    expect(reuse.ok).toBe(false);
    // 10 witness
    await as('qa');
    for (const seq of [2, 6, 8]) if (sampledForHeadcount(key, seq)) expect((await svc.confirmCrew(me, { issueKey: key, seq, crewSeen: 2, demoOverride: true })).ok).toBe(true);
    // 11 sign and close: Jira moves to Done through the validator
    const closed = await svc.signAndClose(me, { issueKey: key, demoOverride: true });
    expect(closed.ok).toBe(true);
    expect(jira.issues.get(key)?.status).toBe('Done');
    expect((await store.getSnag(key))?.state).toBe('closed');
    // 12 who pays
    const payer = await store.getPayer(key);
    expect(payer).toMatchObject({ basis: 'workmanship', payerWoId: 'WO-113', status: 'draft' });
    await as('approver');
    const conf = await svc.reviewPayer(me, { issueKey: key, decision: 'confirm' });
    expect(conf.ok && conf.data.payer.status).toBe('confirmed');
    // 13 handover page
    const page = [...confluence.pages.values()].find((p) => p.label === 'punchwalk-handover');
    expect(page?.title).toBe(`Unit 1204, ${key}`);
    expect(page?.body).toContain(`<h1>Handover record Unit 1204, ${key}</h1>`);
    expect(page?.body).toContain('<th>Trade</th><td>Plumbing</td>');
    expect(page?.body).toContain('MS-WP-03#7');
    expect(page?.body).not.toMatch(/six years/i);
  });

  it('rejects a reading above the limit and lets the contractor record again', async () => {
    const { svc, as } = await setup();
    // HL-3: steps 1-2 recorded by seed; step 3, 4 then 5 is the pressure test
    await as('contractor');
    for (const seq of [3, 4]) expect((await svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(svc, me, 'HL-3', `c${seq}`) })).ok).toBe(true);
    const r = await svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(svc, me, 'HL-3', 'e5'), reading: 3 });
    expect(r.ok && r.data.status).toBe('rejected');
    const again = await svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(svc, me, 'HL-3', 'd5'), reading: 0.05 });
    expect(again.ok && again.data.status).toBe('witness_pending');
  });

  it('agent proposes nothing for a defect with no procedure', async () => {
    const { svc } = await setup();
    const f = await svc.findProcedure({ query: 'AC drain line sweating where it enters the wall', discipline: 'mechanical' });
    expect(f.ok && f.data.candidates).toEqual([]);
  });

  it('falls back to the cached procedure when Confluence is down', async () => {
    const { svc, confluence } = await setup();
    confluence.down = true;
    const f = await svc.findProcedure({ query: 'bathroom seepage' });
    expect(f.ok && f.data.source).toBe('cache');
    expect(f.ok && f.data.candidates[0]?.procedureId).toBe('MS-WP-03');
  });
});
