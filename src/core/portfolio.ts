// The VP gadget's one-glance view of a project: the estimate is the BOQ (contract quantity x rate over every work
// order), the defect-correction allowance is a percentage of it (Settings defectAllowancePct, default 5), split per
// trade by that trade's share of the BOQ. Each trade's rework dollars and days to sign-off sit against its allowance and
// the service target. Akash, 22 Dec: "always overall project cost, like 5 percent for defect corrections".
// Pure, no Forge imports. A BOQ line with no rate adds nothing (never guessed).
import type { Snag, WorkOrder } from './types';
import type { LedgerEntry } from './ledger';
import type { Rollup } from './vpTypes';

export const DEFAULT_DEFECT_ALLOWANCE_PCT = 5;
export const MAX_DEFECT_ALLOWANCE_PCT = 25;
const DAY = 86_400_000;
const round2 = (n: number) => Number(n.toFixed(2));

/** One work order's BOQ value: contract quantity x rate, lines with no rate left out. */
export function boqTotal(wo: Pick<WorkOrder, 'boq'>): number {
  return round2((wo.boq ?? []).reduce((t, i) => t + (typeof i.rate === 'number' ? i.contractQty * i.rate : 0), 0));
}

/** The project estimate: every work order's BOQ value. */
export function projectEstimate(wos: Pick<WorkOrder, 'boq'>[]): number {
  return round2(wos.reduce((t, w) => t + boqTotal(w), 0));
}

export type TradeAllowance = { trade: string; boq: number; allowance: number };

/** The allowance and each trade's share of it, by that trade's BOQ value; trades in work order order. */
export function allowanceByTrade(wos: Pick<WorkOrder, 'boq' | 'trade'>[], pct: number): { total: number; allowance: number; pct: number; trades: TradeAllowance[] } {
  const total = projectEstimate(wos);
  const allowance = round2((total * pct) / 100);
  const boq = new Map<string, number>();
  for (const w of wos) boq.set(w.trade, round2((boq.get(w.trade) ?? 0) + boqTotal(w)));
  const trades = [...boq.entries()].map(([trade, b]) => ({ trade, boq: b, allowance: total > 0 ? round2((allowance * b) / total) : 0 }));
  return { total, allowance, pct, trades };
}

const median = (xs: number[]) => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const counted = (s: Snag) => s.triage !== 'pending' && s.triage !== 'rejected' && s.state !== 'no_defect';

/** Median days from raised to signed (an item not signed yet counts to now) per key, to one decimal. */
export function daysBy(snags: Snag[], keyOf: (s: Snag) => string | undefined, now: string): Record<string, number> {
  const days = new Map<string, number[]>();
  for (const s of snags.filter(counted)) {
    const k = keyOf(s);
    if (!k) continue;
    const d = Math.max(0, Date.parse(s.signedAt ?? now) - Date.parse(s.raisedAt)) / DAY;
    days.set(k, [...(days.get(k) ?? []), d]);
  }
  return Object.fromEntries([...days.entries()].map(([t, xs]) => [t, Number(median(xs)!.toFixed(1))]));
}

/** Per trade, the median days from raised to signed (an item not signed yet counts to now), to one decimal. */
export function daysByTrade(snags: Snag[], wos: Pick<WorkOrder, 'woId' | 'trade'>[], now: string): Record<string, number> {
  const tradeOf = new Map(wos.map((w) => [w.woId, w.trade]));
  return daysBy(snags, (s) => tradeOf.get(s.woId), now);
}

/** Back charges the billing engineer issued, in dollars. A drafted charge is not counted. */
export const issuedCharges = (entries: LedgerEntry[]) => round2(entries.reduce((t, e) => t + (e.charge?.issuedAt ? e.charge.amount : 0), 0));

/** Per key, the median of the items' planned days (the procedure's planned step days); items with no plan are left out. */
export function plannedBy(snags: Snag[], planned: Record<string, number>, keyOf: (s: Snag) => string | undefined): Record<string, number> {
  const days = new Map<string, number[]>();
  for (const s of snags.filter(counted)) {
    const k = keyOf(s);
    const d = planned[s.issueKey];
    if (!k || d === undefined) continue;
    days.set(k, [...(days.get(k) ?? []), d]);
  }
  return Object.fromEntries([...days.entries()].map(([t, xs]) => [t, Number(median(xs)!.toFixed(1))]));
}

/**
 * One node of the drill-down, at any layer: estimate is its share of the defect allowance (by BOQ), actual is its
 * rework dollars, held what its pay apps hold. Days are medians per item: plannedDays from the procedure's planned step
 * days (the estimate), medianDays from raised to signed (the actual).
 */
export type CostNode = { boq: number; allowance: number; actual: number; held: number; medianDays?: number; plannedDays?: number };
export type WoHealth = CostNode & { woId: string; floors: string };
export type ContractorHealth = CostNode & { contractor: string; comebacks: number; provenFirstTime: number; wos: WoHealth[] };
export type TradeHealth = TradeAllowance & CostNode & { comebacks: number; provenFirstTime: number; contractor?: string; contractors: ContractorHealth[] };

