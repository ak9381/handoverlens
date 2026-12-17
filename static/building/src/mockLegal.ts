// Mock mode only: the legal parts the server desk (src/service/legalDesk.ts) does not make on its own yet. The demo's
// pinned site rules pages and its one acknowledged flag (until the demo seed has them, plan Task 8), the ?legaledit hook
// (a procedure page edited in Confluence, then read back live) and the register page (until Task 5 fills
// LegalSurfaces). Everything else is the real service.
import { parse } from 'node-html-parser';
import type { FakeConfluence, MemoryStore } from '@app/service/memory';
import type { Viewer } from '@app/service/service';
import type { Result } from '@app/core/types';
import { checkSetting, citeOf, legalRules } from '@app/core/legal';
import { LEGAL_LABEL, type LegalFlag, type LegalRule, type PinnedRules } from '@app/core/legalTypes';
import { LEGAL_LABEL_TAG, parseSiteRulesPage, renderSiteRulesPage } from '@app/core/legalPage';
import { DEMO_HOA, DEMO_HOA_TITLE, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE } from '@app/seed/legalPages';
import { parseProcedurePage } from '@app/core/procedure';

type Svc = Record<string, (...a: any[]) => Promise<any>>;
const fail = (code: string, message: string): Result<never> => ({ ok: false, error: { code, message } } as Result<never>);

export function mockLegal(h: { svc: Svc; store: MemoryStore; confluence: FakeConfluence; me: { accountId: string }; now: () => string; isAdmin: () => Promise<boolean> }) {
  const { svc, store, confluence, me, now } = h;
  const settings = () => store.getSettings();
  const pagePin = (title: string, pageId: string, version: number, url: string, kind: PinnedRules['kind'], rs: Omit<LegalRule, 'page'>[], by: string): PinnedRules => ({
    pageId, url, title, version, kind, by, at: now(), seeded: true,
    rules: rs.map((r) => ({ ...r, id: `site-${pageId}-${r.id.slice(5)}`, source: title, page: { pageId, title, version, clause: r.id.slice(5), url } })),
  });

  /** The demo's two pinned pages and its one acknowledged flag (WO-121 at 5%), once per mock store. */
  async function seed() {
    const had = await store.getLegal();
    if (had.pins.length || had.flags.length) return;
    const s = await settings();
    if (!s.spaceKey || !(await store.listWorkOrders()).length) return;
    const pins: PinnedRules[] = [];
    for (const [title, d] of [[DEMO_HOA_TITLE, DEMO_HOA], [DEMO_SUBCONTRACT_TITLE, DEMO_SUBCONTRACT]] as const) {
      const made = await confluence.createPage(s.spaceKey, title, renderSiteRulesPage(d, 'Pinned', 'Fictional DemoDev page for the demo.'), LEGAL_LABEL_TAG);
      const pg = 'conflict' in made ? await confluence.findPageByTitle(s.spaceKey, title) : made;
      const parsed = parseSiteRulesPage(renderSiteRulesPage(d, 'Pinned', ''));
      if (pg && parsed.ok) pins.push(pagePin(title, pg.pageId, 1, pg.url, d.kind, parsed.rules, 'demo:meera:approver'));
    }
    const wos = await store.listWorkOrders();
    const w121 = wos.find((w) => w.woId === 'WO-121');
    const flags: LegalFlag[] = [];
    const clause = pins.flatMap((p) => p.rules).find((r) => r.target.kind === 'setting' && r.target.key === 'retainagePct');
    if (w121 && clause) {
      await store.putWorkOrders([{ ...w121, retentionPct: 5 }]);
      const f = checkSetting('retainagePct', 5, [clause], { from: 10 })[0];
      flags.push({
        id: 'fl-wo121', ruleId: clause.id, cite: f.cite, url: clause.page?.url, scope: { kind: 'wo', woId: 'WO-121' }, key: `wo:WO-121:retainagePct:${clause.id}`,
        from: 10, to: 5, line: f.line, gate: f.gate, reason: 'VoltLine posted a performance bond for the rest of the work.', by: 'demo:priya:qa', at: now(),
        ack: { by: 'demo:meera:approver', at: now(), reason: 'The bond covers the gap. Checked with the owner in writing.' },
      });
    }
    await store.putLegal({ pins, flags });
  }

  /** ?legaledit=MS-WP-03:7:10 min: that step's hold is edited on its Confluence page, as a person would, then read back. */
  async function edit(spec: string) {
    const m = /^([A-Za-z0-9-]+):(\d+):(.+)$/.exec(spec);
    if (!m) return;
    const [, procedureId, no, period] = m;
    const page = [...confluence.pages.values()].find((p) => p.label === 'punchwalk-procedure' && parseProcedurePage(p.body, p).ok && (parseProcedurePage(p.body, p) as { procedure: { procedureId: string } }).procedure.procedureId === procedureId);
    if (!page) return;
    const root = parse(page.body);
    const row = root.querySelectorAll('table')[1]?.querySelectorAll('tr').find((tr) => tr.querySelector('td')?.text.trim() === no);
    const before = (parseProcedurePage(page.body, page) as { procedure: { steps: { stepNo: number; limit?: { period?: string } }[] } }).procedure.steps.find((x) => x.stepNo === Number(no))?.limit?.period;
    if (!row || !before || before === period) return;
    // The hold is the row's last mention of the period (the proof words before it may name it too).
    const at = row.innerHTML.lastIndexOf(before);
    row.set_content(row.innerHTML.slice(0, at) + period + row.innerHTML.slice(at + before.length));
    await confluence.updatePage(page.pageId, page.title, root.toString());
    Object.assign(confluence.pages.get(page.pageId)!, { versionBy: 'u9' });
    await svc.loadProcedure(page.pageId, true);
  }

  /** Until Task 5 fills LegalSurfaces.writeLegalRegister: one page with every rule in force and every flag. */
  const writeLegalRegister = async () => {
    const v = (await svc.viewer(me)) as Viewer | undefined;
    if (!v || v.persona !== 'developer' || (v.role !== 'approver' && !(await h.isAdmin()))) return fail('FORBIDDEN_ROLE', 'An approver or a Jira admin writes the legal register.');
    const s = await store.getLegal();
    const space = (await settings()).spaceKey ?? 'DD';
    const title = 'DemoDev legal register';
    const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const body = `<p>${LEGAL_LABEL}</p><ul>${legalRules(await svc.rulesOf(await settings()), s.pins).map((r) => `<li>${esc(citeOf(r))}: ${esc(r.summary)}${r.checked ? '' : ' Not checked yet.'}</li>`).join('')}</ul><ul>${s.flags.map((f) => `<li>${esc(f.line)}${f.reason ? ` Reason: ${esc(f.reason)}` : ''}${f.ack ? ` Acknowledged by ${esc(f.ack.by)}: ${esc(f.ack.reason)}` : ''}</li>`).join('')}</ul>`;
    const found = await confluence.findPageByTitle(space, title);
    if (found) {
      await confluence.updatePage(found.pageId, title, body);
      return { ok: true, data: found };
    }
    const made = await confluence.createPage(space, title, body, 'handoverlens-register');
    return 'conflict' in made ? fail('INTERNAL', 'The register page could not be written.') : { ok: true, data: { pageId: made.pageId, url: made.url } };
  };
  return { seed, edit, writeLegalRegister };
}
