import type { SnagState } from '@app/core/types';
import { statusWord } from '@app/core/state';
import { Icon } from './icons';

// One of three words (Open, Being fixed, Proven): a new item is a quiet grey, never a red alarm.
const LOZ: Record<SnagState, string> = {
  raised: 'default', rca_recorded: 'inprogress', rca_confirmed: 'inprogress', plan_approved: 'inprogress', in_progress: 'inprogress',
  chain_complete: 'inprogress', signed: 'success', closed: 'success', no_defect: 'success',
};
export const StateLozenge = ({ state }: { state: SnagState }) => <span className={`hl-loz ${LOZ[state]}`} data-testid="status-word">{statusWord(state)}</span>;

const STAGE: Record<string, [string, string]> = {
  locked: ['Locked', 'default'], open: ['Open', 'default'], recorded: ['Recorded', 'inprogress'], witness_pending: ['Witness pending', 'warning'],
  headcount_pending: ['Crew check', 'warning'], claim_pending: ['Claim check', 'warning'], rejected: ['Rejected', 'danger'], verified: ['Checked', 'success'],
};
export const StageLozenge = ({ status }: { status: string }) => {
  const [t, a] = STAGE[status] ?? [status, 'default'];
  return <span className={`hl-loz ${a}`}>{t}</span>;
};

export const Spinner = () => <div className="hl-spinner" role="status" aria-label="Loading" />;
export const ErrorMsg = ({ message }: { message: string }) => <div className="hl-msg error" role="alert">{message}</div>;

export const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

/** A whole-number field with minus and plus buttons, big enough for a thumb. The number stays typeable. */
export function Stepper({ id, value, onChange, min = 0, label, describedBy, testId, big }: { id: string; value: string; onChange: (v: string) => void; min?: number; label: string; describedBy?: string; testId?: string; big?: boolean }) {
  const n = value === '' ? min : Number(value);
  const set = (v: number) => onChange(String(Math.max(min, Number.isFinite(v) ? Math.round(v) : min)));
  return (
    <div className={`hl-stepper${big ? ' big' : ''}`}>
      <button type="button" className="hl-btn" aria-label={`Fewer: ${label}`} disabled={n <= min} onClick={() => set(n - 1)}>−</button>
      <input id={id} className="hl-input" inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ''))} aria-describedby={describedBy} data-testid={testId} />
      <button type="button" className="hl-btn" aria-label={`More: ${label}`} onClick={() => set(n + 1)}>+</button>
    </div>
  );
}

/** Says, next to a disabled save button, why it can't be pressed yet. */
export const WhyDisabled = ({ why }: { why?: string }) => (why ? <span className="hl-why">{why}</span> : null);

/**
 * Holdpoint's one signature mark: a punch item's key on a site-style hang tag. Amber with a lock while the gate holds
 * it, green with a check once proven. The key is the tag's only text, so it reads the same in Jira and in lists.
 */
export const HoldTag = ({ issueKey, proven, big }: { issueKey: string; proven?: boolean; big?: boolean }) => (
  <span className={`hl-holdtag ${proven ? 'proven' : 'held'}${big ? ' big' : ''}`} data-testid={`hold-tag-${issueKey}`} title={proven ? `${issueKey}: proven, the hold is released` : `${issueKey}: held until every step is proven`}>
    <Icon name={proven ? 'check' : 'lock'} size={big ? 14 : 11} />
    {issueKey}
  </span>
);
