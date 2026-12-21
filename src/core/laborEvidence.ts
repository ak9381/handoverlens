// "Show the workers": when the bill withholds labor because fewer workers were counted on site than the crew claimed,
// the contractor may show who worked (photos of the crew at work, their names, a sign-in sheet or gate log, a note),
// and the site engineer (QA) reviews it. The billing rule never changes (labor per person-day is the lower of the crew
// claimed and the headcount, src/core/muster.ts); an accepted review corrects that day's headcount, at most up to the
// crew claimed, as an edit of the muster that keeps the earlier count. A rejection keeps the money withheld and says
// why; the contractor may send again. Pure, no Forge imports.
import { siteDay, type LabourDay, type Muster, type MusterEdit } from './muster';

export const EVIDENCE_PHOTOS_MAX = 3;
export const EVIDENCE_NOTE_MAX = 300;
export const EVIDENCE_NAMES_MAX = 50;
/** Submissions kept per work order and day: a contractor sending again after a refusal, many times, stays bounded. */
export const EVIDENCE_PER_DAY = 10;

/** other_day: its capture date is not the day asked about. no_date: it carries no capture time. */
export type PhotoMark = 'other_day' | 'no_date';
export type EvidencePhoto = { key: string; sha: string; capturedAt?: string; mark?: PhotoMark };
export type EvidenceStatus = 'waiting' | 'accepted' | 'rejected';
export type LaborEvidence = {
  id: string;
  /** Workers not seen on site when it was sent. */
  notSeen: number;
  photos: EvidencePhoto[];
  /** A photo of the sign-in sheet or gate log. */
  sheet?: EvidencePhoto;
  names: string[];
  note?: string;
  /** The contractor's actor id: never shown, only used so the sender never reviews it. */
  by: string;
  at: string;
  channel: 'portal' | 'phone' | 'app';
  status: EvidenceStatus;
  review?: { by: string; at: string; reason: string; accepted?: number };
};

/** What the bill line, the contractor and Rovo see of one submission: no actor ids. The reviewer is always QA. */
export type EvidenceView = Omit<LaborEvidence, 'by' | 'review'> & { review?: { at: string; reason: string; accepted?: number; by: 'QA' } };

/** "Dec 8" for a site day. */
export const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const workers = (n: number) => `${n} crew`;

/** The ask the contractor reads: "2 workers not seen on site on Dec 8. Show who worked." */
export const askText = (notSeen: number, day: string) => `${workers(notSeen)} not seen on site on ${shortDay(day)}. Show who worked.`;

/** The photo's mark: its capture date (in the site's time zone) must be the day asked about. */
export function photoMark(capturedAt: string | undefined, day: string, timeZone = 'UTC'): PhotoMark | undefined {
  if (!capturedAt || Number.isNaN(Date.parse(capturedAt))) return 'no_date';
  return siteDay(capturedAt, timeZone) === day ? undefined : 'other_day';
}
export const MARK_TEXT: Record<PhotoMark, string> = { other_day: 'taken on another day', no_date: 'no capture date' };

/** Names typed or sent: a list or one string split on commas and line breaks, each at most 40 letters. */
export function evidenceNames(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,\n]/) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of list) {
    const n = String(x ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (n && !seen.has(n.toLowerCase())) {
      seen.add(n.toLowerCase());
      out.push(n);
    }
  }
  return out.slice(0, EVIDENCE_NAMES_MAX);
}

