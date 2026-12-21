// Who reviews which phone event (docs/superpowers/specs/2026-12-14-vp-dashboard-trail-design.md, "The loop").
// Pure rules: only events that wait on a decision notify, and never the person who did the work.
import type { AuditEntry, Role } from './types';
import type { WaitingOn } from './vpTypes';

/** A step as recorded on a phone or the portal (the audit actions recordStage writes). */
const RECORDED = new Set(['stage_verified', 'stage_witness_pending', 'stage_headcount_pending']);
/** Stage decisions that can still leave something to decide (the last inspection completes the chain). */
const STAGE_DONE = new Set([...RECORDED, 'stage_witnessed']);

export function waitingOn(e: AuditEntry, stateAfter: string, claimFlag?: 'over'): { role: Role; waitingOn: WaitingOn } | undefined {
  const d = (e.detail ?? {}) as { source?: string; comebackOf?: string; claimFlag?: string; headcountMismatch?: boolean };
  if (e.action === 'raised') return d.comebackOf || d.source === 'tenant' || d.source === 'field' ? { role: 'qa', waitingOn: 'triage' } : undefined;
  if (e.action === 'quick_fix_recorded' || e.action === 'fixer_done') return { role: 'qa', waitingOn: 'check' };
  // Crew hand-backs: "Not our work" waits on a re-route; "Need access" waits on the site engineer unless the owner was asked.
  if (e.action === 'contractor_disputed') return { role: 'qa', waitingOn: 'reroute' };
  if (e.action === 'access_requested') return (e.detail as { askedOwner?: boolean } | undefined)?.askedOwner ? undefined : { role: 'qa', waitingOn: 'access' };
  // A critical step's video, with the AI check's mark, waits on the site engineer (the wait keeps its stored key,
  // witness). Recording the step itself tells no one: the video comes first.
  if (e.action === 'inspect_video_sent') return { role: 'qa', waitingOn: 'witness' };
  if (!STAGE_DONE.has(e.action)) return undefined;
  if (e.action === 'stage_witness_pending') return undefined;
  // An over-allowance claim (or an inspection that counted fewer crew) waits on the costing engineer, before any headcount.
  if ((RECORDED.has(e.action) && (claimFlag ?? d.claimFlag) === 'over') || d.headcountMismatch) return { role: 'approver', waitingOn: 'claim' };
  if (e.action === 'stage_headcount_pending') return { role: 'qa', waitingOn: 'headcount' };
  if (stateAfter === 'chain_complete') return { role: 'qa', waitingOn: 'sign' };
  return undefined;
}

/**
 * People with the role, never anyone in exclude (the actor and whoever did the work the decision reviews). Someone with
 * the role who already acted on this item knows it: only they are mentioned. Else everyone, up to max, in roleMap order.
 */
export function pickReviewers(role: Role, roleMap: Record<string, Role>, exclude: Set<string>, actedOnItem: string[], max = 5): { mention: string[]; more: number } {
  const fits = (id: string) => roleMap[id] === role && !exclude.has(id);
  const known = [...new Set(actedOnItem.filter(fits))];
  if (known.length) return { mention: known.slice(0, max), more: Math.max(0, known.length - max) };
  const all = Object.keys(roleMap).filter(fits);
  return { mention: all.slice(0, max), more: Math.max(0, all.length - max) };
}

export const ROLE_WORDS: Record<Role, string> = { qa: 'site engineer', approver: 'approver', contractor: 'contractor', vp: 'VP' };
const WAIT_WORDS: Record<WaitingOn, string> = { witness: 'check of the video', headcount: 'headcount check', claim: 'check of the claim', sign: 'sign off', triage: 'triage', check: 'check of the fix', reroute: 'pick of another contractor', access: 'choice of a visit time' };

/** The comment's one paragraph after the mentions. mentioned: how many people the comment mentions. */
export function notifyText(p: { actorName: string; company?: string; issueKey: string; place: string; what: string; evidence?: string; waitingOn: WaitingOn; role: Role; mentioned: number; more: number; demo?: boolean }): string {
  const who = ROLE_WORDS[p.role];
  return [
    p.demo ? 'Demo: one person plays every role, so the signed-in person is told about their own work.' : '',
    `${p.actorName}${p.company ? ` (${p.company})` : ''} ${p.what} on ${p.issueKey}, ${p.place}${p.evidence ? `: ${p.evidence}` : ''}.`,
    `It waits on ${p.mentioned ? 'your' : 'a'} ${WAIT_WORDS[p.waitingOn]}.`,
    p.mentioned ? '' : `No one else with the ${who} role to notify.`,
    p.more ? `And ${p.more} more ${who}.` : '',
    // A phone opens the link in the Jira app, which shows no Forge panel: send the reviewer to a browser.
    `Open ${p.issueKey} in a browser to approve or reject. The Jira mobile app does not show SmartSnagFix.`,
  ].filter(Boolean).join(' ');
}

/**
 * The phone's "Waiting on me" index (manifest jira:entityProperty hl-waiting-index). Account IDs, the role word and an
 * ISO time only: no names, no text. Jira's own browse permission decides who sees the item in the JQL.
 */
export type WaitingProp = { waitingOn: WaitingOn; who: string[]; since: string; step?: number };
export const WAITING_PROP = 'handoverlens.waiting';

/** Decisions and the waits each one settles. A step decision settles only the wait on that step. */
const SETTLES: Record<string, WaitingOn[] | 'all'> = {
  triage_rejected: ['triage'],
  stage_witnessed: ['witness'], stage_witness_rejected: ['witness'],
  claim_accepted: ['claim'], claim_sent_back: ['claim'],
  crew_confirmed: ['headcount'], quick_fix_rejected: ['check'],
  stage_rejected: 'all', signed: 'all', closed: 'all',
  // A re-check sends the work back: nothing waits on a sign or an inspection any more. A duplicate settles its triage.
  recheck_not_fixed: 'all', closed_duplicate: ['triage'],
  contractor_assigned: ['reroute'], triage_accepted: ['triage', 'reroute'],
  // The crew got in: the next step recorded settles the access ask.
  stage_verified: ['access'], stage_witness_pending: ['access'], stage_headcount_pending: ['access'], access_answered: ['access'],
};
/** True when this decision settles the stored wait (so the property is deleted). */
export function clearsWait(action: string, step: number | undefined, p: WaitingProp): boolean {
  const s = SETTLES[action];
  if (!s) return false;
  if (s === 'all') return true;
  return s.includes(p.waitingOn) && (p.step === undefined || step === undefined || p.step === step);
}
