// The Confluence byline on a procedure page: the items fixed with that procedure, which came back, site staff only.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';

const me = { accountId: 'akash' };

describe('procedurePage', () => {
  it('lists the items that use the page, links each to the tower, and says none for an unknown page', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/p?${q}`;
    const snags = await m.store.listSnags();
    const proc = (await m.store.listProcedureCache()).find((p) => snags.some((s) => s.procedureId === p.procedureId))!;
    const using = snags.filter((s) => s.procedureId === proc.procedureId);
    expect(using.length).toBeGreaterThan(0);
    const r = await m.svc.procedurePage(me, { pageId: proc.pageId });
    expect(r.ok && r.data.procedure?.title).toBe(proc.title);
    expect(r.ok && r.data.items.map((i) => i.issueKey).sort()).toEqual(using.map((s) => s.issueKey).sort());
    if (r.ok && r.data.items[0]) expect(r.data.items[0].link).toBe(`https://site/p?flat=${encodeURIComponent(r.data.items[0].unitId)}&snag=${r.data.items[0].issueKey}`);
    expect(await m.svc.procedurePage(me, { pageId: 'nope' })).toMatchObject({ ok: true, data: { procedure: null, items: [] } });
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: using[0].issueKey });
    expect(await m.svc.procedurePage(me, { pageId: proc.pageId })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
  });

  it('MS-WP-03 gives a cell per step: open items at that step, and the comebacks on the step they failed', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/p?${q}`;
    const wp = (await m.store.listProcedureCache()).find((p) => p.procedureId === 'MS-WP-03')!;
    const r = await m.svc.procedurePage(me, { pageId: wp.pageId });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.steps.map((s) => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.data.steps[7].cameBack).toBe(3);
    expect(r.data.vpLink).toBe('https://site/p?tab=vp');
    // HL-3 waits on step 3 (2 of 8 done): it is counted there, and the cell opens it.
    expect(r.data.steps[2].atStep).toBeGreaterThan(0);
    expect(r.data.steps.reduce((n, s) => n + s.atStep, 0)).toBeLessThanOrEqual(r.data.items.filter((i) => !i.done).length);
    const first = r.data.steps.find((s) => s.atStep > 0)!;
    expect(r.data.items.some((i) => i.issueKey === first.first)).toBe(true);
  });

  it('a change waiting on the approver links to its card on the tower (lane F9)', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/p?${q}`;
    const wp = (await m.store.listProcedureCache()).find((p) => p.procedureId === 'MS-WP-03')!;
    const none = await m.svc.procedurePage(me, { pageId: wp.pageId });
    expect(none.ok && none.data.changeLink).toBeUndefined();
    const d = await m.svc.proposeProcedureChange(me, { procedureId: 'MS-WP-03', stepName: 'Seal the shower wall joint with backer rod and sealant, then flood test', evidence: 'Photos of the backer rod, the sealant and the flood test', comebackKeys: 'HL-19,HL-23,HL-24', reading: 'All three came back at the shower wall joint.' });
    expect(d.ok).toBe(true);
    const r = await m.svc.procedurePage(me, { pageId: wp.pageId });
    expect(r.ok && r.data.pending).toBe(1);
    expect(r.ok && r.data.changeLink).toBe('https://site/p?tab=site&change=MS-WP-03');
  });
});
