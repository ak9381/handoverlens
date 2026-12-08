// BOQ + labour. A contractor's running bill has two parts, kept separate: BOQ quantities and labour. The costing
// engineer relates them: this much quantity done and signed, and this many people on site for it.
// - Quantity done for a BOQ item = the quantities on verified steps that carry it (a step's Quantity column). On a
//   punch item where the site engineer measured the quantity on an inspection, test or witnessed step, the measure
//   wins over the contractor's number.
// - Labour seen = the crew muster on the days the item was worked, at most the crew claimed on those steps.
// - Labour justified = quantity done / your norm x your tolerance (default 1.2). It is certified in half person-days,
//   rounded down, so the recommendation never goes above what the quantity supports.
// Norms and rates are the customer's own; no rate means "no rate" and the line stays out of the totals.
// Pure, no Forge imports. Nothing here decides; the billing engineer certifies.
import type { Step } from './types';
import type { RaLine, ReconLine } from './runningBill';
import { isLabourUnit, normUnit } from './units';
import { money } from './bill';

/** "60 sq ft per person-day": qty 60 of unit takes perPersonDay person-days (usually 1). The customer's own number. */
export type BoqNorm = { qty: number; unit: string; perPersonDay: number };

export type BoqItem = {
  /** "WP-02" */
  code: string;
  description: string;
  /** "sq ft", "ft", "no." */
  unit: string;
  contractQty: number;
  /** The customer's rate per unit. Absent: "no rate". */
  rate?: number;
  /** The procedure that proves the work, e.g. MS-WP-03. */
  procedureId?: string;
  /** Your norm, shown as "your norm" wherever it is used. */
  norm?: BoqNorm;
};

export const BOQ_MAX_ITEMS = 100;
export const DEFAULT_TOLERANCE = 1.2;
const QTY_CAP = 1_000_000;
const CODE = /^[A-Z0-9][A-Z0-9.\-/]{0,19}$/;
const PROC = /^[A-Z0-9][A-Z0-9-]{0,29}$/;
const round2 = (n: number) => Number(n.toFixed(2));
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === '';
const trim = (n: number) => String(round2(n));
const days = (n: number) => `${trim(n)} ${n === 1 ? 'person-day' : 'person-days'}`;

/** Half person-days, rounded down: 0.8 is 0.5, 1.49 is 1. */
export const halfDown = (n: number) => Math.floor(n * 2 + 1e-9) / 2;

// ---------- the procedure's Quantity column (parsed in procedure.ts) ----------
export { formatQuantity, parseQuantity } from './procedure';

/** The contractor enters the quantity on a work step that carries one. */
export const takesQty = (s: Step | undefined) => !!s?.quantity && s.kind === 'work';
/** The site engineer measures it on an inspection, test or witnessed step. */
export const measuresQty = (s: Step | undefined) => !!s?.quantity && (s.kind !== 'work' || s.witness);

function number(raw: unknown, what: string, unit: string): { ok: true; n: number } | { ok: false; message: string } {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return { ok: false, message: `Enter the ${what} in ${unit} (0 or more).` };
  if (n > QTY_CAP) return { ok: false, message: `That ${what} looks wrong. Enter at most ${QTY_CAP} ${unit}.` };
  return { ok: true, n: round2(n) };
}

/** The contractor's quantity on a step. Optional: blank means the step counts nothing toward the BOQ. */
export function checkQty(step: Step | undefined, raw: unknown): { ok: true; fields: { qty?: number; qtyUnit?: string } } | { ok: false; message: string } {
  if (blank(raw)) return { ok: true, fields: {} };
  if (!step?.quantity) return { ok: false, message: 'This step does not carry a quantity.' };
  if (!takesQty(step)) return { ok: false, message: `The site engineer measures the ${step.quantity.name.toLowerCase()} on this step.` };
  const q = number(raw, step.quantity.name.toLowerCase(), step.quantity.unit);
  return q.ok ? { ok: true, fields: { qty: q.n, qtyUnit: step.quantity.unit } } : q;
}

