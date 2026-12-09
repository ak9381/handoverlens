import type { SnagState } from '@app/core/types';
import { statusBucket, statusWord } from '@app/core/state';
import type { ReactNode } from 'react';
import { Icon } from './icons';

/**
 * The shape that goes with each status word, so status is never colour alone: a hollow ring (open), a half ring
 * (being fixed), a full ring (ready to sign), a check (proven), a dash (no defect). Decoration: the word carries it.
 */
export type StatusShape = 'open' | 'fixing' | 'ready' | 'verified' | 'none';
export function StatusGlyph({ shape }: { shape: StatusShape }) {
  return (
    <svg className="hl-glyph" width={10} height={10} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {shape === 'verified' ? (
        <path d="M1.5 5.4l2.3 2.3 4.7-5" />
      ) : shape === 'none' ? (
        <path d="M2.5 5h5" />
      ) : (
        <>
          <circle cx="5" cy="5" r="3.75" fill={shape === 'ready' ? 'currentColor' : 'none'} />
          {shape === 'fixing' && <path d="M5 1.25a3.75 3.75 0 0 0 0 7.5z" fill="currentColor" stroke="none" />}
        </>
      )}
    </svg>
  );
}
export const statusShape = (state: SnagState): StatusShape => (state === 'no_defect' ? 'none' : state === 'chain_complete' ? 'ready' : statusBucket(state));

// The same chip as the lists (unit table, plan list): one shape, one word, one colour per bucket, everywhere.
export const StateLozenge = ({ state }: { state: SnagState }) => (
  <span className={`hl-tag ${statusBucket(state)}`} data-testid="status-word"><StatusGlyph shape={statusShape(state)} />{statusWord(state)}</span>
);

const STAGE: Record<string, [string, string]> = {
  locked: ['Locked', 'default'], open: ['Open', 'default'], recorded: ['Recorded', 'inprogress'], witness_pending: ['Witness pending', 'warning'],
  headcount_pending: ['Crew check', 'warning'], claim_pending: ['Claim check', 'warning'], rejected: ['Rejected', 'danger'], verified: ['Checked', 'success'],
};
export const StageLozenge = ({ status }: { status: string }) => {
  const [t, a] = STAGE[status] ?? [status, 'default'];
  return <span className={`hl-loz ${a}`}>{t}</span>;
};

export const Spinner = () => <div className="hl-spinner" role="status" aria-label="Loading" />;
export const ErrorMsg = ({ message }: { message: string }) => <div className="hl-msg error" role="alert"><Icon name="warning" size={14} />{message}</div>;

/**
 * A loading placeholder in the shape of the content: one block, or a few text lines with a short last line.
 * Hidden from screen readers; put aria-busy on the region that is loading.
 */
export function Skeleton({ width, height = 16, lines, className }: { width?: number | string; height?: number | string; lines?: number; className?: string }) {
  if (lines && lines > 1) {
    return (
      <span className={`hl-skel-lines${className ? ` ${className}` : ''}`} aria-hidden="true">
        {Array.from({ length: lines }, (_, i) => <span key={i} className="hl-skel" style={{ width: i === lines - 1 ? '60%' : width ?? '100%', height }} />)}
      </span>
    );
  }
  return <span className={`hl-skel${className ? ` ${className}` : ''}`} style={{ width: width ?? '100%', height }} aria-hidden="true" />;
}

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
 * SmartSnagFix's one signature mark: a punch item's key on a site-style hang tag. Quiet in lists, filled (big) in
 * heads: amber with a lock while the gate holds it, green with a check once proven. `refused` turns it red with a
 * cross for the moment the band is refused. The key is the tag's only text, so it reads the same in Jira and in lists.
 */
export const HoldTag = ({ issueKey, proven, big, refused }: { issueKey: string; proven?: boolean; big?: boolean; refused?: boolean }) => (
  <span className={`hl-holdtag ${proven ? 'proven' : 'held'}${big ? ' big' : ''}${refused && !proven ? ' refused' : ''}`} data-testid={`hold-tag-${issueKey}`} title={proven ? `${issueKey}: proven, the hold is released` : `${issueKey}: held until every step is proven`}>
    <Icon name={proven ? 'check' : refused ? 'x' : 'lock'} size={big ? 16 : 12} />
    {issueKey}
  </span>
);

export type Msg = { kind: string; text: string } | null;

/** A message that belongs to one action: said to a screen reader when it appears, and placed beside that action. */
export function Notice({ msg, testId, children }: { msg: Msg; testId?: string; children?: ReactNode }) {
  if (!msg) return null;
  return (
    <div className={`hl-msg hl-said ${msg.kind}`} role={msg.kind === 'error' ? 'alert' : 'status'} data-testid={testId}>
      <Icon name={msg.kind === 'success' ? 'check' : msg.kind === 'info' ? 'info' : 'warning'} size={14} />
      <span>{msg.text}{children}</span>
    </div>
  );
}
