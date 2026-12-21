// The Local rules approval (static/building/src/Admin.tsx, RowReasons): a refusal for rows off a checked rule
// (VALIDATION, details.needsReason and rows) shows one reason box per row under its rule line, and the approval waits
// until each reason is 10 to 300 characters. Rendered to HTML with the UI's own React, no browser.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Finding, LegalRule } from '../src/core/legalTypes';

// The UI reads the shared core through its @app alias, which the root config does not have.
vi.mock('@app/core/state', () => import('../src/core/state'));
vi.mock('@app/core/legalTypes', () => import('../src/core/legalTypes'));
vi.mock('@app/core/layout', () => import('../src/core/layout'));
vi.mock('@app/core/rules', () => import('../src/core/rules'));
vi.mock('@app/seed/demodev', () => import('../src/seed/demodev'));

const uiRequire = createRequire(resolve('static/building/package.json'));
const React = uiRequire('react') as { createElement: (...a: unknown[]) => unknown };
const { renderToStaticMarkup } = uiRequire('react-dom/server') as { renderToStaticMarkup: (el: unknown) => string };
// A path in a variable keeps the root tsc (no JSX) from following the import into the UI's TSX.
const ADMIN = '../static/building/src/Admin.tsx';
type M = { RowReasons: (p: Record<string, unknown>) => unknown; reasonsWhy: (ask: unknown, reasons: Record<string, string>) => string | undefined };
const admin = async () => (await import(/* @vite-ignore */ ADMIN)) as M;

const rule = (key: 'dueDays' | 'coverYears', op: '>=' | '<=', value: number, unit: string, section: string): LegalRule => ({
  id: `tx-${key}`, jurisdiction: 'US-TX', layer: 'state', source: 'Tex. Prop. Code', section, url: 'https://law.example.test', summary: `${key} rule.`,
  target: { kind: 'setting', key }, bound: { op, value, unit }, force: key === 'dueDays' ? 'must' : 'default', binds: 'builder', checked: true, checkedOn: '2026-12-17',
});
const DUE: Finding = { rule: rule('dueDays', '<=', 60, 'days', '§27.004(b)'), status: 'deviates', value: 90, cite: 'Tex. Prop. Code §27.004(b)', line: 'Above Tex. Prop. Code §27.004(b): at most 60 days. This is 90 days.', gate: true, options: [] };
const COVER: Finding = { rule: rule('coverYears', '>=', 10, 'years', '§16.009'), status: 'deviates', value: 6, cite: 'Tex. Civ. Prac. & Rem. Code §16.009', line: 'Below Tex. Civ. Prac. & Rem. Code §16.009: at least 10 years. This is 6 years.', gate: false, options: [] };
const ASK = { rows: ['dueDays', 'coverYears'], legal: [DUE, COVER] };

describe('Local rules approval reasons', () => {
  it('shows one reason box per refused row, each under its own rule line', async () => {
    const { RowReasons } = await admin();
    const html = renderToStaticMarkup(React.createElement(RowReasons, { ask: ASK, reasons: {}, onChange: () => undefined }));
    expect(html).toContain('data-testid="rules-reason-dueDays"');
    expect(html).toContain('data-testid="rules-reason-coverYears"');
    expect(html.match(/data-testid="legal-line"/g)?.length).toBe(2);
    expect(html.indexOf(DUE.line)).toBeLessThan(html.indexOf('rules-reason-dueDays'));
    expect(html.indexOf('This is 6 years.')).toBeGreaterThan(html.indexOf('rules-reason-dueDays'));
    expect(html).toContain('Repair offer days');
    expect(html).not.toMatch(/[–—·]/);
  });

  it('the approval waits until every row has a reason of 10 to 300 characters', async () => {
    const { reasonsWhy } = await admin();
    expect(reasonsWhy(ASK, {})).toMatch(/^Repair offer days: Write at least 10 characters/);
    expect(reasonsWhy(ASK, { dueDays: 'The owner agreed in writing' })).toMatch(/^Cover years:/);
    expect(reasonsWhy(ASK, { dueDays: 'The owner agreed in writing', coverYears: 'A written six year warranty' })).toBeUndefined();
  });
});
