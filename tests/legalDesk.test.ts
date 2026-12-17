// The legal desk (plan docs/superpowers/plans/2026-12-17-legal-agent.md, Task 4): checks at each writer, flags with a
// reason, holds lifted only by a second person, pins read from Confluence pages, hours notes on the thread only.
import { describe, expect, it, vi } from 'vitest';
import { jpeg, makeService } from './helpers';
import { renderSiteRulesPage, LEGAL_LABEL_TAG, type SiteRulesDraft } from '../src/core/legalPage';
import { DEMO_HOA, DEMO_HOA_TITLE, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE } from '../src/seed/legalPages';
import { PROCEDURES } from '../src/seed/demodev';
import { renderProcedurePage } from '../src/core/procedure';
import { draftFromPack, renderRulesPage } from '../src/core/rulesPage';
import { RULES } from '../src/core/rules';
import { LegalSurfaces } from '../src/service/legalSurfaces';
import { LEGAL_LABEL } from '../src/core/legalTypes';
import { auditWords } from '../src/core/thread';

const ME = { accountId: 'akash' }; // a Jira admin, acting as the approver
const U2 = { accountId: 'u2' }; // a second approver
const QA = { accountId: 'q1' }; // QA, not an admin
const U9 = { accountId: 'u9' }; // an approver who edits the procedure page

async function site() {
  const m = makeService();
  await m.svc.seedDemo(ME, {});
  m.jira.admins = new Set(['akash']);
  m.store.personas.set('u2', 'approver');
  m.store.personas.set('u9', 'approver');
  await m.svc.setActingRole(ME, { role: 'approver' });
  return m;
}
type Site = Awaited<ReturnType<typeof site>>;

async function pin(m: Site, draft: SiteRulesDraft, title: string) {
  const made = await m.confluence.createPage('DD', title, renderSiteRulesPage(draft, 'Draft', 'Fictional.'), LEGAL_LABEL_TAG);
  if ('conflict' in made) throw new Error('conflict');
  const r = await m.svc.pinSiteRules(U2, { pageId: made.pageId });
  if (!r.ok) throw new Error(JSON.stringify(r));
  return made.pageId;
}

const wpPage = (m: Site) => [...m.confluence.pages.values()].find((p) => p.title.includes('MS-WP-03'))!;
async function editPonding(m: Site, period: string, by: string) {
  const def = structuredClone(PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!);
  def.steps[6].limit = { ...def.steps[6].limit!, period };
  const page = wpPage(m);
  await m.confluence.updatePage(page.pageId, page.title, renderProcedurePage(def), by);
  return page.pageId;
}

