// Local rules for other countries: drafted into Confluence with sources, approved by a person, then applied.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { parseRulesPage, renderRulesPage, blankDraft, packFromDraft } from '../src/core/rulesPage';
import { PROOF_ASK, RULES } from '../src/core/rules';

const me = { accountId: 'akash' };

describe('local rules', () => {
  it('drafts California from the cited library into Confluence, and changes nothing until approved', async () => {
    const { svc, confluence } = makeService();
    await svc.seedDemo(me, {});
    const d = await svc.draftLocalRules(me, { country: 'California' });
    expect(d.ok && d.data).toMatchObject({ fromLibrary: true, problems: [] });
    const page = d.ok ? confluence.pages.get(d.data.pageId) : undefined;
    expect(page?.label).toBe('handoverlens-rules');
    expect(page?.body).toContain('Status: Draft');
    expect(page?.body).toContain('Cal. Civ. Code §913');
    const before = await svc.getDashboard(me);
    expect(before.ok && before.data.rules.id).toBe('US-TX');
  });

  it('a draft whose Confluence page was deleted stops waiting on the setup page', async () => {
    const { svc, confluence, store } = makeService();
    await svc.seedDemo(me, {});
    const d = await svc.draftLocalRules(me, { country: 'California' });
    expect((await store.getSettings()).rulesDraft).toBeDefined();
    confluence.pages.delete(d.ok ? d.data.pageId : '');
    const st = await svc.getSetup(me);
    expect(st.ok && st.data.settings.rulesDraft).toBeUndefined();
    expect((await store.getSettings()).rulesDraft).toBeUndefined();
  });

  it('the drafter cannot approve; a different person (here the approver role, with the logged demo override) can, and due dates switch', async () => {
    const { svc } = makeService();
    await svc.seedDemo(me, {});
    await svc.setActingRole(me, { role: 'qa' });
    expect((await svc.draftLocalRules(me, { country: 'California' })).ok).toBe(true);
    expect((await svc.approveLocalRules(me)).ok).toBe(false); // wrong role
    await svc.setActingRole(me, { role: 'approver' });
    const refused = await svc.approveLocalRules(me);
    expect(!refused.ok && (refused.error.details as { demoOverride?: boolean })?.demoOverride).toBe(true);
    const ok = await svc.approveLocalRules(me, { demoOverride: true });
    expect(ok.ok && ok.data).toMatchObject({ label: 'California, USA', dueDays: 58 });
    const after = await svc.getDashboard(me);
    expect(after.ok && after.data.rules.id).toBe('custom');
    expect(after.ok && after.data.fixDays).toBe(58);
  });

  it('India is not in the library (US only on screen): it gets the blank page, with no RERA wording', async () => {
    const { svc, confluence } = makeService();
    await svc.seedDemo(me, {});
    const d = await svc.draftLocalRules(me, { country: 'India' });
    expect(d.ok && d.data.fromLibrary).toBe(false);
    const page = d.ok ? confluence.pages.get(d.data.pageId) : undefined;
    expect(page?.body).not.toMatch(/RERA|Kolkata/);
  });

  it('a place with no library gets "not found" values, which block approval', async () => {
    const { svc } = makeService();
    await svc.seedDemo(me, {});
    const d = await svc.draftLocalRules(me, { country: 'Kenya' });
    expect(d.ok && d.data.fromLibrary).toBe(false);
    expect(d.ok && d.data.problems.length).toBeGreaterThan(0);
    await svc.setActingRole(me, { role: 'approver' });
    const r = await svc.approveLocalRules(me, { demoOverride: true });
    expect(r.ok ? '' : r.error.message).toContain('not found');
  });

  it('parses its own pages and refuses a page without the tables', () => {
    const blank = parseRulesPage(renderRulesPage(blankDraft('Kenya'), 'Draft', 'x'));
    expect(blank.ok && blank.problems).toContain('dueDays is not found');
    expect(parseRulesPage('<p>no tables</p>').ok).toBe(false);
  });
  it('a Local rules page names a real IANA time zone, used for every time shown at that site', () => {
    const good = parseRulesPage(renderRulesPage({ ...blankDraft('Kenya'), timeZone: 'Africa/Nairobi' }, 'Draft', 'x'));
    expect(good.ok && good.problems.some((p) => p.startsWith('timeZone'))).toBe(false);
    const bad = parseRulesPage(renderRulesPage({ ...blankDraft('Kenya'), timeZone: 'East Africa Time' }, 'Draft', 'x'));
    expect(bad.ok && bad.problems).toContain('timeZone must be an IANA time zone, for example America/Chicago or America/New_York');
  });
});

describe('local rules money and deadline rows', () => {
  const base = { ...blankDraft('Kenya'), dueDays: '60', coverYears: '10', coverLabel: 'ten years', timeZone: 'Africa/Nairobi', clocks: [{ label: 'Offer', days: 60, source: 'Act s.1' }] };
  it('reads cure, proof ask, retainage and release rows into the pack', () => {
    const r = parseRulesPage(renderRulesPage({ ...base, cureDays: '3', proofAskDays: '4', retainagePct: '5', retainageReleaseDays: '30' }, 'Draft', 'x'));
    if (!r.ok) throw new Error(r.error);
    expect(r.problems).toEqual([]);
    const p = packFromDraft(r.draft);
    expect(p.cure?.workingDays).toBe(3);
    expect(p.proofAsk?.workingDays).toBe(4);
    expect(p.retainage?.pct).toBe(5);
    expect(p.retainage?.daysAfterCompletion).toBe(30);
  });
  it('a page without those rows parses as today', () => {
    const r = parseRulesPage(renderRulesPage(base, 'Draft', 'x'));
    if (!r.ok) throw new Error(r.error);
    expect(r.problems).toEqual([]);
    const p = packFromDraft(r.draft);
    expect(p.cure).toBeUndefined();
    expect(p.proofAsk).toBeUndefined();
    expect(p.retainage).toBeUndefined();
  });
  it('a non-number in those rows is a problem', () => {
    const r = parseRulesPage(renderRulesPage({ ...base, cureDays: 'five' }, 'Draft', 'x'));
    expect(r.ok && r.problems.some((p) => p.startsWith('cureDays'))).toBe(true);
  });
  it('both shipped packs carry the proof ask default', () => {
    expect(RULES['US-TX'].proofAsk).toBe(PROOF_ASK);
    expect(RULES['US-CA'].proofAsk).toBe(PROOF_ASK);
  });
});
