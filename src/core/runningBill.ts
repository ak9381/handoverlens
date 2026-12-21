// The contractor's running account (RA) bill, line by line, against what SmartSnagFix proved for that work order:
// labour against person-days certified from the crew muster, material against accepted quantities by name and unit,
// punch item lines against the item's state. A bill with a part column has two parts (src/core/boq.ts): BOQ lines
// against the quantity done and signed, and labour lines, linked by BOQ code, against the crew seen and your norm.
// Without a part column a bill reconciles exactly as before. The machine recommends a certifiable amount per line; the billing
// engineer certifies the sheet, and any line certified above it carries a reason. Labour and material are priced only
// at the customer's rates on the work order (none: "no rate", out of the totals); the bill's own amount is shown for
// comparison. What another certified bill of the work order already certified is held, so overlapping bills never pay
// the same day, material or punch item twice. Pure, no Forge imports.
import type { MaterialRate, SnagState } from './types';
import type { LabourDay } from './muster';
import { csvField, money } from './bill';
import { boqLine, boqPools, type BoqProof } from './boq';
import { isLabourUnit, normUnit } from './units';
import { esc, expand, lozenge } from './html';
export { isLabourUnit, normUnit } from './units';

// ---------- CSV ----------
/** RFC 4180 style: quoted fields with commas, doubled quotes and line breaks; CRLF or LF; blank lines dropped. */
export function parseCsv(text: string): string[][] {
  return parseCsvLines(text).map((r) => r.cells);
}

/** parseCsv, keeping the 1-based line in the file where each record starts (blank lines and line breaks in cells counted). */
export function parseCsvLines(text: string): { line: number; cells: string[] }[] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: { line: number; cells: string[] }[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const eol = ch === '\n' || (ch === '\r' && src[i + 1] !== '\n');
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
      if (eol) line++;
    } else if (ch === '"' && field.trim() === '') {
      quoted = true;
      field = '';
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field.trim());
      rows.push({ line: start, cells: row });
      row = [];
      field = '';
      start = ++line;
    } else field += ch;
  }
  row.push(field.trim());
  rows.push({ line: start, cells: row });
  return rows.filter((r) => r.cells.some((c) => c !== ''));
}

/** "$1,234.50", "USD 45", "₹ 1,23,456", "(120.00)" and "1234" to a number; undefined when it is not one. */
export function parseNumber(raw: unknown): number | undefined {
  let s = String(raw ?? '').trim();
  if (!s) return undefined;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/^(USD|INR|EUR|GBP|AUD|CAD|Rs\.?)\s*/i, '').replace(/[$₹€£\s,]/g, '');
  if (s.startsWith('-')) {
    neg = !neg;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : undefined;
}

export type RaField = 'description' | 'quantity' | 'unit' | 'rate' | 'amount' | 'item' | 'step' | 'date' | 'part' | 'boqCode';
export const RA_FIELDS: { field: RaField; label: string; required: boolean }[] = [
  { field: 'description', label: 'Description', required: true },
  { field: 'quantity', label: 'Quantity', required: true },
  { field: 'unit', label: 'Unit', required: true },
  { field: 'rate', label: 'Rate', required: false },
  { field: 'amount', label: 'Amount', required: true },
  { field: 'item', label: 'Punch item', required: false },
  { field: 'step', label: 'Step', required: false },
  { field: 'date', label: 'Date', required: false },
  { field: 'part', label: 'Part (SOV or labor)', required: false },
  { field: 'boqCode', label: 'SOV code', required: false },
];
/** Column index per field (from the header row). */
export type RaMapping = Partial<Record<RaField, number>>;

const GUESS: Record<RaField, RegExp> = {
  description: /desc|item of work|particular|work|scope/i,
  quantity: /^(qty|quantity|quan|nos?|no\. of|measure)/i,
  unit: /^(unit|uom|u\/m)$/i,
  rate: /rate|unit price|price/i,
  amount: /amount|total|value|amt/i,
  item: /punch|issue|key|ref/i,
  step: /^step/i,
  date: /date|day/i,
  part: /^(part|bill part|section)$/i,
  boqCode: /boq|sov|^(item )?code$/i,
};

/** A first guess at which column holds what, from the header; a person checks it before importing. */
export function guessMapping(header: string[]): RaMapping {
  const out: RaMapping = {};
  const used = new Set<number>();
  for (const f of ['part', 'boqCode', 'quantity', 'unit', 'rate', 'amount', 'item', 'step', 'date', 'description'] as RaField[]) {
    const i = header.findIndex((h, n) => !used.has(n) && GUESS[f].test(h.trim()));
    if (i >= 0) {
      out[f] = i;
      used.add(i);
    }
  }
  return out;
}

export type RaLine = {
  /** Line number on the sheet, 1 up. */
  no: number;
  description: string;
  quantity: number;
  unit: string;
  rate?: number;
  amount: number;
  issueKey?: string;
  seq?: number;
  /** YYYY-MM-DD when the bill dates the line. */
  day?: string;
  /** A two-part bill: a BOQ quantity line or a labour line, linked to a BOQ item by code. */
  part?: RaPart;
  boqCode?: string;
};
export type RaPart = 'boq' | 'labour';

