// Agent activity: one row per Rovo action call, kept bounded, listed newest first with the human step that followed.
import { describe, expect, it } from 'vitest';
import { ACTIVITY_MAX, activityEntry, pushActivity, type ActivityEntry } from '../src/core/activity';
import { ADMIN, ctxOf, freshSite, site } from './evals/harness';
import * as app from '../src/index';

const AT = '2026-12-15T10:00:00.000Z';
const cite = (n: number) => ({ pageId: '1002', pageTitle: 'DemoDev MS-WP-03 Bathroom waterproofing repair', pageVersion: 1, url: 'https://x/wiki/p/1002', stepNo: n, quote: 'q' });

describe('one activity row', () => {
  it('ok, refused or error from the result; the refusal message is the summary', () => {
    expect(activityEntry('explain-block', 'HL-3', 'akash', { ok: true, data: { allowed: false, missing: [{ citation: cite(3) }] } }, AT).kind).toBe('ok');
    const refused = activityEntry('save-proposal', 'HL-4', 'akash', { ok: false, error: { code: 'VALIDATION', message: 'Required steps missing: MS-EL-02#1. Nothing was saved.' } }, AT);
    expect(refused).toMatchObject({ kind: 'refused', summary: 'Required steps missing: MS-EL-02#1. Nothing was saved.' });
    expect(activityEntry('get-snag', 'HL-3', 'akash', { ok: false, error: { code: 'INTERNAL', message: 'boom' } }, AT).kind).toBe('error');
  });

  it('collects the citations the result returned: unique, at most 3, labelled with page and step', () => {
    const e = activityEntry('explain-block', 'HL-3', 'akash', { ok: true, data: { allowed: false, missing: [3, 4, 5, 6].map((n) => ({ citation: cite(n) })) } }, AT);
    expect(e.citations).toEqual([3, 4, 5].map((n) => ({ label: `DemoDev MS-WP-03 Bathroom waterproofing repair, step ${n}`, url: 'https://x/wiki/p/1002' })));
    expect(e.summary).toBe("Can't close yet: 4 steps missing");
  });

  it('reads markdown citations and page links too', () => {
    const e = activityEntry('find-contractors', undefined, 'akash', { ok: true, data: { matched: true, procedure: { title: 'MS-WP-03', url: 'https://x/p', firstStep: { citation: '[MS-WP-03, step 1](https://x/p)' } } } }, AT);
    expect(e.citations).toEqual([{ label: 'MS-WP-03', url: 'https://x/p' }, { label: 'MS-WP-03, step 1', url: 'https://x/p' }]);
  });

  it('clips long text so 200 rows always fit in one storage value', () => {
    const long = { ok: false as const, error: { code: 'VALIDATION' as const, message: 'x'.repeat(5000) } };
    let list: ActivityEntry[] = [];
    for (let i = 0; i < 250; i++) list = pushActivity(list, activityEntry('save-proposal', 'HL-4', 'a'.repeat(200), long, AT));
    expect(list).toHaveLength(ACTIVITY_MAX);
    expect(JSON.stringify(list).length).toBeLessThan(200 * 1024);
  });

  it('keeps the newest first and drops the oldest past 200', () => {
    let list: ActivityEntry[] = [];
    for (let i = 0; i < 205; i++) list = pushActivity(list, activityEntry('get-snag', `HL-${i}`, 'akash', { ok: true, data: {} }, AT));
    expect(list[0].issueKey).toBe('HL-204');
    expect(list.at(-1)!.issueKey).toBe('HL-5');
  });
});

describe('every Rovo action call is recorded', () => {
  it('records the action, the item, the caller from the context (not the inputs) and the citations', async () => {
    await freshSite();
    await app.actExplainBlock({ issueKey: 'HL-3', accountId: 'mallory' }, ctxOf(ADMIN));
    const [row] = (await site.store.getMeta<ActivityEntry[]>('agentActivity'))!;
    expect(row).toMatchObject({ action: 'explain-block', issueKey: 'HL-3', by: ADMIN, kind: 'ok' });
    expect(row.citations.length).toBeGreaterThan(0);
  });

  it('records a refusal', async () => {
    await freshSite();
    await app.actSaveProposal({ issueKey: 'HL-4', pageId: 'nope', stepIds: '1', causeClass: 'act of god', causeNote: 'x' }, ctxOf(ADMIN));
    const [row] = (await site.store.getMeta<ActivityEntry[]>('agentActivity'))!;
    expect(row).toMatchObject({ action: 'save-proposal', issueKey: 'HL-4', kind: 'refused' });
  });

  it('a storage failure never changes what the action returns', async () => {
    await freshSite();
    const put = site.store.putMeta.bind(site.store);
    site.store.putMeta = async (k, v) => (k === 'agentActivity' ? Promise.reject(new Error('quota')) : put(k, v));
    expect((await app.actExplainBlock({ issueKey: 'HL-3' }, ctxOf(ADMIN))).ok).toBe(true);
  });
});

describe('the Agent activity view', () => {
  it('lists newest first, with who asked and the human checkpoint that followed', async () => {
    const { svc } = await freshSite();
    const steps = (await app.actGetProcedure({ pageId: (await site.store.getSettings()).procedurePageIds!['MS-WP-03'] }, ctxOf(ADMIN))) as { ok: true; data: { procedure: { steps: { stepId: string; required: boolean }[] } } };
    const stepIds = steps.data.procedure.steps.filter((s) => s.required).map((s) => s.stepId).join(',');
    await app.actSaveProposal({ issueKey: 'HL-17', pageId: (await site.store.getSettings()).procedurePageIds!['MS-WP-03'], stepIds, causeClass: 'workmanship', causeNote: 'Drain joint not sealed.' }, ctxOf('rovo-asker'));
    let v = await svc.agentActivity({ accountId: ADMIN });
    expect(v.ok && v.data.rows[0]).toMatchObject({ action: 'save-proposal', issueKey: 'HL-17', unitId: 'A-17-1701', kind: 'ok', checkpoint: { state: 'waiting' } });
    await svc.setActingRole({ accountId: ADMIN }, { role: 'approver' });
    expect((await svc.reviewPlan({ accountId: ADMIN }, { issueKey: 'HL-17', decision: 'approve' } as never)).ok).toBe(true);
    v = await svc.agentActivity({ accountId: ADMIN });
    expect(v.ok && v.data.rows[0].checkpoint).toMatchObject({ state: 'approved' });
    expect(v.ok && v.data.rows.map((r) => r.action)).toEqual(['save-proposal', 'get-procedure']);
  });

  it('a contractor cannot read it', async () => {
    const { svc } = await freshSite();
    await svc.setActingRole({ accountId: ADMIN }, { role: 'contractor', company: 'AquaSeal Contractors' });
    expect((await svc.agentActivity({ accountId: ADMIN })).ok).toBe(false);
  });
});
