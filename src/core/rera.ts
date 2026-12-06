// Due dates and cover windows from the active rules pack (src/core/rules.ts). Default: California.
// India's RERA s.14(3): defects reported within five years of possession are fixed within 30 days.
// Used for due dates, overdue counts and the plain-language owner view. Information, not legal advice.
import type { SnagState } from './types';
import { DONE_STATES } from './state';
import { RULES, rulesFor, type RulesPack } from './rules';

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
  /** true when the defect was reported after possession and inside the five-year window */
  covered: boolean;
  overdue: boolean;
  daysLeft: number; // negative when overdue
  done: boolean;
};

export function dueFor(snag: { raisedAt: string; state: SnagState; signedAt?: string }, nowIso: string, possessionIso?: string, pack: RulesPack = RULES['IN-RERA']): Due {
  const dueAt = addDays(snag.raisedAt, pack.dueDays);
  const done = DONE_STATES.includes(snag.state);
  const raised = new Date(snag.raisedAt).getTime();
  const covered = !!possessionIso && raised >= new Date(possessionIso).getTime() && raised <= new Date(liabilityEnds(possessionIso, pack)).getTime();
  const end = done && snag.signedAt ? new Date(snag.signedAt).getTime() : new Date(nowIso).getTime();
  const daysLeft = Math.floor((new Date(dueAt).getTime() - end) / DAY);
  return { dueAt, covered, overdue: !done && daysLeft < 0, daysLeft, done };
}

export const fmtDate = (iso?: string, pack: Pick<RulesPack, 'locale' | 'timeZone'> = rulesFor()) =>
  iso ? new Date(iso).toLocaleDateString(pack.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: pack.timeZone }) : '';

/** Tenant-facing status words. No internal states, names or notes. */
export type TenantStatus = { label: string; tone: 'open' | 'fixing' | 'verified' | 'neutral'; detail: string };

export function tenantStatus(input: { state: SnagState; triage?: string; stepsDone: number; stepsTotal: number; due: Due; signedAt?: string; triageNote?: string }, pack: RulesPack = RULES['IN-RERA']): TenantStatus {
  const { state, triage, stepsDone, stepsTotal, due } = input;
  const f = (iso?: string) => fmtDate(iso, pack);
  const dueWords = due.overdue ? `Overdue: ${pack.dueLabel.toLowerCase()} ${f(due.dueAt)}. The builder has been flagged.` : `${pack.dueLabel} by ${f(due.dueAt)}.`;
  if (triage === 'pending') return { label: 'Reported', tone: 'open', detail: `The site team will inspect it. ${dueWords}` };
  if (triage === 'rejected') return { label: 'Not a defect', tone: 'neutral', detail: input.triageNote ? `The site team checked it: ${input.triageNote}` : 'The site team checked it and found no defect.' };
  if (state === 'no_defect') return { label: 'Not a defect', tone: 'neutral', detail: 'The site team checked it and found no defect.' };
  if (state === 'signed' || state === 'closed') return { label: 'Fixed and checked', tone: 'verified', detail: `Repaired and signed off by an inspector${input.signedAt ? ` on ${f(input.signedAt)}` : ''}.` };
  if (state === 'chain_complete') return { label: 'Final check', tone: 'fixing', detail: `The repair is done and waiting for the inspector's sign-off. ${dueWords}` };
  if (state === 'in_progress') return { label: 'Being repaired', tone: 'fixing', detail: `${stepsDone} of ${stepsTotal} repair steps done. ${dueWords}` };
  if (state === 'plan_approved') return { label: 'Repair scheduled', tone: 'fixing', detail: `The repair plan is approved. ${dueWords}` };
  return { label: 'Being inspected', tone: 'open', detail: `The site team is finding the cause and planning the repair. ${dueWords}` };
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
      return 'An inspector checked the repair and signed it off.';
    default:
      return null;
  }
}
