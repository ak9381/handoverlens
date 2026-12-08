// Bill check: one contractor work order's recorded crew and material claims, set against the procedure's allowance
// and the engineer's decision, for the billing engineer to hold against the contractor's running bill.
// Quantities only: no rates, prices or amounts (the bill and its rates are the billing engineer's). Pure, no Forge imports.
import type { Snag, WorkOrder } from './types';
import { stageStatuses, type GateInput } from './gate';

export type BillStatus = 'within' | 'waiting' | 'accepted' | 'sent_back';

export type BillRow = {
  issueKey: string;
  unitId: string;
  room: string;
  seq: number;
  stepName?: string;
  /** "MS-WP-03 v3, step 6" */
  cite?: string;
  recordedAt: string;
  crewClaimed?: number;
  crewAllowed?: number;
  /** Within the allowance, or all of it when an engineer accepted the extra. */
  crewAccepted?: number;
  /** Claimed over the allowance and not accepted (waiting on an engineer, or sent back). */
  crewOver?: number;
  materialName?: string;
  materialUnit?: string;
  materialClaimed?: number;
  materialAllowed?: number;
  materialAccepted?: number;
  materialOver?: number;
  status: BillStatus;
  /** The engineer's reason (accepted or sent back). */
  reason?: string;
  /** Role of the engineer who decided (never a name). */
  reviewer?: string;
};

export type MaterialTotal = { name: string; unit: string; claimed: number; accepted: number; over: number };

export type BillStatement = {
  woId: string;
  contractor: string;
  trade: string;
  from?: string;
  to?: string;
  rows: BillRow[];
  totals: { crewClaimed: number; crewAccepted: number; crewOver: number; material: MaterialTotal[] };
  counts: Record<BillStatus, number>;
};

export const BILL_NOTE =
  'Quantities only, no rates or prices. Accepted means within the procedure allowance, or extra an engineer accepted with a reason. Over means claimed above the allowance and not accepted.';

const round2 = (n: number) => Number(n.toFixed(2));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A date range on the recorded time; both ends inclusive. Undefined when a date is not YYYY-MM-DD. */
export function billRange(from?: unknown, to?: unknown): { from?: string; to?: string } | undefined {
  const f = String(from ?? '').trim();
  const t = String(to ?? '').trim();
  if ((f && !DAY.test(f)) || (t && !DAY.test(t))) return undefined;
  if ((f && Number.isNaN(Date.parse(f))) || (t && Number.isNaN(Date.parse(t)))) return undefined;
  return { ...(f ? { from: f } : {}), ...(t ? { to: t } : {}) };
}

const inRange = (at: string, r: { from?: string; to?: string }) => (!r.from || at.slice(0, 10) >= r.from) && (!r.to || at.slice(0, 10) <= r.to);

/** One row per active plan step (latest attempt) on this punch item that carries a crew or material claim. */
export function billRows(input: GateInput, reviewer: (actor: string) => string, range: { from?: string; to?: string } = {}): BillRow[] {
  const snag: Snag = input.snag;
  return stageStatuses(input).flatMap(({ seq, record: r, step }) => {
    if (!r || (r.crew === undefined && r.materialQty === undefined) || !inRange(r.recordedAt, range)) return [];
    const status: BillStatus = r.claimFlag !== 'over' ? 'within' : r.claimDecision === 'accepted' ? 'accepted' : r.claimDecision === 'sent_back' ? 'sent_back' : 'waiting';
    const settled = status === 'within' || status === 'accepted';
    const row: BillRow = {
      issueKey: snag.issueKey,
      unitId: snag.unitId,
      room: snag.room,
      seq,
      ...(step ? { stepName: step.name } : {}),
      ...(input.procedure && step ? { cite: `${input.procedure.procedureId} v${input.procedure.version}, step ${step.stepNo}` } : {}),
      recordedAt: r.recordedAt,
      status,
    };
    if (r.crew !== undefined) {
      const allowed = step?.crewMax;
      const accepted = settled || allowed === undefined ? r.crew : Math.min(r.crew, allowed);
      Object.assign(row, { crewClaimed: r.crew, ...(allowed !== undefined ? { crewAllowed: allowed } : {}), crewAccepted: accepted, crewOver: r.crew - accepted });
    }
    if (r.materialQty !== undefined) {
      const m = step?.material;
      const accepted = settled || !m ? r.materialQty : round2(Math.min(r.materialQty, m.max));
      Object.assign(row, {
        ...(m ? { materialName: m.name, materialAllowed: m.max } : {}),
        materialUnit: r.materialUnit ?? m?.unit,
        materialClaimed: r.materialQty,
        materialAccepted: accepted,
        materialOver: round2(r.materialQty - accepted),
      });
    }
    if (status === 'accepted' || status === 'sent_back') Object.assign(row, { ...(r.claimNote ? { reason: r.claimNote } : {}), ...(r.claimReviewedBy ? { reviewer: reviewer(r.claimReviewedBy) } : {}) });
    return [row];
  });
}