/** The engineer's measure on an inspection, test or witnessed step that carries a quantity. */
export function checkMeasured(step: Step | undefined, raw: unknown): { ok: true; measuredQty: number } | { ok: false; message: string } {
  if (!step?.quantity || !measuresQty(step)) return { ok: false, message: 'This step has no quantity for the engineer to measure.' };
  if (blank(raw)) return { ok: false, message: `Enter the ${step.quantity.name.toLowerCase()} you measured in ${step.quantity.unit}.` };
  const q = number(raw, step.quantity.name.toLowerCase(), step.quantity.unit);
  return q.ok ? { ok: true, measuredQty: q.n } : q;
}

/** The BOQ item a quantity counts toward: the item proven by this procedure in this unit. */
export function boqCodeFor(items: BoqItem[] | undefined, procedureId: string | undefined, unit: string | undefined): string | undefined {
  if (!procedureId || !unit) return undefined;
  return (items ?? []).find((i) => i.procedureId === procedureId && normUnit(i.unit) === normUnit(unit))?.code;
}

// ---------- the customer's BOQ ----------
const num = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/[$,\s]/g, '')));

/** Checks the BOQ a person typed. Never fills a missing rate or norm. */
export function checkBoqItems(raw: unknown, tolerance?: unknown): { ok: true; items: BoqItem[]; tolerance?: number } | { ok: false; message: string } {
  if (!Array.isArray(raw)) return { ok: false, message: 'The BOQ is a list of items.' };
  if (raw.length > BOQ_MAX_ITEMS) return { ok: false, message: `A work order can have at most ${BOQ_MAX_ITEMS} BOQ items.` };
  const items: BoqItem[] = [];
  for (const [i, x] of (raw as Record<string, unknown>[]).entries()) {
    const code = String(x?.code ?? '').trim().toUpperCase();
    const at = code || `Item ${i + 1}`;
    if (!CODE.test(code)) return { ok: false, message: `${at}: the code looks like WP-02 (letters, numbers, dashes).` };
    if (items.some((it) => it.code === code)) return { ok: false, message: `${code} is listed twice.` };
    const description = String(x?.description ?? '').trim().slice(0, 120);
    if (!description) return { ok: false, message: `${code}: add a description.` };
    const unit = String(x?.unit ?? '').trim().slice(0, 12);
    if (!unit) return { ok: false, message: `${code}: add the unit, for example sq ft.` };
    const contractQty = num(x?.contractQty);
    if (!Number.isFinite(contractQty) || contractQty <= 0 || contractQty > 1e7) return { ok: false, message: `${code}: the contract quantity must be a number above 0.` };
    let rate: number | undefined;
    if (!blank(x?.rate)) {
      rate = num(x.rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 1e6) return { ok: false, message: `${code}: the rate must be a number from 0 up.` };
    }
    const procedureId = String(x?.procedureId ?? '').trim().toUpperCase();
    if (procedureId && !PROC.test(procedureId)) return { ok: false, message: `${code}: the procedure looks like MS-WP-03.` };
    let norm: BoqNorm | undefined;
    const n = x?.norm as Record<string, unknown> | undefined;
    if (n && !blank(n.qty)) {
      const qty = num(n.qty);
      const per = blank(n.perPersonDay) ? 1 : num(n.perPersonDay);
      const nUnit = String(n.unit ?? unit).trim() || unit;
      if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6 || !Number.isFinite(per) || per <= 0 || per > 1000) return { ok: false, message: `${code}: your norm needs a quantity above 0 per person-day, for example 60 ${unit}.` };
      if (normUnit(nUnit) !== normUnit(unit)) return { ok: false, message: `${code}: your norm must be in the item's unit (${unit}).` };
      norm = { qty: round2(qty), unit, perPersonDay: round2(per) };
    }
    items.push({ code, description, unit, contractQty: round2(contractQty), ...(rate !== undefined ? { rate: round2(rate) } : {}), ...(procedureId ? { procedureId } : {}), ...(norm ? { norm } : {}) });
  }
  if (blank(tolerance)) return { ok: true, items };
  const t = num(tolerance);
  if (!Number.isFinite(t) || t < 1 || t > 2) return { ok: false, message: 'The labour tolerance is a factor from 1 to 2, for example 1.2 (20% over your norm).' };
  return { ok: true, items, tolerance: round2(t) };
}

