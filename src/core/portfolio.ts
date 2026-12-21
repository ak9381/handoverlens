// The VP gadget's one-glance view of a project: the estimate is the BOQ (contract quantity x rate over every work
// order), the defect-correction allowance is a percentage of it (Settings defectAllowancePct, default 5), split per
// trade by that trade's share of the BOQ. Each trade's rework dollars and days to sign-off sit against its allowance and
// the service target. Akash, 22 Dec: "always overall project cost, like 5 percent for defect corrections".
// Pure, no Forge imports. A BOQ line with no rate adds nothing (never guessed).
import type { Snag, WorkOrder } from './types';
import type { LedgerEntry } from './ledger';
import type { Rollup, ReworkTrade } from './vpTypes';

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

/** Per trade, the median days from raised to signed (an item not signed yet counts to now), to one decimal. */
export function daysByTrade(snags: Snag[], wos: Pick<WorkOrder, 'woId' | 'trade'>[], now: string): Record<string, number> {
  const tradeOf = new Map(wos.map((w) => [w.woId, w.trade]));
  const days = new Map<string, number[]>();
  for (const s of snags.filter(counted)) {
    const trade = tradeOf.get(s.woId);
    if (!trade) continue;
    const d = Math.max(0, Date.parse(s.signedAt ?? now) - Date.parse(s.raisedAt)) / DAY;
    days.set(trade, [...(days.get(trade) ?? []), d]);
  }
  return Object.fromEntries([...days.entries()].map(([t, xs]) => [t, Number(median(xs)!.toFixed(1))]));
}

/** Back charges the billing engineer issued, in dollars. A drafted charge is not counted. */
export const issuedCharges = (entries: LedgerEntry[]) => round2(entries.reduce((t, e) => t + (e.charge?.issuedAt ? e.charge.amount : 0), 0));

export type TradeHealth = TradeAllowance & { actual: number; /** Held on the trade's pay apps: money still at stake. */ held: number; medianDays?: number; targetDays: number; comebacks: number; provenFirstTime: number; contractor?: string };

/**
 * One row per trade: its allowance, rework dollars, what its pay apps hold, days against the target and its record, with
 * the contractor to open. Most money at stake (rework plus held) first; ties keep work order order.
 */
export function tradeHealth(a: TradeAllowance[], byTrade: Pick<ReworkTrade, 'trade' | 'n'>[], days: Record<string, number>, targetDays: number, rollups: Pick<Rollup, 'trade' | 'contractor' | 'comebacks' | 'provenFirstTime' | 'held'>[]): TradeHealth[] {
  const rows = a.map((t) => {
    const mine = rollups.filter((r) => r.trade === t.trade);
    return {
      ...t,
      actual: byTrade.find((r) => r.trade === t.trade)?.n ?? 0,
      held: round2(mine.reduce((n, r) => n + r.held.n, 0)),
      ...(days[t.trade] !== undefined ? { medianDays: days[t.trade] } : {}),
      targetDays,
      comebacks: mine.reduce((n, r) => n + r.comebacks.n, 0),
      provenFirstTime: mine.reduce((n, r) => n + r.provenFirstTime.n, 0),
      ...(mine[0] ? { contractor: mine[0].contractor } : {}),
    };
  });
  return rows.sort((x, y) => y.actual + y.held - (x.actual + x.held));
}