describe('retainage on a work order', () => {
  it('with no pin, 0% saves with no reason, raises no flag and holds nothing (§53.101 is information)', async () => {
    const m = await site();
    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0 })).ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags).toEqual([]);
    expect(l.ok && l.data.label).toBe(LEGAL_LABEL);
    expect((await m.svc.certifyRunningBill(ME, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
  });

  it('a pinned subcontract clause asks for a reason, flags, holds release and certify until a second approver acknowledges', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    const before = (await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113');
    const no = await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0 });
    expect(!no.ok && no.error.code).toBe('VALIDATION');
    const details = !no.ok ? (no.error.details as { needsReason: boolean; legal: { status: string; cite: string }[] }) : undefined;
    expect(details?.needsReason).toBe(true);
    expect(details?.legal.some((f) => f.status === 'deviates' && f.cite === 'DemoDev subcontract terms, clause 7.2')).toBe(true);
    expect(details?.legal.some((f) => f.status === 'info' && f.cite === 'Tex. Prop. Code §53.101(a)')).toBe(true);
    expect((await m.store.listWorkOrders()).find((w) => w.woId === 'WO-113')).toEqual(before);
    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, reason: 'short' })).ok).toBe(false);

    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, reason: 'Trade posted a bond instead' })).ok).toBe(true);
    let l = await m.svc.getLegal(ME);
    const open = l.ok ? l.data.flags.filter((f) => !f.closed) : [];
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ gate: true, cite: 'DemoDev subcontract terms, clause 7.2', reason: 'Trade posted a bond instead', canAck: false, who: 'Megan Shaw or a Jira admin' });
    expect((await m.store.listAudit('legal:wo:WO-113')).map((e) => e.action)).toContain('legal_flag_raised');
    const raised = (await m.store.listAudit('legal:wo:WO-113')).find((e) => e.action === 'legal_flag_raised')!;
    expect(auditWords(raised, () => '')).toBe('Flagged: Below DemoDev subcontract terms, clause 7.2: at least 10%. This is 0%.');

    const cert = await m.svc.certifyRunningBill(ME, { woId: 'WO-113', billNo: 'RA-1' });
    expect(!cert.ok && cert.error.code).toBe('GATE_BLOCKED');
    expect(!cert.ok && cert.error.message).toMatch(/clause 7\.2/);
    const rel = await m.svc.releaseRetainage(ME, { woId: 'WO-113', floor: 'A-12' });
    expect(!rel.ok && rel.error.code).toBe('GATE_BLOCKED');
    // Another work order is not held.
    expect((await m.svc.releaseRetainage(ME, { woId: 'WO-122', floor: 'A-20' })).ok).toBe(true);

    const self = await m.svc.legalAcknowledge(ME, { flagId: open[0].id, reason: 'I agree with myself' });
    expect(!self.ok && self.error.code).toBe('SOD_VIOLATION');
    const qa = await m.svc.legalAcknowledge(QA, { flagId: open[0].id, reason: 'Looks fine to me' });
    expect(!qa.ok && qa.error.code).toBe('FORBIDDEN_ROLE');
    expect((await m.svc.legalAcknowledge(U2, { flagId: open[0].id, reason: 'short' })).ok).toBe(false);
    const ack = await m.svc.legalAcknowledge(U2, { flagId: open[0].id, reason: 'Bond seen 18 Dec' });
    expect(ack.ok && ack.data).toMatchObject({ ack: { reason: 'Bond seen 18 Dec' } });
    expect((await m.svc.certifyRunningBill(ME, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
    l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags.find((f) => f.id === open[0].id)?.ack?.by).toBe('u2:approver');
    expect((await m.store.listAudit('legal:wo:WO-113')).map((e) => e.action)).toContain('legal_flag_acknowledged');

    // Restoring the value closes the flag; the history stays.
    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 10 })).ok).toBe(true);
    l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags.find((f) => f.id === open[0].id)?.closed?.why).toBe('restored');
  });

  it('a team of one: the same person in another role is refused, then the labelled demo override is audited', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, reason: 'Trade posted a bond instead' })).ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    const id = l.ok ? l.data.flags[0].id : '';
    await m.svc.setActingRole(ME, { role: 'qa' }); // still a Jira admin
    const first = await m.svc.legalAcknowledge(ME, { flagId: id, reason: 'Bond seen on site' });
    expect(!first.ok && first.error).toMatchObject({ code: 'SOD_VIOLATION', details: { demoOverride: true } });
    expect((await m.svc.certifyRunningBill(ME, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(false);
    expect((await m.svc.legalAcknowledge(ME, { flagId: id, reason: 'Bond seen on site', demoOverride: true })).ok).toBe(true);
    expect((await m.store.listAudit('legal:wo:WO-113')).map((e) => e.action)).toContain('demo_override');
  });

  it('saving 0% twice with a reason leaves one open flag (one per key)', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    for (const reason of ['Trade posted a bond instead', 'Still bonded, saved again']) expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, labourRate: 330, reason })).ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags.filter((f) => !f.closed)).toHaveLength(1);
  });

  it('California, 13 floors, no pin: 10% needs a reason and raises a gating §8811 flag; getRates carries the rules', async () => {
    const m = await site();
    await m.store.putSettings({ ...(await m.store.getSettings()), rulesPack: 'US-CA' });
    const no = await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 10 });
    expect(!no.ok && (no.error.details as { needsReason?: boolean })?.needsReason).toBe(true);
    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 10, reason: 'Owner contract allows ten' })).ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags.filter((f) => !f.closed).map((f) => [f.cite, f.gate])).toEqual([['Cal. Civ. Code §8811', true]]);
    const rates = await m.svc.getRates(ME);
    expect(rates.ok && rates.data.legal?.stories).toBe(20);
    expect(rates.ok && rates.data.legal?.rules.some((r) => r.id === 'ca-8811-retention')).toBe(true);
    expect(rates.ok && rates.data.legal?.flags).toHaveLength(1);
  });
});

