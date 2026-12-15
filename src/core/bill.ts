// Bill check: one contractor work order's recorded crew and material claims, set against the procedure's allowance
// and the engineer's decision, for the billing engineer to hold against the contractor's running bill.
// Money comes only from rates the customer entered on the work order. Pure, no Forge imports.
//
// Rate model (what a site billing engineer prices a running bill with):
// - labour: rate per person-day. Every step records its site date; per work order and day, the person-days are the
//   crew claimed across that day's steps, capped by the headcount on the day's crew muster (src/core/muster.ts) and
//   by the procedure allowance unless an engineer accepted the extra. A day with steps and no muster certifies nothing.
//   With musters turned off for a property, each recorded step counts as one day of its crew (the old fallback).
// - material: rate per unit for each material name, e.g. Membrane per gal. A different unit is not converted.
// Claimed = claimed quantities x rates. Certified = accepted quantities x rates. Withheld = claimed - certified.
// A row with any claim that has no rate is "no rate" and stays out of the totals: SmartSnagFix never invents a rate and
// never claims a saving.
import type { Snag, WorkOrder } from './types';
import { stageStatuses, type GateInput } from './gate';
import { labourDays, type LabourDay, type Muster } from './muster';
import { recoveryTotals, type RecoveryLine, type RecoveryTotals } from './materialsFlow';

export type BillStatus = 'within' | 'waiting' | 'accepted' | 'sent_back';

export type BillRow = {
  issueKey: string;
  unitId: string;
  room: string;
  seq: number;
  /** The site date the step was recorded (YYYY-MM-DD, the rules' time zone). */
  day?: string;
  stepName?: string;
  /** "MS-WP-03 v3, step 6" */
  cite?: string;
  recordedAt: string;
  /** The step's photo, so a held line can be checked from the bill (hint: stepName). */
  photoKey?: string;
  /** How the step came in: phone (the SmartSnagFix phone app) or whatsapp. Absent: the panel or the portal. */
  channel?: 'phone' | 'whatsapp';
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
  /** Amounts from the work order's rates (property currency). Absent when a claim on the row has no rate. */
  claimedAmount?: number;
  certifiedAmount?: number;
  withheldAmount?: number;
  /** "no rate for crew, membrane (gal)": the row is not priced and not in the totals. */
  noRate?: string;
};

export type BillAmounts = { claimed: number; certified: number; withheld: number; priced: number; noRate: number };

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
  /** ISO code of the property's currency; a symbol only, never converted. */
  currency: string;
  /** Sums over priced rows only; noRate counts the rows left out. */
  amounts: BillAmounts;
  /** Labour by day from the crew musters; absent when musters are off (labour is then priced on each step row). */
  labour?: { days: LabourDay[]; claimed: number; certified: number; notSeen: number; overAllowance: number; noMuster: number };
  /**
   * Materials the builder issued beyond the allowance that never came back, one line per punch item and material, each
   * waiting on or carrying the costing engineer's decision. Kept apart from the amounts above: nothing here changes
   * claimed, certified or withheld. Absent when there is none.
   */
  recovery?: RecoveryTotals;
};

export const BILL_NOTE =
  'Accepted means within the procedure allowance, or extra an engineer accepted with a reason. Over means claimed above the allowance and not accepted. Amounts use only the rates entered on the work order: certified is accepted quantities times rates, withheld is claimed minus certified. Rows with no rate are not in the totals.';
