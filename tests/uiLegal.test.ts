// The legal UI parts (static/building/src/Legal*.tsx, SiteRules.tsx, legalMath.ts) on fixtures: rendered to HTML with
// the UI's own React, no browser, no check run (the parts take findings and flags as props).
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Finding, FindingStatus, FlagView, LegalRule, PinView } from '../src/core/legalTypes';

// ui.tsx reads the shared core through the UI's @app alias, which the root config does not have.
vi.mock('@app/core/state', () => import('../src/core/state'));
vi.mock('@app/core/legalTypes', () => import('../src/core/legalTypes'));
vi.mock('@app/core/layout', () => import('../src/core/layout'));

const uiRequire = createRequire(resolve('static/building/package.json'));
const React = uiRequire('react') as { createElement: (...a: unknown[]) => unknown };
const { renderToStaticMarkup } = uiRequire('react-dom/server') as { renderToStaticMarkup: (el: unknown) => string };
// Paths in variables keep the root tsc (no JSX) from following the imports into the UI's TSX.
const MATH = '../static/building/src/legalMath.ts';
const LINE = '../static/building/src/LegalLine.tsx';
const CARD = '../static/building/src/LegalFlagCard.tsx';
const LENS = '../static/building/src/LegalLens.tsx';
const SITE = '../static/building/src/SiteRules.tsx';
type M = {
  worst: (fs: Finding[]) => Finding | undefined;
  lineOf: (fs: Finding[], ack?: string) => string;
  lensSentence: (flags: FlagView[], woFloors: Record<string, { from: number; to: number }>) => string;
  reasonWhy: (raw: string) => string | undefined;
  NO_RULE: string;
  LEGAL_LABEL: string;
};
type Comp = { default: (p: Record<string, unknown>) => unknown };
const math = async () => (await import(/* @vite-ignore */ MATH)) as M;
const render = async (path: string, props: Record<string, unknown>) => renderToStaticMarkup(React.createElement(((await import(/* @vite-ignore */ path)) as Comp).default, props));
const DASH = /[\u2013\u2014\u00b7]/;

const IPC: LegalRule = {
  id: 'ipc-312.9-shower', jurisdiction: 'US-TX', layer: 'code', source: 'IPC', section: '§312.9', url: 'https://codes.example.test/ipc/312.9',
  edition: 'IPC 2021 text read; Texas names the 2018 edition', summary: 'Shower liners: flood test holds at least 15 min.',
  target: { kind: 'step', match: { words: 'liner' }, on: 'period' }, bound: { op: '>=', value: 15, unit: 'min' },
  force: 'default', binds: 'contractor', checked: true, checkedOn: '2026-12-17', note: 'Texas adopts the plumbing code by board rule.',
};
const f = (status: FindingStatus, gate = false, line = `${status} line.`): Finding => ({ rule: IPC, status, cite: 'IPC §312.9', line, gate, options: [] });
const EXCEEDS = f('exceeds', false, 'Meets IPC §312.9 (shower liners): hold at least 15 min. This step holds 24 h.');
const BELOW = f('deviates', false, 'Below IPC §312.9 (shower liners): hold at least 15 min. This step holds 10 min.');

const flag = (over: Partial<FlagView> = {}): FlagView => ({
  id: 'fl-1', ruleId: 'site-77-4.2', cite: 'Subcontract WO-113, clause 4.2', url: 'https://wiki.example.test/77', scope: { kind: 'wo', woId: 'WO-113' },
  key: 'wo:WO-113:retainagePct:site-77-4.2', from: 10, to: 0, line: 'Below Subcontract WO-113, clause 4.2: retainage at least 10%. This work order holds 0%.', gate: true,
  reason: 'Owner agreed early release in writing.', by: 'u1', at: '2026-12-17T10:00:00Z', byName: 'Dana Ortiz', canAck: true, who: 'An approver or a Jira admin',
  ...over,
});

describe('legalMath', () => {
  it('worst orders deviates (gate) > deviates > cannot_compare > exceeds > meets > not_checked > info', async () => {
    const { worst } = await math();
    const order = [f('deviates', true), f('deviates'), f('cannot_compare'), f('exceeds'), f('meets'), f('not_checked'), f('info')];
    for (let i = 0; i < order.length; i++) expect(worst([...order.slice(i)].reverse())).toBe(order[i]);
    expect(worst([])).toBeUndefined();
  });

  it('lineOf: NO_RULE when empty, the worst line otherwise, ack appended to a deviation', async () => {
    const { lineOf, NO_RULE } = await math();
    expect(NO_RULE).toBe('No checked rule here.');
    expect(lineOf([])).toBe(NO_RULE);
    expect(lineOf([f('info'), EXCEEDS])).toBe('Meets IPC §312.9 (shower liners): hold at least 15 min. This step holds 24 h.');
    expect(lineOf([BELOW], 'Morgan Shaw')).toMatch(/ Acknowledged by Morgan Shaw\.$/);
    expect(lineOf([EXCEEDS], 'Morgan Shaw')).not.toMatch(/Acknowledged/);
  });

  it('lensSentence names one open flag, counts several, then acknowledged, then none', async () => {
    const { lensSentence } = await math();
    const floors = { 'WO-113': { from: 9, to: 13 } };
    expect(lensSentence([flag()], floors)).toBe('Retainage on WO-113 is off on floors 9 to 13.');
    expect(lensSentence([flag(), flag({ id: 'fl-2', key: 'pack:dueDays:tx' })], floors)).toBe('2 rules are off. Tap a floor.');
    const acked = (id: string) => flag({ id, ack: { by: 'u2', at: '2026-12-17T11:00:00Z', reason: 'Checked with counsel.' }, ackName: 'Morgan Shaw' });
    expect(lensSentence([acked('a')], floors)).toBe('1 of 1 legal flag is acknowledged.');
    expect(lensSentence([acked('a'), acked('b'), acked('c')], floors)).toBe('3 of 3 legal flags are acknowledged.');
    expect(lensSentence([], floors)).toBe('Every checked rule is met.');
    expect(lensSentence([flag({ closed: { at: '2026-12-17T12:00:00Z', why: 'restored' } })], floors)).toBe('Every checked rule is met.');
  });

  it('reasonWhy enforces 10 to 300 characters, trimmed', async () => {
    const { reasonWhy } = await math();
    expect(reasonWhy('   short   ')).toBeTypeOf('string');
    expect(reasonWhy(' 0123456789 ')).toBeUndefined();
    expect(reasonWhy('x'.repeat(300))).toBeUndefined();
    expect(reasonWhy('x'.repeat(301))).toBeTypeOf('string');
  });
});