const BOQ_CODE = /^[A-Z0-9][A-Z0-9.\-/]{0,19}$/;
/** "SOV", "schedule of values", "BOQ", "quantities", "labor", "labour" to a part; '' for none; undefined otherwise. */
export function parsePart(raw: unknown): RaPart | '' | undefined {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (/^(sov|schedule of values|boq|quantit(y|ies)|qty)$/.test(s)) return 'boq';
  if (/^(labou?r|manpower)$/.test(s)) return 'labour';
  return undefined;
}

export const RA_MAX_LINES = 150;
const KEY = /^[A-Z][A-Z0-9]+-\d+$/;
const round2 = (n: number) => Number(n.toFixed(2));

/** "2026-11-27", "11/27/2026" or "27-Nov-2026" to YYYY-MM-DD; undefined otherwise. */
export function parseDay(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Number.isNaN(Date.parse(s)) ? undefined : s;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  const t = Date.parse(`${s} 12:00 UTC`);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().slice(0, 10);
}

/** The bill's lines from the CSV rows (header first) and the mapping. Rows with no quantity and no amount (headings, totals) are skipped. */
export function linesFromCsv(rows: string[][], mapping: RaMapping): { lines: RaLine[]; problems: string[] } {
  const problems: string[] = [];
  const missing = RA_FIELDS.filter((f) => f.required && mapping[f.field] === undefined).map((f) => f.label);
  if (missing.length) return { lines: [], problems: [`Pick the column for ${missing.join(', ')}.`] };
  const cell = (r: string[], f: RaField) => (mapping[f] === undefined ? '' : (r[mapping[f]!] ?? '').trim());
  const lines: RaLine[] = [];
  rows.slice(1).forEach((r, i) => {
    const row = i + 2;
    const description = cell(r, 'description');
    const qtyRaw = cell(r, 'quantity');
    const amtRaw = cell(r, 'amount');
    if (!qtyRaw && !amtRaw) return;
    if (!qtyRaw && r.some((c) => /^(sub|grand )?total\b/i.test(c.trim()))) return;
    const quantity = parseNumber(qtyRaw);
    const rate = parseNumber(cell(r, 'rate'));
    let amount = parseNumber(amtRaw);
    if (amount === undefined && quantity !== undefined && rate !== undefined) amount = round2(quantity * rate);
    if (!description) return void problems.push(`Row ${row}: no description.`);
    if (quantity === undefined || quantity < 0) return void problems.push(`Row ${row}: the quantity "${qtyRaw}" is not a number.`);
    if (amount === undefined || amount < 0) return void problems.push(`Row ${row}: the amount "${amtRaw}" is not a number.`);
    const key = cell(r, 'item').toUpperCase();
    const seq = parseNumber(cell(r, 'step').replace(/^step\s*/i, ''));
    const day = parseDay(cell(r, 'date'));
    const partRaw = cell(r, 'part');
    const part = parsePart(partRaw);
    if (part === undefined) problems.push(`Row ${row}: the part "${partRaw}" is not SOV or labor, so it is left blank.`);
    const code = cell(r, 'boqCode').toUpperCase();
    if (code && !BOQ_CODE.test(code)) problems.push(`Row ${row}: the SOV code "${code}" looks wrong, so it is left blank.`);
    lines.push({
      no: lines.length + 1,
      description: description.slice(0, 200),
      quantity: round2(quantity),
      unit: cell(r, 'unit').slice(0, 20),
      ...(rate !== undefined ? { rate: round2(rate) } : {}),
      amount: round2(amount),
      ...(KEY.test(key) ? { issueKey: key } : {}),
      ...(seq !== undefined && Number.isInteger(seq) && seq > 0 ? { seq } : {}),
      ...(day ? { day } : {}),
      ...(part ? { part } : {}),
      ...(part && BOQ_CODE.test(code) ? { boqCode: code } : {}),
    });
  });
  if (lines.length > RA_MAX_LINES) problems.push(`A pay app can have at most ${RA_MAX_LINES} lines; this one has ${lines.length}.`);
  return { lines, problems };
}