describe('local rules approval', () => {
  it('a Texas page with 90 due days needs the approver\'s reason for that row, then stores an acknowledged flag', async () => {
    const m = await site();
    await m.svc.setActingRole(ME, { role: 'qa' });
    const d = await m.svc.draftLocalRules(ME, { country: 'Texas' });
    if (!d.ok) throw new Error(JSON.stringify(d));
    const draft = { ...draftFromPack(RULES['US-TX']), dueDays: '90' };
    await m.confluence.updatePage(d.data.pageId, d.data.title, renderRulesPage(draft, 'Draft', 'x'));
    const no = await m.svc.approveLocalRules(U2, {});
    expect(!no.ok && no.error.code).toBe('VALIDATION');
    expect(!no.ok && no.error.message).toMatch(/dueDays/);
    const yes = await m.svc.approveLocalRules(U2, { reasons: { dueDays: 'Owner agreed to 90 days in writing' } });
    expect(yes.ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    const f = l.ok ? l.data.flags.find((x) => x.scope.kind === 'pack') : undefined;
    expect(f).toMatchObject({ by: 'akash:qa', reason: 'Owner agreed to 90 days in writing', ack: { by: 'u2:approver' } });
  });
});

describe('a procedure page edited in Confluence', () => {
  it('raises one gating and one non-gating flag on the new version; only items planned on it are held', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    const pageId = await editPonding(m, '10 min', 'u9');
    const n = m.confluence.pages.get(pageId)!.version;
    expect((await m.svc.proposeFromProcedure(ME, { issueKey: 'HL-13' })).ok).toBe(true);
    let l = await m.svc.getLegal(ME);
    let open = l.ok ? l.data.flags.filter((f) => !f.closed) : [];
    expect(open.map((f) => [f.cite, f.gate]).sort()).toEqual([['DemoDev subcontract terms, clause 11.3', true], ['IPC §312.9', false]]);
    expect(open.find((f) => f.gate)).toMatchObject({ scope: { kind: 'procedure', procedureId: 'MS-WP-03', stepNo: 7, version: n }, author: 'u9', by: 'confluence-edit' });
    await m.svc.pinProcedureVersion(pageId);
    l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags).toHaveLength(2);

    expect(await m.svc.validateClose('HL-1')).toEqual({ result: true });
    const held = await m.svc.validateClose('HL-13');
    expect(held.result).toBe(false);
    expect(held.errorMessage).toBe("Can't close HL-13: step 7 holds 10 min, below DemoDev subcontract terms, clause 11.3 (at least 24 h). Megan Shaw or a Jira admin can acknowledge.");

    const gate = open.find((f) => f.gate)!;
    const author = await m.svc.legalAcknowledge(U9, { flagId: gate.id, reason: 'I wrote it, it is fine' });
    expect(!author.ok && author.error.code).toBe('SOD_VIOLATION');
    expect((await m.svc.legalAcknowledge(U2, { flagId: gate.id, reason: 'Short test agreed with the HOA' })).ok).toBe(true);
    expect((await m.svc.validateClose('HL-13')).errorMessage ?? '').not.toMatch(/11\.3/);

    await editPonding(m, '24 h', 'u9');
    await m.svc.pinProcedureVersion(pageId);
    l = await m.svc.getLegal(ME);
    open = l.ok ? l.data.flags.filter((f) => !f.closed) : [];
    expect(open).toEqual([]);
    expect(l.ok && l.data.flags.map((f) => f.closed?.why)).toEqual(['restored', 'restored']);
  });

  it('an item planned before the edit keeps its pinned steps: the panel reads 24 h and the edit does not hold it', async () => {
    const m = await site();
    await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    await editPonding(m, '10 min', 'u9');
    const p = await m.svc.getIssuePanel(ME, { issueKey: 'HL-3' });
    const legal = p.ok ? (p.data as { legal?: { steps: Record<number, { line: string }[]> } }).legal : undefined;
    expect(legal?.steps[7]?.map((f) => f.line).join(' ')).toMatch(/This step holds 24 h\./);
    expect((await m.svc.validateClose('HL-3')).errorMessage ?? '').not.toMatch(/11\.3/);
  });

  it('the issue panel carries each step\'s findings; the IPC line on step 7 reads as the plan says', async () => {
    const m = await site();
    const p = await m.svc.getIssuePanel(ME, { issueKey: 'HL-3' });
    const legal = p.ok ? (p.data as { legal?: { steps: Record<number, { line: string }[]> } }).legal : undefined;
    expect(legal?.steps[7]?.map((f) => f.line)).toContain('Meets IPC §312.9 (shower liners): hold at least 15 min. This step holds 24 h.');
    expect(legal?.steps[8]).toEqual([]);
  });

  it('an evidence rule (HOA clause 6.1) on an unchanged page raises no flag and holds nothing; the step line shows what it needs', async () => {
    const m = await site();
    await pin(m, DEMO_HOA, DEMO_HOA_TITLE);
    await m.svc.pinProcedureVersion(wpPage(m).pageId);
    expect((await m.svc.proposeFromProcedure(ME, { issueKey: 'HL-13' })).ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags).toEqual([]);
    expect(await m.svc.validateClose('HL-1')).toEqual({ result: true });
    expect((await m.svc.validateClose('HL-13')).errorMessage ?? '').not.toMatch(/clause 6\.1/);
    const p = await m.svc.getIssuePanel(ME, { issueKey: 'HL-3' });
    const step7 = p.ok ? (p.data as { legal?: { steps: Record<number, { cite: string; status: string; gate: boolean }[]> } }).legal?.steps[7] : [];
    expect(step7?.find((f) => f.cite === 'DemoDev Skyline HOA rules, clause 6.1')).toMatchObject({ status: 'info', gate: false });
  });

  it('re-pinning a page without the clause closes its open flags as rule_changed', async () => {
    const m = await site();
    const pageId = await pin(m, DEMO_SUBCONTRACT, DEMO_SUBCONTRACT_TITLE);
    expect((await m.svc.saveRates(ME, { woId: 'WO-113', retentionPct: 0, reason: 'Trade posted a bond instead' })).ok).toBe(true);
    const page = m.confluence.pages.get(pageId)!;
    await m.confluence.updatePage(pageId, page.title, renderSiteRulesPage({ ...DEMO_SUBCONTRACT, rows: DEMO_SUBCONTRACT.rows.filter((r) => r.clause !== '7.2') }, 'Draft', 'x'));
    expect((await m.svc.pinSiteRules(U2, { pageId })).ok).toBe(true);
    const l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.flags.map((f) => f.closed?.why)).toEqual(['rule_changed']);
    expect(l.ok && l.data.pins).toHaveLength(1);
    expect((await m.svc.certifyRunningBill(ME, { woId: 'WO-113', billNo: 'RA-1' })).ok).toBe(true);
  });
});