describe('legal parts', () => {
  it('LegalLine shows the line and a closed detail with the rule, binds, cite link, edition, checked date and label', async () => {
    const { LEGAL_LABEL } = await math();
    const h = await render(LINE, { findings: [EXCEEDS], open: true });
    expect(h).toContain('data-testid="legal-line"');
    expect(h).toContain('This step holds 24 h.');
    expect(h).toContain('data-testid="legal-detail"');
    expect(h).toContain(IPC.summary);
    expect(h).toContain(IPC.note);
    expect(h).toContain('href="https://codes.example.test/ipc/312.9"');
    expect(h).toContain(IPC.edition);
    expect(h).toContain('2026-12-17');
    expect(h).toContain(LEGAL_LABEL);
    expect(await render(LINE, { findings: [] })).toContain('No checked rule here.');
    expect(await render(LINE, { findings: [] })).not.toContain('legal-detail');
  });

  it('LegalFlagCard offers Acknowledge only when canAck', async () => {
    expect(await render(CARD, { flag: flag(), onAck: async () => undefined })).toContain('data-testid="legal-ack"');
    const h = await render(CARD, { flag: flag({ canAck: false }), onAck: async () => undefined });
    expect(h).toContain('data-testid="legal-flag"');
    expect(h).not.toContain('legal-ack');
    const done = await render(CARD, { flag: flag({ ack: { by: 'u2', at: '2026-12-17T11:00:00Z', reason: 'Checked with counsel.' }, ackName: 'Morgan Shaw' }), onAck: async () => undefined });
    expect(done).toContain('Acknowledged by Morgan Shaw: Checked with counsel.');
    expect(done).not.toContain('legal-ack');
  });

  it('LegalLens draws the floors in their tones and the sentence', async () => {
    const units = [9, 10, 14].map((floor) => ({ unitId: `A-${floor}01`, floor, flat: `${floor}01` }));
    const h = await render(LENS, { plan: units, units: { 'A-1401': 'acknowledged' }, unitFlags: { 'A-1401': 'fl-2' }, floors: [{ from: 9, to: 13, tone: 'open', flagId: 'fl-1' }], sentence: 'Retainage on WO-113 is off on floors 9 to 13.', onPick: () => undefined });
    expect(h).toContain('data-testid="legal-sentence"');
    expect(h).toContain('Retainage on WO-113 is off on floors 9 to 13.');
    expect(h.match(/tone-many/g)?.length).toBe(2);
    expect(h.match(/tone-some/g)?.length).toBe(1);
    const btn = await render(LENS, { plan: [], units: {}, floors: [], sentence: 'Every checked rule is met.', onPick: () => undefined });
    expect(btn).toContain('Every checked rule is met.');
  });

  it('SiteRules lists pins, problems and changed since pinned', async () => {
    const pin = (over: Partial<PinView>): PinView => ({ pageId: '77', url: 'https://wiki.example.test/77', title: 'Subcontract WO-113', version: 3, kind: 'subcontract', at: '2026-12-16T10:00:00Z', byName: 'Dana Ortiz', rules: 4, problems: [], ...over });
    const h = await render(SITE, { pins: [pin({ stale: { version: 4, at: '2026-12-17T08:00:00Z' } }), pin({ pageId: '78', title: 'HOA rules', kind: 'hoa', at: '', problems: ['Row 3: the limit is not a number.'] })], onDraft: async () => undefined, onPin: async () => undefined });
    expect(h).toContain('data-testid="site-rules"');
    expect(h).toContain('Changed since pinned.');
    expect(h).toContain('Row 3: the limit is not a number.');
    expect(h.match(/data-testid="site-rules-pin"/g)?.length).toBe(1);
  });

  it('no output has a dash or middle dot', async () => {
    const { lensSentence, lineOf, LEGAL_LABEL, NO_RULE } = await math();
    const out = [
      lensSentence([flag()], {}), lensSentence([flag(), flag()], {}), lineOf([]), LEGAL_LABEL, NO_RULE,
      await render(LINE, { findings: [BELOW], ack: 'Morgan Shaw', open: true }),
      await render(CARD, { flag: flag(), onAck: async () => undefined }),
      await render(SITE, { pins: [], onDraft: async () => undefined, onPin: async () => undefined }),
    ];
    for (const o of out) expect(o).not.toMatch(DASH);
  });
});
