// The video check on a critical step (docs/superpowers/specs/2026-12-18-site-engineer-inspection-design.md).
// Pure rules: the frames the phone keeps, the AI check's mark and reasons, the 24 hour visit clock (worked out when
// read, no scheduled trigger), and the one line each screen shows. The AI never decides; the site engineer does.
import type { InspectReason, Inspection } from './types';

/** The phone keeps this many evenly spaced frames of a video of up to VIDEO_MAX_S seconds. */
export const FRAMES = 6;
export const VIDEO_MAX_S = 30;
/** Each frame: at most this side and this many bytes, JPEG, no EXIF (the phone re-encodes it). */
export const FRAME_PX = 768;
export const FRAME_BYTES = 170_000;
/** The contractor's spoken (or typed) explanation, as text. */
export const TRANSCRIPT_MAX = 1000;
/** Visit findings: up to this many app camera photos and one line. */
export const MAX_FINDING_PHOTOS = 4;
export const NOTE_MAX = 200;
/** A visit is approved or rejected within this many hours. */
export const VISIT_HOURS = 24;

/** The times (seconds) to take the frames at: the middle of each of FRAMES equal parts, so none is the black first frame. */
export function frameTimes(durationS: number, n = FRAMES): number[] {
  const d = Math.max(0, Math.min(durationS, VIDEO_MAX_S));
  return Array.from({ length: n }, (_, i) => Math.round(((i + 0.5) * d * 1000) / n) / 1000);
}

/** The video is in: frames and the explanation arrived. */
export const videoIn = (i: Inspection | undefined): boolean => !!i?.frames?.length;

/** Why he can't approve yet, or undefined: the video is in, and after a visit his findings are too. */
export function approveBlock(i: Inspection | undefined, seq: number): string | undefined {
  if (!videoIn(i)) return `Step ${seq} has no video yet.`;
  if (i!.visit && !i!.findings) return `Record what you saw on the visit to step ${seq} first.`;
  return undefined;
}

/** The visit's due time, from when he chose to visit. */
export const visitDue = (at: string) => new Date(Date.parse(at) + VISIT_HOURS * 3_600_000).toISOString();

/** The 24 hour clock as read now: hours left (rounded down), or late. */
export function visitClock(i: Inspection | undefined, now: string): { dueAt: string; late: boolean; hoursLeft: number } | undefined {
  if (!i?.visit) return undefined;
  const left = Date.parse(i.visit.dueAt) - Date.parse(now);
  return { dueAt: i.visit.dueAt, late: left < 0, hoursLeft: Math.max(0, Math.floor(left / 3_600_000)) };
}

/** The clock in words: "Visit due in 5 h." or "Visit is 3 h late." */
export function clockWords(c: { late: boolean; hoursLeft: number; dueAt: string } | undefined, now: string): string {
  if (!c) return '';
  if (!c.late) return c.hoursLeft < 1 ? 'Visit due within the hour.' : `Visit due in ${c.hoursLeft} h.`;
  const late = Math.max(1, Math.floor((Date.parse(now) - Date.parse(c.dueAt)) / 3_600_000));
  return `Visit is ${late} h late.`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * The model's reasons, cleaned: a frame in range, or a quote that really is in the explanation (a quote it made up is
 * dropped, the reason stays). Short plain text, at most 6.
 */
export function cleanReasons(reasons: unknown, frames: number, transcript: string): InspectReason[] {
  if (!Array.isArray(reasons)) return [];
  const said = norm(transcript);
  const out: InspectReason[] = [];
  for (const x of reasons as Record<string, unknown>[]) {
    const text = String(x?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (text.length < 5) continue;
    const f = Number(x?.frame);
    const quote = String(x?.quote ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
    out.push({ text, ...(Number.isInteger(f) && f >= 1 && f <= frames ? { frame: f } : {}), ...(quote && said.includes(norm(quote)) && norm(quote) ? { quote } : {}) });
    if (out.length >= 6) break;
  }
  return out;
}

/** The frame a reason calls out, when it names one in range: a tap on the reason opens that moment of the video. */
export const reasonFrame = (r: InspectReason, frames: number): number | undefined => (r.frame && r.frame >= 1 && r.frame <= frames ? r.frame : undefined);

/** The note's one line: "AI check: Green. Membrane laps shown at both corners." */
export function markLine(i: Inspection | undefined): string {
  const r = i?.report;
  if (!r) return videoIn(i) ? 'AI check is reading the video.' : '';
  if (r.status === 'error' || !r.mark) return 'AI check could not read the video. Decide on the frames and what he said.';
  const first = r.reasons[0]?.text ?? (r.mark === 'green' ? 'The step looks right.' : 'Something looks off.');
  return `AI check: ${r.mark === 'green' ? 'Green' : 'Suspicious'}. ${first}`;
}

/** What the contractor never sees of a check: the engineer's visit (when, what he saw) and the AI check's report. */
export const HIDDEN_FROM_CONTRACTOR = new Set(['inspect_visit', 'inspect_findings', 'inspect_read_again']);
export function forContractor<R extends { inspection?: Inspection }>(rec: R): R;
export function forContractor<R extends { inspection?: Inspection }>(rec: R | undefined): R | undefined;
export function forContractor<R extends { inspection?: Inspection }>(rec: R | undefined): R | undefined {
  if (!rec?.inspection) return rec;
  const { visit: _v, findings: _f, report: _r, ...rest } = rec.inspection;
  return { ...rec, inspection: rest };
}
/** The item's history as the contractor reads it: no visit rows, and no AI mark on his own video's row. */
export const contractorAudit = <A extends { action: string; detail?: unknown }>(list: A[]): A[] =>
  list.filter((a) => !HIDDEN_FROM_CONTRACTOR.has(a.action)).map((a) => {
    if (a.action !== 'inspect_video_sent' || !a.detail) return a;
    const { mark: _m, ...rest } = a.detail as Record<string, unknown>;
    return { ...a, detail: rest };
  });
/** Every photo key an item's records already hold: step photos, video frames and visit photos, redone attempts too. */
export function usedPhotos(records: { photoKey?: string; inspection?: Inspection }[]): Set<string> {
  const out = new Set<string>();
  for (const r of records) {
    if (r.photoKey) out.add(r.photoKey);
    for (const k of r.inspection?.frames ?? []) out.add(k);
    for (const k of r.inspection?.findings?.photos ?? []) out.add(k);
  }
  return out;
}
/** The site engineer's reason on a rejected critical step (witnessStage writes "Site engineer: <reason>" on the note). */
export const rejectReason = (rec: { witnessDecision?: string; note?: string } | undefined): string | undefined =>
  rec?.witnessDecision === 'rejected' ? /Site engineer: ([^|]+)$/.exec(rec.note ?? '')?.[1]?.trim() || undefined : undefined;
