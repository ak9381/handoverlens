// "Watch the repair": one punch item's chain (first visit to every comeback) as a timeline to play back over the room.
// Every event is a stored audit row, with its evidence from the stage record it names. An item stored before its chain
// had audit rows (a demo seeded before 14 Dec) plays from the chain's own records: their times, people and photos.
// Pure: names come in as a function. An owner reads roles, never names, step names, crew claims or money.
import type { AuditEntry, FixPlan, Rca, Snag, StageRecord, Step } from './types';

export type ReplayKind = 'reported' | 'triaged' | 'cause' | 'plan_approved' | 'step_recorded' | 'witnessed' | 'claim' | 'rejected' | 'signed' | 'came_back' | 'rechecked';
/** The marker's color at that moment: red open, amber being fixed, green proven. */
export type ReplayState = 'open' | 'fixing' | 'proven';
export type ReplayEvent = {
  at: string;
  issueKey: string;
  kind: ReplayKind;
  stepNo?: number;
  /** The step's name from the procedure (staff only). */
  name?: string;
  /** One short sentence, without the date (the UI puts the date in front in the site's time zone). */
  label: string;
  /** People the contractor recorded on the step (staff and the contractor only). */
  crew?: number;
  photoKey?: string;
  reading?: string;
  limit?: string;
  state: ReplayState;
};
/** Where the item is: its room, and the pin as fractions of the room's box (0.5 when unknown). */
export type ReplaySpot = { issueKey: string; room: string; x: number; y: number };
/** A punch item in the same unit as a marker on the unit model: its room, pin (fractions of the room's box) and state now. */
export type ReplayUnitItem = ReplaySpot & { state: ReplayState };
/** items: every punch item in the focus item's unit the viewer may read (absent from an older server). */
export type Replay = { focus: string; unitId: string; room: string; timeZone?: string; spots: ReplaySpot[]; events: ReplayEvent[]; items?: ReplayUnitItem[] };

export type ReplayItem = {
  snag: Pick<Snag, 'issueKey' | 'unitId' | 'room' | 'raisedAt' | 'raisedBy' | 'comebackOf' | 'pinX' | 'pinY' | 'pinOnPlan' | 'source' | 'photoKey' | 'signedAt' | 'signedBy' | 'triage'>;
  audit: AuditEntry[];
  records: StageRecord[];
  rca?: Pick<Rca, 'status' | 'causeClass' | 'recordedAt' | 'recordedBy' | 'confirmedAt' | 'confirmedBy'>;
  plan?: Pick<FixPlan, 'status' | 'approvedAt' | 'approvedBy'>;
  steps: Pick<Step, 'stepId' | 'stepNo' | 'name' | 'limit'>[];
};
export type ReplayOpts = { owner: boolean; nameOf: (actor: string) => string; timeZone?: string };

/** The marker state of a punch item's workflow bucket. */
export const replayState = (bucket: 'open' | 'fixing' | 'verified'): ReplayState => (bucket === 'verified' ? 'proven' : bucket);

/** The chain's keys, first visit first: up through comebackOf to the first visit, then every comeback after it. */
export function chainKeys(snags: Pick<Snag, 'issueKey' | 'comebackOf' | 'raisedAt'>[], focus: string): string[] {
  const by = new Map(snags.map((s) => [s.issueKey, s]));
  let root = by.get(focus);
  if (!root) return [];
  const seen = new Set([root.issueKey]);
  while (root.comebackOf && by.has(root.comebackOf) && !seen.has(root.comebackOf)) {
    root = by.get(root.comebackOf)!;
    seen.add(root.issueKey);
  }
  const out: string[] = [];
  const queue = [root.issueKey];
  while (queue.length) {
    const k = queue.shift()!;
    if (out.includes(k)) continue;
    out.push(k);
    queue.push(...snags.filter((s) => s.comebackOf === k).sort((a, b) => a.raisedAt.localeCompare(b.raisedAt)).map((s) => s.issueKey));
  }
  return out;
}