export const BILL_NOTE_MUSTER =
  'Labor is per person-day: for each day, the lower of the crew claimed on that day\'s steps and the crew the site engineer counted at the daily headcount, and within the procedure allowance unless an engineer accepted the extra. A day with steps but no headcount is not certified. Material is accepted quantities times the rates on the work order. Rows with no rate are not in the totals.';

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
export function billRows(input: GateInput, reviewer: (actor: string) => string, range: { from?: string; to?: string } = {}, dayOf: (iso: string) => string = (iso) => iso.slice(0, 10)): BillRow[] {
  const snag: Snag = input.snag;
  return stageStatuses(input).flatMap(({ seq, record: r, step }) => {
    if (!r || (r.crew === undefined && r.materialQty === undefined)) return [];
    const day = dayOf(r.recordedAt);
    if (!inRange(day, range)) return [];
    const status: BillStatus = r.claimFlag !== 'over' ? 'within' : r.claimDecision === 'accepted' ? 'accepted' : r.claimDecision === 'sent_back' ? 'sent_back' : 'waiting';
    const settled = status === 'within' || status === 'accepted';
    const row: BillRow = {
      issueKey: snag.issueKey,
      unitId: snag.unitId,
      room: snag.room,
      seq,
      day,
      ...(step ? { stepName: step.name } : {}),
      ...(input.procedure && step ? { cite: `${input.procedure.procedureId} v${input.procedure.version}, step ${step.stepNo}` } : {}),
      recordedAt: r.recordedAt,
      ...(r.photoKey ? { photoKey: r.photoKey } : {}),
      ...(r.channel ? { channel: r.channel } : {}),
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

const lower = (s?: string) => (s ?? '').trim().toLowerCase();

/** The row's amounts from the work order's rates, or why it has none. */
export function priceRow(r: BillRow, wo: Pick<WorkOrder, 'labourRate' | 'materialRates'>, withLabour = true): Pick<BillRow, 'claimedAmount' | 'certifiedAmount' | 'withheldAmount' | 'noRate'> {
  const missing: string[] = [];
  let claimed = 0;
  let certified = 0;
  if (!withLabour && r.materialClaimed === undefined) return {};
  if (r.crewClaimed !== undefined && withLabour) {
    if (wo.labourRate === undefined) missing.push('crew');
    else {
      claimed += r.crewClaimed * wo.labourRate;
      certified += (r.crewAccepted ?? 0) * wo.labourRate;
    }
  }
  if (r.materialClaimed !== undefined) {
    const name = lower(r.materialName ?? 'material');
    const rate = wo.materialRates?.find((m) => lower(m.name) === name && lower(m.unit) === lower(r.materialUnit));
    if (!rate) missing.push(`${name} (${r.materialUnit ?? 'no unit'})`);
    else {
      claimed += r.materialClaimed * rate.rate;
      certified += (r.materialAccepted ?? 0) * rate.rate;
    }
  }
  if (missing.length) return { noRate: `no rate for ${missing.join(', ')}` };
  return { claimedAmount: round2(claimed), certifiedAmount: round2(certified), withheldAmount: round2(claimed - certified) };
}

/** "$1,548" or "$12.50": the property's currency symbol, no conversion. */
export function money(n: number, currency = 'USD'): string {
  const digits = Number.isInteger(round2(n)) ? 0 : 2;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
  } catch {
    return `${currency} ${n.toFixed(digits)}`;
  }
}

/** The scope of the bill check's totals: crew and material claimed on punch item steps, at the work order's rates. */
export const STEP_CLAIMS = 'Step claims';

/** "Step claims: claimed $X; certified $Y; withheld $Z", or undefined when nothing on the work order is priced. */
export function amountsLine(a: BillAmounts, currency: string): string | undefined {
  if (!a.priced) return undefined;
  return `${STEP_CLAIMS}: claimed ${money(a.claimed, currency)}; certified ${money(a.certified, currency)}; withheld ${money(a.withheld, currency)}`;
}

/** One labour day priced at the work order's rate per person-day, or "no rate". */
export function priceDay(d: LabourDay, wo: Pick<WorkOrder, 'labourRate'>): LabourDay {
  if (wo.labourRate === undefined) return { ...d, noRate: 'no rate for crew' };
  const claimed = round2(d.claimed * wo.labourRate);
  const certified = round2(d.certified * wo.labourRate);
  return { ...d, claimedAmount: claimed, certifiedAmount: certified, withheldAmount: round2(claimed - certified), ...(d.notSeen ? { notSeenAmount: round2(d.notSeen * wo.labourRate) } : {}) };
}

/**
 * Totals and counts for one work order's rows, priced with the work order's rates. With musters (musters on for the
 * property, even an empty list), labour is priced per day from the musters and step rows carry material amounts only.
 */
export function billStatement(wo: WorkOrder, rows: BillRow[], range: { from?: string; to?: string } = {}, currency = 'USD', musters?: Muster[], recovery: RecoveryLine[] = []): BillStatement {
  const byDay = !!musters;
  const sorted = [...rows].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt) || a.issueKey.localeCompare(b.issueKey) || a.seq - b.seq).map((r) => ({ ...r, ...priceRow(r, wo, !byDay) }));
  const counts: Record<BillStatus, number> = { within: 0, waiting: 0, accepted: 0, sent_back: 0 };
  const totals = { crewClaimed: 0, crewAccepted: 0, crewOver: 0 };
  const amounts: BillAmounts = { claimed: 0, certified: 0, withheld: 0, priced: 0, noRate: 0 };
  const mats = new Map<string, MaterialTotal>();
  const add = (x: { noRate?: string; claimedAmount?: number; certifiedAmount?: number; withheldAmount?: number }) => {
    if (x.noRate) amounts.noRate++;
    else if (x.claimedAmount !== undefined) {
      amounts.priced++;
      amounts.claimed = round2(amounts.claimed + x.claimedAmount);
      amounts.certified = round2(amounts.certified + (x.certifiedAmount ?? 0));
      amounts.withheld = round2(amounts.withheld + (x.withheldAmount ?? 0));
    }
  };
  const days = byDay ? labourDays(sorted, musters!.filter((m) => m.woId === wo.woId)).map((d) => priceDay(d, wo)) : [];
  for (const d of days) add(d);
  for (const r of sorted) {
    counts[r.status]++;
    add(r);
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
  const sum = (k: 'claimed' | 'certified' | 'notSeen' | 'overAllowance') => days.reduce((n, d) => n + d[k], 0);
  const labour = byDay ? { labour: { days, claimed: sum('claimed'), certified: sum('certified'), notSeen: sum('notSeen'), overAllowance: sum('overAllowance'), noMuster: days.filter((d) => d.noMuster).reduce((n, d) => n + d.claimed, 0) } } : {};
  return { woId: wo.woId, contractor: wo.contractorName, trade: wo.trade, ...range, rows: sorted, totals: { ...totals, material: [...mats.values()] }, counts, currency, amounts, ...labour, ...(recovery.length ? { recovery: recoveryTotals(recovery) } : {}) };
}

/** "1 claim over allowance waiting, 0 sent back" */
export function billSummary(s: BillStatement): string {
  const w = s.counts.waiting;
  return `${w} ${w === 1 ? 'claim' : 'claims'} over allowance waiting, ${s.counts.sent_back} sent back`;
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
  'Currency', 'Claimed amount', 'Certified amount', 'Withheld amount', 'Rate note',
];

/** Plain CSV of one statement: a header row, one row per step, then one row per labor day when headcounts are on. */
export function billCsv(s: BillStatement): string {
  const days = (s.labour?.days ?? []).map((d) => [
    s.woId, s.contractor, 'Labor day', '', '', '', d.steps.map((x) => `${x.issueKey} step ${x.seq}`).join('; '), '', d.day,
    d.claimed, '', d.certified, d.claimed - d.certified,
    '', '', '', '', '', '',
    d.noMuster ? 'no headcount, not certified' : `seen on site ${d.seen}`, '', [d.notSeen ? `${d.notSeen} not seen on site` : '', d.overAllowance ? `${d.overAllowance} over allowance not accepted` : ''].filter(Boolean).join('; '),
    s.currency, d.claimedAmount, d.certifiedAmount, d.withheldAmount, d.noRate,
  ]);
  const lines = [BILL_CSV_HEADER, ...days, ...s.rows.map((r) => [
    s.woId, s.contractor, r.issueKey, r.unitId, r.room, r.seq, r.stepName, r.cite, r.day ?? r.recordedAt.slice(0, 10),
    r.crewClaimed, r.crewAllowed, r.crewAccepted, r.crewOver,
    r.materialName, r.materialUnit, r.materialClaimed, r.materialAllowed, r.materialAccepted, r.materialOver,
    STATUS_TEXT[r.status], r.reviewer, r.reason,
    s.currency, r.claimedAmount, r.certifiedAmount, r.withheldAmount, r.noRate,
  ])];
  return lines.map((l) => l.map(csvField).join(',')).join('\r\n') + '\r\n';
}
