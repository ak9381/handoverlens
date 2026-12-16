// Retainage per floor: each certified pay application holds its retainage percentage of what it certified (frozen on
// the sheet at certification, src/core/runningBill.ts cumulative), split onto the floors where that work was done.
// A floor's retainage on a work order can be released only when every punch item of that work order on the floor is
// proven (closed with proof) and none came back. The release is a person's act (the billing engineer, checked on the
// server); nothing here releases money, it only says what may be released and what blocks the rest. Pure, no Forge.
import { money } from './bill';
import type { CertSheet } from './runningBill';
import { DONE_STATES } from './state';
import type { SnagState } from './types';

/** A punch item of the work order: its unit (the floor), its state, and the items that came back after it. */
export type RetainItem = { issueKey: string; unitId?: string; state: SnagState; comebacks?: { issueKey: string; done: boolean }[] };
/** One release, as the billing engineer made it. items: the proven items on the floor at that moment (the evidence). */
export type RetainRelease = { floor: string; amount: number; by: string; at: string; items: string[] };
export type Blocker = { issueKey: string; why: 'open' | 'came_back'; /** came_back: the proven item it came back after. */ of?: string; unitId?: string };
export type RetainFloor = {
  /** "A-12": tower and floor, from the unit id. */
  floor: string;
  level: number;
  retained: number;
  released: number;
  held: number;
  state: 'releasable' | 'held' | 'released';
  blockers: Blocker[];
  /** The proven items on the floor: the evidence a release lists. */
  proven: string[];
};
export type WoRetention = {
  woId: string;
  contractor: string;
  trade: string;
  currency: string;
  /** The pay applications it was held on, and the percentage on the latest of them. */
  bills: string[];
  pct: number;
  retained: number;
  released: number;
  held: number;
  releasable: number;
  floors: RetainFloor[];
  /** Retainage on lines tied to no punch item (a schedule of values line): held until the work order completes. */
  loose: number;
};

const round2 = (n: number) => Number(n.toFixed(2));

/** "A-12-1204" is floor "A-12"; an id without a floor has none. */
export function floorOf(unitId?: string): { floor: string; level: number } | undefined {
  const m = /^([^-]+)-(\d+)-/.exec(unitId ?? '');
  return m ? { floor: `${m[1]}-${m[2]}`, level: Number(m[2]) } : undefined;
}

/** The percentage that applies: the work order's own (0 is a choice), else the rule pack's default, else none. */
export const retainagePct = (woPct: number | undefined, packPct: number | undefined): number => woPct ?? packPct ?? 0;

/**
 * One sheet's retainage by floor: the sheet's own retainage total, split by each floor's certified dollars; the last
 * share takes the cents, so the floors always sum to the sheet's retainage. '' is money tied to no floor.
 */
export function sheetRetention(sheet: CertSheet, unitOf: (issueKey: string) => string | undefined): Map<string, number> {
  const total = sheet.cumulative?.retention ?? 0;
  const out = new Map<string, number>();
  if (!(total > 0)) return out;
  const base = new Map<string, number>();
  for (const l of sheet.lines) {
    if (l.noRate || !(l.certifiedAmount > 0)) continue;
    const f = l.issueKey ? floorOf(unitOf(l.issueKey))?.floor ?? '' : '';
    base.set(f, round2((base.get(f) ?? 0) + l.certifiedAmount));
  }
  const sum = [...base.values()].reduce((n, x) => n + x, 0);
  if (!sum) return out.set('', total);
  let left = total;
  const keys = [...base.keys()];
  keys.forEach((k, i) => {
    const amount = i === keys.length - 1 ? round2(left) : round2((total * base.get(k)!) / sum);
    left = round2(left - amount);
    out.set(k, amount);
  });
  return out;
}

/** What blocks a floor: items not proven, and proven items whose comeback is still open (one line per item). */
export function blockersOn(floor: string, items: RetainItem[]): Blocker[] {
  const out = new Map<string, Blocker>();
  for (const it of items.filter((x) => floorOf(x.unitId)?.floor === floor)) {
    if (!DONE_STATES.includes(it.state)) {
      if (!out.has(it.issueKey)) out.set(it.issueKey, { issueKey: it.issueKey, why: 'open', ...(it.unitId ? { unitId: it.unitId } : {}) });
      continue;
    }
    // A comeback names what came back; it wins over the same item listed as open.
    for (const c of (it.comebacks ?? []).filter((x) => !x.done)) out.set(c.issueKey, { issueKey: c.issueKey, why: 'came_back', of: it.issueKey, ...(it.unitId ? { unitId: it.unitId } : {}) });
  }
  return [...out.values()].sort((a, b) => Number(b.why === 'came_back') - Number(a.why === 'came_back') || a.issueKey.localeCompare(b.issueKey, undefined, { numeric: true }));
}

