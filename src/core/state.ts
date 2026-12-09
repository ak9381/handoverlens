// Snag state machine (doc 05). Jira status stays To Do / In Progress / Done.
import type { SnagState } from './types';

export type SnagAction =
  | 'recordRca'
  | 'confirmRca'
  | 'returnRca'
  | 'noDefect'
  | 'proposePlan'
  | 'approvePlan'
  | 'returnPlan'
  | 'recordStage'
  | 'witnessStage'
  | 'reviewClaim'
  | 'sign'
  | 'close';

const TABLE: Record<SnagAction, SnagState[]> = {
  recordRca: ['raised'],
  confirmRca: ['rca_recorded'],
  returnRca: ['rca_recorded'],
  noDefect: ['raised', 'rca_recorded'],
  proposePlan: ['raised', 'rca_recorded', 'rca_confirmed'],
  approvePlan: ['rca_confirmed'],
  returnPlan: ['rca_confirmed'],
  recordStage: ['plan_approved', 'in_progress'],
  witnessStage: ['plan_approved', 'in_progress', 'chain_complete'],
  reviewClaim: ['plan_approved', 'in_progress', 'chain_complete'],
  sign: ['chain_complete'],
  close: ['signed'],
};

const NEXT: Partial<Record<SnagAction, SnagState>> = {
  recordRca: 'rca_recorded',
  confirmRca: 'rca_confirmed',
  returnRca: 'raised',
  noDefect: 'no_defect',
  approvePlan: 'plan_approved',
  sign: 'signed',
  close: 'closed',
};

export function canDo(state: SnagState, action: SnagAction): boolean {
  return TABLE[action].includes(state);
}

/** Next state for an action, or null if not allowed. Stage actions depend on the gate, see afterStageChange. */
export function nextState(state: SnagState, action: SnagAction): SnagState | null {
  if (!canDo(state, action)) return null;
  return NEXT[action] ?? state;
}

/** After a stage is recorded or witnessed: complete chain -> chain_complete, else in_progress. */
export function afterStageChange(chainComplete: boolean): SnagState {
  return chainComplete ? 'chain_complete' : 'in_progress';
}

export const OPEN_STATES: SnagState[] = ['raised', 'rca_recorded', 'rca_confirmed'];
export const WORKING_STATES: SnagState[] = ['plan_approved', 'in_progress', 'chain_complete'];
export const DONE_STATES: SnagState[] = ['signed', 'closed', 'no_defect'];

/** Building colour bucket: red open, amber fix in progress, green verified. */
export function statusBucket(state: SnagState): 'open' | 'fixing' | 'verified' {
  if (DONE_STATES.includes(state)) return 'verified';
  if (WORKING_STATES.includes(state)) return 'fixing';
  return 'open';
}

/**
 * The three words every screen uses for a punch item: Open (nothing started), Being fixed (cause, plan, steps, claims,
 * waiting for sign-off), Proven (signed and closed). "Waiting on QA" and the like are fact lines, never a status.
 */
export const STATUS_WORD = { open: 'Open', fixing: 'Being fixed', verified: 'Proven' } as const;
export const statusWord = (state: SnagState): string =>
  state === 'no_defect' ? 'No defect' : state === 'chain_complete' ? 'Ready to sign' : STATUS_WORD[statusBucket(state)];

export const STATE_LABEL: Record<SnagState, string> = {
  raised: 'Raised',
  rca_recorded: 'Cause recorded',
  rca_confirmed: 'Cause confirmed',
  plan_approved: 'Plan approved',
  in_progress: 'In progress',
  chain_complete: 'Ready for sign-off',
  signed: 'Signed off',
  closed: 'Closed',
  no_defect: 'No defect',
};

/** Who the snag is waiting on, for cards and hover labels. */
export function waitingOn(state: SnagState, hasProposal: boolean): string {
  switch (state) {
    case 'raised':
      return hasProposal ? 'contractor: record cause' : 'QA: fix plan proposal';
    case 'rca_recorded':
      return 'QA: confirm cause';
    case 'rca_confirmed':
      return 'approver: approve plan';
    case 'plan_approved':
    case 'in_progress':
      return 'contractor: record the steps';
    case 'chain_complete':
      return 'witness: sign';
    case 'signed':
      return 'closing in Jira';
    default:
      return 'nobody';
  }
}
