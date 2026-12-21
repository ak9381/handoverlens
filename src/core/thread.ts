// One item's decision thread from its audit log (the trail in time order). Every row is a stored entry; evidence
// comes only from the stage record it names, never invented. Pure: names and limits come in as functions.
import type { AuditEntry, Role, StageRecord } from './types';
import { readRole } from './types';
import type { ThreadRow } from './vpTypes';
import { roleOf } from './sod';
import { ROLE_WORDS } from './notify';

/** The app's own rows (a reviewer notified) are written with this actor. */
export const APP_ACTOR = 'smartsnagfix';

type Detail = { looksDone?: boolean; answer?: string; seq?: number; stepId?: string; source?: string; comebackOf?: string; reason?: string; from?: string; to?: string; causeClass?: string; method?: string; procedureId?: string; steps?: number; role?: Role; accountIds?: string[]; crewSeen?: number; mark?: string; measuredQty?: number; missing?: number; what?: string; basis?: string; question?: string; recheck?: boolean; pointed?: boolean; comeback?: string; fixer?: string; photoKey?: string; beforeKey?: string; beforeAt?: string; beforeHint?: string; of?: string; words?: string; woId?: string; when?: string; lane?: string; channel?: string; severity?: string; amount?: number; company?: string; count?: number; line?: string; cite?: string; why?: string; title?: string };

const stepNo = (stepId?: string) => (stepId ? stepId.split('#')[1] : undefined);
const citeOf = (stepId?: string) => (stepId?.includes('#') ? `${stepId.split('#')[0]}, step ${stepNo(stepId)}` : undefined);
/** Steps and photos sent from the SmartSnagFix phone app say so on the trail. */
const onPhone = (d: Detail) => (d.channel === 'phone' ? ' on the phone' : '');
const sentence = (action: string) => action.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