// ---------- quantity done, labour seen, labour justified ----------
/** One recorded step that carries a quantity, as the bill engine needs it. */
export type QtyRecord = {
  issueKey: string;
  seq: number;
  /** Site day it was recorded (YYYY-MM-DD). */
  day: string;
  procedureId?: string;
  boqCode?: string;
  /** The step's quantity unit. */
  unit: string;
  qty?: number;
  measuredQty?: number;
  /** The step is verified (witnessed where it is a hold point). Only verified steps count as done. */
  verified: boolean;
  /** A work step the contractor's crew did (its day is a day the item was worked). */
  work: boolean;
  crew?: number;
  /** Where the quantity is: the punch item's unit and room, and the area tag the engineer gave the measure (plan area). */
  unitId?: string;
  room?: string;
  area?: string;
};
type Period = { from?: string; to?: string };
const inPeriod = (day: string, p: Period) => (!p.from || day >= p.from) && (!p.to || day <= p.to);
const codeOf = (items: BoqItem[], r: QtyRecord) => (r.boqCode && items.some((i) => i.code === r.boqCode) ? r.boqCode : boqCodeFor(items, r.procedureId, r.unit));

/** Quantity done and signed per BOQ code in the period: per punch item the engineer's measure, else the contractor's. */
export function quantityDone(items: BoqItem[], records: QtyRecord[], period: Period = {}): Record<string, number> {
  const per = new Map<string, { qty: number; measured?: number }>();
  for (const r of records) {
    const code = codeOf(items, r);
    if (!code || !r.verified || !inPeriod(r.day, period)) continue;
    const k = `${code}|${r.issueKey}`;
    const t = per.get(k) ?? { qty: 0 };
    if (r.qty !== undefined) t.qty += r.qty;
    if (r.measuredQty !== undefined) t.measured = (t.measured ?? 0) + r.measuredQty;
    per.set(k, t);
  }
  const out: Record<string, number> = Object.fromEntries(items.map((i) => [i.code, 0]));
  for (const [k, t] of per) {
    const code = k.split('|')[0];
    out[code] = round2(out[code] + (t.measured ?? t.qty));
  }
  return out;
}

/** Person-days the quantity justifies at your norm, times the tolerance. */
export function labourJustified(qtyDone: number, norm: BoqNorm, tolerance = DEFAULT_TOLERANCE): number {
  return round2((qtyDone / norm.qty) * norm.perPersonDay * tolerance);
}

/**
 * Person-days seen on site per BOQ code: for each day the item was worked, the muster headcount, at most the crew
 * claimed on that item's steps that day. A day with no muster shows none. Musters off: the crew on the steps.
 */
export function labourSeen(items: BoqItem[], records: QtyRecord[], musters: { day: string; headcount: number }[], period: Period = {}, musterOn = true): Record<string, number> {
  const crew = new Map<string, number>();
  for (const r of records) {
    const code = codeOf(items, r);
    if (!code || !r.work || !inPeriod(r.day, period)) continue;
    crew.set(`${code}|${r.day}`, (crew.get(`${code}|${r.day}`) ?? 0) + (r.crew ?? 0));
  }
  const head = new Map(musters.map((m) => [m.day, m.headcount]));
  const out: Record<string, number> = Object.fromEntries(items.map((i) => [i.code, 0]));
  for (const [k, claimed] of crew) {
    const [code, day] = k.split('|');
    const seen = head.get(day);
    const n = !musterOn ? claimed : seen === undefined ? 0 : claimed > 0 ? Math.min(seen, claimed) : seen;
    out[code] = round2(out[code] + n);
  }
  return out;
}

// ---------- reconcile the two parts of a running bill ----------
/** What Holdpoint proved for a work order's BOQ in the bill period. */
export type BoqProof = {
  items: BoqItem[];
  /** Quantity done and signed per code. */
  done: Record<string, number>;
  /** Person-days seen on site per code. */
  seen: Record<string, number>;
  tolerance: number;
  /** The customer's labour rate per person-day on the work order. */
  labourRate?: number;
  /** Quantity certified per code on earlier certified bills (contract left = contract - this). */
  certifiedBefore: Record<string, number>;
};

