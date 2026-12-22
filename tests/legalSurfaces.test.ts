// The legal agent on Atlassian surfaces (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 5): Rovo lines,
// the legal register page, the handoverlens.legal issue property and the Teamwork Graph lines.
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeGraph, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { renderSiteRulesPage, LEGAL_LABEL_TAG, type SiteRulesDraft } from '../src/core/legalPage';
import { DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE } from '../src/seed/legalPages';
import { PROCEDURES } from '../src/seed/demodev';
import { renderProcedurePage } from '../src/core/procedure';
import { LEGAL_LIBRARY } from '../src/core/legalRules';
import { decisionLine, graphIds, itemLabels, workOrderObject } from '../src/core/graphMap';
import { CONNECTION_KEY } from '../src/service/graphSync';
import { LEGAL_PROPERTY, LegalSurfaces } from '../src/service/legalSurfaces';

const ME = { accountId: 'akash' }; // a Jira admin, acting as the approver
const U2 = { accountId: 'u2' }; // a second approver
const QA = { accountId: 'q1' };

async function site() {
  let t = Date.parse('2026-12-06T06:00:00.000Z');
  let n = 0;
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const confluence = new FakeConfluence();
  const graph = new FakeGraph();
  const svc = new HandoverService({ store, jira, confluence, jiraAdmin: new FakeJiraAdmin(), graph, now: () => new Date((t += 60_000)).toISOString(), rand: () => String(++n) });
  jira.validator = (key) => svc.validateClose(key);
  await svc.seedDemo(ME, {});
  jira.admins = new Set(['akash']);
  store.personas.set('u2', 'approver');
  store.personas.set('u9', 'approver');
  await svc.setActingRole(ME, { role: 'approver' });
  return { svc, store, jira, confluence, graph };
}
type Site = Awaited<ReturnType<typeof site>>;

async function pin(m: Site, draft: SiteRulesDraft, title: string) {
  const made = await m.confluence.createPage('DD', title, renderSiteRulesPage(draft, 'Draft', 'Fictional.'), LEGAL_LABEL_TAG);
  if ('conflict' in made) throw new Error('conflict');
  const r = await m.svc.pinSiteRules(U2, { pageId: made.pageId });
  if (!r.ok) throw new Error(JSON.stringify(r));
}

/** The MS-WP-03 page edited in Confluence so step 7 holds 10 min, then read back live. */
async function loosen(m: Site) {
  const def = structuredClone(PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!);
  def.steps[6].limit = { ...def.steps[6].limit!, period: '10 min' };
  const page = [...m.confluence.pages.values()].find((p) => p.title.includes('MS-WP-03'))!;
  await m.confluence.updatePage(page.pageId, page.title, renderProcedurePage(def), 'u9');
  await m.svc.pinProcedureVersion(page.pageId);
  return page.pageId;
}