/** A work order's retainage to date by floor: certified sheets only (nothing is retained before a person certifies). */
export function woRetention(wo: { woId: string; contractor: string; trade: string }, sheets: CertSheet[], items: RetainItem[], releases: RetainRelease[], currency = 'USD'): WoRetention {
  const unit = new Map(items.map((i) => [i.issueKey, i.unitId]));
  const retained = new Map<string, number>();
  for (const s of sheets) for (const [f, n] of sheetRetention(s, (k) => unit.get(k))) retained.set(f, round2((retained.get(f) ?? 0) + n));
  const floors: RetainFloor[] = [...retained].filter(([f]) => f).map(([floor, kept]) => {
    const released = round2(releases.filter((r) => r.floor === floor).reduce((n, r) => n + r.amount, 0));
    const held = round2(Math.max(0, kept - released));
    const blockers = blockersOn(floor, items);
    const proven = items.filter((x) => floorOf(x.unitId)?.floor === floor && DONE_STATES.includes(x.state)).map((x) => x.issueKey).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const state = held <= 0 ? 'released' : blockers.length ? 'held' : 'releasable';
    return { floor, level: floorOf(`${floor}-x`)!.level, retained: kept, released, held, state, blockers, proven };
  });
  // Releasable first, then held, highest floor first within each.
  const order = { releasable: 0, held: 1, released: 2 } as const;
  floors.sort((a, b) => order[a.state] - order[b.state] || b.level - a.level);
  const sum = (f: (x: RetainFloor) => number) => round2(floors.reduce((n, x) => n + f(x), 0));
  const loose = retained.get('') ?? 0;
  return {
    ...wo,
    currency,
    bills: sheets.map((s) => s.billNo),
    pct: sheets.at(-1)?.cumulative?.retentionPct ?? 0,
    retained: round2(sum((x) => x.retained) + loose),
    released: sum((x) => x.released),
    held: round2(sum((x) => x.held) + loose),
    releasable: sum((x) => (x.state === 'releasable' ? x.held : 0)),
    floors,
    loose,
  };
}

export type ReleaseCheck = { ok: true; amount: number; already: boolean; items: string[] } | { ok: false; code: 'NOT_FOUND' | 'INVALID_STATE'; message: string };

/** "floor 12": the floor's words on screen (one tower: the number alone). */
export const floorWords = (floor: string) => `floor ${Number(floor.split('-').pop())}`;

/** Whether this floor's retainage may be released now. Released already (nothing left held): ok and nothing to do. */
export function releaseCheck(r: WoRetention, floor: string): ReleaseCheck {
  const f = r.floors.find((x) => x.floor === floor);
  if (!f) return { ok: false, code: 'NOT_FOUND', message: `${r.woId} holds no retainage on ${floorWords(floor)}.` };
  if (f.state === 'released') return { ok: true, amount: 0, already: true, items: f.proven };
  if (f.state === 'held') return { ok: false, code: 'INVALID_STATE', message: `${money(f.held, r.currency)} on ${floorWords(floor)} stays held: ${blockerWords(f.blockers)}.` };
  return { ok: true, amount: f.held, already: false, items: f.proven };
}

/** "HL-19 came back after HL-14; HL-12 is open" */
export function blockerWords(bs: Blocker[]): string {
  return bs.map((b) => (b.why === 'came_back' ? `${b.issueKey} came back after ${b.of}` : `${b.issueKey} is open`)).join('; ');
}

/**
 * One line per work order for Rovo, the VP and the statement: "VoltLine Electric, WO-121: retainage $245 held (10% of
 * certified work on Pay app #1). Floor 5: $135 can be released, every item proven. Floor 9: $110 held, HL-25 came back
 * after HL-8." Amounts only, never a rate.
 */
export function retainageLine(r: WoRetention): string {
  const m = (n: number) => money(n, r.currency);
  const fl = r.floors.filter((f) => f.state !== 'released').map((f) => {
    const name = floorWords(f.floor).replace(/^f/, 'F');
    return f.state === 'releasable' ? `${name}: ${m(f.held)} can be released, every item proven.` : `${name}: ${m(f.held)} held, ${blockerWords(f.blockers)}.`;
  });
  const of = r.pct ? ` (${r.pct}% of certified work)` : '';
  const rel = r.released ? ` ${m(r.released)} released so far.` : '';
  const loose = r.loose ? ` ${m(r.loose)} on lines tied to no floor is held until the work order completes.` : '';
  return `${r.contractor}, ${r.woId}: retainage ${m(r.held)} held${of}.${rel}${fl.length ? ` ${fl.join(' ')}` : ''}${loose}`;
}