type Detail = { seq?: number; stepId?: string; causeClass?: string; steps?: number; missing?: number; crewSeen?: number; source?: string; photoKey?: string };

/** "Ray Kim (contractor)" reads as "Ray Kim" in a sentence; the role is in what they did. */
const bare = (name: string) => name.replace(/ \([^)]*\)$/, '') || 'Someone';
const possessive = (name: string) => (name === 'You' ? 'Your' : `${name}'s`);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const RECORDED = new Set(['stage_verified', 'stage_witness_pending', 'stage_headcount_pending', 'quick_fix_recorded']);

/** The latest record of a step made by the time of the entry (a retried step has more than one). */
function recordFor(records: StageRecord[], seq: number, at: string): StageRecord | undefined {
  return records.filter((r) => r.seq === seq && r.recordedAt <= at).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)).at(-1);
}

/** One audit row as an event, or null for rows the replay leaves out (notices, drafts, who pays). */
function eventOf(e: AuditEntry, it: ReplayItem, o: ReplayOpts): Omit<ReplayEvent, 'state'> | null {
  const d = (e.detail ?? {}) as Detail;
  const sn = it.snag;
  const who = bare(o.nameOf(e.actor));
  const base = { at: e.at, issueKey: sn.issueKey };
  const seq = d.seq ?? (e.action.startsWith('quick_fix') ? 1 : undefined);
  const step = seq === undefined ? undefined : it.steps.find((s) => s.stepId === d.stepId) ?? it.steps.find((s) => s.stepNo === seq);
  const n = step?.stepNo ?? seq;
  const named = !o.owner && step?.name ? { name: step.name } : {};
  switch (e.action) {
    case 'raised': {
      // The raise photo rides on the first event, so the model shows what was found before any repair.
      const photo = sn.photoKey ? { photoKey: sn.photoKey } : {};
      if (sn.comebackOf) return { ...base, ...photo, kind: 'came_back', label: `Came back as ${sn.issueKey}, so the spot is open again.` };
      const tenant = d.source === 'tenant' || sn.source === 'tenant';
      const label = o.owner ? (tenant ? `You reported it in the ${sn.room}.` : `The site engineer found it in the ${sn.room} at inspection.`) : `${tenant ? 'The owner' : who} reported it in the ${sn.room}.`;
      return { ...base, ...photo, kind: 'reported', label };
    }
    case 'recheck_passed':
    case 'recheck_not_fixed': {
      const verdict = e.action === 'recheck_passed' ? 'found it fixed' : 'found it not fixed';
      return { ...base, kind: 'rechecked', ...(d.photoKey ? { photoKey: d.photoKey } : {}), label: `${o.owner ? 'The site engineer' : who} checked it again and ${verdict}.` };
    }
    case 'triage_accepted': return { ...base, kind: 'triaged', label: `${o.owner ? 'The site team' : who} accepted it at review.` };
    case 'triage_rejected': return { ...base, kind: 'rejected', label: `${o.owner ? 'The site team' : who} turned it down at review.` };
    case 'rca_confirmed': {
      if (o.owner) return { ...base, kind: 'cause', label: 'The site team confirmed the cause.' };
      const rec = it.audit.find((a) => a.action === 'rca_recorded' && a.at <= e.at);
      const cause = String((rec?.detail as Detail | undefined)?.causeClass ?? '').replace(/_/g, ' ');
      return { ...base, kind: 'cause', label: cause ? `${who} confirmed the cause as ${cause}.` : `${who} confirmed the cause.` };
    }
    case 'plan_approved': {
      const total = it.steps.length || ((it.audit.find((a) => a.action === 'plan_proposed')?.detail as Detail | undefined)?.steps ?? 0);
      const of = total ? ` of ${total} steps` : '';
      return { ...base, kind: 'plan_approved', label: o.owner ? `The site team approved a fix plan${of}.` : `${who} approved a fix plan${of}.` };
    }
    case 'stage_witnessed': return { ...base, kind: 'witnessed', stepNo: n, ...named, label: o.owner ? `The site engineer approved repair step ${n}.` : `${who} approved step ${n}.` };
    case 'stage_witness_rejected': return { ...base, kind: 'rejected', stepNo: n, ...named, label: o.owner ? `The site engineer asked for repair step ${n} again.` : `${who} rejected step ${n}.` };
    case 'stage_rejected': return { ...base, kind: 'rejected', stepNo: n, ...named, label: o.owner ? `Repair step ${n} was outside the limit and is done again.` : `${who} recorded step ${n} outside the limit.` };
    case 'quick_fix_rejected': return { ...base, kind: 'rejected', stepNo: 1, label: o.owner ? 'The site team asked for the fix again.' : `${who} sent the quick fix back.` };
    case 'claim_accepted': return o.owner ? null : { ...base, kind: 'claim', stepNo: n, label: `${who} accepted the crew claim on step ${n}.` };
    case 'claim_sent_back': return o.owner ? null : { ...base, kind: 'claim', stepNo: n, label: `${who} sent the claim on step ${n} back.` };
    case 'close_refused': {
      const m = d.missing ?? 0;
      return { ...base, kind: 'rejected', label: m ? `Jira refused to close it with ${m} step${m === 1 ? '' : 's'} missing.` : 'Jira refused to close it yet.' };
    }
    case 'signed': return { ...base, kind: 'signed', label: `${o.owner ? 'The site engineer' : who} signed it off as proven.` };
  }
  if (!RECORDED.has(e.action) || n === undefined) return null;
  const r = recordFor(it.records, seq!, e.at);
  const crew = o.owner ? undefined : r?.crew ?? d.crewSeen;
  const reading = r?.reading !== undefined ? `${r.reading} ${r.readingUnit ?? ''}`.trim() : undefined;
  const limit = step?.limit ? String(step.limit.value) : undefined;
  const ev = { ...base, kind: 'step_recorded' as const, stepNo: n, ...named, ...(crew ? { crew } : {}), ...(r?.photoKey ? { photoKey: r.photoKey } : {}) };
  if (o.owner) return { ...ev, label: `The contractor recorded repair step ${n}${r?.photoKey ? ' with a photo' : ''}.` };
  const head = crew && crew > 1 ? `${possessive(who)} crew of ${crew} recorded step ${n}` : `${who} recorded step ${n}`;
  const tail = reading ? `: ${reading}${limit ? `, limit ${limit}` : ''}` : '';
  return { ...ev, ...(reading ? { reading } : {}), ...(reading && limit ? { limit } : {}), label: `${upper(head)}${tail}.` };
}