export type BoqPools = { done: Map<string, number>; contract: Map<string, number>; seen: Map<string, number>; cap: Map<string, number> };

export function boqPools(p: BoqProof): BoqPools {
  const cap = (i: BoqItem) => (i.norm ? halfDown(labourJustified(p.done[i.code] ?? 0, i.norm, p.tolerance)) : Infinity);
  return {
    done: new Map(p.items.map((i) => [i.code, p.done[i.code] ?? 0])),
    contract: new Map(p.items.map((i) => [i.code, Math.max(0, round2(i.contractQty - (p.certifiedBefore[i.code] ?? 0)))])),
    seen: new Map(p.items.map((i) => [i.code, p.seen[i.code] ?? 0])),
    cap: new Map(p.items.map((i) => [i.code, cap(i)])),
  };
}

export type BoqLineResult = Pick<ReconLine, 'kind' | 'proven' | 'certifiable' | 'reasons' | 'unitRate' | 'noRate'>;

const takeFrom = (m: Map<string, number>, k: string, n: number) => m.set(k, round2((m.get(k) ?? 0) - n));

/** One line of the BOQ part or the labour part. Lines on one item share its pools, in bill order. */
export function boqLine(l: RaLine, p: BoqProof, pools: BoqPools): BoqLineResult {
  const item = p.items.find((i) => i.code === l.boqCode);
  const kind = l.part === 'labour' ? 'labour' : 'boq';
  const held = (reason: string): BoqLineResult => ({ kind, proven: 0, certifiable: 0, reasons: [reason], unitRate: 0 });
  if (!l.boqCode) return held('no BOQ code on the line');
  if (!item) return held(`no BOQ item ${l.boqCode}`);
  const b = l.quantity;
  if (kind === 'boq') {
    if (normUnit(l.unit) !== normUnit(item.unit)) return held(`billed in ${l.unit || 'no unit'}, the BOQ unit is ${item.unit}`);
    const left = pools.contract.get(item.code) ?? 0;
    const done = pools.done.get(item.code) ?? 0;
    const certifiable = round2(Math.min(b, done, left));
    const over = round2(Math.max(0, b - left));
    const notInspected = round2(Math.max(0, Math.min(b, left) - certifiable));
    takeFrom(pools.contract, item.code, certifiable);
    takeFrom(pools.done, item.code, certifiable);
    const reasons = [over ? `${trim(over)} ${item.unit} over contract quantity` : '', notInspected ? `${trim(notInspected)} ${item.unit} not inspected` : ''];
    if (item.rate !== undefined && l.rate !== undefined && l.rate > item.rate) reasons.push(`billed at ${money(l.rate)} per ${item.unit}, your rate is ${money(item.rate)}`);
    return { kind, proven: p.done[item.code] ?? 0, certifiable, reasons: reasons.filter(Boolean), ...(item.rate !== undefined ? { unitRate: item.rate } : { unitRate: 0, noRate: 'no rate' }) };
  }
  if (!isLabourUnit(l.unit)) return held(`labour is billed in person-days, not ${l.unit || 'no unit'}`);
  const seen = pools.seen.get(item.code) ?? 0;
  const cap = pools.cap.get(item.code) ?? Infinity;
  const certifiable = round2(Math.min(b, seen, cap));
  const notSeen = round2(Math.max(0, b - seen));
  const overNorm = round2(Math.max(0, Math.min(b, seen) - certifiable));
  takeFrom(pools.seen, item.code, certifiable);
  if (cap !== Infinity) takeFrom(pools.cap, item.code, certifiable);
  const norm = item.norm;
  const reasons = [
    notSeen ? `${days(notSeen)} not seen on site` : '',
    overNorm && norm ? `${days(overNorm)} more than ${trim(p.done[item.code] ?? 0)} ${item.unit} needs at your norm (${normText(norm)})` : '',
  ].filter(Boolean);
  return { kind, proven: p.seen[item.code] ?? 0, certifiable, reasons, ...(p.labourRate !== undefined ? { unitRate: p.labourRate } : { unitRate: 0, noRate: 'no rate' }) };
}