/** Totals and counts for one work order's rows. */
export function billStatement(wo: WorkOrder, rows: BillRow[], range: { from?: string; to?: string } = {}): BillStatement {
  const sorted = [...rows].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.issueKey.localeCompare(b.issueKey) || a.seq - b.seq);
  const counts: Record<BillStatus, number> = { within: 0, waiting: 0, accepted: 0, sent_back: 0 };
  const totals = { crewClaimed: 0, crewAccepted: 0, crewOver: 0 };
  const mats = new Map<string, MaterialTotal>();
  for (const r of sorted) {
    counts[r.status]++;
    totals.crewClaimed += r.crewClaimed ?? 0;
    totals.crewAccepted += r.crewAccepted ?? 0;
    totals.crewOver += r.crewOver ?? 0;
    if (r.materialClaimed !== undefined) {
      const name = r.materialName ?? 'Material';
      const unit = r.materialUnit ?? '';
      const k = `${name.toLowerCase()}|${unit}`;
      const t = mats.get(k) ?? { name, unit, claimed: 0, accepted: 0, over: 0 };
      t.claimed = round2(t.claimed + r.materialClaimed);
      t.accepted = round2(t.accepted + (r.materialAccepted ?? 0));
      t.over = round2(t.over + (r.materialOver ?? 0));
      mats.set(k, t);
    }
  }
  return { woId: wo.woId, contractor: wo.contractorName, trade: wo.trade, ...range, rows: sorted, totals: { ...totals, material: [...mats.values()] }, counts };
}

/** "1 claim over allowance waiting · 0 sent back" */
export function billSummary(s: BillStatement): string {
  const w = s.counts.waiting;
  return `${w} ${w === 1 ? 'claim' : 'claims'} over allowance waiting · ${s.counts.sent_back} sent back`;
}

const STATUS_TEXT: Record<BillStatus, string> = { within: 'within allowance', waiting: 'over, waiting on an engineer', accepted: 'over, accepted', sent_back: 'over, sent back' };
export const billStatusText = (s: BillStatus) => STATUS_TEXT[s];

/** One CSV field: quoted when it holds a comma, quote or line break; a leading formula character is neutralised. */
export function csvField(v: unknown): string {
  if (v === undefined || v === null) return '';
  let s = String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const BILL_CSV_HEADER = [
  'Work order', 'Contractor', 'Punch item', 'Unit', 'Room', 'Step', 'Step name', 'Procedure', 'Recorded',
  'Crew claimed', 'Crew allowed', 'Crew accepted', 'Crew over not accepted',
  'Material', 'Unit of measure', 'Material claimed', 'Material allowed', 'Material accepted', 'Material over not accepted',
  'Status', 'Engineer', 'Reason',
];

/** Plain CSV of one statement: a header row, then one row per step. No money columns. */
export function billCsv(s: BillStatement): string {
  const lines = [BILL_CSV_HEADER, ...s.rows.map((r) => [
    s.woId, s.contractor, r.issueKey, r.unitId, r.room, r.seq, r.stepName, r.cite, r.recordedAt.slice(0, 10),
    r.crewClaimed, r.crewAllowed, r.crewAccepted, r.crewOver,
    r.materialName, r.materialUnit, r.materialClaimed, r.materialAllowed, r.materialAccepted, r.materialOver,
    STATUS_TEXT[r.status], r.reviewer, r.reason,
  ])];
  return lines.map((l) => l.map(csvField).join(',')).join('\r\n') + '\r\n';
}