/** Server side: the lines the browser parsed are checked again, field by field. Never trusted as sent. */
export function checkLines(raw: unknown): { ok: true; lines: RaLine[] } | { ok: false; message: string } {
  if (!Array.isArray(raw) || !raw.length) return { ok: false, message: 'The pay app has no lines.' };
  if (raw.length > RA_MAX_LINES) return { ok: false, message: `A pay app can have at most ${RA_MAX_LINES} lines.` };
  const lines: RaLine[] = [];
  for (const [i, x] of (raw as Record<string, unknown>[]).entries()) {
    const n = i + 1;
    const description = String(x?.description ?? '').trim().slice(0, 200);
    const quantity = typeof x?.quantity === 'number' ? x.quantity : parseNumber(x?.quantity);
    const amount = typeof x?.amount === 'number' ? x.amount : parseNumber(x?.amount);
    const rate = x?.rate === undefined || x?.rate === null || x?.rate === '' ? undefined : typeof x.rate === 'number' ? x.rate : parseNumber(x.rate);
    if (!description) return { ok: false, message: `Line ${n} has no description.` };
    if (quantity === undefined || !Number.isFinite(quantity) || quantity < 0 || quantity > 1e7) return { ok: false, message: `Line ${n}: the quantity must be a number from 0 up.` };
    if (amount === undefined || !Number.isFinite(amount) || amount < 0 || amount > 1e10) return { ok: false, message: `Line ${n}: the amount must be a number from 0 up.` };
    if (rate !== undefined && (!Number.isFinite(rate) || rate < 0 || rate > 1e9)) return { ok: false, message: `Line ${n}: the rate must be a number from 0 up.` };
    const key = String(x?.issueKey ?? '').trim().toUpperCase();
    const seq = Number(x?.seq);
    const day = x?.day === undefined || x?.day === '' ? undefined : parseDay(x.day);
    if (x?.day !== undefined && x?.day !== '' && !day) return { ok: false, message: `Line ${n}: the date must look like 2026-12-31.` };
    const part = parsePart(x?.part);
    if (part === undefined) return { ok: false, message: `Line ${n}: the part is SOV or labor.` };
    const code = String(x?.boqCode ?? '').trim().toUpperCase();
    if (code && !BOQ_CODE.test(code)) return { ok: false, message: `Line ${n}: the SOV code looks like WP-02.` };
    lines.push({
      no: n,
      description,
      quantity: round2(quantity),
      unit: String(x?.unit ?? '').trim().slice(0, 20),
      ...(rate !== undefined ? { rate: round2(rate) } : {}),
      amount: round2(amount),
      ...(KEY.test(key) ? { issueKey: key } : {}),
      ...(Number.isInteger(seq) && seq > 0 && seq < 100 ? { seq } : {}),
      ...(day ? { day } : {}),
      ...(part ? { part } : {}),
      ...(part && code ? { boqCode: code } : {}),
    });
  }
  return { ok: true, lines };
}

// ---------- reconcile ----------
export type RaKind = 'labour' | 'material' | 'item' | 'other' | 'boq';

/** Quantity certified on earlier sheets, and on which ("RA-1, RA-2"). */
export type PriorQty = { qty: number; on: string };
/** What the other certified sheets of a work order already certified, so an overlapping bill never pays it again. */
export type Prior = {
  /** Person-days per site day (labour lines and BOQ labour lines). */
  labour: Record<string, PriorQty>;
  /** Material per "name|unit|day" (lower case, normalised unit; day '' when the proof had none). */
  materials: Record<string, PriorQty>;
  /** Lump sums per punch item ("HL-14", or "HL-14#2" for one step). */
  items: Record<string, PriorQty>;
};
export const NO_PRIOR: Prior = { labour: {}, materials: {}, items: {} };

/** What SmartSnagFix proved for the work order in the bill period. */
export type Proof = {
  /** Labour per day (from musters; with musters off, one entry per step). */
  days: LabourDay[];
  /** Accepted material per name and unit, per site day when known (an overlapping bill is checked by day). */
  materials: { name: string; unit: string; claimed: number; accepted: number; day?: string }[];
  /** Punch items on this work order: their state, and the steps verified and the site day of each step. */
  /** comebacks: items that came back after this one; while one is open, this item's lump sum is held. */
  items: Record<string, { state: SnagState; verified: number[]; stepDays: Record<number, string>; comebacks?: { issueKey: string; done: boolean }[] }>;
  /** The work order's BOQ, for bills with a part column. */
  boq?: BoqProof;
  /** The customer's own rates on the work order. Labour and material lines price only at these; none is "no rate". */
  rates?: { labourRate?: number; materialRates?: MaterialRate[] };
  /** What other certified sheets of this work order already certified. */
  prior?: Prior;
};

export type ReconLine = RaLine & {
  kind: RaKind;
  /** What the proof shows for this line (labour: seen on site; material: claimed and recorded; item: 1 when closed). */
  proven: number;
  /** What SmartSnagFix recommends certifying (labour within the allowance or accepted; material accepted). */
  certifiable: number;
  /** quantity - certifiable */
  difference: number;
  /** Why the difference, with quantities: "2 not seen on site". */
  reasons: string[];
  unitRate: number;
  certifiableAmount: number;
  /** What the engineer certifies: the recommendation, or an override with a reason. */
  certified: number;
  certifiedAmount: number;
  holdAmount: number;
  override?: { quantity: number; reason: string; by?: string };
  /** BOQ and labour parts price at the customer's rates only: "no rate", and the line stays out of the totals. */
  noRate?: string;
  /** BOQ part: the measured areas this line certifies, so a later bill never counts them again. */
  counted?: { key: string; issueKey: string; qty: number }[];
  /** Labour and material: the site days the line drew from, in order, so a later bill never counts them again. */
  drawn?: { day: string; qty: number }[];
  /** Material: the proof's "name|unit" the line matched. */
  material?: string;
};


type Pool = { day: string; cert: number; over: number; notSeen: number; noMuster: number; prior: number; on: string };
type PoolKey = 'cert' | 'over' | 'notSeen' | 'noMuster' | 'prior';

/** Takes up to n from a pool field, returns what was taken. */
const take = (p: { [k in PoolKey]: number }, k: PoolKey, n: number) => {
  const t = Math.max(0, Math.min(p[k], n));
  p[k] = round2(p[k] - t);
  return t;
};

