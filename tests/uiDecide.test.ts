// The decision card (static/building/src/Decide.tsx): rendered to HTML with the UI's own React, no browser.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

// ui.tsx reads the shared core through the UI's @app alias, which the root config does not have.
vi.mock('@app/core/state', () => import('../src/core/state'));

// The UI package has its own React; load it from there so the card and the renderer share one copy.
const uiRequire = createRequire(resolve('static/building/package.json'));
const React = uiRequire('react') as { createElement: (...a: unknown[]) => unknown };
const { renderToStaticMarkup } = uiRequire('react-dom/server') as { renderToStaticMarkup: (el: unknown) => string };
// A path in a variable keeps the root tsc (no JSX) from following the import into the UI's TSX.
const DECIDE = '../static/building/src/Decide.tsx';
const UI = '../static/building/src/ui.tsx';
type Mod = {
  default: (p: Record<string, unknown>) => unknown;
  ReadingBar: (p: Record<string, unknown>) => unknown;
  Thumb: (p: Record<string, unknown>) => unknown;
  readingState: (p: { value: number; limit: number; op: '<=' | '>='; unit: string }) => { pct: number; limitPct: number; out: boolean; word: string };
  rejectWhy: (reason: string, note: string) => string | undefined;
  REJECT_REASONS: string[];
};
const load = async () => (await import(/* @vite-ignore */ DECIDE)) as Mod;
const noop = async () => undefined;
const html = async (props: Record<string, unknown>) => { const m = await load(); return renderToStaticMarkup(React.createElement(m.default, props)); };

describe('reading bar', () => {
  it('a pressure drop inside its maximum is within the limit, fill short of the tick', async () => {
    const { readingState } = await load();
    const s = readingState({ value: 0.5, limit: 1.5, op: '<=', unit: 'psi' });
    expect(s.out).toBe(false);
    expect(s.word).toBe('Within limit');
    expect(s.pct).toBeLessThan(s.limitPct);
    expect(s.limitPct).toBeCloseTo(66.67, 1);
  });

  it('a value over its maximum is out, reads "Over limit", fill past the tick and pinned at 100', async () => {
    const { readingState } = await load();
    const s = readingState({ value: 2, limit: 1.5, op: '<=', unit: 'psi' });
    expect(s).toMatchObject({ out: true, word: 'Over limit' });
    expect(s.pct).toBeGreaterThan(s.limitPct);
    expect(readingState({ value: 99, limit: 1.5, op: '<=', unit: 'psi' }).pct).toBe(100);
  });

  it('for a minimum (>=) a low value is out and reads "Under limit"; at the limit is in', async () => {
    const { readingState } = await load();
    expect(readingState({ value: 0.5, limit: 1, op: '>=', unit: '%' })).toMatchObject({ out: true, word: 'Under limit' });
    expect(readingState({ value: 1, limit: 1, op: '>=', unit: '%' }).out).toBe(false);
    expect(readingState({ value: 1.5, limit: 1.5, op: '<=', unit: 'psi' }).out).toBe(false);
  });

  it('a zero limit never divides by zero', async () => {
    const { readingState } = await load();
    const s = readingState({ value: 0, limit: 0, op: '<=', unit: 'mm' });
    expect(Number.isFinite(s.pct) && Number.isFinite(s.limitPct)).toBe(true);
  });

  it('renders a meter with the words, and the out state only when out', async () => {
    const m = await load();
    const inside = renderToStaticMarkup(React.createElement(m.ReadingBar, { value: 0.5, unit: 'psi', limit: 1.5, op: '<=' }));
    expect(inside).toContain('role="meter"');
    expect(inside).toContain('Within limit');
    expect(inside).not.toContain('hl-readbar out');
    const over = renderToStaticMarkup(React.createElement(m.ReadingBar, { value: 2, unit: 'psi', limit: 1.5, op: '<=' }));
    expect(over).toContain('hl-readbar out');
    expect(over).toContain('Over limit');
  });
});

describe('decision card', () => {
  const base = { issueKey: 'HL-3', sentence: 'Witness step 5: pressure test.' };

  it('has exactly one h3, the sentence', async () => {
    const out = await html({ ...base, reading: { value: 0.5, unit: 'psi', limit: 1.5, op: '<=' }, details: 'More', primary: { label: 'Approve', onClick: noop, testid: 'decide-approve' } });
    expect(out.match(/<h3\b/g)).toHaveLength(1);
    expect(out).toContain('Witness step 5: pressure test.');
  });

  it('a disabled primary says why, is aria-disabled and points at the reason; Reject is blocked too', async () => {
    const why = 'You recorded this step. Someone else checks it.';
    const out = await html({ ...base, primary: { label: 'Approve', onClick: noop, testid: 'decide-approve', disabledWhy: why }, secondary: { label: 'Reject', onSubmit: noop, testid: 'decide-reject' } });
    expect(out).toContain(why);
    const approve = /<button[^>]*data-testid="decide-approve"[^>]*>/.exec(out)![0];
    expect(approve).toContain('aria-disabled="true"');
    expect(approve).toMatch(/aria-describedby="[^"]+"/);
    expect(/<button[^>]*data-testid="decide-reject"[^>]*>/.exec(out)![0]).toContain('aria-disabled="true"');
  });

  it('an allowed primary is not disabled and shows no reason', async () => {
    const out = await html({ ...base, primary: { label: 'Approve', onClick: noop, testid: 'decide-approve' } });
    expect(/<button[^>]*data-testid="decide-approve"[^>]*>/.exec(out)![0]).not.toContain('aria-disabled');
    expect(out).not.toContain('hl-why');
  });

  it('a sample photo is labelled and carries its stamp and alt', async () => {
    const out = await html({ ...base, photo: { src: 'data:image/png;base64,AA', stamp: 'HL-3, step 5, 8:14 AM', sample: true, alt: 'AI-generated sample photo: pressure gauge' } });
    expect(out).toContain('AI sample');
    expect(out).toContain('HL-3, step 5, 8:14 AM');
    expect(out).toContain('alt="AI-generated sample photo: pressure gauge"');
  });

  it('a thumb with no photo is a labelled camera square, never an empty gap', async () => {
    const m = await load();
    const none = renderToStaticMarkup(React.createElement(m.Thumb, { alt: 'No photo yet', size: 56 }));
    expect(none).toContain('role="img"');
    expect(none).toContain('No photo yet');
    expect(renderToStaticMarkup(React.createElement(m.Thumb, { src: 'x.png', alt: 'Tile', size: 64 }))).toContain('width="64"');
  });
});