function words(e: AuditEntry, d: Detail, nameOf: (a: string) => string): string {
  const step = d.seq !== undefined ? `step ${d.seq}` : 'a step';
  switch (e.action) {
    case 'raised': return d.comebackOf ? `${d.recheck ? 'Re-checked and came' : 'Came'} back after ${d.comebackOf}` : d.source === 'tenant' ? 'Owner reported' : d.source === 'field' ? `Captured on the phone${d.pointed ? ', pointed at the spot' : ''}` : d.source === 'jira' ? 'Brought in from Jira' : 'Raised on a walk';
    case 'recheck_not_fixed': return d.comeback ? `Re-checked: not fixed, came back as ${d.comeback}` : `Re-checked: not fixed, step ${d.seq} sent back`;
    case 'recheck_passed': return 'Re-checked: still fixed';
    case 'recheck_no_access': return 'Tried to re-check: no access';
    case 'reopened_in_jira': return 'Moved out of Done in Jira';
    case 'jira_edited': return 'Edited in Jira; the original words are kept';
    case 'moved': return `Moved from ${d.from} to ${d.to}`;
    case 'closed_duplicate': return `Marked as the same as ${d.of}`;
    case 'duplicate_merged': return `Reported again as ${d.from}`;
    case 'comeback_step_marked': return `Marked step ${stepNo(d.stepId)} as failed`;
    case 'comeback_step_corrected': return `Changed failed step from ${stepNo(d.from)} to ${stepNo(d.to)}`;
    case 'owner_not_fixed': return 'Owner said it is not fixed';
    case 'triage_accepted': return 'Accepted at review';
    case 'triage_rejected': return 'Rejected at review';
    case 'rca_recorded': return `Recorded cause: ${String(d.causeClass ?? '').replace(/_/g, ' ')}${d.method ? `, ${d.method}` : ''}`;
    case 'rca_confirmed': return 'Confirmed the cause';
    case 'rca_returned': return 'Returned the cause';
    case 'plan_proposed': return 'Proposed the plan';
    case 'plan_proposed_by_agent': return 'Penn drafted the plan in Rovo';
    case 'plan_approved': return 'Approved the plan';
    case 'plan_returned': return 'Returned the plan';
    case 'stage_verified': case 'stage_witness_pending': case 'stage_headcount_pending': case 'stage_claim_pending': return `Recorded ${step}${onPhone(d)}`;
    case 'stage_rejected': return `Recorded ${step}${onPhone(d)}, outside the procedure`;
    case 'quick_fix_recorded': return `Recorded the quick fix${onPhone(d)}`;
    case 'quick_fix_rejected': return 'Rejected the quick fix';
    case 'fixer_done': return `${d.fixer ?? 'The fixer'} finished the work and added a photo; the site engineer checks and signs`;
    case 'fixer_asked': return `Asked ${d.count ?? 'the'} ${d.count === 1 ? 'fixer' : 'fixers'} near the home for a price`;
    case 'fixer_priced': return `${d.fixer ?? 'A fixer'} quoted $${d.amount}`;
    case 'fixer_picked': return `Picked ${d.fixer ?? 'a fixer'}${d.amount !== undefined ? ` at the quoted $${d.amount}` : ''}`;
    case 'fixer_checked': return d.looksDone ? 'The site engineer looked at the fixer\'s photo: looks done' : 'The site engineer looked at the fixer\'s photo: not done';
    case 'reviewer_notified': {
      const who = ROLE_WORDS[readRole(d.role) ?? 'qa'];
      return d.accountIds?.length ? `Notified ${d.accountIds.map(nameOf).join(', ')} (${who})` : `No one else to notify (${who})`;
    }
    case 'reviewer_notify_failed': return `Could not notify the ${ROLE_WORDS[readRole(d.role) ?? 'qa']}; the daily nudge tries again`;
    case 'stage_witnessed': return `Approved ${step}`;
    case 'stage_witness_rejected': return `Rejected ${step}${d.reason ? `: ${d.reason}` : ''}`;
    case 'inspect_video_sent': return `Sent the video of ${step}${d.mark ? `. AI check: ${d.mark === 'green' ? 'Green' : 'Suspicious'}` : ''}`;
    case 'inspect_read_again': return `Ran the AI check again on ${step}`;
    case 'inspect_visit': return `Will visit ${step} within 24 hours`;
    case 'inspect_findings': return `Recorded the visit to ${step}`;
    case 'crew_confirmed': return d.crewSeen !== undefined ? `Confirmed ${d.crewSeen} crew seen on ${step}` : `Confirmed the crew on ${step}`;
    case 'quantity_measured': return `Measured ${step}: ${d.measuredQty}`;
    case 'claim_accepted': return `Accepted the claim on ${step}`;
    case 'claim_sent_back': return `Sent the claim on ${step} back`;
    case 'claim_reason_added': return `Gave the reason for accepting the claim on ${step}`;
    case 'close_refused': return `Close refused: ${d.missing ?? 'some'} step${d.missing === 1 ? '' : 's'} missing`;
    case 'signed': return 'Signed';
    case 'closed': return 'Closed';
    case 'payer_drafted': return 'Penn drafted who pays in Rovo';
    case 'payer_confirmed': return 'Confirmed who pays';
    case 'payer_disputed': return 'Disputed who pays';
    case 'dispute_decided': return d.to ? `Decided the dispute: changed the cause from ${d.from?.replace(/_/g, ' ')} to ${d.to.replace(/_/g, ' ')}` : 'Decided the dispute: the draft stands';
    case 'damage_raised': return `Something else got damaged during the repair: ${d.of}`;
    case 'damage_linked': return `Damaged during the repair of ${d.of}`;
    case 'walk_photo_read': return "Rovo's read of the photo (a suggestion)";
    case 'walk_answer': return `Rovo asked: ${d.question ?? ''}`;
    case 'walk_confirmed': return 'Confirmed the walk answers, as passed by the Rovo agent';
    case 'contractor_disputed': return 'Sent back to the site team to re-route';
    case 'contractor_assigned': return d.woId ? `Assigned to ${d.woId}` : 'Assigned to a contractor';
    case 'list_sent': return `Sent to ${d.company ?? 'the contractor'} on their list of ${d.count ?? 'open'} ${d.count === 1 ? 'item' : 'items'}`;
    case 'proof_asked': return `Asked ${d.company ?? 'the contractor'} for the step ${d.seq} photo; no money moved`;
    case 'visit_answered': return d.answer === 'suits' ? 'Owner said the visit time suits them' : 'Owner asked for another visit time';
    case 'access_requested': return d.when ? `Asked for access: ${d.when}` : 'Asked for access';
    case 'lane_set': return d.lane === 'quick' ? 'Moved to a quick fix' : 'Moved to the full procedure';
    case 'severity_set': return `Set the severity: ${sentence(String(d.severity ?? ''))}`;
    case 'capture_updated': return `Updated on the phone${d.severity ? `: ${sentence(d.severity)}` : ''}; the first words are kept`;
    case 'walk_withdrawn': return 'Taken out of the phone walk';
    case 'cure_noticed': return `Notice to cure recorded for ${d.woId ?? 'the contractor'}`;
    case 'charge_drafted': return `Back-charge drafted for ${d.woId ?? 'the contractor'}`;
    case 'charge_issued': return `Back-charge issued to ${d.woId ?? 'the contractor'}`;
    case 'photo_added': return `Added a photo${onPhone(d)}`;
    case 'owner_confirmed': return 'Owner said it is fixed';
    case 'owner_told': return `Told the owner: ${d.line ?? 'a new status'}`;
    case 'owner_nudged': return 'Reminded the owner that it runs late';
    case 'handover_report_created': return 'Wrote the handover record';
    case 'legal_flag_raised': return `Flagged: ${d.line ?? d.cite ?? 'a rule'}`;
    case 'legal_flag_acknowledged': return `Acknowledged the flag: ${d.reason ?? ''}`.trim();
    case 'legal_flag_closed': return d.why === 'rule_changed' ? `Flag closed: ${d.cite ?? 'the rule'} changed` : `Flag closed: back within ${d.cite ?? 'the rule'}`;
    case 'legal_rules_pinned': return `Pinned ${d.title ?? 'the site rules page'}`;
    case 'legal_hours_outside': return `Recorded outside the work hours in ${d.cite ?? 'the site rules'}`;
    case 'demo_override': return `One person played both roles${d.what ? ` (${d.what})` : ''}`;
    default: return sentence(e.action);
  }
}

