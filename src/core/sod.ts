// Separation of duties. In demo mode one person plays all four roles, so an actor is person + role.
import type { Role } from './types';

export function actorId(accountId: string, role: Role, demoMode: boolean): string {
  return demoMode ? `${accountId}:${role}` : accountId;
}

const ROLE_SUFFIX = /:(qa|contractor|approver|witness)$/;

/** The person behind an actor id. Atlassian account ids can contain ':' (e.g. 712020:5f49…), so only a trailing role is stripped. */
export function personOf(actor: string | undefined): string {
  return (actor || '').replace(ROLE_SUFFIX, '');
}

export function roleOf(actor: string | undefined): string | undefined {
  return ROLE_SUFFIX.exec(actor || '')?.[1];
}

export function sameActor(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && a === b;
}

export type SodCheck = { ok: true } | { ok: false; message: string };

export const canConfirmRca = (actor: string, recordedBy: string): SodCheck =>
  sameActor(actor, recordedBy) ? { ok: false, message: 'You recorded this cause, so someone else has to confirm it.' } : { ok: true };

export const canApprovePlan = (actor: string, proposedBy: string): SodCheck =>
  sameActor(actor, proposedBy) ? { ok: false, message: 'You proposed this plan, so a different engineer has to approve it.' } : { ok: true };

export const canWitness = (actor: string, recordedBy: string): SodCheck =>
  sameActor(actor, recordedBy) ? { ok: false, message: 'You recorded this step, so another site engineer inspects it.' } : { ok: true };

export function signerConflicts(signer: string, parties: { raisedBy?: string; rcaRecordedBy?: string; planApprovedBy?: string; stageRecorders: string[] }): string[] {
  // Raising the item is not work on the fix: the site engineer who raised it is the one who checks it is closed.
  const out: string[] = [];
  if (sameActor(signer, parties.rcaRecordedBy)) out.push('you recorded the root cause');
  if (sameActor(signer, parties.planApprovedBy)) out.push('you approved the fix plan');
  if (parties.stageRecorders.some((r) => sameActor(signer, r))) out.push('you recorded a stage');
  return out;
}
