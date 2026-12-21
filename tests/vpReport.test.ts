// The weekly VP page (Confluence storage format): every number followed by its items, the contractor table, the note.
import { describe, expect, it } from 'vitest';
import { vpReportPage, vpReportTitle } from '../src/core/vpReport';
import type { Cited, Rollup, VpSummary } from '../src/core/vpTypes';

const c = (sources: string[], text = String(sources.length)): Cited => ({ n: sources.length, text, sources });
const rollup: Rollup = {
  contractor: 'AquaSeal <Contractors> & Sons',
  trade: 'Plumbing',
  woIds: ['WO-113'],
  items: c(['HL-14', 'HL-19']),
  closed: c(['HL-14']),
  provenFirstTime: c([], '0 of 1'),
  comebacks: c(['HL-19'], '1 (1 of 1)'),
  byStep: [{ procedureId: 'MS-WP-03', stepNo: 8, stepName: 'Lay the mortar bed', keys: ['HL-19'] }],
  causes: [{ cause: 'workmanship', keys: ['HL-14', 'HL-19'] }],
  held: { n: 1100, text: '$1,100', sources: ['WO-113 Pay app #1 line 3', 'WO-113 Pay app #1 line 4'], recommended: true },
  payers: [],
};
const summary: VpSummary = {
  asOf: '2026-12-14T12:00:00.000Z',
  week: { from: '2026-12-14', to: '2026-12-20' },
  currency: 'USD',
  numbers: {
    open: c(['HL-19', 'HL-23']),
    overdue: c([]),
    provenThisWeek: c([]),
    provenFirstTime: c(['HL-1'], '1 of 2'),
    comebacks: c(['HL-19', 'HL-23', 'HL-24'], '3 (3 of 2)'),
    held: { n: 1100, text: '$1,100', sources: ['WO-113 Pay app #1 line 4'], recommended: true },
    backCharges: c(['HL-14']),
  },
  rework: { reopened: c(['HL-14'], '1 of 2'), closed: 2, rate: '1 of 2', gate: { weak: [], changed: [], full: ['HL-14'] }, total: { n: 1100, text: '$1,100', sources: ['HL-14', 'HL-19'] }, byWo: { 'WO-113': 1100 }, byTrade: [{ trade: 'Waterproofing', n: 1100, text: '$1,100', sources: ['HL-14', 'HL-19'], units: ['A-13-1302'] }], byUnit: [{ unitId: 'A-13-1302', n: 1100, text: '$1,100', sources: ['HL-14', 'HL-19'] }], units: ['A-13-1302'], basis: 'Billed on pay app lines.' },
  contractors: [rollup],
  discrepancies: [{ rule: 'comebacks_at_step', text: 'MS-WP-03 step 8 came back 3 times in 90 days', sources: ['HL-19', 'HL-23', 'HL-24'], ask: 'Why?' }],
  note: 'Counted from punch items.',
};

describe('weekly VP page', () => {
  it('title: SmartSnagFix weekly report, week of Dec 14, 2026', () => {
    expect(vpReportTitle('2026-12-14')).toBe('SmartSnagFix weekly report, week of Dec 14, 2026');
  });

  it('lists the numbers with their items and the contractor table; escapes text; no images; no dashes', () => {
    const body = vpReportPage(summary, { projectName: 'DemoDev <Skyline>', writtenBy: 'Paula & co' });
    for (const k of ['HL-19', 'HL-23', 'HL-24', 'HL-1', 'HL-14', 'WO-113 Pay app #1 line 4']) expect(body).toContain(k);
    expect(body).toContain('DemoDev &lt;Skyline&gt;');
    expect(body).toContain('Paula &amp; co');
    expect(body).toContain('AquaSeal &lt;Contractors&gt; &amp; Sons');
    expect(body).not.toMatch(/<Skyline>|<Contractors>/);
    expect(body).toContain('1 of 2');
    expect(body).toContain('$1,100');
    expect(body).toContain('not yet certified');
    expect(body).not.toMatch(/<img|<ac:image/);
    expect(body).not.toMatch(/[–—]/);
    expect(body).toContain('Counted from punch items.');
  });

  it('lists each discrepancy with its rule, text and keys; none says so', () => {
    const body = vpReportPage(summary, { projectName: 'P', writtenBy: 'W' });
    expect(body).toContain('<h2>Out of line, found by rules</h2>');
    expect(body).toContain('<p><ac:structured-macro ac:name="status"><ac:parameter ac:name="colour">Red</ac:parameter><ac:parameter ac:name="title">Came back at one step</ac:parameter></ac:structured-macro> MS-WP-03 step 8 came back 3 times in 90 days: HL-19, HL-23, HL-24</p>');
    expect(body.indexOf('Out of line')).toBeLessThan(body.indexOf('By contractor'));
    expect(vpReportPage({ ...summary, discrepancies: [] }, { projectName: 'P', writtenBy: 'W' })).toContain('Nothing out of line by the rules this week.</p>');
  });

  it('the numbers and each contractor are lozenge rows, toned by state; the tables fold into expands', () => {
    const body = vpReportPage(summary, { projectName: 'P', writtenBy: 'W' });
    const loz = (colour: string, title: string) => `<ac:parameter ac:name="colour">${colour}</ac:parameter><ac:parameter ac:name="title">${title}</ac:parameter>`;
    expect(body).toContain(loz('Red', 'Punch items left 2'));
    expect(body).toContain(loz('Grey', 'Late 0'));
    expect(body).toContain(loz('Green', 'Proven first time 1 of 2'));
    expect(body).toContain(loz('Yellow', 'Held across all pay apps $1,100, not yet certified'));
    expect(body).toContain(`<strong>AquaSeal &lt;Contractors&gt; &amp; Sons, Plumbing</strong> <ac:structured-macro ac:name="status">${loz('Red', 'Items 2')}`);
    expect(body).toContain(loz('Grey', 'Proven first time 0 of 1'));
    expect(body.match(/ac:name="expand"/g)).toHaveLength(2);
    expect(body.indexOf('<table>')).toBeGreaterThan(body.indexOf('ac:name="expand"'));
  });

  it('with the tower: every item key opens that item on the tower and the page links to the Rework lens; work orders stay words', () => {
    const body = vpReportPage(summary, { projectName: 'P', writtenBy: 'W', tower: (q) => `https://site/jira/apps/a/e?${q}` });
    expect(body).toContain('<a href="https://site/jira/apps/a/e?tab=vp">See the rework on the tower</a>');
    expect(body).toContain('<a href="https://site/jira/apps/a/e?snag=HL-19">HL-19</a>');
    expect(body).not.toMatch(/snag=WO-113/);
    expect(vpReportPage(summary, { projectName: 'P', writtenBy: 'W' })).not.toMatch(/<a href/);
  });

  it('no rates note: ends with the note', () => {
    expect(vpReportPage(summary, { projectName: 'P', writtenBy: 'W' }).endsWith('<p>Counted from punch items.</p>')).toBe(true);
  });
});
