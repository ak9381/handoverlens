// Site rules pages (HOA, subcontract, owner): one table the app reads back, every unreadable row named as a problem.
import { describe, expect, it } from 'vitest';
import { parseSiteRulesPage, renderSiteRulesPage, starterSiteRules, type SiteRulesDraft } from '../src/core/legalPage';
import { DEMO_HOA, DEMO_SUBCONTRACT } from '../src/seed/legalPages';

const round = (d: SiteRulesDraft) => parseSiteRulesPage(renderSiteRulesPage(d, 'Draft', 'x'));
const row = (clause: string, appliesTo: string, limit: string, force = 'must') => ({ clause, rule: 'A rule in plain words.', appliesTo, limit, force });

describe('site rules page', () => {
  it('reads the demo HOA page back as two rules', () => {
    const r = round(DEMO_HOA);
    if (!r.ok) throw new Error(r.error);
    expect(r.problems).toEqual([]);
    expect(r.kind).toBe('hoa');
    expect(r.rules).toHaveLength(2);
    const [hours, letter] = r.rules;
    expect(hours).toMatchObject({ id: 'site-4.2', jurisdiction: 'site', layer: 'private', checked: true, hours: { from: '08:00', to: '18:00', days: [1, 2, 3, 4, 5] }, target: { kind: 'step', on: 'hours', match: {} } });
    expect(letter).toMatchObject({ id: 'site-6.1', evidence: 'HOA approval letter', target: { kind: 'step', on: 'evidence', match: { trade: 'Waterproofing' } } });
  });

  it('reads the demo subcontract page back as four rules', () => {
    const r = round(DEMO_SUBCONTRACT);
    if (!r.ok) throw new Error(r.error);
    expect(r.problems).toEqual([]);
    expect(r.kind).toBe('subcontract');
    expect(r.rules.map((x) => [x.id, x.target, x.bound, x.force])).toEqual([
      ['site-7.2', { kind: 'setting', key: 'retainagePct' }, { op: '>=', value: 10, unit: '%' }, 'must'],
      ['site-9.1', { kind: 'setting', key: 'cureDays' }, { op: '>=', value: 5, unit: 'working days' }, 'must'],
      ['site-9.4', { kind: 'setting', key: 'proofAskDays' }, { op: '<=', value: 2, unit: 'working days' }, 'default'],
      ['site-11.3', { kind: 'step', on: 'period', match: { procedureId: 'MS-WP-03', stepNo: 7 } }, { op: '>=', value: 24, unit: 'h' }, 'must'],
    ]);
  });

  it('names the clause of a row it cannot read and makes no rule from it', () => {
    const r = round({ kind: 'owner', rows: [row('3.1', 'setting: retainage', 'about ten'), row('3.2', 'setting: cure days', '>= 5 working days')] });
    if (!r.ok) throw new Error(r.error);
    expect(r.problems.some((p) => p.includes('3.1'))).toBe(true);
    expect(r.rules.map((x) => x.id)).toEqual(['site-3.2']);
  });

  it('refuses other grammar: unknown setting, wrong unit, hours on a setting, bad force, blank or repeated clause', () => {
    const r = round({
      kind: 'owner',
      rows: [
        row('1', 'setting: pizza', '>= 1 %'),
        row('2', 'setting: retainage', '>= 10 days'),
        row('3', 'setting: cure days', 'hours 08:00 to 18:00 Mon to Fri'),
        row('4', 'all steps', 'needs: a photo', 'maybe'),
        row('', 'all steps', 'needs: a photo'),
        row('6', 'trade: Tiling', '<= 3 psi drop'),
        row('6', 'trade: Tiling', '<= 3 psi drop'),
        row('8', 'all steps', 'hours 18:00 to 08:00 Mon to Fri'),
      ],
    });
    if (!r.ok) throw new Error(r.error);
    expect(r.rules.map((x) => x.id)).toEqual(['site-6']);
    expect(r.rules[0].target).toEqual({ kind: 'step', on: 'value', match: { trade: 'Tiling' } });
    expect(r.problems).toHaveLength(7);
  });

  it('refuses a page with no legal table', () => {
    expect(parseSiteRulesPage('<p>no table</p>').ok).toBe(false);
  });

  it('keeps an HTML-escaped clause through the round trip', () => {
    const r = round({ kind: 'hoa', rows: [row('4.2 <b> & "x"', 'all steps', 'needs: HOA approval letter')] });
    expect(r.ok && r.rules[0].id).toBe('site-4.2 <b> & "x"');
  });

  it('more than 40 rows is a problem', () => {
    const rows = Array.from({ length: 41 }, (_, i) => row(String(i + 1), 'all steps', 'needs: a photo'));
    const r = round({ kind: 'hoa', rows });
    expect(r.ok && r.problems.some((p) => p.includes('40'))).toBe(true);
  });

  it('a starter page shows the grammar and cannot be pinned until filled in', () => {
    const d = starterSiteRules('subcontract');
    const html = renderSiteRulesPage(d, 'Draft', 'x');
    expect(html).toContain('data-hl="legal"');
    expect(html).toContain('Indicative, not legal advice.');
    const r = parseSiteRulesPage(html);
    expect(r.ok && r.kind).toBe('subcontract');
    expect(r.ok && r.problems.length).toBeGreaterThan(0);
  });

  it('page text has no em dash, en dash or middle dot', () => {
    for (const d of [DEMO_HOA, DEMO_SUBCONTRACT, starterSiteRules('hoa')]) expect(renderSiteRulesPage(d, 'Pinned', 'x')).not.toMatch(/[–—·]/);
  });
});
