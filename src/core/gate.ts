// The one close gate. Called by the panel resolver, the Jira workflow validator and the explain-block action,
// so they can never disagree. Pure function, templates only, no model.
import type { Citation, FixPlan, GateResult, Missing, Procedure, Rca, Snag, StageRecord, Step } from './types';
import { formatLimit, readingPasses } from './limit';
import { sameActor, signerConflicts } from './sod';
import { claimPending } from './claim';
import { headcountPending } from './proof';
import { periodMs } from './comebacks';

export type GateInput = {
  snag: Snag;
  rca?: Rca | null;
  plan?: FixPlan | null;
  records: StageRecord[];
  procedure?: Procedure | null;
};

export function citationFor(proc: Procedure | null | undefined, step: Step | undefined): Citation | undefined {
  if (!proc || !step) return undefined;
  const lim = formatLimit(step.limit);
  return {
    pageId: proc.pageId,
    pageTitle: proc.title,
    pageVersion: proc.version,
    url: proc.url,
    stepNo: step.stepNo,
    quote: lim ? `${step.name}, ${lim}` : step.name,
  };
}

/** Latest non-superseded record per seq (highest attempt). */
export function latestRecords(records: StageRecord[]): Map<number, StageRecord> {
  const out = new Map<number, StageRecord>();
  for (const r of records) {
    if (r.superseded) continue;
    const cur = out.get(r.seq);
    if (!cur || r.attempt > cur.attempt) out.set(r.seq, r);
  }
  return out;
}

export type StageStatus = 'locked' | 'open' | 'recorded' | 'witness_pending' | 'headcount_pending' | 'claim_pending' | 'rejected' | 'verified';

/** A plan stage's step: critical when the page flags it or the AI marked it on this plan (with its reason). */
export const planStep = (step: Step | undefined, stage: { critical?: string } | undefined): Step | undefined =>
  step && stage?.critical && !step.witness ? { ...step, witness: true, criticalWhy: stage.critical } : step;

/**
 * Per-stage status for the chain table. Order rule: a stage opens once the previous one is verified, or waits only on a
 * headcount or a claim. A critical step's video check holds the next step until the site engineer approves it.
 */
export function stageStatuses(input: GateInput): { seq: number; stepId: string; status: StageStatus; record?: StageRecord; step?: Step }[] {
  const plan = input.plan;
  if (!plan) return [];
  const latest = latestRecords(input.records);
  const steps = new Map((input.procedure?.steps || []).map((s) => [s.stepId, s]));
  const active = plan.stages.filter((s) => !s.removed).sort((a, b) => a.seq - b.seq);
  let prevDone = plan.status === 'approved';
  return active.map((st) => {
    const step = planStep(steps.get(st.stepId), st);
    const rec = latest.get(st.seq);
    let status: StageStatus;
    if (rec) {
      const okReading = step ? readingPasses(step.limit, rec.reading) : rec.pass;
      if (!okReading || !rec.pass || rec.witnessDecision === 'rejected' || rec.claimDecision === 'sent_back') status = 'rejected';
      else if (step?.witness && rec.witnessDecision !== 'witnessed') status = 'witness_pending';
      else if (headcountPending(step, rec)) status = 'headcount_pending';
      else if (claimPending(rec)) status = 'claim_pending';
      else status = 'verified';
    } else status = prevDone ? 'open' : 'locked';
    // A step waiting on a headcount or a claim check doesn't hold up the next step; one waiting on its video check does.
    prevDone = !!rec && (status === 'verified' || status === 'headcount_pending' || status === 'claim_pending');
    return { seq: st.seq, stepId: st.stepId, status, record: rec, step };
  });
}

/**
 * When the step's work happened, for the order check. A claim the engineer sent back is a correction of the numbers,
 * not new work, so the step keeps the time of its first sent-back attempt and later steps stay in order. Only while it
 * keeps that attempt's photo: a new photo is new work and is timed when it was recorded.
 */