/** One audit entry as a sentence, for any list of an item's history ("Recorded cause: workmanship", not "rca recorded"). */
export const auditWords = (e: AuditEntry, nameOf: (actor: string) => string) => words(e, (e.detail ?? {}) as Detail, nameOf);

/** The record an entry is about: same step, the latest attempt recorded by then. */
function recordFor(e: AuditEntry, d: Detail, records: StageRecord[]): StageRecord | undefined {
  if (d.seq === undefined && e.action !== 'quick_fix_recorded') return undefined;
  const seq = d.seq ?? 1;
  return records.filter((r) => r.seq === seq && r.recordedAt <= e.at).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).at(-1);
}

const RECHECK = new Set(['recheck_not_fixed', 'recheck_passed']);
const RECORDING = new Set(['stage_verified', 'stage_witness_pending', 'stage_headcount_pending', 'stage_rejected', 'quick_fix_recorded']);

/** rawText: the item's frozen words, shown on the row an owner raised. limitOf: the step's limit as text ("<= 1.5"). */
export function itemThread(audit: AuditEntry[], records: StageRecord[], nameOf: (actor: string) => string, limitOf: (stepId: string) => string | undefined, rawText?: string): ThreadRow[] {
  const sorted = [...audit].sort((a, b) => a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
  return sorted.map((e) => {
    const d = (e.detail ?? {}) as Detail;
    const owner = e.actor.startsWith('tenant');
    const role: ThreadRow['role'] = e.actor === APP_ACTOR ? 'app' : owner ? 'owner' : (roleOf(e.actor) as Role | undefined);
    const evidence: ThreadRow['evidence'] = {};
    if (e.action === 'raised' && (owner || d.source === 'tenant') && rawText) evidence.ownerWords = rawText;
    const stepId = d.stepId ?? (e.action === 'comeback_step_corrected' ? d.to : undefined);
    const cite = citeOf(stepId);
    if (cite) evidence.cite = cite;
    const r = RECORDING.has(e.action) ? recordFor(e, d, records) : undefined;
    if (r?.photoKey) evidence.photoKey = r.photoKey;
    // A re-check carries its own photo and the proof photo it was compared with; a duplicate brings its raise photo.
    if (RECHECK.has(e.action) || e.action === 'duplicate_merged') {
      if (d.photoKey) evidence.photoKey = d.photoKey;
      if (d.beforeKey) evidence.beforeKey = d.beforeKey;
      if (d.beforeAt) evidence.beforeAt = d.beforeAt;
      if (d.beforeHint) evidence.beforeHint = d.beforeHint;
      if (e.action === 'duplicate_merged' && d.words) evidence.ownerWords = d.words;
    }
    if (r?.reading !== undefined) {
      const limit = limitOf(r.stepId);
      evidence.reading = `${r.reading} ${r.readingUnit ?? ''}`.trim() + (limit ? `, limit ${limit}` : '');
    }
    if (r?.crew !== undefined) evidence.crew = `${r.crew} crew`;
    const row: ThreadRow = { key: e.key, at: e.at, actor: e.actor === APP_ACTOR ? 'SmartSnagFix' : nameOf(e.actor), action: e.action, words: words(e, d, nameOf), evidence };
    if (role) row.role = role;
    if (typeof d.reason === 'string' && d.reason) row.reason = d.reason;
    if (d.seq !== undefined) row.seq = d.seq;
    if (e.action === 'demo_override' || (e.detail as { demo?: boolean } | undefined)?.demo) row.demo = true;
    return row;
  });
}
