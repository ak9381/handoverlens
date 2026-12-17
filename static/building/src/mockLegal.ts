// Mock mode only: ?legaledit=<procedureId>:<stepNo>:<period> edits that step's hold on the in-memory Confluence page,
// as a person would in Confluence, then reads it back live so the server desk raises its flags (plan Task 6).
// ?legalstale edits the pinned subcontract page, so its pin reads "changed since pinned".
import { parse } from 'node-html-parser';
import type { FakeConfluence } from '@app/service/memory';
import { parseProcedurePage } from '@app/core/procedure';
import { LEGAL_LABEL_TAG } from '@app/core/legalPage';

export function mockLegal({ svc, confluence }: { svc: { loadProcedure: (pageId: string, live: boolean) => Promise<unknown>; legal: { checkPins: () => Promise<number> } }; confluence: FakeConfluence }) {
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

  /** ?legalstale: the pinned subcontract page is edited in Confluence, then the daily check marks its pin stale. */
  async function stale() {
    const page = [...confluence.pages.values()].find((p) => p.label === LEGAL_LABEL_TAG && /subcontract/i.test(p.title));
    if (!page) return;
    await confluence.updatePage(page.pageId, page.title, `${page.body}<p>Edited in Confluence.</p>`);
    await svc.legal.checkPins();
  }

  return { edit, stale };
}