/** "60 sq ft per person-day" */
export const normText = (n: BoqNorm) => `${trim(n.qty)} ${n.unit} per ${n.perPersonDay === 1 ? 'person-day' : `${trim(n.perPersonDay)} person-days`}`;
const normShort = (n: BoqNorm) => (n.perPersonDay === 1 ? `${trim(n.qty)} ${n.unit}/day` : normText(n));

// ---------- one card per BOQ item ----------
export type BoqCard = {
  code: string;
  description: string;
  unit: string;
  contractQty: number;
  done: number;
  rate?: number;
  norm?: BoqNorm;
  /** BOQ part of the bill for this item: billed, certifiable, why held. */
  boq?: { billed: number; certifiable: number; reasons: string[]; noRate?: boolean };
  /** Labour part linked to this item. justified includes the tolerance. */
  labour?: { billed: number; seen: number; justified?: number; certifiable: number; reasons: string[]; noRate?: boolean };
  certifiableAmount: number;
  holdAmount: number;
  /** Something on the bill is held for this item. */
  exception: boolean;
  /** "WP-02 Waterproofing membrane · done 40 of 120 sq ft · labour billed 6 · seen 4 · justified 0.8 at your norm 60 sq ft/day" */
  line: string;
  /** "Certify $420 · hold $2,280", or why there is no amount. */
  amounts: string;
};

/** Cards from the proof and the bill's reconciled lines (none: done and seen only). Exceptions first, then by code. */
export function boqCards(p: BoqProof, lines: ReconLine[] = [], currency = 'USD'): BoqCard[] {
  const sum = (ls: ReconLine[], f: (l: ReconLine) => number) => round2(ls.reduce((n, l) => n + f(l), 0));
  const cards = p.items.map((i): BoqCard => {
    const mine = lines.filter((l) => l.boqCode === i.code && l.part);
    const bq = mine.filter((l) => l.part === 'boq');
    const lab = mine.filter((l) => l.part === 'labour');
    const done = p.done[i.code] ?? 0;
    const seen = p.seen[i.code] ?? 0;
    const justified = i.norm ? labourJustified(done, i.norm, p.tolerance) : undefined;
    const priced = mine.filter((l) => !l.noRate);
    const certifiableAmount = sum(priced, (l) => l.certifiedAmount);
    const holdAmount = sum(priced, (l) => l.holdAmount);
    const exception = mine.some((l) => l.difference > 0 || l.holdAmount > 0 || !!l.noRate);
    const labourText = lab.length ? ` · labour billed ${trim(sum(lab, (l) => l.quantity))} · seen ${trim(seen)}` : seen || i.norm ? ` · labour seen ${trim(seen)}` : '';
    const normPart = i.norm && justified !== undefined ? ` · justified ${trim(Math.round(justified * 10) / 10)} at your norm ${normShort(i.norm)}` : '';
    const noRate = mine.some((l) => l.noRate);
    return {
      code: i.code,
      description: i.description,
      unit: i.unit,
      contractQty: i.contractQty,
      done,
      ...(i.rate !== undefined ? { rate: i.rate } : {}),
      ...(i.norm ? { norm: i.norm } : {}),
      ...(bq.length ? { boq: { billed: sum(bq, (l) => l.quantity), certifiable: sum(bq, (l) => l.certified), reasons: bq.flatMap((l) => l.reasons), ...(bq.some((l) => l.noRate) ? { noRate: true } : {}) } } : {}),
      ...(lab.length ? { labour: { billed: sum(lab, (l) => l.quantity), seen, ...(justified !== undefined ? { justified } : {}), certifiable: sum(lab, (l) => l.certified), reasons: lab.flatMap((l) => l.reasons), ...(lab.some((l) => l.noRate) ? { noRate: true } : {}) } } : {}),
      certifiableAmount,
      holdAmount,
      exception,
      line: `${i.code} ${i.description} · done ${trim(done)} of ${trim(i.contractQty)} ${i.unit}${labourText}${normPart}`,
      amounts: !mine.length ? 'Not on a bill yet' : `Certify ${money(certifiableAmount, currency)} · hold ${money(holdAmount, currency)}${noRate ? ' · no rate on some lines, left out' : ''}`,
    };
  });
  return [...cards.filter((c) => c.exception), ...cards.filter((c) => !c.exception)];
}