const addPrior = (m: Record<string, PriorQty>, k: string, qty: number, on: string) => {
  if (qty <= 0) return;
  const was = m[k];
  m[k] = { qty: round2((was?.qty ?? 0) + qty), on: !was ? on : was.on.split(', ').includes(on) ? was.on : `${was.on}, ${on}` };
};
const itemKey = (l: Pick<RaLine, 'issueKey' | 'seq'>) => (l.seq ? `${l.issueKey}#${l.seq}` : String(l.issueKey));
const matKey = (name: string, unit: string) => `${name.trim().toLowerCase()}|${normUnit(unit)}`;

/**
 * What these certified sheets already certified: each labour or material line's certified quantity placed on the days
 * it drew (in order; a line from before days were kept counts on its own date), and lump sums per punch item.
 */
export function priorFrom(sheets: CertSheet[]): Prior {
  const out: Prior = { labour: {}, materials: {}, items: {} };
  for (const s of sheets) {
    for (const l of s.lines) {
      if (!(l.certified > 0)) continue;
      const place = (into: Record<string, PriorQty>, key: (day: string) => string) => {
        let left = l.certified;
        for (const d of l.drawn ?? (l.day ? [{ day: l.day, qty: l.certified }] : [])) {
          const q = round2(Math.min(d.qty, left));
          if (q <= 0) break;
          addPrior(into, key(d.day), q, billLabel(s.billNo));
          left = round2(left - q);
        }
      };
      if (l.kind === 'labour') place(out.labour, (day) => day);
      else if (l.kind === 'material' && l.material) place(out.materials, (day) => `${l.material}|${day}`);
      else if (l.kind === 'item' && l.issueKey) addPrior(out.items, itemKey(l), l.certified, billLabel(s.billNo));
    }
  }
  return out;
}

/** "billed at $350 per person-day, your rate is $320" when the bill's rate is above the customer's. */
function rateReason(l: RaLine, rate: number, unit: string): string | undefined {
  const billed = l.rate ?? (l.quantity ? l.amount / l.quantity : 0);
  return billed > rate + 0.005 ? `billed at ${money(round2(billed))} per ${unit}, your rate is ${money(rate)}` : undefined;
}

/**
 * Each bill line against the proof. Lines share the proof in bill order, so nothing is certified twice on one bill,
 * and what other certified bills already certified (proof.prior) is held as "already certified on RA-1". Labour and
 * material are priced only at the customer's rates (proof.rates); the bill's own amount is shown for comparison.
 */