describe('legal-check', () => {
  it('an MS-WP-03 item: IPC §312.9 on step 7 with its url, no checked rule on step 8, nothing quoted', async () => {
    const m = await site();
    const r = await m.svc.legalCheck(ME, { issueKey: 'HL-3' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.lines.some((l) => l.includes('IPC §312.9 (shower liners)'))).toBe(true);
    expect(r.data.lines).toContain('Step 8: No checked rule here.');
    const rule = LEGAL_LIBRARY.find((x) => x.section === '§312.9')!;
    expect(r.data.citations).toContainEqual({ label: 'IPC §312.9', url: rule.url });
    expect(r.data.lines.join('\n')).not.toMatch(/["“”–—·]/);
    expect(r.data.label).toBe('Indicative, not legal advice.');
  });

  it('a work order after the pinned clause 0% save names the flag, the reason and who can acknowledge', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, reason: 'Trade posted a bond instead' })).ok).toBe(true);
    const r = await m.svc.legalCheck(ME, { woId: 'wo-113' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const flag = r.data.lines.find((l) => l.startsWith('Flagged: '))!;
    expect(flag).toContain('Skyline subcontract terms, clause 7.2');
    expect(flag).toContain('Trade posted a bond instead');
    expect(flag).toContain('Morgan Shaw or a Jira admin can acknowledge');
    expect(r.data.lines.some((l) => l.startsWith('WO-113 retainage: Below Skyline subcontract terms, clause 7.2'))).toBe(true);
    expect(r.data.lines.some((l) => l.startsWith('Options: '))).toBe(true);
  });

  it('a contractor gets FORBIDDEN_ROLE, the work order in an input changes nothing; bad inputs are refused', async () => {
    const m = await site();
    await m.svc.setActingRole(QA, { role: 'contractor', company: 'AquaSeal Contractors' });
    const other = (await m.store.listWorkOrders()).find((w) => w.contractorName !== 'AquaSeal Contractors')!;
    // A stranger with no role (demo mode off) is covered in tests/evals/actions.test.ts; in demo mode everyone is QA.
    for (const who of [QA]) {
      const r = await m.svc.legalCheck(who, { woId: other.woId });
      expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
      const f = await m.svc.legalFlags(who, {});
      expect(!f.ok && f.error.code).toBe('FORBIDDEN_ROLE');
      const w = await m.svc.writeLegalRegister(who);
      expect(!w.ok && w.error.code).toBe('FORBIDDEN_ROLE');
    }
    expect((await m.svc.legalCheck(ME, { issueKey: 'HL-3; drop' }) as { ok: boolean; error?: { code: string } }).error?.code).toBe('VALIDATION');
    expect((await m.svc.legalCheck(ME, { issueKey: 'HL-999' }) as { ok: boolean; error?: { code: string } }).error?.code).toBe('NOT_FOUND');
  });
});

describe('legal-flags', () => {
  it('counts match getLegal, by building, floor and work order', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, reason: 'Trade posted a bond instead' });
    await loosen(m);
    // The procedure flags reach Tower A through the item planned on the loosened version.
    expect((await m.svc.proposeFromProcedure(ME, { issueKey: 'HL-13' })).ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    const live = l.ok ? l.data.flags.filter((f) => !f.closed) : [];
    const r = await m.svc.legalFlags(ME, { tower: 'A' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.open).toBe(live.filter((f) => !f.ack).length);
    expect(r.data.acknowledged).toBe(live.filter((f) => f.ack).length);
    expect(r.data.open).toBe(3);
    const wo = await m.svc.legalFlags(ME, { woId: 'WO-113' });
    expect(wo.ok && wo.data.lines[0]).toMatch(/^Work order WO-113: Below Skyline subcontract terms, clause 7\.2.*Release and certify are held\. Morgan Shaw or a Jira admin can acknowledge\.$/);
    const none = await m.svc.legalFlags(ME, { tower: 'Z' });
    expect(none.ok && none.data).toMatchObject({ open: 0, acknowledged: 0, lines: ['No legal flags open or acknowledged here.', 'Indicative, not legal advice.'] });
    expect((await m.svc.legalFlags(ME, { floor: -1 }) as { error?: { code: string } }).error?.code).toBe('VALIDATION');
  });
});

describe('the legal register page', () => {
  it('is created once and updated the second time', async () => {
    const m = await site();
    const a = await m.svc.writeLegalRegister(ME);
    if (!a.ok) throw new Error(JSON.stringify(a));
    const page = m.confluence.pages.get(a.data.pageId)!;
    expect(page.title).toBe('Skyline legal register');
    expect(page.body).toContain('IPC §312.9');
    const b = await m.svc.writeLegalRegister(ME);
    expect(b.ok && b.data.pageId).toBe(a.data.pageId);
    expect(m.confluence.pages.get(a.data.pageId)!.version).toBe(2);
    expect([...m.confluence.pages.values()].filter((p) => p.title === 'Skyline legal register')).toHaveLength(1);
  });
});