describe('work hours', () => {
  it('a record at 19:10 site time is saved, noted on the item\'s audit and never flagged; the portal step shows the hours line', async () => {
    const m = await site();
    await pin(m, DEMO_HOA, DEMO_HOA_TITLE);
    m.jira.links.set('DCP-1', 'HL-3');
    const before = await m.svc.getLegal(ME);
    const now = Date.parse((m.svc as unknown as { now(): string }).now());
    // The next 19:10 in Chicago (UTC-6 in December) after the test clock.
    let at = Date.UTC(2026, 11, 7, 1, 10);
    while (at < now) at += 86_400_000;
    m.wait(at - now + 120_000);
    const put = vi.spyOn(m.store, 'putLegal');
    const r = await m.svc.portalRecordStep({ accountId: 'portal-customer-1' }, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('legal-hours'), capturedAt: new Date(at).toISOString() });
    expect(r.ok).toBe(true);
    const note = (await m.store.listAudit('HL-3')).find((e) => e.action === 'legal_hours_outside');
    expect(note?.detail).toMatchObject({ cite: 'DemoDev Skyline HOA rules, clause 4.2' });
    expect(auditWords(note!, () => '')).toBe('Recorded outside the work hours in DemoDev Skyline HOA rules, clause 4.2');
    expect(put).not.toHaveBeenCalled();
    const after = await m.svc.getLegal(ME);
    expect(after.ok && before.ok && after.data.flags).toEqual(before.ok ? before.data.flags : []);
    const v = await m.svc.portalView({ accountId: 'portal-customer-1' }, { requestKey: 'DCP-1' });
    const lines = v.ok ? (v.data.next as { legal?: { cite: string }[] })?.legal?.map((f) => f.cite) : [];
    expect(lines).toContain('DemoDev Skyline HOA rules, clause 4.2');
    expect(JSON.stringify(lines)).not.toMatch(/retainage|53\.101/i);
  });
});