export function reconcile(lines: RaLine[], proof: Proof): ReconLine[] {
  const prior = proof.prior ?? NO_PRIOR;
  const rates = proof.rates ?? {};
  const pools: Pool[] = proof.days.map((d) => ({ day: d.day, cert: d.certified, over: d.overAllowance, notSeen: d.notSeen, noMuster: d.noMuster ? d.claimed : 0, prior: 0, on: '' }));
  // What earlier bills certified on a day comes out of that day's proof first (certified, then over, not seen, no muster).
  for (const [day, pq] of Object.entries(prior.labour)) {
    const same = pools.filter((p) => p.day === day);
    if (!same.length) continue;
    let left = pq.qty;
    for (const k of ['cert', 'over', 'notSeen', 'noMuster'] as const) for (const p of same) left = round2(left - take(p, k, left));
    Object.assign(same[0], { prior: pq.qty, on: pq.on });
  }
  const mats = proof.materials.map((m) => ({ ...m, key: matKey(m.name, m.unit), unit: normUnit(m.unit), cert: m.accepted, over: round2(m.claimed - m.accepted), notSeen: 0, noMuster: 0, prior: 0, on: '' }));
  for (const [k, pq] of Object.entries(prior.materials)) {
    const same = mats.filter((m) => `${m.key}|${m.day ?? ''}` === k);
    let left = pq.qty;
    for (const kk of ['cert', 'over'] as const) for (const m of same) left = round2(left - take(m, kk, left));
    if (same.length) Object.assign(same[0], { prior: pq.qty, on: pq.on });
  }
  const items = new Map(Object.entries(prior.items).map(([k, v]) => [k, { ...v }]));
  const boq = proof.boq ?? { items: [], done: {}, seen: {}, tolerance: 1, certifiedBefore: {} };
  const bp = boqPools(boq);
  return lines.map((l) => {
    if (l.part) {
      const r = boqLine(l, boq, bp);
      const certifiableAmount = round2(Math.min(l.amount, r.certifiable * r.unitRate));
      return { ...l, ...r, difference: round2(l.quantity - r.certifiable), certifiableAmount, certified: r.certifiable, certifiedAmount: certifiableAmount, holdAmount: round2(l.amount - certifiableAmount) };
    }
    const item = l.issueKey ? proof.items[l.issueKey] : undefined;
    const matched = mats.filter((m) => normUnit(l.unit) === m.unit && l.description.toLowerCase().includes(m.name.toLowerCase()));
    const mat = matched[0];
    let kind: RaKind;
    let proven = 0;
    let certifiable = 0;
    let unitRate = l.rate ?? (l.quantity ? round2(l.amount / l.quantity) : 0);
    let noRate: string | undefined;
    let rateWhy: string | undefined;
    const why: [string, number][] = [];
    const drawn: { day: string; qty: number }[] = [];
    const already = new Map<string, number>();
    // Draws up to `left` from the pools' field k, in order; what is drawn is on the line's days unless it was prior.
    let left = l.quantity;
    const draw = (from: (Pool | (typeof mats)[number])[], k: PoolKey) => {
      let got = 0;
      for (const p of from) {
        if (left <= 0) break;
        const t = take(p, k, left);
        if (t <= 0) continue;
        got = round2(got + t);
        left = round2(left - t);
        if (k === 'prior') already.set(p.on, round2((already.get(p.on) ?? 0) + t));
        else {
          const day = p.day ?? '';
          const d = drawn.find((x) => x.day === day);
          if (d) d.qty = round2(d.qty + t);
          else drawn.push({ day, qty: t });
        }
      }
      return got;
    };
    const alreadyWhy = (): [string, number][] => [...already].map(([on, n]) => [`already certified on ${on}`, n]);
    if (isLabourUnit(l.unit)) {
      kind = 'labour';
      const day = l.day ?? (item && l.seq ? item.stepDays[l.seq] : undefined);
      const from = day ? pools.filter((p) => p.day === day) : pools;
      certifiable = draw(from, 'cert');
      draw(from, 'prior');
      const over = draw(from, 'over');
      proven = round2(certifiable + over);
      const notSeen = draw(from, 'notSeen');
      why.push(...alreadyWhy(), ['not seen on site', notSeen], ['over allowance not accepted', over], ['no crew count that day', draw(from, 'noMuster')], ['no matching proof', left]);
      if (rates.labourRate === undefined) noRate = 'no rate';
      else {
        unitRate = rates.labourRate;
        rateWhy = rateReason(l, unitRate, 'person-day');
      }
    } else if (mat) {
      kind = 'material';
      // A dated line is checked against that day's accepted material, as a dated labour line is against that day's crew.
      const fromMats = l.day ? matched.filter((m) => m.day === l.day) : matched;
      certifiable = draw(fromMats, 'cert');
      draw(fromMats, 'prior');
      const over = draw(fromMats, 'over');
      proven = round2(certifiable + over);
      why.push(...alreadyWhy(), ['over allowance not accepted', over], ['no matching proof', left]);
      const rate = rates.materialRates?.find((r) => matKey(r.name, r.unit) === mat.key);
      if (!rate) noRate = 'no rate';
      else {
        unitRate = rate.rate;
        rateWhy = rateReason(l, unitRate, mat.unit);
      }
    } else if (item) {
      kind = 'item';
      const done = item.state === 'closed' || item.state === 'signed';
      const ok = l.seq ? item.verified.includes(l.seq) : done;
      // A first visit that came back is not paid while the comeback is open: the repair is not proven to have held.
      const open = (item.comebacks ?? []).filter((c) => !c.done).map((c) => c.issueKey);
      proven = ok && !open.length ? l.quantity : 0;
      // A lump sum is paid once: what an earlier bill (or an earlier line on this one) certified is not paid again.
      const k = itemKey(l);
      const was = items.get(k);
      const before = ok ? Math.min(proven, was?.qty ?? 0) : 0;
      certifiable = round2(proven - before);
      if (before > 0) why.push([`already certified on ${was!.on}`, before]);
      if (certifiable > 0) items.set(k, { qty: round2((was?.qty ?? 0) + certifiable), on: was?.on ? `${was.on}, line ${l.no}` : `line ${l.no}` });
      why.push(['step not verified', ok ? 0 : l.quantity], [`came back as ${open.join(', ')}, held until it is proven`, ok && open.length ? l.quantity : 0]);
    } else {
      kind = l.issueKey ? 'item' : 'other';
      why.push(['no matching proof', l.quantity]);
    }
    certifiable = round2(certifiable);
    const certifiableAmount = noRate ? 0 : round2(Math.min(l.amount, certifiable * unitRate));
    const reasons = why.filter(([, n]) => n > 0).map(([r, n]) => `${trimNum(n)} ${r}`);
    if (rateWhy && !noRate) reasons.push(rateWhy);
    return {
      ...l,
      kind,
      proven,
      certifiable,
      difference: round2(l.quantity - certifiable),
      reasons,
      unitRate: noRate ? 0 : unitRate,
      certifiableAmount,
      certified: certifiable,
      certifiedAmount: certifiableAmount,
      holdAmount: round2(l.amount - certifiableAmount),
      ...(noRate ? { noRate } : {}),
      ...(drawn.length ? { drawn } : {}),
      ...(kind === 'material' ? { material: mat!.key } : {}),
    };
  });
}

const trimNum = (n: number) => String(round2(n));

/** Overrides from the engineer: a quantity per line and a reason whenever it differs from the recommendation. */
export function applyOverrides(lines: ReconLine[], raw: unknown, by?: string): { ok: true; lines: ReconLine[] } | { ok: false; message: string } {
  const list = Array.isArray(raw) ? (raw as { no?: unknown; quantity?: unknown; reason?: unknown }[]) : [];
  const out = lines.map((l) => ({ ...l }));
  for (const o of list.slice(0, RA_MAX_LINES)) {
    const line = out.find((l) => l.no === Number(o?.no));
    if (!line) return { ok: false, message: `There is no line ${String(o?.no)} on this pay app.` };
    const q = typeof o.quantity === 'number' ? o.quantity : parseNumber(o.quantity);
    if (q === undefined || q < 0 || q > line.quantity) return { ok: false, message: `Line ${line.no}: certify from 0 up to the ${trimNum(line.quantity)} billed.` };
    const quantity = round2(q);
    if (quantity === line.certifiable) continue;
    const reason = String(o.reason ?? '').trim().slice(0, 300);
    if (reason.length < 3) return { ok: false, message: `Line ${line.no}: say why you certify ${trimNum(quantity)} when SmartSnagFix shows ${trimNum(line.certifiable)}.` };
    line.override = { quantity, reason, ...(by ? { by } : {}) };
    line.certified = quantity;
    line.certifiedAmount = round2(Math.min(line.amount, quantity * line.unitRate));
    line.holdAmount = round2(line.amount - line.certifiedAmount);
  }
  return { ok: true, lines: out };
}