describe('the handoverlens.legal property and the graph', () => {
  it('an item planned on the loosened version reads open 1; one planned before reads 0; publish writes it', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    await loosen(m);
    expect((await m.svc.proposeFromProcedure(ME, { issueKey: 'HL-13' })).ok).toBe(true);
    const surfaces = (m.svc as unknown as { legalSurfaces: LegalSurfaces }).legalSurfaces;
    expect(await surfaces.itemProperty('HL-13')).toEqual({ open: 1, acknowledged: 0, rules: expect.arrayContaining(['Skyline subcontract terms, clause 11.3', 'IPC §312.9']) });
    expect(await surfaces.itemProperty('HL-1')).toMatchObject({ open: 0, acknowledged: 0 });
    await surfaces.publish();
    expect(m.jira.properties.get(`HL-13/${LEGAL_PROPERTY}`)).toMatchObject({ open: 1 });
  });

  it('publish with a failing Jira port resolves without throwing', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    await loosen(m);
    m.jira.setIssueProperty = async () => { throw new Error('Jira down'); };
    const surfaces = (m.svc as unknown as { legalSurfaces: LegalSurfaces }).legalSurfaces;
    await expect(surfaces.publish()).resolves.toBeUndefined();
    await expect(surfaces.publish('HL-3')).resolves.toBeUndefined();
  });

  it('a connected site: the item record carries the flag line and the legal-flag label, the work order its cite with no amount', async () => {
    const m = await site();
    await m.store.putMeta(CONNECTION_KEY, { connectionId: 'c1', at: '2026-12-15' });
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, reason: 'Trade posted a bond instead' });
    await loosen(m);
    expect((await m.svc.proposeFromProcedure(ME, { issueKey: 'HL-13' })).ok).toBe(true);
    const item = m.graph.objects.get(graphIds.item('HL-13')) as unknown as { 'atlassian:document': { content: { text: string }; labels: string[] } };
    expect(item['atlassian:document'].labels).toContain('legal-flag');
    expect(item['atlassian:document'].content.text).toMatch(/Legal flag raised by .* on 2026-12-\d\d: Below Skyline subcontract terms, clause 11\.3/);
    const wo = m.graph.objects.get(graphIds.workOrder('WO-113')) as unknown as { 'atlassian:document': { content: { text: string }; labels: string[] } };
    const line = wo['atlassian:document'].content.text.split('\n').find((x) => x.startsWith('Legal flag'))!;
    expect(line).toMatch(/^Legal flag Skyline subcontract terms, clause 7\.2, raised by .*: open, release and certify held\.$/);
    expect(line).not.toMatch(/\d+%|\$/);
  });

  it('decision words and labels', () => {
    expect(decisionLine({ kind: 'legal_flag', by: 'Morgan Shaw', at: '2026-12-18T10:00:00Z', line: 'Below IPC §312.9.' })).toBe('Legal flag raised by Morgan Shaw on 2026-12-18: Below IPC §312.9.');
    expect(decisionLine({ kind: 'legal_ack', by: 'Morgan Shaw', at: '2026-12-18T10:00:00Z', line: 'IPC §312.9. Agreed in writing.' })).toBe('Legal flag acknowledged by Morgan Shaw on 2026-12-18: IPC §312.9. Agreed in writing.');
    const fact = { issueKey: 'HL-1', link: 'l', building: 'A', unitId: 'u', unitLabel: 'Unit 1', room: 'Bath', trade: 'waterproofing', stateLabel: 'Open', done: false, steps: [], raisedAt: 'x' };
    expect(itemLabels({ ...fact, legalOpen: true })).toContain('legal-flag');
    expect(itemLabels(fact)).not.toContain('legal-flag');
    const wo = { woId: 'WO-1', contractorName: 'C', trade: 't', tower: 'A', floorFrom: 1, floorTo: 2 } as never;
    expect((workOrderObject(wo, [], 'h', 'n', [], ['Legal flag X.'])['atlassian:document'] as { labels: string[] }).labels).toContain('legal-flag');
  });
});
