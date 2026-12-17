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
  rework: { reopened: c(['HL-14'], '1 of 2'), closed: 2, rate: '1 of 2', gate: { weak: [], changed: [], full: ['HL-14'] }, total: { n: 1100, text: '$1,100', sources: ['HL-14', 'HL-19'] }, byTrade: [{ trade: 'Waterproofing', n: 1100, text: '$1,100', sources: ['HL-14', 'HL-19'], units: ['A-13-1302'] }], byUnit: [{ unitId: 'A-13-1302', n: 1100, text: '$1,100', sources: ['HL-14', 'HL-19'] }], units: ['A-13-1302'], basis: 'Billed on pay app lines.' },
  contractors: [rollup],
  discrepancies: [{ rule: 'comebacks_at_step', text: 'MS-WP-03 step 8 came back 3 times in 90 days', sources: ['HL-19', 'HL-23', 'HL-24'], ask: 'Why?' }],
  note: 'Counted from punch items.',
};

describe('weekly VP page', () => {
  it('title: SmartSnagFix weekly report, week of Dec 14, 2026', () => {
    expect(vpReportTitle('2026-12-14')).toBe('SmartSnagFix weekly report, week of Dec 14, 2026');
  });

  it('lists the numbers with their items and the contractor table; escapes text; no images; no dashes; ends with the rates note', () => {
    const body = vpReportPage(summary, { projectName: 'DemoDev <Skyline>', writtenBy: 'Paula & co', ratesNote: 'Fictional demo rates.' });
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
    expect(body.endsWith('<p><em>Fictional demo rates.</em></p>')).toBe(true);
  });

  it('lists each discrepancy with its rule, text and keys; none says so', () => {
    const body = vpReportPage(summary, { projectName: 'P', writtenBy: 'W' });
    expect(body).toContain('<h2>Out of line, found by rules</h2>');
    expect(body).toContain('<tr><td>Comebacks at one step</td><td>MS-WP-03 step 8 came back 3 times in 90 days</td><td>HL-19, HL-23, HL-24</td></tr>');
    expect(body.indexOf('Out of line')).toBeLessThan(body.indexOf('By contractor'));
    expect(vpReportPage({ ...summary, discrepancies: [] }, { projectName: 'P', writtenBy: 'W' })).toContain('<p>Nothing out of line by the rules this week.</p>');
  });

  it('no rates note: ends with the note', () => {
    expect(vpReportPage(summary, { projectName: 'P', writtenBy: 'W' }).endsWith('<p>Counted from punch items.</p>')).toBe(true);
  });
});
