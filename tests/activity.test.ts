// Agent activity: one row per Rovo action call, kept bounded, listed newest first with the human step that followed.
import { describe, expect, it } from 'vitest';
import { ACTIVITY_MAX, activityEntry, clip, groupRepeats, listActivity, lookActivity, recordActivity, type ActivityEntry } from '../src/core/activity';
import { MemoryStore } from '../src/service/memory';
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

  it('clips long text so a row stays small', () => {
    const e = activityEntry('save-proposal', 'HL-4', 'a'.repeat(200), { ok: false, error: { code: 'VALIDATION', message: 'x'.repeat(5000) } }, AT);
    expect(JSON.stringify(e).length).toBeLessThan(1024);
  });
});

describe('seconds and cost', () => {
  it('a timed action keeps its milliseconds and costs nothing (rules answered)', () => {
    const e = activityEntry('explain-block', 'HL-3', 'akash', { ok: true, data: { allowed: true } }, AT, 412.6);
    expect(e.ms).toBe(413);
    expect(e.neurons).toBeUndefined();
    expect(activityEntry('get-snag', 'HL-3', 'akash', { ok: true, data: {} }, AT).ms).toBeUndefined();
  });

  it('a photo read is a row with what the model saw, its time and its estimated neurons', () => {
    const look = { round: 1, seen: 'A brown stain on the ceiling.', status: 'ready', model: '@cf/google/gemma-4-26b-a4b-it', at: AT, modelMs: 2140 };
    expect(lookActivity('HL-22', look)).toMatchObject({ action: 'photo-look', issueKey: 'HL-22', kind: 'ok', summary: 'A brown stain on the ceiling.', ms: 2140, neurons: 19 });
    // A follow-up round carries text only, so it costs less.
    expect(lookActivity('HL-22', { ...look, round: 2 }).neurons).toBe(11);
    expect(lookActivity('HL-22', { ...look, status: 'error', error: 'The photo could not be read just now.' })).toMatchObject({ kind: 'error', summary: 'The photo could not be read just now.' });
  });

  it("the demo's sample reader names no Workers AI model, so its row costs nothing", () => {
    expect(lookActivity('HL-22', { round: 1, seen: 'A stain.', status: 'ready', model: 'sample (preview, no model)', at: AT }).neurons).toBeUndefined();
  });
});

describe('every Rovo action call is recorded', () => {
  it('records the action, the item, the caller from the context (not the inputs) and the citations', async () => {
    await freshSite();
    await app.actExplainBlock({ issueKey: 'HL-3', accountId: 'mallory' }, ctxOf(ADMIN));
    const [row] = await listActivity(site.store);
    // Timed from before the action ran, so the row can say how long it took.
    expect(row.ms).toBeGreaterThanOrEqual(0);
    expect(row).toMatchObject({ action: 'explain-block', issueKey: 'HL-3', by: ADMIN, kind: 'ok' });
    expect(row.citations.length).toBeGreaterThan(0);
  });

  it('records a refusal', async () => {
    await freshSite();
    await app.actSaveProposal({ issueKey: 'HL-4', pageId: 'nope', stepIds: '1', causeClass: 'act of god', causeNote: 'x' }, ctxOf(ADMIN));
    const [row] = await listActivity(site.store);
    expect(row).toMatchObject({ action: 'save-proposal', issueKey: 'HL-4', kind: 'refused' });
  });

  it('a storage failure never changes what the action returns', async () => {
    await freshSite();
    const put = site.store.putMeta.bind(site.store);
    site.store.putMeta = async (k, v) => (k.startsWith('activity:') ? Promise.reject(new Error('quota')) : put(k, v));
    expect((await app.actExplainBlock({ issueKey: 'HL-3' }, ctxOf(ADMIN))).ok).toBe(true);
  });
});

