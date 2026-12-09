// Proof that's hard to fake: who saw the crew on site, and the door code of the unit the photo was taken in.
// Pure rules, no Forge imports.
import type { StageRecord, Step } from './types';
import { sha256Hex } from './photo';
import { personOf } from './sod';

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
 * The sample on a builder's own property: one in five, keyed with the site's stored secret (HMAC-SHA-256), so nobody
 * outside can tell which steps will be counted. Still the same for a punch item and step, so a redo can't re-roll it.
 */
export async function sampleForHeadcount(secret: string, issueKey: string, seq: number): Promise<boolean> {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, enc.encode(`${issueKey}#${seq}#crew`)));
  return ((sig[0] * 2 ** 24 + sig[1] * 2 ** 16 + sig[2] * 2 ** 8 + sig[3]) % 5) === 0;
}

/**
 * Someone other than the recorder (QA or the witness) confirms the crew they saw: on a crew claim over the allowance,
 * or when the step is sampled. Hold points already have the witness's count, so they never need a second one. The
 * record carries the server's sample (headcountSample); a record from before it falls back to the public hash.
 */
export function needsHeadcount(step: Step | undefined, rec: StageRecord | undefined): boolean {
  if (!step || !rec || step.crewMax === undefined || rec.crew === undefined || step.witness) return false;
  return rec.crew > step.crewMax || (rec.headcountSample ?? sampledForHeadcount(rec.issueKey, rec.seq));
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

/** "claimed 5 · headcount 3 · confirmed by QA 3" (headcount: the day's daily headcount). Only ever "claimed" for the contractor. */
export function crewLine(c: CrewSources): string {
  const muster = c.muster === undefined ? '' : c.muster === null ? ' · no headcount' : ` · headcount ${c.muster}`;
  const confirmed = c.confirmed === undefined ? ' · not confirmed' : ` · confirmed by ${c.confirmedBy ?? 'an engineer'} ${c.confirmed}`;
  return `claimed ${c.claimed}${muster}${confirmed}`;
}


/** The facts a signer reads before signing, and the closed card states after: all from the recorded chain, none guessed. */
export type ProofFacts = { steps: number; proven: number; photos: number; witnessed: number; crewConfirmed: number; signerRecordedNone: boolean };

/**
 * Counts what the chain proves. `signer` is the actor about to sign (or who signed): signerRecordedNone is true only
 * when there are recorded steps and the person behind that actor recorded none of them in any role.
 */
export function proofFacts(
  stages: { status: string; record?: Pick<StageRecord, 'photoKey' | 'recordedBy' | 'witnessDecision'>; crew?: CrewSources }[],
  signer?: string,
): ProofFacts {
  const recs = stages.map((s) => s.record).filter((r): r is NonNullable<typeof r> => !!r);
  return {
    steps: stages.length,
    proven: stages.filter((s) => s.status === 'verified').length,
    photos: recs.filter((r) => !!r.photoKey).length,
    witnessed: recs.filter((r) => r.witnessDecision === 'witnessed').length,
    crewConfirmed: stages.filter((s) => s.crew?.confirmed !== undefined).length,
    // The person, not the role: in demo mode one person plays every role, so "recorded none" must compare people.
    signerRecordedNone: !!signer && recs.length > 0 && recs.every((r) => personOf(r.recordedBy) !== personOf(signer)),
  };
}