function workedAt(records: StageRecord[], rec: StageRecord): string {
  const sentBack = records
    .filter((r) => r.seq === rec.seq && r.attempt < rec.attempt && r.claimDecision === 'sent_back' && !!rec.photoSha && r.photoSha === rec.photoSha)
    .map((r) => r.recordedAt);
  return sentBack.length ? sentBack.sort()[0] : rec.recordedAt;
}

/** The hold or cure time a step's limit names ("15 min", "24 h"), parsed as the procedure change code reads it. */
export function holdMs(step: Step | undefined): number | undefined {
  return periodMs(step?.limit?.period);
}

/** "12 min" under two hours, "3.5 h" from there on. A time left rounds up (never "0 min left"), a time run rounds down. */
function duration(ms: number, up = true): string {
  return ms < 2 * 3_600_000 ? `${up ? Math.max(1, Math.ceil(ms / 60_000)) : Math.max(0, Math.floor(ms / 60_000))} min` : `${(ms / 3_600_000).toFixed(1)} h`;
}

/**
 * The hold the stage before seq is still on, if any: its step's hold or cure time has not run since it was recorded.
 * The record path refuses the next step until then, with the time left.
 */
export function holdBefore(input: GateInput, seq: number, now: string): { seq: number; period: string; left: string; leftMs: number } | undefined {
  const active = (input.plan?.stages || []).filter((s) => !s.removed).sort((a, b) => a.seq - b.seq);
  const i = active.findIndex((s) => s.seq === seq);
  if (i <= 0) return undefined;
  const prev = active[i - 1];
  const step = (input.procedure?.steps || []).find((s) => s.stepId === prev.stepId);
  const ms = holdMs(step);
  const rec = latestRecords(input.records).get(prev.seq);
  if (!ms || !rec) return undefined;
  const left = Date.parse(workedAt(input.records, rec)) + ms - Date.parse(now);
  return left > 0 ? { seq: prev.seq, period: step!.limit!.period!, left: duration(left), leftMs: left } : undefined;
}

export function evaluateGate(input: GateInput, opts: { forSign?: string; now?: string } = {}): GateResult {
  const g = chainGate(input, opts);
  // Before triage the decision is QA's trade and room, not a cause or plan: the headline names it (the lines stay).
  if (input.snag.triage !== 'pending' || g.allowed) return g;
  return { ...g, explanationText: [`Triage ${input.snag.issueKey}: check the trade and room.`, ...g.explanationText.split('\n').slice(1)].join('\n') };
}