describe('pinning site rules', () => {
  it('the drafter cannot pin; a page outside the space, or with problems, is refused; a looser row than a must statute is dropped', async () => {
    const m = await site();
    const d = await m.svc.draftSiteRules(ME, { kind: 'subcontract' });
    if (!d.ok) throw new Error(JSON.stringify(d));
    const self = await m.svc.pinSiteRules(ME, { pageId: d.data.pageId });
    expect(!self.ok && self.error.code).toBe('SOD_VIOLATION');
    const elsewhere = await m.confluence.createPage('OTHER', 'Elsewhere', renderSiteRulesPage(DEMO_HOA, 'Draft', 'x'), LEGAL_LABEL_TAG);
    const out = await m.svc.pinSiteRules(U2, { pageId: 'conflict' in elsewhere ? '' : elsewhere.pageId });
    expect(!out.ok && out.error.code).toBe('VALIDATION');
    const bad = await m.confluence.createPage('DD', 'Bad rules', renderSiteRulesPage({ kind: 'owner', rows: [{ clause: '1', rule: 'x', appliesTo: 'setting: retainage', limit: 'about ten', force: 'must' }] }, 'Draft', 'x'), LEGAL_LABEL_TAG);
    const problems = await m.svc.pinSiteRules(U2, { pageId: 'conflict' in bad ? '' : bad.pageId });
    expect(!problems.ok && problems.error.message).toMatch(/Clause 1/);

    await m.store.putSettings({ ...(await m.store.getSettings()), rulesPack: 'US-CA' });
    const loose = await m.confluence.createPage('DD', 'Loose rules', renderSiteRulesPage({ kind: 'subcontract', rows: [{ clause: '3', rule: 'Hold up to 8%.', appliesTo: 'setting: retainage', limit: '<= 8 %', force: 'must' }] }, 'Draft', 'x'), LEGAL_LABEL_TAG);
    const p = await m.svc.pinSiteRules(U2, { pageId: 'conflict' in loose ? '' : loose.pageId });
    expect(p.ok && p.data.rules).toBe(0);
    expect(p.ok && p.data.problems.join(' ')).toMatch(/Clause 3.*§8811/);
  });

  it('the daily check marks a changed or removed page stale and keeps the pinned rules', async () => {
    const m = await site();
    const pageId = await pin(m, DEMO_HOA, DEMO_HOA_TITLE);
    const page = m.confluence.pages.get(pageId)!;
    await m.confluence.updatePage(pageId, page.title, page.body);
    await m.svc.nudgeOverdue();
    let l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.pins[0]).toMatchObject({ version: 1, rules: 2, stale: { version: 2 } });
    m.confluence.pages.delete(pageId);
    await m.svc.nudgeOverdue();
    l = await m.svc.getLegal(ME);
    expect(l.ok && l.data.pins[0].stale?.version).toBeUndefined();
    expect(l.ok && l.data.pins[0].rules).toBe(2);
  });
});

describe('who may call', () => {
  it('a contractor and a tenant get FORBIDDEN_ROLE on getLegal and legalAcknowledge', async () => {
    const m = await site();
    await m.svc.setActingRole(QA, { role: 'contractor', company: 'AquaSeal Contractors' });
    const c = await m.svc.getLegal(QA);
    expect(!c.ok && c.error.code).toBe('FORBIDDEN_ROLE');
    const ca = await m.svc.legalAcknowledge(QA, { flagId: 'x', reason: 'a long reason here' });
    expect(!ca.ok && ca.error.code).toBe('FORBIDDEN_ROLE');
    const t = { accountId: 't1' };
    await m.svc.setPersonaView(t, { persona: 'tenant', unitId: (await m.store.listUnits())[0].unitId });
    const g = await m.svc.getLegal(t);
    expect(!g.ok && g.error.code).toBe('FORBIDDEN_ROLE');
    const a = await m.svc.legalAcknowledge(t, { flagId: 'x', reason: 'a long reason here' });
    expect(!a.ok && a.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('afterCommit publishes the item once per chain change', async () => {
    const m = await site();
    const spy = vi.spyOn(LegalSurfaces.prototype, 'publish');
    await m.svc.setActingRole(ME, { role: 'qa' });
    await m.svc.setLane(ME, { issueKey: 'HL-5', lane: 'quick', reason: 'A small scuff, quick fix' });
    expect(spy.mock.calls.filter((c) => c[0] === 'HL-5')).toHaveLength(1);
    spy.mockRestore();
  });
});
