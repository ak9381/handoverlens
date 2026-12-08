// Proof that's hard to fake: who saw the crew on site, and the door code of the unit the photo was taken in.
// Pure rules, no Forge imports.
import type { StageRecord, Step } from './types';
import { sha256Hex } from './photo';

/** FNV-1a with a murmur finish (similar keys like HL-1#2 and HL-1#3 land far apart). Stable; not for secrets. */
function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * One in five claimed steps is sampled for a headcount. Keyed by punch item and step, not the attempt, so recording a
 * step again can't re-roll it.
 */
export function sampledForHeadcount(issueKey: string, seq: number): boolean {
  return fnv(`${issueKey}#${seq}#crew`) % 5 === 0;
}

/**
 * Someone other than the recorder (QA or the witness) confirms the crew they saw: on a crew claim over the allowance,
 * or when the step is sampled. Hold points already have the witness's count, so they never need a second one.
 */
export function needsHeadcount(step: Step | undefined, rec: StageRecord | undefined): boolean {
  if (!step || !rec || step.crewMax === undefined || rec.crew === undefined || step.witness) return false;
  return rec.crew > step.crewMax || sampledForHeadcount(rec.issueKey, rec.seq);
}

/** Waiting for that confirmation. */
export const headcountPending = (step: Step | undefined, rec: StageRecord | undefined): boolean => needsHeadcount(step, rec) && !rec?.headcountBy;

// Door codes: 6 characters without look-alikes (no 0/O, 1/I/L), printed on each unit's door.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const DOOR_CODE_LENGTH = 6;

/** The door code of one unit: a keyed hash of the unit with the site's secret, so it can't be worked out without it. */
export async function doorCode(secret: string, scope: string, unitId: string): Promise<string> {
  const hex = await sha256Hex(new TextEncoder().encode(`${secret}|${scope}|${unitId}`) as Uint8Array<ArrayBuffer>);
  let out = '';
  for (let i = 0; i < DOOR_CODE_LENGTH; i++) out += ALPHABET[parseInt(hex.slice(i * 4, i * 4 + 4), 16) % ALPHABET.length];
  return out;
}

/** What a person typed or scanned: upper case, spaces and dashes dropped. */
export const cleanDoorCode = (v: unknown): string => String(v ?? '').toUpperCase().replace(/[\s-]/g, '').slice(0, 32);

/**
 * The crew on one recorded step, by source: what the contractor claimed, what the day's muster counted (null: no muster
 * that day; absent: musters are off) and what someone who did not record the step confirmed, with their role.
 */
export type CrewSources = { claimed: number; muster?: number | null; confirmed?: number; confirmedBy?: string };

/** "claimed 5 · muster 3 · confirmed by QA 3". The contractor's number is only ever "claimed". */
export function crewLine(c: CrewSources): string {
  const muster = c.muster === undefined ? '' : c.muster === null ? ' · no muster' : ` · muster ${c.muster}`;
  const confirmed = c.confirmed === undefined ? ' · not confirmed' : ` · confirmed by ${c.confirmedBy ?? 'an engineer'} ${c.confirmed}`;
  return `claimed ${c.claimed}${muster}${confirmed}`;
}

