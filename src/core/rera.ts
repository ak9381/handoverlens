// Due dates and cover windows from the active rules pack (src/core/rules.ts). Default: Texas.
// India's RERA s.14(3): defects reported within five years of possession are fixed within 30 days.
// Used for due dates, overdue counts and the plain-language owner view. Information, not legal advice.
import type { SnagState } from './types';
import { DONE_STATES } from './state';
import { BEFORE_HANDOVER_DAYS, SERVICE_TARGET_DAYS, RULES, rulesFor, type RulesPack } from './rules';

/** India (RERA) values, kept as named constants because tests assert them: 30 days, five years (never six). */
export const FIX_DAYS = RULES['IN-RERA'].dueDays;
export const LIABILITY_YEARS = RULES['IN-RERA'].coverYears;
const DAY = 86_400_000;

export function addDays(iso: string, days: number): string {
  return new Date(new Date(iso).getTime() + days * DAY).toISOString();
}

export function liabilityEnds(possessionIso: string, pack: RulesPack = RULES['IN-RERA']): string {
  const d = new Date(possessionIso);
  d.setUTCFullYear(d.getUTCFullYear() + pack.coverYears);
  return d.toISOString();
}

export type Due = {
  dueAt: string;
  /** true when the defect was reported after handover and inside the cover window */
  covered: boolean;
  overdue: boolean;
  daysLeft: number; // negative when overdue
  done: boolean;
  /** warranty: an owner's claim after handover (the rules' claim clocks). before_handover: due by the handover date. */
  stage: 'before_handover' | 'warranty';
  /** The next deadline still ahead (formal claims), e.g. "Inspect the claimed defect" on 12 Jan, with its source. */
  next?: { label: string; at: string; source: string };
  /** handover: due by handover. service: the builder's own target for a claim. statute: the state's clock from formal notice. */
  basis: 'handover' | 'service' | 'statute';
};

/** Stage: as set on the item, else a report on or after the handover date is a warranty claim. */
export function stageOf(snag: { raisedAt: string; stage?: Due['stage']; source?: string }, handoverIso?: string): Due['stage'] {
  if (snag.stage) return snag.stage;
  if (snag.source === 'tenant') return 'warranty';
  return handoverIso && new Date(snag.raisedAt).getTime() >= new Date(handoverIso).getTime() ? 'warranty' : 'before_handover';
}

export function dueFor(
  snag: { raisedAt: string; state: SnagState; signedAt?: string; stage?: Due['stage']; source?: string; noticeAt?: string; urgent?: boolean; acceptedAt?: string; offerAt?: string },
  nowIso: string,
  possessionIso?: string,
  pack: RulesPack = RULES['IN-RERA'],
  serviceTargetDays: number = SERVICE_TARGET_DAYS,
): Due {
  const stage = stageOf(snag, possessionIso);
  const raised = new Date(snag.raisedAt).getTime();
  // An owner's report is not a statutory notice: the state's clocks start only from the formal notice date.
  const basis: Due['basis'] = stage === 'before_handover' ? 'handover' : snag.noticeAt ? 'statute' : 'service';
  const repairClock = basis === 'statute' && snag.acceptedAt ? pack.clocks.find((k) => k.afterAcceptance) : undefined;
  const dueAt = repairClock
    ? addDays(snag.acceptedAt!, repairClock.days)
    : snag.urgent && !snag.noticeAt
    ? addDays(snag.raisedAt, 1)
    : basis === 'statute'
      ? addDays(snag.noticeAt!, pack.dueDays)
      : basis === 'service'
        ? addDays(snag.raisedAt, serviceTargetDays)
        : possessionIso && new Date(possessionIso).getTime() > raised
          ? new Date(possessionIso).toISOString()
          : addDays(snag.raisedAt, BEFORE_HANDOVER_DAYS);
  const done = DONE_STATES.includes(snag.state);
  const covered = !!possessionIso && raised >= new Date(possessionIso).getTime() && raised <= new Date(liabilityEnds(possessionIso, pack)).getTime();
  const end = done && snag.signedAt ? new Date(snag.signedAt).getTime() : new Date(nowIso).getTime();
  const daysLeft = Math.floor((new Date(dueAt).getTime() - end) / DAY);
  let next: Due['next'];
  const offerClock = basis === 'statute' && snag.offerAt && !snag.acceptedAt ? pack.clocks.find((k) => k.afterOffer) : undefined;
  if (repairClock && !done) next = { label: repairClock.label, at: dueAt, source: repairClock.source };
  else if (offerClock && !done) next = { label: offerClock.label, at: addDays(snag.offerAt!, offerClock.days), source: offerClock.source };
  else if (basis === 'statute' && snag.offerAt && !done) next = undefined;
  else if (basis === 'statute' && !done) {
    const c = pack.clocks.filter((k) => typeof k.atDay === 'number').map((k) => ({ label: k.label, at: addDays(snag.noticeAt!, k.atDay!), source: k.source })).find((k) => new Date(k.at).getTime() >= new Date(nowIso).getTime());
    if (c) next = c;
  }
  return { dueAt, covered, overdue: !done && daysLeft < 0, daysLeft, done, stage, basis, ...(next ? { next } : {}) };
}

/** How a due date is worded: "Due by handover", "Service target", or the state's label ("Repair offer due"). */
export function dueWords(d: Pick<Due, 'basis'>, pack: Pick<RulesPack, 'dueLabel'>): string {
  return d.basis === 'statute' ? pack.dueLabel : d.basis === 'service' ? 'Service target' : 'Due by handover';
}