// ---------- the certification sheet ----------
export type CertSheet = {
  woId: string;
  contractor: string;
  billNo: string;
  from?: string;
  to?: string;
  currency: string;
  /** Lines with a difference or an override first, then the rest, each group in bill order. */
  lines: ReconLine[];
  totals: { billed: number; certifiable: number; certified: number; hold: number };
  overrides: number;
  /** Lines with no customer rate, left out of the totals. */
  noRate?: number;
  /** Previous certified, this bill and to date, per BOQ item and in total, and the retention off this bill. */
  cumulative?: Cumulative;
};

export type CumulativeLine = {
  code: string;
  description: string;
  unit: string;
  contractQty: number;
  rate?: number;
  previousQty: number;
  thisQty: number;
  toDateQty: number;
  /** Contract quantity minus certified to date. */
  balanceQty: number;
  previousAmount: number;
  thisAmount: number;
  toDateAmount: number;
};
export type Cumulative = {
  /** The certified bills before this one, in order. */
  previousBills: string[];
  lines: CumulativeLine[];
  previousAmount: number;
  thisAmount: number;
  toDateAmount: number;
  /** The customer's retention on the work order (default 0), held from this bill's certified amount. */
  retentionPct: number;
  retention: number;
  net: number;
};

type BoqRef = { code: string; description: string; unit: string; contractQty: number; rate?: number };

/**
 * The running account: each bill carries what earlier certified bills paid (previous), what this one certifies, and
 * the sum (to date), per BOQ item and in total; the BOQ balance is the contract quantity minus certified to date.
 * Retention is the customer's percentage, held from this bill's certified amount. earlier: certified sheets before it.
 */
export function cumulative(sheet: CertSheet, earlier: CertSheet[], items: BoqRef[], retentionPct = 0): Cumulative {
  const sumBy = (ls: ReconLine[], code: string, f: (l: ReconLine) => number) => round2(ls.filter((l) => l.part === 'boq' && l.boqCode === code).reduce((n, l) => n + f(l), 0));
  const before = earlier.flatMap((s) => s.lines);
  const lines = items
    .filter((i) => [...before, ...sheet.lines].some((l) => l.part === 'boq' && l.boqCode === i.code))
    .map((i): CumulativeLine => {
      const previousQty = sumBy(before, i.code, (l) => l.certified);
      const thisQty = sumBy(sheet.lines, i.code, (l) => l.certified);
      const previousAmount = sumBy(before.filter((l) => !l.noRate), i.code, (l) => l.certifiedAmount);
      const thisAmount = sumBy(sheet.lines.filter((l) => !l.noRate), i.code, (l) => l.certifiedAmount);
      return { code: i.code, description: i.description, unit: i.unit, contractQty: i.contractQty, ...(i.rate !== undefined ? { rate: i.rate } : {}), previousQty, thisQty, toDateQty: round2(previousQty + thisQty), balanceQty: round2(i.contractQty - previousQty - thisQty), previousAmount, thisAmount, toDateAmount: round2(previousAmount + thisAmount) };
    });
  const previousAmount = round2(earlier.reduce((n, s) => n + s.totals.certified, 0));
  const thisAmount = sheet.totals.certified;
  const retention = round2((thisAmount * retentionPct) / 100);
  return { previousBills: earlier.map((s) => s.billNo), lines, previousAmount, thisAmount, toDateAmount: round2(previousAmount + thisAmount), retentionPct, retention, net: round2(thisAmount - retention) };
}

/** "Previous certified $0; This bill $420; To date $420", and the retainage when the customer set one. */
export function cumulativeLine(c: Cumulative, currency: string): string {
  const m = (n: number) => money(n, currency);
  const ret = c.retentionPct ? `; Retainage ${trimNum(c.retentionPct)}% ${m(c.retention)}; Net this pay app ${m(c.net)}` : '';
  return `Previous certified ${m(c.previousAmount)}; This pay app ${m(c.thisAmount)}; To date ${m(c.toDateAmount)}${ret}`;
}

/** Earlier bills that count as previous: certified, with a lower bill number. */
export const previousSheets = (bills: RaBill[], billNo: string): CertSheet[] =>
  bills.filter((b) => b.status === 'certified' && b.sheet && Number(b.billNo.slice(3)) < Number(billNo.slice(3))).sort((a, b) => Number(a.billNo.slice(3)) - Number(b.billNo.slice(3))).map((b) => b.sheet!);

