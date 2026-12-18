// Claimed vs proven: a contractor's crew and material claim checked against the procedure step's allowance.
// Plain rules on numbers the contractor typed; nothing is counted from photos. Pure, no Forge imports.
import type { StageRecord, Step } from './types';
import { readingPasses } from './limit';

export type ClaimInput = { crew?: unknown; materialQty?: unknown };
export type ClaimCheck =
  | { ok: false; message: string }
  | { ok: true; fields: Pick<StageRecord, 'crew' | 'materialQty' | 'materialUnit' | 'claimFlag' | 'claimReason'> };

const blank = (v: unknown) => v === undefined || v === null || v === '';
/** Two decimals, the precision every screen shows, so what is compared is what people see. */
const round2 = (n: number) => Number(n.toFixed(2));
const trim = (n: number) => String(round2(n));
export const CREW_CAP = 1000;
export const MATERIAL_CAP = 100000;

/**
 * Validates the claim the step asks for and flags it when it is over the allowance. Steps without allowances take nothing.
 * A correction after an engineer sent the claim back is always flagged, so an engineer checks it again.
 */
export function checkClaim(step: Step | undefined, p: ClaimInput, opts: { corrected?: boolean } = {}): ClaimCheck {
  if (!step || (step.crewMax === undefined && !step.material)) return { ok: true, fields: {} };
  const fields: Extract<ClaimCheck, { ok: true }>['fields'] = {};
  const over: string[] = [];
  const all: string[] = [];
  if (step.crewMax !== undefined) {
    const crew = Number(p.crew);
    if (blank(p.crew) || !Number.isInteger(crew) || crew < 1) return { ok: false, message: `Enter the crew on this step (whole people, 1 or more). Allowance ${step.crewMax}.` };
    if (crew > CREW_CAP) return { ok: false, message: `That crew looks wrong. Enter at most ${CREW_CAP} people.` };
    fields.crew = crew;
    const line = `claimed ${crew} crew, allowance ${step.crewMax}`;
    all.push(line);
    if (crew > step.crewMax) over.push(line);
  }
  if (step.material) {
    const m = step.material;
    const raw = Number(p.materialQty);
    if (blank(p.materialQty) || !Number.isFinite(raw) || raw < 0) return { ok: false, message: `Enter the ${m.name.toLowerCase()} used in ${m.unit} (0 or more). Allowance ${m.max} ${m.unit}.` };
    if (raw > MATERIAL_CAP) return { ok: false, message: `That amount looks wrong. Enter at most ${MATERIAL_CAP} ${m.unit}.` };
    const qty = round2(raw);
    fields.materialQty = qty;
    fields.materialUnit = m.unit;
    const line = `claimed ${trim(qty)} ${m.unit} ${m.name.toLowerCase()}, allowance ${m.max} ${m.unit}`;
    all.push(line);
    if (qty > round2(m.max)) over.push(line);
  }
  if (opts.corrected) {
    fields.claimFlag = 'over';
    fields.claimReason = `Corrected after send-back: ${all.join('; ')}`;
  } else if (over.length) {
    const reason = over.join('; ');
    fields.claimFlag = 'over';
    fields.claimReason = reason[0].toUpperCase() + reason.slice(1);
  }
  return { ok: true, fields };
}

/**
 * The record a contractor corrects by numbers only: the engineer sent its claim back and its evidence (photo, room,
 * reading, witness) still stands. Undefined when the step needs a full new recording.
 */
export function numbersOnlyRedo(rec: StageRecord | undefined, step: Step | undefined, room: string): StageRecord | undefined {
  if (!rec || rec.claimDecision !== 'sent_back' || !rec.photoKey) return undefined;
  const evidenceOk = rec.pinRoom === room && (!step?.limit || readingPasses(step.limit, rec.reading)) && rec.witnessDecision !== 'rejected';
  return evidenceOk ? rec : undefined;
}

