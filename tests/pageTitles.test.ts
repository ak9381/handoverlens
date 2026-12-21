// Page titles use a comma since 14 Dec 2026 ("Unit 1204, HL-3"); pages written before carry " · ". Writing again must
// find the older page, not add a second one next to it.
import { describe, expect, it } from 'vitest';
import { reportTitle } from '../src/core/report';
import { vpReportTitle } from '../src/core/vpReport';
import { certPageTitle } from '../src/core/runningBill';
import { VpDesk } from '../src/service/vp';
import { makeService } from './helpers';

const me = { accountId: 'akash' };

describe('page titles: a comma now, the older " · " title still found', () => {
  it('the title builders take the separator', () => {
    const snag = { unitId: 'A-12-1204', issueKey: 'HL-3' } as never;
    expect(reportTitle(snag, 'Unit 1204')).toBe('Unit 1204, HL-3');
    expect(reportTitle(snag, 'Unit 1204', ' · ')).toBe('Unit 1204 · HL-3');
    expect(vpReportTitle('2026-12-14')).toBe('SmartSnagFix weekly report, week of Dec 14, 2026');
    expect(certPageTitle({ billNo: 'RA-1', contractor: 'AquaSeal Contractors', woId: 'WO-113' })).toMatch(/certification, AquaSeal Contractors WO-113$/);
  });

  it('a handover record written under the older title is the one handed back', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const closed = (await m.svc['store'].listSnags()).find((s) => s.state === 'closed')!;
    const unit = (await m.svc.getSnagChain(me, { issueKey: closed.issueKey }));
    const label = unit.ok ? unit.data.unitLabel : closed.unitId;
    const space = (await m.svc['store'].getSettings()).spaceKey!;
    const old = await m.confluence.createPage(space, reportTitle(closed, label, ' · '), '<p>older record</p>', 'punchwalk-handover');
    const r = await m.svc.createHandoverReport(me, { issueKey: closed.issueKey });
    expect(r.ok && 'pageId' in old && r.data.pageId).toBe('pageId' in old && old.pageId);
    expect([...m.confluence.pages.values()].filter((p) => p.title.endsWith(closed.issueKey))).toHaveLength(1);
    // Closed again (a take after Reset): the page carries today's record, not the old text.
    const page = [...m.confluence.pages.values()].find((p) => p.title.endsWith(closed.issueKey))!;
    expect(page.body).not.toContain('older record');
    expect(page.body).toContain('Handover record');
  });

  it("this week's VP page under the older title is updated in place and takes the new title", async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const svc = m.svc;
    const desk = new VpDesk({
      deps: svc['deps'], store: svc['store'], now: () => svc['now'](), viewer: (c) => svc.viewer(c), safe: (fn) => svc['safe'](fn),
      loadChain: (k) => svc['loadChain'](k), nameOf: (a, v) => svc.nameOf(a, v), rules: (s) => svc['rulesOf'](s), billing: svc['billing'],
      teamsOf: async () => [], thread: async () => [],
    });
    const first = await desk.writeVpReport(me);
    if (!first.ok) throw new Error(JSON.stringify(first));
    const page = m.confluence.pages.get(first.data.pageId)!;
    page.title = page.title.replace(', week of', ' · week of');
    const again = await desk.writeVpReport(me);
    expect(again.ok && again.data).toMatchObject({ pageId: first.data.pageId, updated: true });
    expect(page.title).toBe(first.data.title);
  });
});