/** What the contractor sends, checked before any photo is stored. */
export function checkEvidence(p: { names?: unknown; note?: unknown; photos: number; sheet: boolean }, ask: { notSeen: number; claimed: number; waiting: boolean }): { ok: true; names: string[]; note?: string } | { ok: false; message: string } {
  if (ask.notSeen <= 0) return { ok: false, message: 'Every crew member claimed that day was seen on site. Nothing to show.' };
  if (ask.waiting) return { ok: false, message: 'Your evidence for that day is waiting on the site engineer. You can send more after the review.' };
  if (p.photos < 1) return { ok: false, message: 'Add at least one photo of the crew at work that day.' };
  if (p.photos > EVIDENCE_PHOTOS_MAX) return { ok: false, message: `Send at most ${EVIDENCE_PHOTOS_MAX} crew photos.` };
  const names = evidenceNames(p.names);
  if (!names.length) return { ok: false, message: 'Name the crew who were on site that day.' };
  if (names.length > ask.claimed) return { ok: false, message: `You named ${names.length} crew; the crew claimed that day was ${ask.claimed}.` };
  const note = String(p.note ?? '').replace(/\s+/g, ' ').trim();
  if (note.length > EVIDENCE_NOTE_MAX) return { ok: false, message: `Keep the note to ${EVIDENCE_NOTE_MAX} characters.` };
  return { ok: true, names, ...(note ? { note } : {}) };
}

/** The muster with one more submission (the oldest drops off once a day holds EVIDENCE_PER_DAY). */
export function addEvidence(m: Muster, ev: LaborEvidence): Muster {
  return { ...m, evidence: [...(m.evidence ?? []), ev].slice(-EVIDENCE_PER_DAY) };
}

/**
 * Who may review: the developer's site engineer (QA). Never a contractor, never someone who recorded a step with crew
 * that day, never the sender. Undefined when allowed.
 */
export function reviewProblem(v: { actorId: string; role: string; persona: string }, recorders: string[], ev: Pick<LaborEvidence, 'by'>): string | undefined {
  if (v.persona === 'contractor' || v.role === 'contractor') return "A contractor can't review crew evidence. The site engineer reviews it.";
  if (v.persona !== 'developer' || v.role !== 'qa') return 'The site engineer reviews crew evidence. Switch to Site engineer.';
  if (ev.by === v.actorId) return 'You sent this evidence, so someone else reviews it.';
  if (recorders.includes(v.actorId)) return 'You recorded a step with crew that day, so someone else reviews it.';
  return undefined;
}

export type Decision = { decision: unknown; accepted?: unknown; reason?: unknown; by: string; at: string };

/**
 * The review on the muster. Accept raises the day's headcount by the accepted number, never above the crew claimed
 * that day (an over-claim is capped), and keeps the earlier count in its edits with the evidence id, the reviewer and
 * the reason. Reject needs a reason; the headcount stays.
 */
export function decideEvidence(m: Muster, id: string, d: Decision, claimed: number): { ok: true; muster: Muster; accepted?: number } | { ok: false; message: string; code: 'VALIDATION' | 'NOT_FOUND' | 'INVALID_STATE' } {
  const list = m.evidence ?? [];
  const ev = list.find((e) => e.id === id);
  if (!ev) return { ok: false, code: 'NOT_FOUND', message: 'No such crew evidence for that day.' };
  if (ev.status !== 'waiting') return { ok: false, code: 'INVALID_STATE', message: `This evidence was already ${ev.status}.` };
  const reason = String(d.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, EVIDENCE_NOTE_MAX);
  const put = (e: LaborEvidence) => list.map((x) => (x.id === id ? e : x));
  if (d.decision === 'reject') {
    if (reason.length < 3) return { ok: false, code: 'VALIDATION', message: 'Say why the evidence is not enough. The contractor reads it.' };
    return { ok: true, muster: { ...m, evidence: put({ ...ev, status: 'rejected', review: { by: d.by, at: d.at, reason } }) } };
  }
  if (d.decision !== 'accept') return { ok: false, code: 'VALIDATION', message: 'decision must be accept or reject.' };
  const room = Math.max(0, claimed - m.headcount);
  if (!room) return { ok: false, code: 'INVALID_STATE', message: 'The crew count already covers the crew claimed that day.' };
  const asked = d.accepted === undefined || d.accepted === null || d.accepted === '' ? room : Number(d.accepted);
  if (!Number.isInteger(asked) || asked < 1) return { ok: false, code: 'VALIDATION', message: 'Enter how many more crew the evidence shows, a whole number of 1 or more.' };
  const accepted = Math.min(asked, room);
  const why = reason || `Accepted on the crew evidence sent ${shortDay(ev.at.slice(0, 10))}.`;
  const before: MusterEdit = { headcount: m.headcount, ...(m.names ? { names: m.names } : {}), by: m.recordedBy, at: m.recordedAt, ...(m.evidenceIds ? { evidenceIds: m.evidenceIds } : {}), ...(m.reason ? { reason: m.reason } : {}) };
  return {
    ok: true,
    accepted,
    muster: { ...m, headcount: m.headcount + accepted, recordedBy: d.by, recordedAt: d.at, evidenceIds: [id], reason: why, edits: [...(m.edits ?? []), before], evidence: put({ ...ev, status: 'accepted', review: { by: d.by, at: d.at, reason: why, accepted } }) },
  };
}

