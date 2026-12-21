// Photo read: what the phone, the panel, Rovo and the Auditor share (docs/photo-look-contract.md). Pure, no Forge.
// Google's open Gemma 4 on Cloudflare Workers AI reads the spot the engineer pointed at; the answer is a suggestion
// that QA confirms at triage. Rovo never sees the image: it reads this stored result.
import { fixerName } from './fixer';
import type { Discipline } from './types';

/** Issue property the trigger writes as the app; the phone polls it, the panel and Rovo read it. */
export const LOOK_PROPERTY = 'handoverlens.look';
/** A comment that starts with this answers the open question (the phone posts it; the comment trigger runs the next round). */
export const ANSWER_PREFIX = 'SmartSnagFix answer:';
/** The phone's own crop around the pin (MediaPipe), sent before the frame. */
export const CROP_FILE = 'crop.jpg';
export const MAX_LOOK_ROUNDS = 3;
/** A pending look older than this is taken as lost (the trigger died) and may start again. */
export const PENDING_STALE_MS = 90_000;
export const LOOK_SOURCE_NOTE = "Read by Google's open Gemma 4 model on Cloudflare Workers AI (Mistral Small 3.1 if Gemma is busy). Rovo did not see the image. A suggestion: the site engineer confirms the trade at review.";

export type LookStatus = 'pending' | 'ready' | 'error';
export type PhotoLook = {
  round: number;
  seen: string;
  /** A fixer trade key (plumber, mold-water, ...), or '' before the first reading. */
  trade: string;
  hazard: boolean;
  question: string | null;
  answers: { q: string; a: string }[];
  status: LookStatus;
  model: string;
  at: string;
  /** Calls made for this round (one retry after a failure). */
  tries?: number;
  /** What the model saw in round 1: the phone's crop, or the frame cut around the pin. */
  from?: 'crop' | 'frame';
  /** Why it is in error, in plain words for the phone. */
  error?: string;
  /** Timing, for the latency log: when the trigger started this round, and the Worker's model time (both models). */
  startedAt?: string;
  modelMs?: number;
  /** Where the defect is on the raise photo (fractions of it), when a reader gives one. Drawn only if lookRegion passes it. */
  region?: Region;
};
export type Region = { x: number; y: number; w: number; h: number };

/** The read's outline, only when it is ready and the box sits wholly on the photo: no outline beats a wrong one. */
export function lookRegion(l: Pick<PhotoLook, 'status' | 'region'> | undefined): Region | undefined {
  const r = l?.status === 'ready' ? l.region : undefined;
  if (!r || ![r.x, r.y, r.w, r.h].every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  return r.x >= 0 && r.y >= 0 && r.w > 0 && r.h > 0 && r.x + r.w <= 1 && r.y + r.h <= 1 ? r : undefined;
}

/** The Worker's answer for one round, as /look returns it. */
export type LookReply = { seen: string; trade: string; hazard: boolean; question: string | null; confidence: number; model: string; ms?: number };

const TO_DISCIPLINE: Record<string, Discipline> = {
  plumber: 'plumbing', 'mold-water': 'plumbing', electrician: 'electrical', hvac: 'mechanical', 'structural-engineer': 'structural',
  roofer: 'architectural', 'general-contractor': 'architectural', 'drywall-painter': 'architectural',
};
/** The SmartSnagFix discipline QA picks at triage, from the look's fixer trade. Water first: mold-water is plumbing. */
export const lookDiscipline = (trade: string): Discipline | undefined => TO_DISCIPLINE[trade];
/** "drywall and painting", "licensed electrician": the trade in plain words. */
export const lookTradeWords = (trade: string) => fixerName(trade)?.tradeLabel ?? '';

/** The answer text of a comment, or undefined when the comment is not an answer. */
export function answerOf(comment: string): string | undefined {
  const t = String(comment ?? '').trim();
  if (!t.toLowerCase().startsWith(ANSWER_PREFIX.toLowerCase())) return undefined;
  const a = t.slice(ANSWER_PREFIX.length).trim().slice(0, 600);
  return a.length ? a : undefined;
}

/** The final suggestion: a ready reading with nothing left to ask (or the last round). Triage takes it as the prefill. */
export const lookSettled = (l: PhotoLook | undefined): l is PhotoLook => !!l && l.status === 'ready' && (!l.question || l.round >= MAX_LOOK_ROUNDS);

/** Whether round 1 should start now: nothing yet, a lost pending, or one retry after an error. */
export function shouldStartLook(l: PhotoLook | undefined, nowMs: number): boolean {
  if (!l) return true;
  if (l.round !== 1) return false;
  if (l.status === 'pending') return nowMs - Date.parse(l.at) > PENDING_STALE_MS;
  return l.status === 'error' && (l.tries ?? 1) < 2;
}

/** Whether an answer can run the next round: a ready reading with an open question and rounds left. */
export function canAnswer(l: PhotoLook | undefined): l is PhotoLook {
  return !!l && l.status === 'ready' && !!l.question && l.round < MAX_LOOK_ROUNDS;
}

/** The look in one line for the phone card and My reports: "HL-61: <seen> <Trade>. <question>". */
export function lookLine(issueKey: string, l: PhotoLook): string {
  if (l.status === 'pending') return `${issueKey}: Reading the photo`;
  if (l.status === 'error' && !l.seen) return `${issueKey}: The photo could not be read.`;
  const trade = lookTradeWords(l.trade);
  return [`${issueKey}: ${l.seen}`, trade ? `${trade[0].toUpperCase()}${trade.slice(1)}.` : '', l.question ?? ''].filter(Boolean).join(' ');
}
