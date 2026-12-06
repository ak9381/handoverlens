// Separation of duties. In demo mode one person plays all four roles, so an actor is person + role.
import type { Role } from './types';

export function actorId(accountId: string, role: Role, demoMode: boolean): string {
  return demoMode ? `${accountId}:${role}` : accountId;
}

export function personOf(actor: string | undefined): string {
  return (actor || '').split(':')[0];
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
  sameActor(actor, recordedBy) ? { ok: false, message: 'You recorded this stage, so someone else has to witness it.' } : { ok: true };

export function signerConflicts(signer: string, parties: { raisedBy?: string; rcaRecordedBy?: string; planApprovedBy?: string; stageRecorders: string[] }): string[] {
  const out: string[] = [];
  if (sameActor(signer, parties.raisedBy)) out.push('you raised this snag');
  if (sameActor(signer, parties.rcaRecordedBy)) out.push('you recorded the root cause');
  if (sameActor(signer, parties.planApprovedBy)) out.push('you approved the fix plan');
  if (parties.stageRecorders.some((r) => sameActor(signer, r))) out.push('you recorded a stage');
  return out;
}
