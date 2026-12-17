import type { Role, SnagState } from '@app/core/types';
import type { SnagChain } from '@app/service/service';
import { statusBucket, statusWord } from '@app/core/state';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';

/** The 10 px square status mark (DESIGN_SPEC 3) that goes before each status word; the word carries the meaning. */
export type StatusShape = 'open' | 'fixing' | 'ready' | 'verified' | 'none';
export const StatusGlyph = ({ shape }: { shape: StatusShape }) => <i className={`hl-glyph hl-sq ${shape}`} aria-hidden="true" />;
export const statusShape = (state: SnagState): StatusShape => (state === 'no_defect' ? 'none' : state === 'chain_complete' ? 'ready' : statusBucket(state));

// The same chip as the lists (unit table, plan list): one shape, one word, one color per bucket, everywhere.
export const StateLozenge = ({ state }: { state: SnagState }) => (
  <span className={`hl-tag ${statusBucket(state)}`} data-testid="status-word"><StatusGlyph shape={statusShape(state)} />{statusWord(state)}</span>
);

const STAGE: Record<string, [string, string]> = {
  locked: ['Locked', 'default'], open: ['Open', 'default'], recorded: ['Recorded', 'inprogress'], witness_pending: ['Witness pending', 'warning'],
  headcount_pending: ['Crew check', 'warning'], claim_pending: ['Claim check', 'warning'], rejected: ['Rejected', 'danger'], verified: ['Proven', 'success'],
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
 * SmartSnagFix's one signature mark: a punch item's key on a site-style hang tag. Plain in lists, filled (big) in
 * heads: amber with a lock while the gate holds it, green with a check once proven. `refused` turns it red with a
 * cross for the moment the band is refused. The key is the tag's only text, so it reads the same in Jira and in lists.
 */
export const HoldTag = ({ issueKey, proven, big, refused }: { issueKey: string; proven?: boolean; big?: boolean; refused?: boolean }) => (
  <span className={`hl-holdtag ${proven ? 'proven' : 'held'}${big ? ' big' : ''}${refused && !proven ? ' refused' : ''}`} data-testid={`hold-tag-${issueKey}`} title={proven ? `${issueKey}: proven, the hold is released` : `${issueKey}: held until every step is proven`}>
    <Icon name={proven ? 'check' : refused ? 'x' : 'lock'} size={big ? 16 : 12} />
    {issueKey}
  </span>
);

/** The decision waiting on the viewer, in the shape of the `waitingFor` resolver (src/service/loop.ts). */
export type WaitingFor = { decision: 'triage' | 'witness' | 'claim' | 'headcount' | 'sign' | 'plan' | 'record' | 'confirm' | 'dispute'; step?: number; mine: boolean; why?: string } | null;

// The person behind a demo actor id, as core/sod.ts personOf (kept here so ui.tsx loads with no more of the core).
const personOf = (actor: string) => actor.replace(/:(qa|contractor|approver|witness)$/, '');
const SELF_STEP = 'You recorded this step. Someone else checks it.';

/**
 * The `waitingFor` answer read from the chain with the server's own role and duty checks (no new rule), for when the
 * resolver call fails (an app version without it). The panel uses the resolver's answer whenever it has one.
 * `why` is set only where the server refuses with no way on: the same actor (canWitness, canApprovePlan,
 * canConfirmRca, reviewClaim), or the same person on the customer's own property, which offers no demo override.
 */
export function waitingFixture(data: Pick<SnagChain, 'snag' | 'stages' | 'viewer' | 'plan' | 'rca' | 'gate'>, role: Role | undefined): WaitingFor {
  const { snag, stages, viewer, plan, rca, gate } = data;
  if (snag.state === 'closed' || snag.state === 'signed' || snag.state === 'no_defect') return null;
  const me = viewer?.actorId;
  const did = (who?: string) => !!me && !!who && (me === who || (!!viewer?.demoMode && !!viewer.ownProperty && personOf(me) === personOf(who)));
  if (snag.triage === 'pending') return { decision: 'triage', mine: role === 'qa' };
  const at = (st: string) => stages.find((s) => s.status === st);
  const claim = at('claim_pending');
  if (claim) return { decision: 'claim', mine: role === 'qa' || role === 'approver', why: did(claim.record?.recordedBy) ? SELF_STEP : undefined };
  const crew = at('headcount_pending');
  if (crew) return { decision: 'headcount', mine: role === 'qa' || role === 'witness', why: did(crew.record?.recordedBy) ? SELF_STEP : undefined };
  const wit = at('witness_pending');
  if (wit) return { decision: 'witness', mine: role === 'witness', why: did(wit.record?.recordedBy) ? SELF_STEP : undefined };
  if (snag.state === 'rca_recorded') return { decision: 'confirm', mine: role === 'qa', why: did(rca?.recordedBy) ? 'You recorded this cause. Someone else confirms it.' : undefined };
  if (snag.state === 'rca_confirmed' && plan?.status === 'proposed') return { decision: 'plan', mine: role === 'approver', why: did(plan.proposedBy) ? 'You proposed this plan. Someone else approves it.' : undefined };
  if (snag.state === 'chain_complete' && gate.missing.every((m) => m.code === 'SIGNER_CONFLICT')) {
    const conflict = gate.missing.find((m) => m.code === 'SIGNER_CONFLICT');
    return { decision: 'sign', mine: role === 'witness', why: conflict?.why };
  }
  if (stages.some((s) => s.status === 'open' || s.status === 'rejected')) return { decision: 'record', mine: role === 'contractor' };
  return null;
}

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

/**
 * The one drawer: a column at the right edge (the whole screen on a phone) with its name, one way out, and a body that
 * scrolls inside itself. Disclosure stops here: nothing inside it opens another drawer, dialog or tab row.
 */
export function Drawer({ label, close, onClose, children }: { label: string; close: ReactNode; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="hl-drawer" aria-label={label} data-testid="drawer">
      <div className="hl-spread hl-drawer-head">
        <span className="hl-label">{label}</span>
        <button type="button" className="hl-btn subtle" data-testid="drawer-close" onClick={onClose}>{close}</button>
      </div>
      <div className="hl-drawer-body">{children}</div>
    </aside>
  );
}

/**
 * A sheet along the bottom edge of a phone screen (the narrow Filter): its name, its one group, and Done. It sits on the
 * page itself (a portal), over everything; focus moves into it and Escape closes it from anywhere.
 */
export function BottomSheet({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('button, select')?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  return createPortal(
    <div ref={box} className="hl-bottomsheet" role="region" aria-label={label} data-testid="bottom-sheet">
      <div className="hl-spread"><b>{label}</b><button type="button" className="hl-link hl-sheet-done" onClick={onClose}>Done</button></div>
      {children}
    </div>,
    document.body,
  );
}
