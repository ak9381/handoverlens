import { describe, expect, it, vi } from 'vitest';
// legalMath reads the shared core through the UI's @app alias, which the root config does not have.
vi.mock('@app/core/legalTypes', () => import('../src/core/legalTypes'));
import { makeService } from './helpers';
import { loadDemo } from '../static/building/src/demoLoad';
import { dayTicks, waitGroups, waitingUnits } from '../static/building/src/waitingMath';
import { initials, memTicks } from '../static/building/src/memoryLine';
// legalMath is read through a path string, as tests/uiLegal.test.ts does: the root tsc has no @app alias.
const MATH = '../static/building/src/legalMath.ts';
type Bars = (f: { to: number | string; bound?: { op: '>=' | '<='; value: number; unit: string } }) => { scale: number; ask: number; is: number; unit: string; op: string } | null;
const bars = async () => ((await import(/* @vite-ignore */ MATH)) as { flagBars: Bars }).flagBars;

describe('the Rules flag card', () => {
  it('each flag on the Rules lens carries its rule bound, so the card draws the terms and this work order on one scale', async () => {
    const m = makeService();
    expect((await loadDemo((name: string, p: any) => (m.svc as any)[name](me, p), () => undefined)).error).toBeUndefined();
    const home = await m.svc.getHome(me, {});
    const flags = home.ok ? home.data.legal?.flags ?? [] : [];
    expect(flags.length).toBeGreaterThan(0);
    const f = flags.find((x) => x.scope.kind === 'wo')!;
    expect(f.bound).toMatchObject({ op: '>=', unit: '%' });
    expect(Number(f.to)).toBeLessThan(f.bound!.value);
    expect((await bars())(f)).toEqual({ scale: 10, ask: 10, is: 5, unit: '%', op: '>=' });
  });
  it('draws no bars without a bound or a number', async () => {
    const flagBars = await bars();
    expect(flagBars({ to: 5 })).toBeNull();
    expect(flagBars({ to: '10 min', bound: { op: '>=', value: 15, unit: 'min' } })).toBeNull();
    expect(flagBars({ to: '20', bound: { op: '<=', value: 15, unit: 'days' } })).toMatchObject({ scale: 20, ask: 15, is: 20 });
  });
});

describe('the job card memory line', () => {
  const d = (kind: 'signed' | 'step_recorded' | 'close_refused', by: string, at: string) => ({ kind, by, at, line: `${kind} ${by}` });
  it('places decisions by day, stacks a day, tones by state and writes initials', () => {
    const { ticks, from, to } = memTicks([d('signed', 'Lena Ortiz', '2026-12-09'), d('step_recorded', 'Raj Patel', '2026-12-01'), d('close_refused', 'Iris', '2026-12-01')]);
    expect([from, to]).toEqual(['2026-12-01', '2026-12-09']);
    expect(ticks.map((t) => [t.x, t.row, t.who, t.tone])).toEqual([[0, 0, 'RP', 'ink'], [0, 1, 'Ir', 'open'], [1, 0, 'LO', 'ok']]);
    expect(memTicks([d('signed', 'A B', '2026-12-01')]).ticks[0].x).toBe(0.5);
    expect(memTicks([]).ticks).toEqual([]);
    expect(initials('Owner of Unit 1204')).toBe('OO');
  });
});

const me = { accountId: 'akash' };

describe('the unit plan item tile', () => {
  it('carries the raise photo, so the tile leads with a picture and not the words', async () => {
    const { svc } = makeService();
    expect((await svc.seedDemo(me, {})).ok).toBe(true);
    const view = await svc.getPlanView(me, {});
    const snags = view.ok ? view.data.units.flatMap((u) => u.snags) : [];
    const withPhoto = snags.filter((s) => s.photo);
    expect(withPhoto.length).toBeGreaterThan(0);
    expect(withPhoto.every((s) => typeof s.photo!.key === 'string' && s.photo!.hint === s.rawText)).toBe(true);
  });
});

describe('the waiting strip on the tower', () => {
  const a = (what: string, unitId = 'A-12-1204', issueKey = 'HL-1') => ({ what, unitId, issueKey, since: '2026-12-10T00:00:00Z' });
  it('groups tiles by the decision owed and stacks the fix plan asks into one tile', () => {
    const g = waitGroups([a('Ask SmartSnagFix for a fix plan'), a('Review the owner report'), a('Check the claim on step 6'), a('Ask SmartSnagFix for a fix plan')]);
    expect(g.map((x) => [x.word, x.tiles.length, x.stacked])).toEqual([['Review', 1, false], ['Check', 1, false], ['Fix plan', 2, true]]);
    expect(waitGroups([a('Ask SmartSnagFix for a fix plan')])[0].stacked).toBe(false);
  });
  it('draws age as one tick a day, capped at 14, never negative', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(dayTicks('2026-12-10T00:00:00Z', now)).toEqual({ days: 10, ticks: 10, more: false });
    expect(dayTicks('2026-11-01T00:00:00Z', now)).toMatchObject({ ticks: 14, more: true });
    expect(dayTicks('2026-12-25T00:00:00Z', now)).toEqual({ days: 0, ticks: 0, more: false });
    expect(dayTicks('not a date', now)).toEqual({ days: 0, ticks: 0, more: false });
  });
  it('lights every unit that has a tile', () => {
    expect([...waitingUnits([a('x', 'A-1-101'), a('y', 'A-1-101'), a('z', 'A-2-201')])]).toEqual(['A-1-101', 'A-2-201']);
  });
});