function chainGate(input: GateInput, opts: { forSign?: string; now?: string }): GateResult {
  const { snag, rca, plan, procedure } = input;
  const missing: Missing[] = [];
  const stepsById = new Map((procedure?.steps || []).map((s) => [s.stepId, s]));

  if (snag.state === 'no_defect') {
    return { allowed: true, state: snag.state, missing: [], counts: { total: 0, recorded: 0, verified: 0, beforeClosingMissing: 0 }, explanationText: `${snag.issueKey} was closed as no defect.` };
  }

  if (snag.lane === 'quick') return quickGate(input, opts);

  // (1) Root cause confirmed by someone other than the recorder.
  if (!rca || rca.status !== 'confirmed' || !rca.confirmedBy || sameActor(rca.confirmedBy, rca.recordedBy)) {
    missing.push({ code: 'RCA_NOT_CONFIRMED', why: !rca ? 'no root cause recorded' : rca.status === 'confirmed' ? 'cause confirmed by the person who recorded it' : 'root cause not confirmed by QA' });
  }

  // (2) Plan approved by someone other than the proposer, with every required step.
  if (!plan || plan.status !== 'approved' || !plan.approvedBy || sameActor(plan.approvedBy, plan.proposedBy)) {
    missing.push({ code: 'PLAN_NOT_APPROVED', why: !plan ? 'no fix plan yet' : plan.status === 'approved' ? 'plan approved by its proposer' : 'fix plan not approved' });
  }
  if (plan && procedure) {
    const inPlan = new Set(plan.stages.filter((s) => !s.removed).map((s) => s.stepId));
    for (const step of procedure.steps) {
      if (step.required && !inPlan.has(step.stepId)) {
        missing.push({ code: 'REQUIRED_STEP_NOT_IN_PLAN', stepId: step.stepId, name: step.name, beforeClosing: step.beforeClosing, why: 'required step missing from the plan', citation: citationFor(procedure, step) });
      }
    }
  }

  // (3) Every plan stage recorded, in order, with evidence.
  const active = (plan?.stages || []).filter((s) => !s.removed).sort((a, b) => a.seq - b.seq);
  const latest = latestRecords(input.records);
  let recorded = 0;
  let verified = 0;
  let beforeClosingMissing = 0;
  let prevAt: string | undefined;
  for (const st of active) {
    const step = planStep(stepsById.get(st.stepId), st);
    const rec = latest.get(st.seq);
    const base = { seq: st.seq, stepId: st.stepId, name: step?.name, beforeClosing: step?.beforeClosing, citation: citationFor(procedure, step) };
    // One wording for every step: "before closing" stays a flag on the entry (beforeClosing), not a second phrase.
    const issues: Missing[] = [];
    if (!rec) {
      issues.push({ ...base, code: 'STEP_NOT_RECORDED', why: 'not recorded' });
    } else {
      recorded++;
      if (!rec.photoKey) issues.push({ ...base, code: 'PHOTO_MISSING', why: 'no photo' });
      if (rec.pinRoom !== snag.room) issues.push({ ...base, code: 'WRONG_ROOM', why: `photo pinned in ${rec.pinRoom}, the item is in ${snag.room}` });
      if (step?.kind === 'test' && (rec.reading === undefined || rec.reading === null)) issues.push({ ...base, code: 'READING_MISSING', why: 'no test reading' });
      else if (step && step.limit && !readingPasses(step.limit, rec.reading)) issues.push({ ...base, code: 'READING_OUT_OF_LIMIT', why: `reading ${rec.reading} ${step.limit.unit} is outside ${formatLimit(step.limit)}` });
      const at = workedAt(input.records, rec);
      if (prevAt && at < prevAt) issues.push({ ...base, code: 'ORDER_VIOLATION', why: 'recorded before the previous step' });
      if (step?.witness) {
        if (rec.witnessBy && sameActor(rec.witnessBy, rec.recordedBy)) issues.push({ ...base, code: 'WITNESS_CONFLICT', why: 'approved by the person who recorded it' });
        else if (rec.witnessDecision !== 'witnessed') issues.push({ ...base, code: 'WITNESS_PENDING', why: rec.witnessDecision === 'rejected' ? 'the site engineer rejected it; record it again' : 'waits for the site engineer to check the video' });
      }
      // Crew seen on site: an over-allowance or sampled crew claim needs someone else's count first.
      if (headcountPending(step, rec)) issues.push({ ...base, code: 'HEADCOUNT_PENDING', why: `claimed ${rec.crew} crew; someone on site who did not record it confirms the crew they saw` });
      else if (rec.headcountBy && sameActor(rec.headcountBy, rec.recordedBy)) issues.push({ ...base, code: 'HEADCOUNT_PENDING', why: 'crew confirmed by the person who recorded it' });
      // Claimed vs proven: over the procedure's crew or material allowance needs an engineer's decision.
      if (rec.claimDecision === 'accepted' && sameActor(rec.claimReviewedBy, rec.recordedBy)) issues.push({ ...base, code: 'CLAIM_CONFLICT', why: 'claim accepted by the person who recorded it' });
      else if (rec.claimDecision === 'sent_back') issues.push({ ...base, code: 'STEP_NOT_RECORDED', why: 'the engineer sent the claim back; record it again' });
      else if (claimPending(rec)) {
        const r = rec.claimReason || 'claim over the allowance';
        issues.push({ ...base, code: 'CLAIM_NOT_REVIEWED', why: `${r[0].toLowerCase()}${r.slice(1)}; the engineer has to accept or send it back` });
      }
      prevAt = at;
    }
    if (issues.length === 0) verified++;
    else if (step?.beforeClosing) beforeClosingMissing++;
    missing.push(...issues);
  }

  // (3b) A hold or cure time written in a step: the next step may not start before it has run, and a timed last step
  // holds Done until it has run (only when the caller gives the time now: a sign, the Jira validator, the panel).
  for (const [i, st] of active.entries()) {
    const step = stepsById.get(st.stepId);
    const ms = holdMs(step);
    const rec = latest.get(st.seq);
    if (!step || !ms || !rec) continue;
    const base = { seq: st.seq, stepId: st.stepId, name: step.name, beforeClosing: step.beforeClosing, citation: citationFor(procedure, step), code: 'HELD_TOO_SHORT' as const };
    const startedAt = Date.parse(workedAt(input.records, rec));
    if (i < active.length - 1) {
      const next = latest.get(active[i + 1].seq);
      if (!next) continue;
      const gap = Date.parse(workedAt(input.records, next)) - startedAt;
      if (gap < ms) missing.push({ ...base, why: `the next step started ${duration(gap, false)} after it; the procedure needs ${step.limit!.period}` });
    } else if (opts.now) {
      const left = startedAt + ms - Date.parse(opts.now);
      if (left > 0) missing.push({ ...base, why: `on its ${step.limit!.period} hold, ${duration(left)} left` });
    }
  }

  // (4) Signer independence.
  if (opts.forSign) {
    const conflicts = signerConflicts(opts.forSign, {
      raisedBy: snag.raisedBy,
      rcaRecordedBy: rca?.recordedBy,
      planApprovedBy: plan?.approvedBy,
      stageRecorders: [...latest.values()].map((r) => r.recordedBy),
    });
    if (conflicts.length) missing.push({ code: 'SIGNER_CONFLICT', why: `You can't sign: ${conflicts.join(', ')}.` });
  }

  const counts = { total: active.length, recorded, verified, beforeClosingMissing };
  const allowed = missing.length === 0;
  return { allowed, state: snag.state, missing, counts, explanationText: explain(snag.issueKey, allowed, missing, counts) };
}

