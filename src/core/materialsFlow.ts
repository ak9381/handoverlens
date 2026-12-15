// Materials after the request: approval against the company's limits, the issue slip and the crew's receipt, returns,
// and the reconciliation at sign-off that turns an unexplained excess into a recovery line for the costing engineer.
// Issued is what the store handed over; used is what the crew recorded on each step with a photo. An excess is
// material that was issued, is not covered by the procedure's allowance plus the policy's wastage, and never came back.
// A person decides every line. Pure, no Forge imports.
import type { MaterialItem, MaterialLine, MaterialsRequest } from './materials';
import { qtyWords } from './materials';
import { policyCite, recoveryOf, wastageOf } from './policyRows';
import type { ApprovalNeed, MaterialsPolicy, PinnedPolicy, RecoverFrom } from './materialsPolicy';
import { personOf } from './sod';

/** The fixed reasons for an extra request or a recovery decision. The scorecard counts these, so the list stays short. */
export const REASON_CODES = [
  { code: 'damage_by_trade', label: 'Damage by trade' },
  { code: 'waste_over_allowance', label: 'Waste over allowance' },
  { code: 'lost_or_stolen', label: 'Lost or stolen' },
  { code: 'rework_after_failed_check', label: 'Rework after failed check' },
  { code: 'design_change', label: 'Design change (builder pays)' },
] as const;
export type ReasonCode = (typeof REASON_CODES)[number]['code'];
export const reasonCode = (raw: unknown): ReasonCode | undefined => REASON_CODES.find((r) => r.code === raw)?.code;
export const reasonLabel = (code: ReasonCode): string => REASON_CODES.find((r) => r.code === code)!.label;

const round2 = (n: number) => Number(n.toFixed(2));
export const matKey = (m: { name: string; unit: string }) => `${m.name.trim().toLowerCase()}|${m.unit.trim().toLowerCase()}`;

// ---------- approval ----------
export type Signoff = { by: string; at: string };
/** One approval in progress. need is pinned when the first person decides, so a later policy edit cannot move it. */
export type Approval = { need: ApprovalNeed; amount?: number; noRate?: string[]; cite?: string; first?: Signoff; second?: Signoff; sentBack?: Signoff & { reason: string } };
export type ApprovalStatus = 'waiting' | 'waiting_second' | 'approved' | 'sent_back';

export function approvalStatus(a: Approval | undefined): ApprovalStatus {
  if (!a) return 'waiting';
  if (a.sentBack) return 'sent_back';
  if (!a.first) return 'waiting';
  return a.need.second && !a.second ? 'waiting_second' : 'approved';
}

