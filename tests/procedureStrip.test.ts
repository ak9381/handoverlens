// The procedure page on camera: the full Steps table folds into an expand, and a one-row strip of the steps follows it.
// The parser reads the tables by position, so the page must still parse to exactly the steps it was written from.
import { describe, expect, it } from 'vitest';
import { parse } from 'node-html-parser';
import { appendStepToPage, parseProcedurePage, renderProcedurePage, replaceStepInPage } from '../src/core/procedure';
import { PROCEDURES } from '../src/seed/demodev';
import { STARTER_PROCEDURES } from '../src/seed/starter';

const meta = { pageId: 'p', title: 't', version: 1, url: 'u' };

describe('procedure page step strip', () => {
  it.each([...PROCEDURES, ...STARTER_PROCEDURES].map((d) => [d.procedureId, d] as const))('%s parses back to the steps it was written from', (_id, def) => {
    const r = parseProcedurePage(renderProcedurePage(def), meta);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.procedure.procedureId).toBe(def.procedureId);
    expect(r.procedure.steps).toEqual(def.steps.map((s) => ({ ...s, stepId: `${def.procedureId}#${s.stepNo}` })));
  });

  it('folds the Steps table into an expand and puts a one-row strip after it, nothing above it', () => {
    const def = PROCEDURES.find((d) => d.procedureId === 'MS-WP-03')!;
    const html = renderProcedurePage(def);
    const root = parse(html);
    const tables = root.querySelectorAll('table');
    expect(tables).toHaveLength(3);
    // The Steps table sits inside the expand; the strip after it is one row of eight cells.
    expect(html.indexOf('ac:name="expand"')).toBeLessThan(html.indexOf('<th>Step</th>'));
    const strip = tables[2].querySelectorAll('tr');
    expect(strip).toHaveLength(1);
    const cells = strip[0].querySelectorAll('td');
    expect(cells).toHaveLength(8);
    expect(cells[0].text).toContain('1');
    expect(cells[3].text).toContain('Repair the source');
    expect(cells[3].text).not.toContain('joint');
    // A status lozenge on the two video check steps only.
    expect(cells.map((c) => c.innerHTML.includes('ac:name="status"'))).toEqual([false, false, false, false, true, false, true, false]);
    expect(html).toMatch(/Video check/);
    expect(html.indexOf('ac:name="expand"')).toBeGreaterThan(html.indexOf('</table>'));
  });

  it('an added or rewritten step keeps the strip in line with the table', () => {
    const def = PROCEDURES.find((d) => d.procedureId === 'MS-WP-03')!;
    const added = appendStepToPage(renderProcedurePage(def), { name: 'Seal the shower wall joint, photograph', trade: 'Waterproofing', kind: 'work', required: true, beforeClosing: true, witness: false, evidence: 'Photo', limit: null });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(parse(added.storage).querySelectorAll('table')[2].querySelectorAll('td')).toHaveLength(9);
    expect(parseProcedurePage(added.storage, meta).ok && (parseProcedurePage(added.storage, meta) as { procedure: { steps: unknown[] } }).procedure.steps).toHaveLength(9);
    const step = def.steps[6];
    const changed = replaceStepInPage(renderProcedurePage(def), 7, { ...step, name: 'Ponding test, 48 h' });
    expect(changed.ok && parse(changed.storage).querySelectorAll('table')[2].querySelectorAll('td')[6].text).toContain('Ponding test');
  });
});