export function gateHeadline(issueKey: string, allowed: boolean, missing: Missing[], counts: GateResult['counts']): string {
  if (allowed) return `${issueKey} can close: all ${counts.total} steps are proven.`;
  // Before an approved plan the steps are only a proposal: say what is missing in words, not "8 of 8 steps left".
  const words = planWords(missing);
  if (words) return `Can't close ${issueKey}: ${words}.`;
  const left = counts.total - counts.verified;
  // Every step has its photo and only claims hold it: say so, not "1 of 8 steps left" under eight photos.
  const claims = missing.filter((m) => m.code === 'CLAIM_NOT_REVIEWED').length;
  if (counts.total > 0 && claimsOnly(missing)) {
    return `Can't close ${issueKey}: ${claims} ${claims === 1 ? 'claim' : 'claims'} to check.`;
  }
  if (counts.total > 0 && left > 0) return `Can't close ${issueKey}: ${left} of ${counts.total} steps left.`;
  // Every step is in but something else holds it: name the first thing, never a bare "2 items still open".
  const first = missing[0];
  if (!first) return `Can't close ${issueKey}.`;
  const what = first.seq ? `step ${first.seq} ${first.why}` : first.why;
  return `Can't close ${issueKey}: ${what}${missing.length > 1 ? `, and ${missing.length - 1} more` : ''}.`;
}

