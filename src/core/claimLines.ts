// Claimed vs proven, read side: one line per plan step whose crew or material claim went over the procedure's
// allowance, with the engineer's decision. Used by the list-claims action and the gate snapshot. Pure, no Forge imports.
import type { Citation } from './types';
import { citationFor, stageStatuses, type GateInput } from './gate';

export type ClaimStatus = 'waiting' | 'accepted' | 'sent_back';
export type ClaimLine = {
  seq: number;
  stepName?: string;
  /** "claimed 5 crew, allowance 2" (both numbers come from the record and the procedure, never from photos). */
  claimed: string;
  crew?: number;
  crewAllowance?: number;
  materialQty?: number;
  materialUnit?: string;
  materialAllowance?: number;
  status: ClaimStatus;
  recordedAt: string;
  reviewedBy?: string;
  reason?: string;
  citation?: Citation;
};

/** Latest attempt per active step only: a claim sent back and recorded again within the allowance drops off. */
export function claimLines(input: GateInput): ClaimLine[] {
  return stageStatuses(input).flatMap(({ seq, record: r, step }) => {
    if (!r || r.claimFlag !== 'over') return [];
    const why = r.claimReason || 'Claim over the allowance';
    const status: ClaimStatus = r.claimDecision === 'accepted' ? 'accepted' : r.claimDecision === 'sent_back' ? 'sent_back' : 'waiting';
    const line: ClaimLine = { seq, stepName: step?.name, claimed: why[0].toLowerCase() + why.slice(1), status, recordedAt: r.recordedAt, citation: citationFor(input.procedure, step) };
    if (r.crew !== undefined) Object.assign(line, { crew: r.crew, crewAllowance: step?.crewMax });
    if (r.materialQty !== undefined) Object.assign(line, { materialQty: r.materialQty, materialUnit: r.materialUnit, materialAllowance: step?.material?.max });
    if (status !== 'waiting') Object.assign(line, { reviewedBy: r.claimReviewedBy, reason: r.claimNote });
    return [line];
  });
}