/** Which signature a person with this role would give next, or why they cannot. The role comes from the caller's context. */
export function approvalStep(need: ApprovalNeed, a: Approval | undefined, role: string): { step: 'first' | 'second' } | { refuse: string } {
  const status = approvalStatus(a);
  if (status === 'approved') return { refuse: 'This is already approved.' };
  if (status === 'sent_back') return { refuse: 'This was sent back. It has to be sent again first.' };
  if (status === 'waiting') return role === need.role ? { step: 'first' } : { refuse: `${cap(need.title)} approves this (role: ${need.role}). ${need.why}` };
  return role === need.second!.role ? { step: 'second' } : { refuse: `${cap(need.second!.title)} gives the second approval (role: ${need.second!.role}). ${need.why}` };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * No self-approval: 'actor' when one of the others is this same actor, 'person' when it is the same person in another
 * demo role (one person plays every role in demo mode, so people are compared the way proof.ts does it).
 */
export function dutyConflict(actor: string, others: (string | undefined)[]): 'none' | 'actor' | 'person' {
  const set = others.filter((o): o is string => !!o);
  if (set.includes(actor)) return 'actor';
  return set.some((o) => personOf(o) === personOf(actor)) ? 'person' : 'none';
}

/** Quantity times the company's own rate, added up over the lines that have one. noRate names the lines that do not. */
export function priceItems(items: MaterialItem[], rate: (name: string, unit: string) => number | undefined): { amount?: number; noRate: string[] } {
  let amount = 0;
  let priced = 0;
  const noRate: string[] = [];
  for (const i of items) {
    const r = rate(i.name, i.unit);
    if (r === undefined) noRate.push(`${i.name} (${i.unit})`);
    else {
      amount += i.qty * r;
      priced++;
    }
  }
  return { ...(priced ? { amount: round2(amount) } : {}), noRate };
}

// ---------- extra requests, issue slips, returns ----------
/** A second request on the same punch item (an extra PO). It always carries one of the fixed reasons. */
export type ExtraRequest = { id: string; issueKey: string; via: 'jsm' | 'jira'; items: MaterialItem[]; reason: ReasonCode; note?: string; at: string; by: string; approval?: Approval };
/** The store handed this over; confirmed is the crew saying they received it. Two people. */
export type IssueSlip = { id: string; name: string; unit: string; qty: number; toCompany: string; at: string; by: string; confirmed?: Signoff };
export type ReturnSlip = { id: string; name: string; unit: string; qty: number; at: string; by: string };

const sumOf = (rows: { name: string; unit: string; qty: number }[] | undefined, m: { name: string; unit: string }) =>
  round2((rows ?? []).filter((r) => matKey(r) === matKey(m)).reduce((n, r) => n + r.qty, 0));

/** What has been approved for one material: the request once approved, plus every approved extra. */
export function approvedQty(req: MaterialsRequest | undefined, m: { name: string; unit: string }): number {
  if (!req) return 0;
  const sets = [req, ...(req.extras ?? [])].filter((r) => approvalStatus(r.approval) === 'approved').flatMap((r) => r.items);
  return sumOf(sets, m);
}
export const issuedQty = (req: MaterialsRequest | undefined, m: { name: string; unit: string }) => sumOf(req?.slips, m);
export const returnedQty = (req: MaterialsRequest | undefined, m: { name: string; unit: string }) => sumOf(req?.returns, m);

const qtyOf = (raw: unknown): number => (typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : Number.NaN);

/**
 * An extra request: one or more of the repair's own materials, each above 0 and at most the procedure's allowance
 * again (a redo needs at most what the first pass did). Quantities still come from the procedure.
 */
export function checkExtraItems(lines: MaterialLine[], raw: unknown): { ok: true; items: MaterialItem[] } | { ok: false; message: string } {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > lines.length) return { ok: false, message: 'List the extra materials, one entry per material on this repair.' };
  const items: MaterialItem[] = [];
  for (const it of raw as ({ name?: unknown; unit?: unknown; qty?: unknown } | null)[]) {
    const m = { name: String(it?.name ?? '').slice(0, 80), unit: String(it?.unit ?? '').slice(0, 20) };
    const line = lines.find((l) => matKey(l) === matKey(m));
    if (!line) return { ok: false, message: `${m.name.trim() || 'That material'} is not on this repair's materials. Only the procedure's materials can be requested.` };
    if (items.some((i) => matKey(i) === matKey(line))) return { ok: false, message: `${line.name} is listed twice.` };
    const qty = qtyOf(it?.qty);
    if (!Number.isFinite(qty) || qty <= 0) return { ok: false, message: `Enter the extra ${line.name} quantity in ${line.unit}, above 0.` };
    if (qty > line.max) return { ok: false, message: `${line.name}: an extra request is at most ${qtyWords(line.max, line.unit)}, the procedure's allowance again.` };
    items.push({ name: line.name, unit: line.unit, qty: round2(qty) });
  }
  return { ok: true, items };
}

/** The store can issue what is approved and not yet issued, never more. */
export function checkIssue(req: MaterialsRequest | undefined, raw: { name?: unknown; unit?: unknown; qty?: unknown } | undefined): { ok: true; item: MaterialItem } | { ok: false; message: string } {
  const m = { name: String(raw?.name ?? '').slice(0, 80), unit: String(raw?.unit ?? '').slice(0, 20) };
  const known = [req, ...(req?.extras ?? [])].flatMap((r) => r?.items ?? []).find((i) => matKey(i) === matKey(m));
  if (!req || !known) return { ok: false, message: `${m.name.trim() || 'That material'} is not on this punch item's materials request.` };
  const approved = approvedQty(req, known);
  if (!(approved > 0)) return { ok: false, message: `The ${known.name} request is not approved yet, so nothing can be issued.` };
  const qty = qtyOf(raw?.qty);
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, message: `Enter the ${known.name} quantity issued in ${known.unit}, above 0.` };
  const left = round2(approved - issuedQty(req, known));
  if (qty > left) return { ok: false, message: `${known.name}: ${qtyWords(approved, known.unit)} approved and ${qtyWords(round2(approved - left), known.unit)} already issued, so at most ${qtyWords(left, known.unit)} can be issued. More needs an extra request.` };
  return { ok: true, item: { name: known.name, unit: known.unit, qty: round2(qty) } };
}