/** "no root cause or fix plan yet", "fix plan not approved yet": the cause and plan gaps in the headline's words. */
function planWords(missing: Missing[]): string {
  const rca = missing.find((m) => m.code === 'RCA_NOT_CONFIRMED');
  const plan = missing.find((m) => m.code === 'PLAN_NOT_APPROVED');
  if (!plan) return '';
  const noPlan = plan.why === 'no fix plan yet';
  if (rca?.why === 'no root cause recorded' && noPlan) return 'no root cause or fix plan yet';
  if (rca?.why === 'no root cause recorded' && plan.why === 'fix plan not approved') return 'no root cause or approved fix plan yet';
  const planText = noPlan ? 'no fix plan yet' : plan.why === 'fix plan not approved' ? 'fix plan not approved yet' : plan.why;
  return rca ? `${rca.why === 'no root cause recorded' ? 'no root cause yet' : rca.why}; ${planText}` : planText;
}

function explain(issueKey: string, allowed: boolean, missing: Missing[], counts: GateResult['counts']): string {
  const head = gateHeadline(issueKey, allowed, missing, counts);
  if (allowed) return `${head} A site engineer who recorded no step can sign.`;
  // Steps that share a reason sit under one lead line ("Not recorded yet:"), so the reason is said once, not per step.
  const groups = new Map<string, Missing[]>();
  for (const m of missing) groups.set(m.why, [...(groups.get(m.why) || []), m]);
  const lines: string[] = [];
  for (const [why, ms] of groups) {
    const shared = ms.every((m) => m.seq) && (ms.length > 1 || why === 'not recorded');
    if (shared) lines.push(why === 'not recorded' ? 'Not recorded yet:' : `${cap(why)}:`);
    for (const m of ms) {
      const what = m.seq ? `Step ${m.seq}${m.name ? `, ${lowerFirst(m.name)}` : ''}` : labelFor(m.code);
      const cite = m.citation ? ` [${procCode(m.citation.pageTitle)}, step ${m.citation.stepNo}](${m.citation.url})` : '';
      lines.push(shared ? `- ${what}${cite}` : `- ${what}: ${m.why}.${cite}`);
    }
  }
  // Only claims wait: no step is missing, so say who checks the claim instead of asking for steps.
  const last = claimsOnly(missing) ? 'An engineer (QA or an approver) who did not record the step accepts it with a reason or sends it back.' : 'Open the punch item to record the missing steps.';
  return [head, ...lines, last].join('\n');
}

const claimsOnly = (missing: Missing[]) => missing.length > 0 && missing.every((m) => m.code === 'CLAIM_NOT_REVIEWED');

/** "DemoDev MS-WP-03 Bathroom waterproofing repair" cites as "MS-WP-03"; a title with no code stays whole. */
function procCode(pageTitle: string): string {
  return /\b[A-Z]{2,}(?:-[A-Z0-9]+)+\b/.exec(pageTitle)?.[0] ?? pageTitle;
}

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
// "Open up ..." reads "open up ..." after "Step 3,"; an acronym like "GFCI test" keeps its case.
const lowerFirst = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t);

function labelFor(code: Missing['code']): string {
  switch (code) {
    case 'RCA_NOT_CONFIRMED':
      return 'Root cause';
    case 'PLAN_NOT_APPROVED':
      return 'Fix plan';
    case 'SIGNER_CONFLICT':
      return 'Signer';
    default:
      return 'Chain';
  }
}

/** Short form for the Jira validator error message. */
export function shortGateMessage(issueKey: string, g: GateResult): string {
  return `${g.counts.total === 1 && g.missing[0]?.stepId === QUICK_STEP ? g.explanationText : gateHeadline(issueKey, g.allowed, g.missing, g.counts)} Open the punch item in SmartSnagFix.`;
}

export const QUICK_STEP = 'QUICK#1';