export function buildSheet(meta: { woId: string; contractor: string; billNo: string; from?: string; to?: string; currency: string }, lines: ReconLine[]): CertSheet {
  // In the bill's own line order (1, 2, 3, 4), as the contractor numbered it: a costing engineer reads it side by side
  // with the paper bill. Held lines stand out by their reason chips, not by moving.
  const sorted = [...lines].sort((a, b) => a.no - b.no);
  const priced = lines.filter((l) => !l.noRate);
  const sum = (f: (l: ReconLine) => number) => round2(priced.reduce((n, l) => n + f(l), 0));
  const noRate = lines.length - priced.length;
  return {
    ...meta,
    lines: sorted,
    totals: { billed: sum((l) => l.amount), certifiable: sum((l) => l.certifiableAmount), certified: sum((l) => l.certifiedAmount), hold: sum((l) => l.holdAmount) },
    overrides: lines.filter((l) => l.override).length,
    ...(noRate ? { noRate } : {}),
  };
}

/**
 * "Billed $2,754; Certifiable $694; Pay app #1 withheld $2,060" (certified, once an override changed it). The
 * withheld total names its pay application, so it never reads as the step claims' withheld total on the same tab.
 */
export function sheetTotalsLine(s: CertSheet): string {
  const c = s.overrides ? `Certified ${money(s.totals.certified, s.currency)}` : `Ready to certify ${money(s.totals.certifiable, s.currency)}`;
  return `Billed ${money(s.totals.billed, s.currency)}; ${c}; ${withheldLabel(billLabel(s.billNo))} ${money(s.totals.hold, s.currency)}`;
}

/**
 * The label for a withheld total, with its scope: "Step claims withheld" (the bill check of step claims at the work
 * order's rates) or "Pay app #2 withheld" (one pay application's sheet). One work order never shows two bare "Withheld".
 */
export function withheldLabel(scope: string): string {
  return `${scope} held`;
}

export const SHEET_CSV_HEADER = ['Pay application', 'Work order', 'Contractor', 'Line', 'Description', 'Quantity', 'Unit', 'Rate', 'Amount', 'Punch item', 'Step', 'Date', 'Kind', 'Proven', 'Ready to certify', 'Difference', 'Reason', 'Certified', 'Certified amount', 'Held amount', 'Override reason', 'Currency', 'Part', 'SOV code', 'Rate note'];

/** US words for the internal kinds and parts in a CSV cell: "labour" is labor, "boq" is SOV. */
const kindWord = (k?: string) => (k === 'labour' ? 'labor' : k === 'boq' ? 'SOV' : k);

export function sheetCsv(s: CertSheet): string {
  const rows = [SHEET_CSV_HEADER, ...s.lines.map((l) => [
    billLabel(s.billNo), s.woId, s.contractor, l.no, l.description, l.quantity, l.unit, l.rate, l.amount, l.issueKey, l.seq, l.day, kindWord(l.kind),
    l.proven, l.certifiable, l.difference, l.reasons.join('; '), l.certified, l.certifiedAmount, l.holdAmount, l.override?.reason, s.currency,
    kindWord(l.part), l.boqCode, l.noRate,
  ])];
  // Retainage held from this pay app and what is left to pay, as two rows under the lines (the same columns).
  const c = s.cumulative;
  if (c?.retentionPct) {
    const row = (line: string, description: string, amount: number) => [billLabel(s.billNo), s.woId, s.contractor, line, description, '', '', '', '', '', '', '', '', '', '', '', '', '', amount, '', '', s.currency, '', '', ''];
    rows.push(row('Retainage', `Retainage ${trimNum(c.retentionPct)}% held from the certified amount`, c.retention), row('Net', 'Net this pay app after retainage', c.net));
  }
  return rows.map((r) => r.map(csvField).join(',')).join('\r\n') + '\r\n';
}

/** One line for Rovo: the totals and the biggest holds with their reasons. Read only. */
export function sheetSummary(s: CertSheet, status: string): string {
  const holds = s.lines.filter((l) => l.holdAmount > 0).slice(0, 5).map((l) => `line ${l.no} ${l.description}: hold ${money(l.holdAmount, s.currency)} (${l.reasons.join('; ') || 'override'})`);
  const ret = s.cumulative?.retentionPct ? ` Retainage ${trimNum(s.cumulative.retentionPct)}% ${money(s.cumulative.retention, s.currency)}, net ${money(s.cumulative.net, s.currency)}.` : '';
  return `${billLabel(s.billNo)} for ${s.contractor} ${s.woId} (${status}): ${sheetTotalsLine(s)}.${holds.length ? ` ${holds.join('. ')}.` : ' Nothing held.'}${ret}`;
}


/** "Pay app #1 certification, AquaSeal Contractors WO-113". Pages written before 14 Dec 2026 used " · " (pass it as `sep`). */
export const certPageTitle = (s: Pick<CertSheet, 'billNo' | 'contractor' | 'woId'>, sep = ', ') => `${billLabel(s.billNo)} certification${sep}${s.contractor} ${s.woId}`;

/**
 * The Confluence page (storage format) for a certified sheet. at: the site day (or time) it was certified. link: the
 * Bills lens on the tower in Jira. Two lozenges with the totals lead, then one Pay or Hold lozenge per line as a strip;
 * the line and SOV tables fold into expands (no table wider than 6 columns). Every amount is the sheet's own.
 */