/** A return is at most what was issued and has not come back. */
export function checkReturn(req: MaterialsRequest | undefined, raw: { name?: unknown; unit?: unknown; qty?: unknown } | undefined): { ok: true; item: MaterialItem } | { ok: false; message: string } {
  const m = { name: String(raw?.name ?? '').slice(0, 80), unit: String(raw?.unit ?? '').slice(0, 20) };
  const slip = req?.slips?.find((s) => matKey(s) === matKey(m));
  if (!req || !slip) return { ok: false, message: `No ${m.name.trim() || 'material'} was issued on this punch item, so there is nothing to return.` };
  const qty = qtyOf(raw?.qty);
  if (!Number.isFinite(qty) || qty <= 0) return { ok: false, message: `Enter the ${slip.name} quantity returned in ${slip.unit}, above 0.` };
  const out = round2(issuedQty(req, slip) - returnedQty(req, slip));
  if (qty > out) return { ok: false, message: `${slip.name}: only ${qtyWords(out, slip.unit)} is still out, so no more than that can come back.` };
  return { ok: true, item: { name: slip.name, unit: slip.unit, qty: round2(qty) } };
}

// ---------- reconciliation ----------
/** A person's decision on one excess: recover it from the contractor, or accept it. Both carry a fixed reason. */
export type RecoveryDecision = { action: 'recover' | 'accept'; reason: ReasonCode; note?: string; need: ApprovalNeed; first: Signoff; second?: Signoff };

export type ReconLine = {
  name: string;
  unit: string;
  /** The procedure's allowance, and the policy's wastage on top of it. */
  allowance: number;
  wastagePct: number;
  allowed: number;
  issued: number;
  /** Issued, and the crew has not confirmed receiving it. Nothing is recovered on an unconfirmed slip. */
  unconfirmed: number;
  returned: number;
  netIssued: number;
  /** What the crew recorded on the steps. */
  used: number;
  /** max(0, issued - returned - allowance x (1 + wastage)) */
  excess: number;
  /** The policy's short-use flag: far less went out than the procedure expects, so the work may be thin. */
  shortUse?: boolean;
  /** The company's own rate. Absent: "no rate", and the line carries no amount. */
  rate?: number;
  multiplier: number;
  /** excess x rate x multiplier */
  amount?: number;
  recoverFrom: RecoverFrom;
  noticeDays: number;
  /** "Materials policy v3, Membrane", or absent when the material is not on an approved policy. */
  policyCite?: string;
  /** "MS-WP-03, step 6" */
  procedureCite: string;
  decision?: RecoveryDecision;
};
export type Recon = { at: string; lines: ReconLine[] };

/** The one formula: what went out and did not come back, beyond the allowance with its wastage. */
export function excessOf(p: { issued: number; returned: number; allowance: number; wastagePct: number }): number {
  return Math.max(0, round2(p.issued - p.returned - p.allowance * (1 + p.wastagePct / 100)));
}

/**
 * One line per material that was issued on the punch item. rate: the company's own rate for a material and unit
 * (policy, else work order), undefined when there is none. Decisions already taken are kept.
 */
export function reconcile(p: {
  lines: MaterialLine[];
  request: MaterialsRequest | undefined;
  used: Map<string, number>;
  policy?: MaterialsPolicy;
  pinned?: Pick<PinnedPolicy, 'version'>;
  rate: (name: string, unit: string) => number | undefined;
}): ReconLine[] {
  const out: ReconLine[] = [];
  for (const l of p.lines) {
    const issued = issuedQty(p.request, l);
    if (!(issued > 0)) continue;
    const returned = returnedQty(p.request, l);
    const w = wastageOf(p.policy, l.name);
    const rec = recoveryOf(p.policy, l.name);
    const excess = excessOf({ issued, returned, allowance: l.max, wastagePct: w.pct });
    const netIssued = round2(issued - returned);
    const rate = p.rate(l.name, l.unit);
    const before = p.request?.recon?.lines.find((x) => matKey(x) === matKey(l));
    out.push({
      name: l.name,
      unit: l.unit,
      allowance: l.max,
      wastagePct: w.pct,
      allowed: round2(l.max * (1 + w.pct / 100)),
      issued,
      unconfirmed: round2((p.request?.slips ?? []).filter((s) => matKey(s) === matKey(l) && !s.confirmed).reduce((n, s) => n + s.qty, 0)),
      returned,
      netIssued,
      used: round2(p.used.get(matKey(l)) ?? 0),
      excess,
      ...(w.shortUsePct !== undefined && netIssued < l.max * (1 - w.shortUsePct / 100) ? { shortUse: true } : {}),
      ...(rate !== undefined ? { rate } : {}),
      multiplier: rec.multiplier,
      ...(rate !== undefined && excess > 0 ? { amount: round2(excess * rate * rec.multiplier) } : {}),
      recoverFrom: rec.recoverFrom,
      noticeDays: rec.noticeDays,
      ...(p.pinned && (w.onPolicy || rec.onPolicy) ? { policyCite: policyCite(p.pinned, l.name) } : {}),
      procedureCite: `${l.procedureId}, step${l.steps.length > 1 ? 's' : ''} ${l.steps.join(', ')}`,
      ...(before?.decision && before.excess === excess ? { decision: before.decision } : {}),
    });
  }
  return out;
}