/** Quick fix lane: one after photo from the contractor, verified by someone who did not take it. */
function quickGate(input: GateInput, opts: { forSign?: string }): GateResult {
  const { snag } = input;
  const rec = latestRecords(input.records).get(1);
  const missing: Missing[] = [];
  const base = { seq: 1, stepId: QUICK_STEP, name: 'After photo' };
  if (!rec) missing.push({ ...base, code: 'STEP_NOT_RECORDED', why: 'not recorded' });
  else {
    if (!rec.photoKey) missing.push({ ...base, code: 'PHOTO_MISSING', why: 'no photo' });
    if (!rec.pass || rec.witnessDecision === 'rejected') missing.push({ ...base, code: 'STEP_NOT_RECORDED', why: 'rejected; take it again' });
  }
  if (opts.forSign && rec && sameActor(opts.forSign, rec.recordedBy)) missing.push({ code: 'SIGNER_CONFLICT', why: "You can't verify your own fix." });
  const counts = { total: 1, recorded: rec ? 1 : 0, verified: missing.some((m) => m.seq === 1) ? 0 : 1, beforeClosingMissing: 0 };
  const allowed = missing.length === 0;
  const m0 = missing[0];
  // No contractor yet: that is what holds it first, so the headline says so (the screen's next step is picking one).
  const gap = m0?.code === 'SIGNER_CONFLICT' ? m0.why : m0?.why === 'rejected; take it again' ? 'after photo rejected; take it again' : !rec && !snag.woId ? 'no contractor yet, then the after photo' : 'needs the after photo';
  const head = allowed ? `${snag.issueKey} can close: the after photo is in.` : `Can't close ${snag.issueKey}: ${gap}.`;
  return { allowed, state: snag.state, missing, counts, explanationText: allowed ? `${head} Someone who did not fix it can verify.` : head };
}

/** Proven repair for active leaks, live electrical faults, structural cracks and anything reopened; quick fix otherwise. */
export const PROVEN_SIGNS = /\b(leak(s|ing|ed)?|water (on|under|in|coming|leaking|damage|dripping|running|pooling)|damp(ness)?|seep(s|ing|age)?|wet (wall|floor|ceiling|carpet|drywall)|flood(s|ing|ed)?|mou?ld|drip(s|ping)?|(water|ceiling) stains?|stains? on the ceiling|sewage|sewer|backs? up|backing up|spark(s|ing)?|shock(s|ed)?|burning smell|smell of burning|scorch(ed)?|no power|dead outlet|gfci|breaker (trips|tripping|tripped)|(trips|tripping|tripped) the breaker|hot outlet|gas leak|smell of gas|gas smell|(ac|a\/c|air) (not|isn't|is not) cooling|no (cooling|heat)|roof leak|smoke alarm (not working|missing|dead)|guard ?rail (loose|missing)|handrail loose|fire door|egress|structural|foundation|crack(s|ed)? in (the )?(slab|beam|column|foundation))\b/i;

export function laneFor(discipline: string, text: string): 'quick' | 'proven' {
  if (discipline === 'structural' && !/\b(drywall|hairline|nail pop|plaster)\b/i.test(text)) return 'proven';
  return PROVEN_SIGNS.test(text) ? 'proven' : 'quick';
}

/** Needs someone today: water running, no power, no heat, sparks, gas. Sets a one-day target. */
export const URGENT_SIGNS = /\b(water (is )?(running|pouring|gushing)|flood(ing|ed)?|burst|sewage|no (power|heat|heating|hot water|water)|spark(s|ing)?|smell of gas|gas smell|gas leak|smoke (from|coming))\b/i;

/** The words that made it a proven repair, for the lane's tooltip. */
export function laneReason(discipline: string, text: string): string | undefined {
  if (discipline === 'structural' && !/\b(drywall|hairline|nail pop|plaster)\b/i.test(text)) return 'structure';
  return PROVEN_SIGNS.exec(text)?.[0];
}