/**
 * The audit rows the chain's own records imply and the stored log lacks (an item stored before the log had them): the
 * raise, the cause, the plan, each recorded step, its video check and claim check, and the sign-off.
 */
export function impliedAudit(it: Pick<ReplayItem, 'snag' | 'audit' | 'records' | 'rca' | 'plan'>): AuditEntry[] {
  const { snag, audit, records, rca, plan } = it;
  const out: AuditEntry[] = [];
  // Counted, not matched by time: a live row's time can differ from its record's by the moments between them.
  const logged = (match: (action: string) => boolean, seq?: number) => audit.filter((a) => match(a.action) && (seq === undefined || ((a.detail as Detail | undefined)?.seq ?? (a.action.startsWith('quick_fix') ? 1 : undefined)) === seq)).length;
  const has = (action: string) => logged((x) => x === action) > 0;
  const add = (at: string | undefined, actor: string | undefined, action: string, detail?: object) => {
    if (at && actor) out.push({ key: `${snag.issueKey}#${at}#implied-${String(out.length).padStart(2, '0')}`, issueKey: snag.issueKey, at, actor, action, detail: { implied: true, ...detail } });
  };
  if (!has('raised')) add(snag.raisedAt, snag.raisedBy, 'raised', snag.comebackOf ? { comebackOf: snag.comebackOf } : {});
  if (rca && !has('rca_recorded')) add(rca.recordedAt, rca.recordedBy, 'rca_recorded', { causeClass: rca.causeClass });
  if (rca?.status === 'confirmed' && !has('rca_confirmed')) add(rca.confirmedAt, rca.confirmedBy, 'rca_confirmed');
  if (plan?.status === 'approved' && !has('plan_approved')) add(plan.approvedAt, plan.approvedBy, 'plan_approved');
  const bySeq = new Map<number, StageRecord[]>();
  for (const r of [...records].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt))) bySeq.set(r.seq, [...(bySeq.get(r.seq) ?? []), r]);
  for (const [seq, rs] of bySeq) {
    const d = (r: StageRecord) => ({ seq, stepId: r.stepId });
    // A reading outside the limit is a record too, logged as stage_rejected.
    const steps = logged((x) => RECORDED.has(x) || x === 'stage_rejected', seq);
    rs.slice(steps).forEach((r) => add(r.recordedAt, r.recordedBy, r.pass === false ? 'stage_rejected' : 'stage_verified', d(r)));
    const seen = rs.filter((r) => r.witnessDecision === 'witnessed');
    seen.slice(logged((x) => x === 'stage_witnessed', seq)).forEach((r) => add(r.witnessAt, r.witnessBy, 'stage_witnessed', d(r)));
    const checked = rs.filter((r) => r.claimDecision);
    checked.slice(logged((x) => x === 'claim_accepted' || x === 'claim_sent_back', seq)).forEach((r) => add(r.claimReviewedAt, r.claimReviewedBy, r.claimDecision === 'accepted' ? 'claim_accepted' : 'claim_sent_back', d(r)));
  }
  if (snag.signedAt && !has('signed')) add(snag.signedAt, snag.signedBy, 'signed');
  return out;
}