export type HealthInput = {
  wos: (Pick<WorkOrder, 'woId' | 'trade' | 'contractorName' | 'boq'> & Partial<Pick<WorkOrder, 'floorFrom' | 'floorTo'>>)[];
  pct: number;
  /** Rework dollars and held dollars per work order (Rework.byWo, the held pay app lines). */
  reworkByWo: Record<string, number>;
  heldByWo: Record<string, number>;
  snags: Snag[];
  now: string;
  /** Each item's planned days: the sum of its procedure's planned step days. */
  planned: Record<string, number>;
  rollups: Pick<Rollup, 'trade' | 'contractor' | 'comebacks' | 'provenFirstTime'>[];
};

const stake = (n: Pick<CostNode, 'actual' | 'held'>) => n.actual + n.held;
const byStake = <T extends CostNode>(xs: T[]) => xs.sort((a, b) => stake(b) - stake(a));
const floorsOf = (w: Partial<Pick<WorkOrder, 'floorFrom' | 'floorTo'>>) => (w.floorFrom && w.floorTo ? (w.floorFrom === w.floorTo ? `floor ${w.floorFrom}` : `floors ${w.floorFrom} to ${w.floorTo}`) : 'all floors');

/**
 * Trades, each with its contractors, each with its work orders: the same estimate, actual, held and days at every
 * layer, so a layer's numbers add up to the one above (allowance shares round to the cent). Most money at stake first.
 */
export function tradeHealth(i: HealthInput): TradeHealth[] {
  const est = allowanceByTrade(i.wos, i.pct);
  const share = (boq: number) => (est.total > 0 ? round2((est.allowance * boq) / est.total) : 0);
  const woOf = new Map(i.wos.map((w) => [w.woId, w]));
  const keys = { trade: (s: Snag) => woOf.get(s.woId)?.trade, co: (s: Snag) => { const w = woOf.get(s.woId); return w && `${w.trade}|${w.contractorName}`; }, wo: (s: Snag) => s.woId };
  const actual = { trade: daysBy(i.snags, keys.trade, i.now), co: daysBy(i.snags, keys.co, i.now), wo: daysBy(i.snags, keys.wo, i.now) };
  const plan = { trade: plannedBy(i.snags, i.planned, keys.trade), co: plannedBy(i.snags, i.planned, keys.co), wo: plannedBy(i.snags, i.planned, keys.wo) };
  const of = (ws: HealthInput['wos'], layer: 'trade' | 'co' | 'wo', key: string): CostNode => {
    const boq = round2(ws.reduce((n, w) => n + boqTotal(w), 0));
    return { boq, allowance: share(boq), actual: round2(ws.reduce((n, w) => n + (i.reworkByWo[w.woId] ?? 0), 0)), held: round2(ws.reduce((n, w) => n + (i.heldByWo[w.woId] ?? 0), 0)), ...(actual[layer][key] !== undefined ? { medianDays: actual[layer][key] } : {}), ...(plan[layer][key] !== undefined ? { plannedDays: plan[layer][key] } : {}) };
  };
  return byStake(est.trades.map((t) => {
    const tw = i.wos.filter((w) => w.trade === t.trade);
    const mine = i.rollups.filter((r) => r.trade === t.trade);
    const contractors = byStake([...new Set(tw.map((w) => w.contractorName))].map((c) => {
      const cw = tw.filter((w) => w.contractorName === c);
      const r = mine.filter((x) => x.contractor === c);
      return { contractor: c, ...of(cw, 'co', `${t.trade}|${c}`), comebacks: r.reduce((n, x) => n + x.comebacks.n, 0), provenFirstTime: r.reduce((n, x) => n + x.provenFirstTime.n, 0), wos: byStake(cw.map((w) => ({ woId: w.woId, floors: floorsOf(w), ...of([w], 'wo', w.woId) }))) };
    }));
    return {
      ...t,
      ...of(tw, 'trade', t.trade),
      allowance: t.allowance,
      comebacks: mine.reduce((n, r) => n + r.comebacks.n, 0),
      provenFirstTime: mine.reduce((n, r) => n + r.provenFirstTime.n, 0),
      ...(mine[0] ? { contractor: mine[0].contractor } : {}),
      contractors,
    };
  }));
}

/** What the pay app lines hold, per work order. */
export function heldByWo(lines: { woId: string; hold: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of lines) if (l.hold > 0) out[l.woId] = round2((out[l.woId] ?? 0) + l.hold);
  return out;
}

/** The floors a site engineer is in charge of (Settings engineerAreas, like a work order's floors). */
export type EngineerArea = { accountId: string; floorFrom: number; floorTo: number };
export type EngineerLoad = { accountId: string; n: number; keys: string[] };

/**
 * Open punch items per site engineer: an item belongs to the engineer whose floors hold its unit ("A-13-1302" is floor
 * 13). Open is the strip's left count (not turned down, not proven). Most items first; an engineer with none still shows.
 */
export function openByEngineer(snags: Snag[], areas: EngineerArea[], isOpen: (s: Snag) => boolean): EngineerLoad[] {
  const floorOf = (unitId: string) => Number(/^[^-]+-(\d+)-/.exec(unitId)?.[1] ?? NaN);
  const out = areas.map((a) => ({ accountId: a.accountId, n: 0, keys: [] as string[] }));
  for (const s of snags.filter(isOpen)) {
    const f = floorOf(s.unitId);
    const i = areas.findIndex((a) => f >= a.floorFrom && f <= a.floorTo);
    if (i < 0) continue;
    out[i].n += 1;
    out[i].keys.push(s.issueKey);
  }
  return out.sort((a, b) => b.n - a.n);
}
