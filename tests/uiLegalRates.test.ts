// The Rates save row (static/building/src/Rates.tsx, RateSave): a deviating retainage asks for a reason before it
// saves, and the server's refusal (VALIDATION with needsReason) shows its finding and the reason box. Rendered to HTML
// with the UI's own React, no browser.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Finding, LegalRule } from '../src/core/legalTypes';

// The UI reads the shared core through its @app alias, which the root config does not have.
vi.mock('@app/core/state', () => import('../src/core/state'));
vi.mock('@app/core/legalTypes', () => import('../src/core/legalTypes'));
vi.mock('@app/core/layout', () => import('../src/core/layout'));
vi.mock('@app/core/legal', () => import('../src/core/legal'));
vi.mock('@app/core/bill', () => import('../src/core/bill'));

const uiRequire = createRequire(resolve('static/building/package.json'));
const React = uiRequire('react') as { createElement: (...a: unknown[]) => unknown };
const { renderToStaticMarkup } = uiRequire('react-dom/server') as { renderToStaticMarkup: (el: unknown) => string };
// A path in a variable keeps the root tsc (no JSX) from following the import into the UI's TSX.
const RATES = '../static/building/src/Rates.tsx';
const render = async (props: Record<string, unknown>) => {
  const { RateSave } = (await import(/* @vite-ignore */ RATES)) as { RateSave: (p: Record<string, unknown>) => unknown };
  return renderToStaticMarkup(React.createElement(RateSave, { reason: '', onReason: () => undefined, onSave: () => undefined, onCancel: () => undefined, ...props }));
};

const CLAUSE: LegalRule = {
  id: 'site-77-7.2', jurisdiction: 'site', layer: 'private', source: 'Skyline subcontract terms', summary: 'The builder holds at least 10% retainage on each pay application.',
  page: { pageId: '77', title: 'Skyline subcontract terms', version: 1, clause: '7.2', url: 'https://wiki.example.test/77' },
  target: { kind: 'setting', key: 'retainagePct' }, bound: { op: '>=', value: 10, unit: '%' }, force: 'must', binds: 'builder', checked: true,
};
const LINE = 'Below Skyline subcontract terms, clause 7.2: at least 10%. This is 0%.';
const BELOW: Finding = { rule: CLAUSE, status: 'deviates', value: 0, cite: 'Skyline subcontract terms, clause 7.2', line: LINE, gate: true, options: [] };
const MEETS: Finding = { ...BELOW, status: 'meets', value: 10, line: 'Meets Skyline subcontract terms, clause 7.2: at least 10%. This is 10%.', gate: false };
const REFUSED = { ok: false, error: { code: 'VALIDATION', message: `${LINE} Give a reason.`, details: { needsReason: true, legal: [BELOW] } } };

describe('Rates save row', () => {
  it('a refusal that needs a reason shows the finding, the reason box and Save with a reason', async () => {
    const html = await render({ result: REFUSED });
    expect(html).toContain('data-testid="legal-reason"');
    expect(html).toContain('Save with a reason');
    expect(html).toContain(LINE);
  });

  it('a plain success shows neither the reason box nor Save with a reason', async () => {
    const html = await render({ result: { ok: true, data: {} } });
    expect(html).not.toContain('data-testid="legal-reason"');
    expect(html).not.toContain('Save with a reason');
    expect(html).toContain('Save rates');
  });

  it('the live check asks for a reason only when a changed number deviates', async () => {
    expect(await render({ result: null, findings: [BELOW], changed: true })).toContain('Save with a reason');
    expect(await render({ result: null, findings: [BELOW], changed: false })).not.toContain('Save with a reason');
    const meets = await render({ result: null, findings: [MEETS], changed: true });
    expect(meets).not.toContain('data-testid="legal-reason"');
    expect(meets).toContain('data-testid="legal-line"');
  });

  it('a save with a reason under 10 characters stays disabled and says why', async () => {
    const html = await render({ result: REFUSED, reason: 'short' });
    expect(html).toMatch(/data-testid="rate-save" disabled=""/);
    expect(html).toContain('Write at least 10 characters.');
    expect(html).not.toMatch(/[–—·]/);
  });
});