describe('reject needs a reason', () => {
  it('no reason: blocked; a reason: ready; Other with no note: blocked; Other with a note: ready', async () => {
    const { rejectWhy, REJECT_REASONS } = await load();
    expect(REJECT_REASONS).toEqual(['Photo does not show it', 'Reading out of limit', 'Wrong place', 'Other']);
    expect(rejectWhy('', '')).toBe('Pick a reason.');
    expect(rejectWhy('Wrong place', '')).toBeUndefined();
    expect(rejectWhy('Other', ' ')).toMatch(/note/);
    expect(rejectWhy('Other', 'Gauge not in frame')).toBeUndefined();
  });
});

describe('card CSS', () => {
  it('no pure white, no shadow and no dash in the new rules or the card source', () => {
    const css = readFileSync('static/building/src/styles.css', 'utf8');
    const start = css.indexOf('/* ---------- the decision card');
    expect(start).toBeGreaterThan(0);
    const mine = css.slice(start);
    expect(mine).not.toMatch(/#fff\b|#ffffff|\bwhite\b(?!-space)/i);
    expect(mine).not.toMatch(/box-shadow:\s*(?!none|inset)/);
    expect(readFileSync('static/building/src/Decide.tsx', 'utf8')).not.toMatch(/[–—]/);
  });
});

describe('waiting fixture (until S3 waitingFor merges)', () => {
  type Fix = (d: Record<string, unknown>, role?: string) => { decision: string; mine: boolean; why?: string } | null;
  const fixture = async () => ((await import(/* @vite-ignore */ UI)) as { waitingFixture: Fix }).waitingFixture;
  const chain = (over: Record<string, unknown> = {}, viewer: Record<string, unknown> = {}) => ({
    snag: { state: 'in_progress', issueKey: 'HL-3', raisedBy: 'qa-1' },
    stages: [{ seq: 5, status: 'witness_pending', record: { recordedBy: 'ray:contractor', inspection: { frames: ['HL-3/f1'] } } }],
    viewer: { actorId: 'ann:qa', demoMode: true, ownProperty: false, ...viewer },
    gate: { missing: [] },
    ...over,
  });

  it('a pending critical step waits on the site engineer, and only him', async () => {
    const f = await fixture();
    expect(f(chain(), 'qa')).toEqual({ decision: 'witness', mine: true, why: undefined });
    expect(f(chain(), 'contractor')?.mine).toBe(false);
    // Before the video arrives it is the contractor's: record the video of step 5.
    const noVideo = chain({ stages: [{ seq: 5, status: 'witness_pending', record: { recordedBy: 'ray:contractor' } }] });
    expect(f(noVideo, 'contractor')).toEqual({ decision: 'video', step: 5, mine: true });
    expect(f(noVideo, 'qa')?.mine).toBe(false);
  });

  it('the recorder as site engineer: disabled with the reason (same actor, or same person on an own property)', async () => {
    const f = await fixture();
    expect(f(chain({}, { actorId: 'ray:contractor' }), 'qa')?.why).toBe('You recorded this step. Someone else checks it.');
    expect(f(chain({}, { actorId: 'ray:qa', ownProperty: true }), 'qa')?.why).toMatch(/You recorded this step/);
    // The demo sample property: the server refuses and offers its labelled override, so the card stays pressable.
    expect(f(chain({}, { actorId: 'ray:qa' }), 'qa')?.why).toBeUndefined();
  });

  it('triage waits on QA; a proposed plan waits on the approver and blocks its proposer', async () => {
    const f = await fixture();
    expect(f(chain({ snag: { state: 'raised', triage: 'pending', issueKey: 'HL-61' }, stages: [] }), 'qa')).toMatchObject({ decision: 'triage', mine: true });
    const plan = chain({ snag: { state: 'rca_confirmed', issueKey: 'HL-7' }, stages: [], plan: { status: 'proposed', proposedBy: 'ann:approver' } }, { actorId: 'ann:approver' });
    expect(f(plan, 'approver')).toEqual({ decision: 'plan', mine: true, why: 'You proposed this plan. Someone else approves it.' });
  });

  it('a complete chain waits on the site engineer to sign; a closed item waits on nobody', async () => {
    const f = await fixture();
    expect(f(chain({ snag: { state: 'chain_complete', issueKey: 'HL-3' }, stages: [{ seq: 1, status: 'verified' }] }), 'qa')).toMatchObject({ decision: 'sign', mine: true });
    expect(f(chain({ snag: { state: 'closed', issueKey: 'HL-3' } }), 'qa')).toBeNull();
  });
});
