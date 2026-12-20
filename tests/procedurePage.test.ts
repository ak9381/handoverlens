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

  it('procedureAtlas: each used procedure as its steps, with proven counts, the comebacks on their failed step, and site staff only', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const r = await m.svc.procedureAtlas(me);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const used = r.data.procedures.filter((p) => p.items > 0);
    expect(used.length).toBeGreaterThan(0);
    for (const p of used) {
      expect(p.steps.length).toBeGreaterThan(0);
      for (const st of p.steps) expect(st.proven).toBeLessThanOrEqual(p.items);
      expect(p.steps.reduce((n, st) => n + st.failed.length, 0)).toBeLessThanOrEqual(p.comebacks);
    }
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect(await m.svc.procedureAtlas(me)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
  });
});