describe('rows never drop', () => {
  const row = (i: number, at = AT) => activityEntry('get-snag', `HL-${i}`, 'akash', { ok: true, data: {} }, at);

  it('40 calls at the same instant keep all 40 rows', async () => {
    const store = new MemoryStore();
    await Promise.all(Array.from({ length: 40 }, (_, i) => recordActivity(store, row(i))));
    const list = await listActivity(store);
    expect(list).toHaveLength(40);
    expect(new Set(list.map((e) => e.issueKey)).size).toBe(40);
  });

  it('newest first by time, and only the last 50 are kept in storage once a call prunes', async () => {
    const store = new MemoryStore();
    for (let i = 0; i < 230; i++) await recordActivity(store, row(i, new Date(Date.parse(AT) + i * 1000).toISOString()), false);
    expect((await listActivity(store))).toHaveLength(ACTIVITY_MAX);
    await recordActivity(store, row(229, new Date(Date.parse(AT) + 229 * 1000).toISOString()), true);
    const list = await listActivity(store);
    expect(list).toHaveLength(ACTIVITY_MAX);
    expect(list[0].issueKey).toBe('HL-229');
    expect(list.at(-1)!.issueKey).toBe('HL-181');
    expect([...store.meta.keys()].filter((k) => k.startsWith('activity:'))).toHaveLength(ACTIVITY_MAX);
  });

  it('rows a site kept in the older single value still show, merged by time', async () => {
    const store = new MemoryStore();
    await store.putMeta('agentActivity', [row(1, '2026-12-14T09:00:00.000Z')]);
    await recordActivity(store, row(2, '2026-12-14T10:00:00.000Z'));
    expect((await listActivity(store)).map((e) => e.issueKey)).toEqual(['HL-2', 'HL-1']);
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

// Live 17 Dec (one-atlas-armd): rows with no seconds, a refusal cut mid-word, and one contractor lookup listed 10 times.
describe('live 17 Dec: activity rows', () => {
  it('long text ends at a sentence, or a whole word with an ellipsis, never inside a word', () => {
    const long = 'HL-54 is not a SmartSnagFix punch item yet, so Jira refuses Done. To bring it in, open the SmartSnagFix panel on the work item and press Bring it in, then try again.';
    expect(clip(long, 120)).toBe('HL-54 is not a SmartSnagFix punch item yet, so Jira refuses Done.');
    const words = 'one two three four five six seven eight nine ten eleven twelve';
    const c = clip(words, 30);
    expect(c.endsWith('…') && words.startsWith(c.slice(0, -1)) && words[c.length - 1] === ' ').toBe(true);
    expect(clip('short', 30)).toBe('short');
  });

  it('a photo read with no model time takes its round time from start to finish', () => {
    expect(lookActivity('HL-21', { round: 1, seen: 'A stain.', status: 'ready', model: 'sample', at: '2026-12-15T10:00:03.400Z', startedAt: '2026-12-15T10:00:00.000Z' }).ms).toBe(3400);
    expect(lookActivity('HL-21', { round: 1, seen: '', status: 'error', model: '', at: AT, error: 'x' }).ms).toBeUndefined();
  });

  it('a contractor lookup with no company procedure says no contractor, not no procedure', () => {
    expect(activityEntry('find-contractors', undefined, 'a', { ok: true, data: { matched: false, contractors: [] } }, AT).summary).toBe('No contractor on a work order for this');
    expect(activityEntry('find-contractors', undefined, 'a', { ok: true, data: { matched: false, contractors: [], nearby: [1, 2, 3] } }, AT).summary).toBe('No contractor on a work order for this; listed 3 nearby fixers');
  });

  it('identical calls in a row are one row with how many times; a different call in between keeps them apart', () => {
    const row = (action: string, at: string, summary = 'No contractor on a work order for this'): ActivityEntry => ({ at, action, by: 'a', kind: 'ok', summary, citations: [] });
    const rows = [row('find-contractors', '2026-12-17T10:09:00Z'), ...Array.from({ length: 9 }, (_, i) => row('find-contractors', `2026-12-17T10:0${8 - i}:00Z`)), row('explain-block', '2026-12-17T09:00:00Z', 'x'), row('find-contractors', '2026-12-17T08:00:00Z')];
    const g = groupRepeats(rows);
    expect(g.map((r) => [r.action, r.times, r.since])).toEqual([['find-contractors', 10, '2026-12-17T10:00:00Z'], ['explain-block', undefined, undefined], ['find-contractors', undefined, undefined]]);
  });
});