const NEXT: Partial<Record<ReplayKind, ReplayState>> = { came_back: 'open', plan_approved: 'fixing', step_recorded: 'fixing', witnessed: 'fixing', signed: 'proven' };

/** The timeline for `focus`: every item on its chain the viewer may see, in time order, each event with the marker's state. */
export function buildReplay(focus: string, items: ReplayItem[], o: ReplayOpts): Replay {
  const raw = items.flatMap((it) => {
    const full = { ...it, audit: [...it.audit, ...impliedAudit(it)] };
    return full.audit.map((e) => ({ e, ev: eventOf(e, full, o) }));
  });
  raw.sort((a, b) => a.e.at.localeCompare(b.e.at) || a.e.key.localeCompare(b.e.key));
  let state: ReplayState = 'open';
  const events: ReplayEvent[] = [];
  for (const { ev } of raw) {
    if (!ev) continue;
    // A proven item stays green until it comes back; a late note on it does not turn it amber.
    const next = NEXT[ev.kind];
    if (next && !(state === 'proven' && next === 'fixing')) state = next;
    events.push({ ...ev, state });
  }
  const f = items.find((i) => i.snag.issueKey === focus)?.snag ?? items[0]?.snag;
  const frac = (n: number | undefined, onPlan?: boolean) => (onPlan || typeof n !== 'number' || !Number.isFinite(n) ? 0.5 : Math.min(1, Math.max(0, n)));
  return {
    focus,
    unitId: f?.unitId ?? '',
    room: f?.room ?? '',
    ...(o.timeZone ? { timeZone: o.timeZone } : {}),
    spots: items.map((i) => ({ issueKey: i.snag.issueKey, room: i.snag.room, x: frac(i.snag.pinX, i.snag.pinOnPlan), y: frac(i.snag.pinY, i.snag.pinOnPlan) })),
    events,
  };
}
