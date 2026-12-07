import type { SnagState } from '@app/core/types';
import { STATE_LABEL } from '@app/core/state';

const LOZ: Record<SnagState, string> = {
  raised: 'default', rca_recorded: 'default', rca_confirmed: 'information', plan_approved: 'inprogress', in_progress: 'inprogress',
  chain_complete: 'discovery', signed: 'success', closed: 'success', no_defect: 'success',
};
export const StateLozenge = ({ state }: { state: SnagState }) => <span className={`hl-loz ${LOZ[state]}`}>{STATE_LABEL[state]}</span>;

const STAGE: Record<string, [string, string]> = {
  locked: ['Locked', 'default'], open: ['Open', 'default'], recorded: ['Recorded', 'inprogress'], witness_pending: ['Witness pending', 'warning'],
  claim_pending: ['Claim check', 'warning'], rejected: ['Rejected', 'danger'], verified: ['Verified', 'success'],
};
export const StageLozenge = ({ status }: { status: string }) => {
  const [t, a] = STAGE[status] ?? [status, 'default'];
  return <span className={`hl-loz ${a}`}>{t}</span>;
};

export const Spinner = () => <div className="hl-spinner" role="status" aria-label="Loading" />;
export const ErrorMsg = ({ message }: { message: string }) => <div className="hl-msg error" role="alert">{message}</div>;

export const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