export function certPage(s: CertSheet, by: string, at: string, note?: string, link?: string): string {
  const m = (n: number) => money(n, s.currency);
  const paid = s.overrides ? `Certified ${m(s.totals.certified)}` : `Ready to certify ${m(s.totals.certifiable)}`;
  const rows = s.lines
    .map((l) => `<tr><td>${l.no}</td><td>${esc(l.description)}</td><td>${esc(`${l.quantity} ${l.unit}, ${m(l.amount)}`)}</td><td>${l.holdAmount > 0 ? lozenge('Yellow', 'Hold') : lozenge('Green', 'Pay')}</td><td>${l.holdAmount > 0 ? esc(m(l.holdAmount)) : ''}</td><td>${esc([...l.reasons, ...(l.noRate ? [`${l.noRate}, not in the totals`] : []), ...(l.override ? [`override: ${l.override.reason}`] : [])].join('; '))}</td></tr>`)
    .join('');
  // The strip a reader takes in at a glance: a lozenge per line, green Pay, ochre Hold with what is held.
  const strip = s.lines.map((l) => (l.holdAmount > 0 ? lozenge('Yellow', `Line ${l.no} hold ${m(l.holdAmount)}`) : lozenge('Green', `Line ${l.no} pay`))).join(' ');
  return [
    `<p>${lozenge('Green', paid)} ${lozenge('Yellow', `Held ${m(s.totals.hold)}`)}</p>`,
    `<p>Billed ${esc(m(s.totals.billed))}. Work order ${esc(s.woId)}, ${esc(s.contractor)}.${s.from || s.to ? ` Pay app period ${esc(s.from ?? '')} to ${esc(s.to ?? '')}.` : ''} Certified by ${esc(by)} on ${esc(at.slice(0, 10))}.</p>`,
    link ? `<p><a href="${esc(link)}">See this pay app on the tower</a></p>` : '',
    note ? `<p><em>${esc(note)}</em></p>` : '',
    `<p>${strip}</p>`,
    expand('Every line, with why it is held', `<table><tbody><tr><th>Line</th><th>Description</th><th>Billed</th><th>Status</th><th>Held</th><th>Why</th></tr>${rows}</tbody></table>`),
    s.cumulative ? `<p>${esc(cumulativeLine(s.cumulative, s.currency))}</p>` : '',
    s.cumulative?.lines.length ? expand('SOV lines to date', `<table><tbody><tr><th>SOV line</th><th>Contract</th><th>Previous</th><th>This pay app</th><th>To date</th><th>Balance</th></tr>${s.cumulative.lines.map((c) => `<tr><td>${esc(`${c.code} ${c.description}`)}</td><td>${esc(`${c.contractQty} ${c.unit}`)}</td><td>${esc(c.previousQty)}</td><td>${esc(c.thisQty)}</td><td>${esc(c.toDateQty)}</td><td>${esc(c.balanceQty)}</td></tr>`).join('')}</tbody></table>`) : '',
    '<p>SmartSnagFix recommends from the daily crew count, the procedure allowances and the punch item states; the approver certified this sheet. Labor and material are priced at the rates on the work order; the contractor\'s billed amount is for comparison. What an earlier certified pay app already certified is held.</p>',
  ].join('');
}

/** One imported pay application. Certified: the sheet is frozen with who and when, and nothing on it changes again. */
export type RaBill = {
  /** `${woId}#${billNo}` */
  key: string;
  woId: string;
  /** "RA-1" */
  billNo: string;
  from?: string;
  to?: string;
  fileName?: string;
  currency: string;
  lines: RaLine[];
  importedBy: string;
  importedAt: string;
  status: 'imported' | 'certified';
  certifiedBy?: string;
  certifiedAt?: string;
  sheet?: CertSheet;
  pageUrl?: string;
  pageTitle?: string;
  /** Fictional sample data (the demo's RA-1). */
  sample?: boolean;
};
export const raKey = (woId: string, billNo: string) => `${woId}#${billNo}`;

/**
 * The bill number a file names, if it names one: "aquaseal-ra3.csv", "AquaSeal pay app 3 (fictional sample).csv" and
 * "payapp-03.csv" are RA-3. The import form offers it, and the server refuses a file imported under another number.
 */
export function billNoFromFileName(name: unknown): string | undefined {
  const m = /(?:^|[^a-z0-9])(?:ra|pay[-_\s]?app(?:lication)?)[-_\s#]*0*(\d{1,4})(?![0-9])/i.exec(String(name ?? ''));
  return m && Number(m[1]) >= 1 ? `RA-${Number(m[1])}` : undefined;
}

/**
 * "RA-1", "ra-01", "RA 1", "RA1", "Pay app #1", "pay application 1" and "#1" are all "RA-1" (the stored key);
 * undefined when it is not a bill number (1 up).
 */
export function canonBillNo(raw: unknown): string | undefined {
  const m = /^(?:RA|PAY[-\s]?APP(?:LICATION)?|PA)?[-\s#]*0*(\d{1,4})$/.exec(String(raw ?? '').trim().toUpperCase());
  return m && Number(m[1]) >= 1 ? `RA-${Number(m[1])}` : undefined;
}

/** How a bill number reads on screen and in pages: "RA-1" (the stored key) is "Pay app #1". Anything else as it is. */
export function billLabel(billNo: string): string {
  const m = /^RA-(\d{1,4})$/.exec(billNo);
  return m ? `Pay app #${Number(m[1])}` : billNo;
}
