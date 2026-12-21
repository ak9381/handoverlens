// Money on the tower: one pay application's sheet laid out by unit, every dollar under the reason it is proven or held.
// It only re-reads the sheet the bill rules produced (src/core/runningBill.ts): no amount is worked out here, a line's
// hold is split across that line's own reasons by their quantities, and the pieces always sum back to the sheet's
// totals. Pure, no Forge imports.
import type { BillRow } from './bill';
import { askState, type AskState } from './laborEvidence';
import type { LabourDay } from './muster';
import type { CertSheet, Proof, ReconLine } from './runningBill';

export const MONEY_REASONS = ['proven', 'not_seen', 'over_allowance', 'came_back', 'proof_missing', 'other'] as const;
export type MoneyReason = (typeof MONEY_REASONS)[number];

export type MoneyPiece = {
  lineNo: number;
  reason: MoneyReason;
  amount: number;
  unitId?: string;
  room?: string;
  issueKey?: string;
  /** The step the piece is about: the line's own step, or for a lump sum the first step not verified yet. */
  seq?: number;
  day?: string;
  /** The quantity behind the dollars, as the sheet's reason gives it (2 workers not seen, 1 over the allowance). */
  qty?: number;
  /** Workers not seen: where the contractor's crew evidence stands (waiting means QA has it to review). */
  evidence?: AskState;
  /** Came back: the open comeback item that holds this one. */
  opens?: string;
  /** Steps verified on the item so far (proof missing on a lump sum). */
  stepsDone?: number;
  /** The photo that shows it: the step's own, or the day's headcount photo. None: the proof is what is missing. */
  photoKey?: string;
  photoHint?: string;
  /** Proof missing: the site day the contractor was last asked for the step photo (src/service/billing.ts askForProof). */
  askedOn?: string;
  /** Who asked (a name), the day the photo is due (PROOF_ASK working days after the ask), and whether that day passed. */
  askedBy?: string;
  askDue?: string;
  askLate?: boolean;
};
export type MoneyUnit = { unitId?: string; proven: number; held: number; pieces: MoneyPiece[] };
/** evidenceWaiting: the part of not_seen whose crew evidence waits on QA's review (still held; a share of it, never added to it). */
export type MoneyMap = { billed: number; certified: number; hold: number; byReason: Record<MoneyReason, number>; evidenceWaiting: number; units: MoneyUnit[] };

export type MoneyContext = {
  /** Labor by day (headcount photo, crew evidence). */
  days: LabourDay[];
  /** Step claims (unit, room and photo of a step). */
  rows: BillRow[];
  items: Proof['items'];
  /** The unit and room of a punch item with no step claim. */
  where?: Record<string, { unitId: string; room?: string }>;
};

const round2 = (n: number) => Number(n.toFixed(2));

/** The sheet's own reason sentence ("2 not seen on site") as a reason code and the quantity it leads with. */
export function reasonOf(text: string): { reason: MoneyReason; qty: number; opens?: string } {
  const qty = Number(/^\s*(\d+(?:\.\d+)?)/.exec(text)?.[1] ?? 0);
  const back = /came back as ([A-Z][A-Z0-9]*-\d+)/.exec(text);
  if (back) return { reason: 'came_back', qty, opens: back[1] };
  if (/not seen on site/.test(text)) return { reason: 'not_seen', qty };
  if (/over allowance|over contract quantity|more than .* needs/.test(text)) return { reason: 'over_allowance', qty };
  if (/not verified|no matching proof|no (headcount|crew count)|not inspected/.test(text)) return { reason: 'proof_missing', qty };
  return { reason: 'other', qty };
}

/** One line's hold across its reasons, by quantity; the last piece takes the cents so the parts sum to the hold. */
function split(l: ReconLine): { reason: MoneyReason; amount: number; qty?: number; opens?: string }[] {
  const hold = l.holdAmount;
  if (!(hold > 0)) return [];
  const parts = l.reasons.map(reasonOf).filter((r) => r.qty > 0);
  const total = parts.reduce((n, p) => n + p.qty, 0);
  if (!total) return [{ reason: 'other', amount: hold }];
  let left = hold;
  return parts.map((p, i) => {
    const amount = i === parts.length - 1 ? round2(left) : round2((hold * p.qty) / total);
    left = round2(left - amount);
    return { reason: p.reason, amount, qty: p.qty, ...(p.opens ? { opens: p.opens } : {}) };
  }).filter((p) => p.amount > 0);
}