/** "Enter the crew and material again." for the step's allowances. */
export function numbersOnlyMessage(step: Step | undefined): string {
  const what = step?.crewMax !== undefined && step.material ? 'crew and material' : step?.material ? step.material.name.toLowerCase() : 'crew';
  return `The engineer sent back the numbers only. Enter the ${what} again.`;
}

/**
 * The claim is above the procedure step's allowance (crew or material). Accepting it moves money, so the engineer
 * gives a reason first (src/service/service.ts reviewClaim); a claim flagged only because a witness counted differently
 * keeps the one-tap accept.
 */
export function overAllowance(step: Step | undefined, rec: StageRecord | undefined): boolean {
  if (!step || !rec) return false;
  const crew = rec.crew !== undefined && step.crewMax !== undefined && rec.crew > step.crewMax;
  const mat = rec.materialQty !== undefined && !!step.material && round2(rec.materialQty) > round2(step.material.max);
  return crew || mat;
}

/** A flagged claim still waiting for the engineer (accepted or sent back clears it). */
export const claimPending = (r: StageRecord | undefined): boolean => !!r && r.claimFlag === 'over' && !r.claimDecision;

/**
 * The witness's own count of the crew on a witnessed step with a crew allowance. When it differs from the
 * contractor's claim the claim is flagged for an engineer, like a claim over the allowance. Other steps take nothing.
 */
export function witnessHeadcount(step: Step | undefined, rec: StageRecord, crewSeen: unknown): { ok: false; message: string } | { ok: true; fields: Pick<StageRecord, 'witnessCrew' | 'claimFlag' | 'claimReason'> } {
  if (step?.crewMax === undefined || rec.crew === undefined) return { ok: true, fields: {} };
  const seen = Number(crewSeen);
  if (blank(crewSeen)) return { ok: false, message: 'Enter the crew you saw on this step.' };
  if (!Number.isInteger(seen) || seen < 0 || seen > CREW_CAP) return { ok: false, message: `Enter the crew you saw as whole people (0 to ${CREW_CAP}).` };
  if (seen === rec.crew) return { ok: true, fields: { witnessCrew: seen } };
  const line = `Site engineer saw ${seen} crew, contractor claimed ${rec.crew}`;
  return { ok: true, fields: { witnessCrew: seen, claimFlag: 'over', claimReason: rec.claimFlag === 'over' && rec.claimReason ? `${line}; ${rec.claimReason[0].toLowerCase()}${rec.claimReason.slice(1)}` : line } };
}

/**
 * The claim buttons say exactly what the tap does on the open pay app (amounts from the bill rules, never worked out
 * here). Accept pays the crew seen on site and the over-allowance piece; crew not seen stays held until crew evidence.
 * Send back holds both. "Accept: pays 3 seen, $320 over allowance; $640 stays held until crew evidence".
 */
export function claimLabels(row: { claimed: number; unit: string; seen?: number } | undefined, rel: { amount: number; held?: number } | undefined, fmt: (n: number) => string): { accept: string; sendBack: string } {
  const partSeen = row && row.seen !== undefined && row.seen < row.claimed;
  const pays = [partSeen ? `${row.seen} seen` : '', rel && rel.amount > 0 ? `${fmt(rel.amount)} over allowance` : ''].filter(Boolean);
  const held = rel?.held ?? 0;
  const keep = held > 0 ? `${fmt(held)} stays held until crew evidence` : partSeen ? `${row.claimed - row.seen!} not seen stay held` : '';
  const accept = pays.length ? `Accept: pays ${pays.join(', ')}${keep ? `; ${keep}` : ''}` : `Accept ${row ? `${row.claimed} ${row.unit}` : 'the claim'}`;
  const all = (rel?.amount ?? 0) + held;
  return { accept, sendBack: all > 0 ? `Send back: ${fmt(Number(all.toFixed(2)))} stays held` : 'Send back' };
}