export type RecoveryStatus = 'none' | 'open' | 'waiting_second' | 'recover' | 'accepted';
export function recoveryStatus(l: ReconLine): RecoveryStatus {
  if (!(l.excess > 0)) return 'none';
  const d = l.decision;
  if (!d) return 'open';
  if (d.need.second && !d.second) return 'waiting_second';
  return d.action === 'recover' ? 'recover' : 'accepted';
}

/**
 * "Membrane: issued 3 gal, allowed 1.65 (1.5 + 10% wastage), used 1.2, none returned: 1.35 gal over the allowance.
 * Recover 1.35 gal at your rate, or accept with a reason." The recovery is what was kept beyond the allowance (issued,
 * less returned, less allowed), so it is labelled that way: "not returned" would be issued less used less returned.
 */
export function reconWords(l: ReconLine): string {
  // The procedure step says 1.5; the policy's wastage makes it 1.65. Say both, so the two numbers never look like a clash.
  const allowed = l.wastagePct > 0 ? `${l.allowed} (${l.allowance} + ${l.wastagePct}% wastage)` : `${l.allowed}`;
  const head = `${l.name}: issued ${qtyWords(l.issued, l.unit)}, allowed ${allowed}, used ${l.used}${l.returned ? `, returned ${l.returned}` : ', none returned'}`;
  if (!(l.excess > 0)) return `${head}. Nothing to recover.`;
  const status = recoveryStatus(l);
  const tail =
    status === 'recover' ? `Recover ${qtyWords(l.excess, l.unit)} (${reasonLabel(l.decision!.reason).toLowerCase()}).`
    : status === 'accepted' ? `Accepted (${reasonLabel(l.decision!.reason).toLowerCase()}).`
    : status === 'waiting_second' ? `${l.decision!.action === 'recover' ? 'Recover' : 'Accept'} chosen, waiting for the second approver.`
    : `Recover ${qtyWords(l.excess, l.unit)} at ${l.rate === undefined ? 'no rate' : 'your rate'}, or accept with a reason.`;
  return `${head}: ${qtyWords(l.excess, l.unit)} over the allowance. ${tail}`;
}

/** A recovery line as the bill check carries it: one per material with an excess, on a punch item that was signed off. */
export type RecoveryLine = Omit<ReconLine, 'decision'> & {
  issueKey: string;
  unitId: string;
  room: string;
  /** The site day of the reconciliation. */
  day: string;
  status: Exclude<RecoveryStatus, 'none'>;
  reason?: ReasonCode;
  reasonLabel?: string;
  note?: string;
  /** Role of the person who decided (never a name). */
  decidedBy?: string;
  words: string;
};

export function recoveryLines(snag: { issueKey: string; unitId: string; room: string; materialsRequest?: MaterialsRequest }, reviewer: (actor: string) => string, dayOf: (iso: string) => string): RecoveryLine[] {
  const recon = snag.materialsRequest?.recon;
  if (!recon) return [];
  return recon.lines.filter((l) => l.excess > 0).map((l) => {
    const { decision: d, ...line } = l;
    return {
      ...line,
      issueKey: snag.issueKey,
      unitId: snag.unitId,
      room: snag.room,
      day: dayOf(recon.at),
      status: recoveryStatus(l) as RecoveryLine['status'],
      ...(d ? { reason: d.reason, reasonLabel: reasonLabel(d.reason), ...(d.note ? { note: d.note } : {}), decidedBy: reviewer(d.first.by) } : {}),
      words: reconWords(l),
    };
  });
}

/** The bill check's recovery block for one work order. toRecover adds only decided lines that have a rate. */
export type RecoveryTotals = { lines: RecoveryLine[]; open: number; toRecover: number; noRate: number };
export function recoveryTotals(lines: RecoveryLine[]): RecoveryTotals {
  const decided = lines.filter((l) => l.status === 'recover');
  return {
    lines,
    open: lines.filter((l) => l.status === 'open' || l.status === 'waiting_second').length,
    toRecover: round2(decided.reduce((n, l) => n + (l.amount ?? 0), 0)),
    noRate: decided.filter((l) => l.amount === undefined).length,
  };
}
