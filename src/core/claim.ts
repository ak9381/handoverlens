// Claimed vs proven: a contractor's crew and material claim checked against the procedure step's allowance.
// Plain rules on numbers the contractor typed; nothing is counted from photos. Pure, no Forge imports.
import type { StageRecord, Step } from './types';

export type ClaimInput = { crew?: unknown; materialQty?: unknown };
export type ClaimCheck =
  | { ok: false; message: string }
  | { ok: true; fields: Pick<StageRecord, 'crew' | 'materialQty' | 'materialUnit' | 'claimFlag' | 'claimReason'> };

const blank = (v: unknown) => v === undefined || v === null || v === '';
const trim = (n: number) => String(Number(n.toFixed(2)));

/** Validates the claim the step asks for and flags it when it is over the allowance. Steps without allowances take nothing. */
export function checkClaim(step: Step | undefined, p: ClaimInput): ClaimCheck {
  if (!step || (step.crewMax === undefined && !step.material)) return { ok: true, fields: {} };
  const fields: Extract<ClaimCheck, { ok: true }>['fields'] = {};
  const over: string[] = [];
  if (step.crewMax !== undefined) {
    const crew = Number(p.crew);
    if (blank(p.crew) || !Number.isInteger(crew) || crew < 1) return { ok: false, message: `Enter the crew on this step (whole people, 1 or more). Allowance ${step.crewMax}.` };
    fields.crew = crew;
    if (crew > step.crewMax) over.push(`claimed ${crew} crew, allowance ${step.crewMax}`);
  }
  if (step.material) {
    const m = step.material;
    const qty = Number(p.materialQty);
    if (blank(p.materialQty) || !Number.isFinite(qty) || qty < 0) return { ok: false, message: `Enter the ${m.name.toLowerCase()} used in ${m.unit} (0 or more). Allowance ${m.max} ${m.unit}.` };
    fields.materialQty = qty;
    fields.materialUnit = m.unit;
    if (qty > m.max) over.push(`claimed ${trim(qty)} ${m.unit} ${m.name.toLowerCase()}, allowance ${m.max} ${m.unit}`);
  }
  if (over.length) {
    const reason = over.join('; ');
    fields.claimFlag = 'over';
    fields.claimReason = reason[0].toUpperCase() + reason.slice(1);
  }
  return { ok: true, fields };
}

/** A flagged claim still waiting for the engineer (accepted or sent back clears it). */
export const claimPending = (r: StageRecord | undefined): boolean => !!r && r.claimFlag === 'over' && !r.claimDecision;
