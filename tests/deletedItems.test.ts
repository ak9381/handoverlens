// A Jira work item deleted on the site: the trigger (avi:jira:deleted:issue) forgets the punch item, and Run setup
// again, Reset and Sync now catch up on items deleted before SmartSnagFix listened.
import { describe, expect, it, vi } from 'vitest';
import { ADMIN, freshSite, site } from './evals/harness';
import * as app from '../src/index';
import { CONNECTION_KEY } from '../src/service/graphSync';
import { graphIds } from '../src/core/graphMap';

vi.mock('../src/forge/photoLooker', () => ({ ForgePhotoLooker: class {} }));

const admin = { accountId: ADMIN };
const resolve = (name: string, payload: Record<string, unknown> = {}) =>
  (app.handler as (r: unknown, b: unknown) => Promise<{ ok: boolean; data?: any }>)({ call: { functionKey: name, payload }, context: { extension: { issue: { key: 'HL-3' } } } }, { principal: { accountId: ADMIN } });
const deleted = (key: string) => app.captureCreated({ eventType: 'avi:jira:deleted:issue', issue: { key }, atlassianId: ADMIN });

/** What the tower, the item lists, the bills and the VP show, as one string. */
async function screens() {
  const out = await Promise.all(['getPlanView', 'getDashboard', 'getVpSummary', 'billStatement'].map((n) => resolve(n)));
  for (const r of out) expect(r.ok).toBe(true);
  return JSON.stringify(out);
}

async function connected() {
  const s = await freshSite();
  await site.store.putMeta(CONNECTION_KEY, { connectionId: 'conn-1', at: '2026-12-15T10:00:00.000Z' });
  expect((await resolve('syncGraph')).ok).toBe(true);
  return s;
}

describe('a punch item deleted in Jira', () => {
  it('a comeback with a chain and a bill line: chain, part, links, graph record and screens forget it; one tombstone stays', async () => {
    await connected();
    const back = (await site.store.listSnags()).find((x) => x.comebackOf && x.woId)!;
    const orig = back.comebackOf!;
    expect((await site.store.listRecords(back.issueKey)).length).toBeGreaterThan(0);
    expect(await site.store.getBillPart(back.issueKey)).toBeDefined();
    expect(site.graph.objects.has(graphIds.item(back.issueKey))).toBe(true);
    expect(await screens()).toContain(`"${back.issueKey}"`);

    site.jira.issues.delete(back.issueKey);
    await deleted(back.issueKey);

    expect(await site.store.getSnag(back.issueKey)).toBeUndefined();
    expect(await site.store.listRecords(back.issueKey)).toEqual([]);
    expect(await site.store.getBillPart(back.issueKey)).toBeUndefined();
    expect((await site.store.getSnag(orig))?.cameBackAs).toBeUndefined();
    const index = (await site.store.getMeta<Record<string, { issueKey: string }[]>>('billComebacks')) ?? {};
    expect(JSON.stringify(index)).not.toContain(`"${back.issueKey}"`);
    expect((await site.store.getMeta<Record<string, unknown>>('comebackSteps'))?.[back.issueKey]).toBeUndefined();
    expect(site.graph.objects.has(graphIds.item(back.issueKey))).toBe(false);
    expect(await site.store.getMeta(`twg:item:${back.issueKey}`)).toBeUndefined();
    // The original's graph record no longer names its comeback.
    expect(JSON.stringify(site.graph.objects.get(graphIds.item(orig)))).not.toContain(`"${back.issueKey}"`);
    expect(JSON.stringify(await site.store.getBillSnapshot(back.woId))).not.toContain(`"${back.issueKey}"`);
    const audit = await site.store.listAudit(back.issueKey);
    expect(audit.map((a) => a.action)).toEqual(['deleted_in_jira']);
    expect(await screens()).not.toContain(`"${back.issueKey}"`);
  });

  it('the original of a comeback: the comeback stays and stops pointing at it', async () => {
    await freshSite();
    const back = (await site.store.listSnags()).find((x) => x.comebackOf)!;
    site.jira.issues.delete(back.comebackOf!);
    await deleted(back.comebackOf!);
    expect(await site.store.getSnag(back.comebackOf!)).toBeUndefined();
    expect((await site.store.getSnag(back.issueKey))?.comebackOf).toBeUndefined();
    expect(await screens()).not.toContain(`"${back.comebackOf}"`);
  });

  it('twice (double delivery): the second does nothing, one tombstone', async () => {
    await freshSite();
    const before = (await site.store.listSnags()).length;
    await deleted('HL-5');
    await deleted('HL-5');
    expect((await site.store.listSnags()).length).toBe(before - 1);
    expect((await site.store.listAudit('HL-5')).length).toBe(1);
  });

  it('not ours: another project, or a key with no punch item, changes nothing', async () => {
    await freshSite();
    const before = JSON.stringify(await site.store.listSnags());
    await deleted('OPS-5');
    await deleted('HL-999');
    expect(JSON.stringify(await site.store.listSnags())).toBe(before);
    expect(await site.store.listAudit('HL-999')).toEqual([]);
  });

  it('a deleted demo item stays forgotten: Reset skips it and the demo is not called unfinished', async () => {
    await freshSite();
    await deleted('HL-5');
    const r = await site.store.getSettings();
    expect(r.seedKeys).toContain('HL-5');
    let next: number | undefined = 0;
    while (next !== undefined) {
      const x = await resolve('resetDemo', { from: next, count: 5 });
      expect(x.ok).toBe(true);
      next = x.data.next;
    }
    expect(await site.store.getSnag('HL-5')).toBeUndefined();
    expect((await resolve('getPlanView')).data.demoUnfinished).toBeUndefined();
  });
});

describe('catch-up for items deleted before the trigger listened', () => {
  it('Run setup again forgets every stored item Jira no longer has, and says how many', async () => {
    await freshSite();
    for (const k of ['HL-5', 'HL-12']) site.jira.issues.delete(k);
    const r = await resolve('setupDemoDev', { phase: 'phone' });
    expect(r.ok).toBe(true);
    expect(r.data.steps.find((s: { label: string }) => s.label === 'Deleted in Jira')?.detail).toBe('Removed 2 items deleted in Jira.');
    expect(await site.store.getSnag('HL-5')).toBeUndefined();
    expect(await site.store.getSnag('HL-12')).toBeUndefined();
    expect(await screens()).not.toMatch(/"HL-(5|12)"/);
    // Nothing more to remove: no line.
    const again = await resolve('setupDemoDev', { phase: 'phone' });
    expect(again.data.steps.some((s: { label: string }) => s.label === 'Deleted in Jira')).toBe(false);
  });

  it('Reset the demo and Sync now catch up too', async () => {
    await connected();
    site.jira.issues.delete('HL-7');
    const reset = await resolve('resetDemo', { from: 0, count: 5 });
    expect(reset.data.removedDeleted).toBe(1);
    expect(await site.store.getSnag('HL-7')).toBeUndefined();
    site.jira.issues.delete('HL-11');
    const sync = await resolve('syncGraph');
    expect(sync.data.removedDeleted).toBe(1);
    expect(site.graph.objects.has(graphIds.item('HL-11'))).toBe(false);
  });

  it('every item missing at once is taken as Jira not answering: nothing is removed', async () => {
    await freshSite();
    const n = (await site.store.listSnags()).length;
    site.jira.issues.clear();
    await resolve('setupDemoDev', { phase: 'phone' });
    expect((await site.store.listSnags()).length).toBe(n);
  });
});
