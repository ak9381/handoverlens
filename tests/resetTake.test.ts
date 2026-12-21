// Review 4 (demo reliability): every Reset gives the same take. The keeper marks MS-WP-03 at once, a comeback raised in
// the last take stops counting, the demo's procedure draft waits for a different approver, and no cursor flies.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { renderProcedurePage } from '../src/core/procedure';
import { renderPolicyPage } from '../src/core/materialsPolicy';
import { STARTER_PROCEDURES } from '../src/seed/starter';
import { DEMO_POLICY, DEMO_POLICY_TITLE } from '../src/seed/materialsPolicy';
import { PROCEDURES } from '../src/seed/demodev';
import { DEMO_HOA_TITLE, DEMO_SUBCONTRACT_TITLE } from '../src/seed/legalPages';

const me = { accountId: 'akash' };

async function resetAll(m: ReturnType<typeof makeService>) {
  let from: number | undefined = 0;
  while (from !== undefined) {
    const r = await m.svc.resetDemo(me, { from, count: 7 });
    if (!r.ok) throw new Error(JSON.stringify(r));
    from = r.data.next;
  }
}

describe('Reset gives the same take every time', () => {
  it('the keeper runs at the end: MS-WP-03 is Needs review right after Reset', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    m.confluence.states.clear();
    await resetAll(m);
    const wp = (await m.store.listProcedureCache()).find((p) => p.procedureId === 'MS-WP-03')!;
    expect(m.confluence.states.get(wp.pageId)?.name).toBe('Needs review');
  });

  it("a comeback raised in the last take stops counting: MS-WP-03's groups are the seeded ones again", async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const count = async () => {
      const r = await m.svc.comebackPatterns(me, { procedure: 'MS-WP-03' });
      return r.ok ? r.data.procedures[0].groups.flatMap((g) => g.comebacks.map((c) => c.issueKey)).sort() : [];
    };
    const before = await count();
    const orig = (await m.store.listSnags()).find((s) => s.procedureId === 'MS-WP-03' && !s.comebackOf && !s.cameBackAs)!;
    await m.store.putSnag({ ...orig, issueKey: 'HL-99', comebackOf: orig.issueKey, state: 'in_progress' });
    await m.store.putMeta('comebackSteps', { ...(await m.store.getMeta<Record<string, unknown>>('comebackSteps')), 'HL-99': { stepId: 'MS-WP-03#8', note: 'take' } });
    expect(await count()).not.toEqual(before);
    await resetAll(m);
    expect(await count()).toEqual(before);
    expect((await m.store.getSnag('HL-99'))?.comebackOf).toBeUndefined();
  });

  it("Reset's own sample calls move no one's screen", async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const pushed: string[] = [];
    (m.svc as unknown as { deps: { pushScreen: (a: string, q: string) => Promise<void> } }).deps.pushScreen = async (_a, q) => void pushed.push(q);
    await resetAll(m);
    await m.svc.seedActivity(me, (await m.store.getSettings()).seedKeys ?? []);
    expect(pushed).toEqual([]);
    // A person's own explain-block still moves their screen.
    await m.svc.explainBlock(me, { issueKey: 'HL-3' });
    expect(pushed).toHaveLength(1);
  });

  it('Reset brings old pages up to date in its own call: home, starters, the approved rules, the policy; a page gone is skipped', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const space = (await m.store.getSettings()).spaceKey!;
    const c = m.confluence;
    // The live site on 21 Dec: Confluence's own home template, starters in the old words, the Dec 6 Texas draft, an old policy text.
    const home = await c.createPage(space, 'DemoDev Skyline Home', '<p>Welcome to your new space!</p>', '');
    const homeId = (home as { pageId: string }).pageId;
    c.homepages.set(space, homeId);
    for (const d of STARTER_PROCEDURES) await c.createPage(space, d.title, renderProcedurePage(d).replace('<p>', '<p>Starter procedure from HandoverLens. Fictional DemoDev method statement for demonstration. '), 'punchwalk-procedure');
    const rules = await c.createPage(space, 'DemoDev local rules: Texas', '<p><strong>Status: Draft.</strong> No cited library for Texas yet.</p>', 'handoverlens-rules');
    const rulesId = (rules as { pageId: string }).pageId;
    const policy = await c.findPageByTitle(space, DEMO_POLICY_TITLE);
    c.pages.get(policy!.pageId)!.body = '<p>Sample policy for the fictional DemoDev demo</p>';
    // Before 21 Dec the space and the seeded pages carried the made-up company name: Reset gives them Skyline's.
    c.spaceNames.set(space, 'DemoDev Skyline');
    const renamed = [...PROCEDURES.map((d) => d.title), DEMO_HOA_TITLE, DEMO_SUBCONTRACT_TITLE, DEMO_POLICY_TITLE];
    const ids = await Promise.all(renamed.map(async (t) => ((await c.findPageByTitle(space, t)) ?? (await c.createPage(space, t, '<p>Old text.</p>', 'handoverlens-legal')) as { pageId: string }).pageId));
    ids.forEach((id, i) => (c.pages.get(id)!.title = `DemoDev ${renamed[i].replace(/^Skyline /, '')}`));
    await m.store.putSettings({ ...(await m.store.getSettings()), materialsPolicy: { ...(await m.store.getMaterialsPolicy())!, title: 'DemoDev Materials policy' } });
    let calls = 0;
    let from: number | undefined = 0;
    const keys = (await m.store.getSettings()).seedKeys!.length;
    while (from !== undefined) {
      const r = await m.svc.resetDemo(me, { from, count: 7 });
      if (!r.ok) throw new Error(JSON.stringify(r));
      calls++;
      // The refresh is its own call after the bills (keys + 1), and the keeper's after it (keys + 2).
      if (from === keys) expect(r.data.next).toBe(keys + 1);
      if (from === keys + 1) expect(r.data.next).toBe(keys + 2);
      from = r.data.next;
    }
    const body = (id: string) => c.pages.get(id)!.body;
    expect(c.spaceNames.get(space)).toBe('Skyline');
    expect(ids.map((id) => c.pages.get(id)!.title)).toEqual(renamed);
    expect(c.pages.get(rulesId)!.title).toBe('Skyline local rules: Texas');
    expect((await m.store.getMaterialsPolicy())?.title).toBe(DEMO_POLICY_TITLE);
    // Renamed in place: one page per title, none made beside an old one.
    const titles = [...c.pages.values()].filter((p) => p.space === space).map((p) => p.title);
    expect(titles.length).toBe(new Set(titles).size);
    expect(titles.filter((t) => /DemoDev/.test(t))).toEqual([]);
    // The home is one row of the five areas, each a lozenge with its count and a link to its pages, not a bullet list.
    expect(body(homeId)).not.toContain('ac:name="children"');
    expect((body(homeId).match(/ac:name="status"/g) ?? []).length).toBe(5);
    for (const area of ['Procedures', 'Handover records', 'Pay apps', 'Rules', 'Property book']) expect(body(homeId)).toContain(`<strong>${area}</strong>`);
    expect(body(homeId)).toMatch(/<ac:parameter ac:name="title">\d+ pages<\/ac:parameter>/);
    expect(body(homeId)).toContain('/wiki/label/');
    expect(body(homeId)).toContain('Repair procedures, handover records and pay apps for Skyline, kept by SmartSnagFix.');
    for (const d of STARTER_PROCEDURES) expect(body((await c.findPageByTitle(space, d.title))!.pageId)).toBe(renderProcedurePage(d));
    expect(body(rulesId)).toContain('Status: Approved.');
    expect(body(policy!.pageId)).toContain(renderPolicyPage(DEMO_POLICY, 'Approved', ''));
    // The pinned policy is the page as it reads now, so the app never reports it as changed.
    expect((await m.store.getMaterialsPolicy())?.version).toBe(c.pages.get(policy!.pageId)!.version);
    // Starter pages are the keeper's new baseline: no "edited" flag for the rewrite.
    const base = (await m.store.getMeta<Record<string, { v: number }>>('procedureBaseline'))!;
    for (const d of STARTER_PROCEDURES) expect(base[d.procedureId]?.v, d.procedureId).toBe(c.pages.get((await c.findPageByTitle(space, d.title))!.pageId)!.version);
    // A second Reset writes no new version of a page that already reads right.
    const versions = new Map([...c.pages.values()].map((p) => [p.pageId, p.version]));
    from = 0;
    while (from !== undefined) from = ((await m.svc.resetDemo(me, { from, count: 7 })) as { data: { next?: number } }).data.next;
    for (const id of [homeId, rulesId, ...(await Promise.all(STARTER_PROCEDURES.map(async (d) => (await c.findPageByTitle(space, d.title))!.pageId)))]) expect(c.pages.get(id)!.version, id).toBe(versions.get(id));
    // The home page deleted by hand: Reset skips it and finishes.
    c.pages.delete(homeId);
    from = 0;
    while (from !== undefined) {
      const r = await m.svc.resetDemo(me, { from, count: 7 });
      expect(r.ok).toBe(true);
      from = r.ok ? r.data.next : undefined;
    }
    expect(calls).toBeGreaterThan(3);
  });
});