export const fmtDate = (iso?: string, pack: Pick<RulesPack, 'locale' | 'timeZone'> = rulesFor()) =>
  iso ? new Date(iso).toLocaleDateString(pack.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: pack.timeZone }) : '';

/** Tenant-facing status words. No internal states, names or notes. */
export type TenantStatus = { label: string; tone: 'open' | 'fixing' | 'verified' | 'neutral'; detail: string };

export function tenantStatus(input: { state: SnagState; triage?: string; stepsDone: number; stepsTotal: number; due: Due; signedAt?: string; triageNote?: string }, pack: RulesPack = RULES['IN-RERA']): TenantStatus {
  const { state, triage, stepsDone, stepsTotal, due } = input;
  const f = (iso?: string) => fmtDate(iso, pack);
  // Owners get plain words, never a statute's name for the deadline.
  const label = due.basis === 'handover' ? 'Due by' : 'We aim to fix it by';
  const dueWords_ = due.overdue ? `Overdue: ${label.toLowerCase()} ${f(due.dueAt)}. The builder has been flagged.` : `${label} ${f(due.dueAt)}.`;
  if (triage === 'pending') return { label: 'Reported', tone: 'open', detail: `The site team will inspect it. ${dueWords_}` };
  if (triage === 'rejected') return { label: 'Not a defect', tone: 'neutral', detail: input.triageNote ? `The site team checked it: ${input.triageNote}` : 'The site team checked it and found no defect.' };
  if (state === 'no_defect') return { label: 'Not a defect', tone: 'neutral', detail: 'The site team checked it and found no defect.' };
  if (state === 'signed' || state === 'closed') return { label: 'Proven', tone: 'verified', detail: `Repaired, and signed off by an independent checker${input.signedAt ? ` on ${f(input.signedAt)}` : ''}.` };
  if (state === 'chain_complete') return { label: 'Ready to sign', tone: 'fixing', detail: `The repair is done and waiting for an independent checker to sign it off. ${dueWords_}` };
  if (state === 'in_progress') return { label: 'Being fixed', tone: 'fixing', detail: `${stepsDone} of ${stepsTotal} repair steps done. ${dueWords_}` };
  if (state === 'plan_approved') return { label: 'Being fixed', tone: 'fixing', detail: `The repair plan is approved. ${dueWords_}` };
  return { label: 'Open', tone: 'open', detail: `The site team is finding the cause and planning the repair. ${dueWords_}` };
}

/** Audit actions turned into plain words for the tenant. Anything not listed is not shown. */
export function tenantHistoryWords(action: string, detail: Record<string, unknown> | undefined, stepName?: string): string | null {
  switch (action) {
    case 'raised':
      return detail?.source === 'tenant' ? 'You reported this problem.' : 'Found at the pre-handover inspection.';
    case 'triage_accepted':
      return 'The site team accepted your report.';
    case 'triage_rejected':
      return 'The site team checked your report.';
    case 'rca_confirmed':
      return 'The cause was found and confirmed.';
    case 'plan_approved':
      return 'The repair plan was approved.';
    case 'stage_verified':
    case 'stage_witnessed':
      return stepName ? `Repair step done: ${stepName.charAt(0).toLowerCase()}${stepName.slice(1)}.` : 'A repair step was done.';
    case 'stage_rejected':
    case 'stage_witness_rejected':
      return 'A repair step is being redone to meet the standard.';
    case 'signed':
      return 'An independent checker checked the repair and signed it off.';
    default:
      return null;
  }
}

/**
 * The order an owner reads the history in: the life of the repair (reported, accepted, cause, plan, each step in
 * the procedure's order, signed), not the clock. A witnessed step is stamped when the witness signs, which can be
 * after a later step was recorded, so sorting by time alone puts the steps out of order. Entries of the same
 * stage (two steps with no number) fall back to time.
 */
export const TENANT_HISTORY_STAGE = { raised: 0, triage: 1, cause: 2, plan: 3, step: 4, signed: 5 } as const;
export function orderTenantHistory<T extends { at: string; stage: number; seq?: number }>(entries: T[]): T[] {
  return [...entries].sort((a, b) => a.stage - b.stage || (a.seq ?? 0) - (b.seq ?? 0) || a.at.localeCompare(b.at));
}

/** What owners and contractors are shown: the builder's own target, never a statute's offer deadline as a fix promise. An accepted offer's repair deadline is a real promise, so it stays. */
export function externalView<T extends { noticeAt?: string; acceptedAt?: string }>(snag: T): T {
  return snag.acceptedAt ? snag : { ...snag, noticeAt: undefined };
}

/** The builder's own warranty, by kind of work. Default: the common 1-2-10 (FTC: workmanship usually 1 year, systems 2, major structural up to 10). */
export type Warranty = { workmanship: number; systems: number; structural: number };
export const DEFAULT_WARRANTY: Warranty = { workmanship: 1, systems: 2, structural: 10 };
const KIND: Record<string, keyof Warranty> = { architectural: 'workmanship', plumbing: 'systems', electrical: 'systems', mechanical: 'systems', structural: 'structural' };

/** Is a report covered by the builder's warranty for its kind of work, counted from the unit's handover date? */
export function coverFor(discipline: string, raisedAt: string, handoverIso: string | undefined, w: Warranty = DEFAULT_WARRANTY): { kind: keyof Warranty; years: number; ends?: string; inside: boolean | null } {
  const kind = KIND[discipline] ?? 'workmanship';
  const years = w[kind];
  if (!handoverIso) return { kind, years, inside: null };
  const d = new Date(handoverIso);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return { kind, years, ends: d.toISOString(), inside: new Date(raisedAt).getTime() <= d.getTime() };
}