/** The submissions as the bill line shows them: actor ids out, the reviewer named by role. */
export function evidenceViews(list: LaborEvidence[] = []): EvidenceView[] {
  return list.map(({ by: _by, review, ...e }) => ({ ...e, ...(review ? { review: { at: review.at, reason: review.reason, ...(review.accepted !== undefined ? { accepted: review.accepted } : {}), by: 'QA' as const } } : {}) }));
}

export type AskState = 'open' | 'waiting' | 'rejected';
/** One evidence request: a labor day with workers not seen on site. */
export type LaborAsk = { woId: string; day: string; notSeen: number; claimed: number; withheld?: number; currency: string; state: AskState; reason?: string; evidenceId?: string; issueKeys: string[]; text: string };

/** The day's request state from its latest submission: none or partly accepted is open again. */
export function askState(list: EvidenceView[] = []): { state: AskState; reason?: string; evidenceId?: string } {
  const last = list[list.length - 1];
  if (last?.status === 'waiting') return { state: 'waiting', evidenceId: last.id };
  if (last?.status === 'rejected') return { state: 'rejected', reason: last.review?.reason, evidenceId: last.id };
  return { state: 'open' };
}

/** Every labor day of a work order with workers not seen on site, with the amount the rule withholds for them. */
export function laborAsks(woId: string, days: LabourDay[], labourRate: number | undefined, currency: string): LaborAsk[] {
  return days
    .filter((d) => !d.noMuster && d.notSeen > 0)
    .map((d) => ({
      woId,
      day: d.day,
      notSeen: d.notSeen,
      claimed: d.claimed,
      ...(labourRate !== undefined ? { withheld: Number((d.notSeen * labourRate).toFixed(2)) } : {}),
      currency,
      ...askState(d.evidence),
      issueKeys: [...new Set(d.steps.map((s) => s.issueKey))],
      text: askText(d.notSeen, d.day),
    }));
}

/**
 * The trail in one sentence, for the billing engineer and Rovo: what is missing, waiting, refused or accepted.
 * Empty when nobody is withheld for workers not seen and no evidence was ever sent.
 */
export function evidenceLine(d: Pick<LabourDay, 'day' | 'notSeen' | 'evidence'>): string {
  const list = d.evidence ?? [];
  const last = list[list.length - 1];
  const acc = list.filter((e) => e.status === 'accepted');
  const accepted = acc.length ? `The site engineer accepted ${workers(acc.reduce((n, e) => n + (e.review?.accepted ?? 0), 0))} on the crew evidence (${acc.map((e) => e.review?.reason).join('; ')}).` : '';
  if (!d.notSeen) return accepted;
  const now = !last || last.status === 'accepted'
    ? `${workers(d.notSeen)} not seen on site on ${shortDay(d.day)}; no evidence from the contractor yet (photos of the crew at work that day and the crew's names), so it stays held.`
    : last.status === 'waiting'
      ? `${workers(d.notSeen)} not seen on site on ${shortDay(d.day)}; the contractor's evidence is waiting on the site engineer's review.`
      : `${workers(d.notSeen)} not seen on site on ${shortDay(d.day)}; the site engineer rejected the evidence: ${last.review?.reason}. It stays held until the contractor sends more.`;
  return [accepted, now].filter(Boolean).join(' ');
}
