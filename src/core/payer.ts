// Who pays, from the confirmed cause. Fixed table, no model. Indicative, not a quote, not legal advice.
import type { CauseClass, PayerDraft } from './types';

export function draftPayer(input: {
  issueKey: string;
  causeClass: CauseClass;
  snagWoId: string;
  snagContractor?: string;
  causedByWo?: string;
  causedByContractor?: string;
  /** The closed item this one came back after: noted in the draft; the table still decides who pays. */
  comebackOf?: string;
  now: string;
}): { ok: true; draft: PayerDraft } | { ok: false; error: string } {
  const r = fromTable(input);
  if (r.ok && input.comebackOf) r.draft.explanation = `${r.draft.explanation} Comeback of ${input.comebackOf}.`;
  return r;
}

function fromTable(input: Parameters<typeof draftPayer>[0]): { ok: true; draft: PayerDraft } | { ok: false; error: string } {
  const base = { issueKey: input.issueKey, basis: input.causeClass, status: 'draft' as const, draftedAt: input.now };
  switch (input.causeClass) {
    case 'workmanship':
      return {
        ok: true,
        draft: {
          ...base,
          payerKind: 'fixer_own_cost',
          payer: `${input.snagWoId}${input.snagContractor ? ` (${input.snagContractor})` : ''}`,
          payerWoId: input.snagWoId,
          explanation: 'Workmanship defect: the contractor who did the work fixes it at its own cost.',
        },
      };
    case 'other_trade':
      if (!input.causedByWo) return { ok: false, error: 'Cause is other trade but no causing work order was recorded.' };
      return {
        ok: true,
        draft: {
          ...base,
          payerKind: 'back_charge',
          payer: `${input.causedByWo}${input.causedByContractor ? ` (${input.causedByContractor})` : ''}`,
          payerWoId: input.causedByWo,
          explanation: 'Another trade caused it: the fix is back-charged to the work order that caused the damage.',
        },
      };
    case 'design':
      return { ok: true, draft: { ...base, payerKind: 'paid_variation', payer: 'Owner (DemoDev)', explanation: 'Design cause: the owner pays it as a variation.' } };
    case 'material':
      return { ok: true, draft: { ...base, payerKind: 'supplier_claim', payer: 'Material supplier', explanation: 'Material defect: claim against the supplier.' } };
    case 'no_defect':
      return { ok: true, draft: { ...base, payerKind: 'requester_cost', payer: 'Requester', explanation: 'No defect found: any visit cost stays with whoever raised it.' } };
    default:
      return { ok: false, error: 'Unknown cause class' };
  }
}