/** The sheet by unit. Lines with no rate are in no total on the sheet and in none here. */
export function moneyMap(sheet: CertSheet, ctx: MoneyContext): MoneyMap {
  const byReason = Object.fromEntries(MONEY_REASONS.map((r) => [r, 0])) as Record<MoneyReason, number>;
  const units = new Map<string, MoneyUnit>();
  let evidenceWaiting = 0;
  for (const l of sheet.lines) {
    if (l.noRate) continue;
    const item = l.issueKey ? ctx.items[l.issueKey] : undefined;
    const dayKey = l.day ?? (item && l.seq ? item.stepDays[l.seq] : undefined) ?? l.drawn?.[0]?.day;
    const day = dayKey ? ctx.days.find((d) => d.day === dayKey) : undefined;
    const issueKey = l.issueKey ?? l.counted?.[0]?.issueKey ?? day?.steps[0]?.issueKey;
    const row = ctx.rows.find((r) => r.issueKey === issueKey && (l.seq === undefined || r.seq === l.seq));
    const where = row ?? (issueKey ? ctx.where?.[issueKey] : undefined);
    const nextStep = item && !l.seq ? Array.from({ length: item.verified.length + 1 }, (_, i) => i + 1).find((n) => !item.verified.includes(n)) : undefined;
    const base = { lineNo: l.no, ...(where?.unitId ? { unitId: where.unitId } : {}), ...(where?.room ? { room: where.room } : {}), ...(issueKey ? { issueKey } : {}), ...(l.seq ? { seq: l.seq } : {}), ...(dayKey ? { day: dayKey } : {}) };
    const stepPhoto = row?.photoKey && l.seq ? { photoKey: row.photoKey, photoHint: row.stepName ?? `Step ${row.seq}` } : {};
    const pieces: MoneyPiece[] = [];
    if (l.certifiedAmount > 0) pieces.push({ ...base, reason: 'proven', amount: l.certifiedAmount, ...stepPhoto });
    for (const p of split(l)) {
      const labor = p.reason === 'not_seen';
      pieces.push({
        ...base,
        reason: p.reason,
        amount: p.amount,
        ...(p.qty ? { qty: p.qty } : {}),
        ...(p.opens ? { opens: p.opens } : {}),
        ...(labor ? { evidence: askState(day?.evidence).state } : {}),
        ...(p.reason === 'proof_missing' && nextStep ? { seq: nextStep, stepsDone: item!.verified.length } : {}),
        ...(labor && day?.musterPhoto ? { photoKey: day.musterPhoto, photoHint: 'Daily crew count' } : p.reason === 'over_allowance' ? stepPhoto : {}),
      });
    }
    const u = units.get(base.unitId ?? '') ?? { ...(base.unitId ? { unitId: base.unitId } : {}), proven: 0, held: 0, pieces: [] };
    for (const p of pieces) {
      byReason[p.reason] = round2(byReason[p.reason] + p.amount);
      if (p.evidence === 'waiting') evidenceWaiting = round2(evidenceWaiting + p.amount);
      if (p.reason === 'proven') u.proven = round2(u.proven + p.amount);
      else u.held = round2(u.held + p.amount);
      u.pieces.push(p);
    }
    if (pieces.length) units.set(base.unitId ?? '', u);
  }
  // Most held first; money tied to no unit last.
  const list = [...units.values()].sort((a, b) => Number(!a.unitId) - Number(!b.unitId) || b.held - a.held || (a.unitId ?? '').localeCompare(b.unitId ?? ''));
  return { billed: sheet.totals.billed, certified: sheet.totals.certified, hold: sheet.totals.hold, byReason, evidenceWaiting, units: list };
}
