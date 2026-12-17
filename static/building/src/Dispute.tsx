// The who pays dispute (C1). The contractor disputes the draft with a reason; the approving engineer decides on the
// decision card: uphold the draft, or change the cause (the rule table works out the payer again). A reason either
// way, read by the contractor on its portal request. The server refuses an approver who recorded the cause.
import { useEffect, useRef, useState } from 'react';
import { CAUSE_CLASSES, type CauseClass, type Role } from '@app/core/types';
import type { PortalView, SnagChain } from '@app/service/service';
import { WhyDisabled } from './ui';
import './styles/walk.css';

type Act = (name: string, p: any, success?: string | ((d: any) => { kind: 'success' | 'error' | 'warning'; text: string })) => Promise<any>;
const words = (c?: string) => String(c ?? '').replace(/_/g, ' ');

/** Under the who pays draft: where the dispute stands, and the contractor's Dispute while there is none. */
export function DisputeLine({ data, role, busy, act }: { data: SnagChain; role?: Role; busy: boolean; act: Act }) {
  const d = data.payer?.dispute;
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  if (!data.payer) return null;
  if (d) {
    const who = d.company ?? data.names[d.by] ?? 'The contractor';
    return (
      <div className="hl-dispute" data-testid="dispute-line">
        <p className="hl-dispute-said">{who} disputed it: “{d.reason}”</p>
        {!d.decision && <p className="hl-recheck-hint" data-testid="dispute-waiting">It waits on the approving engineer, who decides with a reason.</p>}
        {d.decision && (
          <p data-testid="dispute-decided">
            {data.names[d.decidedBy ?? ''] ?? 'The approving engineer'} {d.decision === 'upheld' ? 'kept the draft' : `changed the cause from ${words(d.from)} to ${words(d.to)}`}: “{d.decisionReason}”
          </p>
        )}
      </div>
    );
  }
  if (role !== 'contractor') return null;
  if (!open) return <button type="button" className="hl-btn" disabled={busy} onClick={() => setOpen(true)} data-testid="dispute-open">Dispute who pays</button>;
  const why = reason.trim().length < 5 ? 'Say why you disagree.' : undefined;
  return (
    <form className="hl-dispute" data-testid="dispute-form" onSubmit={async (e) => {
      e.preventDefault();
      if (why) return;
      if (await act('disputePayer', { reason }, 'Your dispute is sent. The approving engineer decides with a reason.')) setOpen(false);
    }}>
      <label className="hl-label" htmlFor="dp-r">Why is the draft wrong?</label>
      <textarea id="dp-r" ref={box} className="hl-input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the builder supplied the grout" data-testid="dispute-reason" />
      <div className="hl-recheck-actions">
        <button type="submit" className="hl-btn primary" data-variant="primary" aria-disabled={why || busy ? true : undefined} aria-describedby={why ? 'dp-why' : undefined} data-testid="dispute-send">Send the dispute</button>
        <button type="button" className="hl-link" onClick={() => setOpen(false)}>Cancel</button>
        {why && <span id="dp-why" className="hl-decide-why"><WhyDisabled why={why} /></span>}
      </div>
    </form>
  );
}

/** The contractor portal's who pays line: the draft, then Dispute with a reason, or where the dispute stands. */
export function PortalPayer({ payer, onDispute }: { payer: NonNullable<PortalView['payer']>; onDispute: (reason: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const d = payer.dispute;
  const why = reason.trim().length < 5 ? 'Say why you disagree.' : undefined;
  return (
    <section className="hl-card-box hl-dispute" data-testid="portal-payer">
      <b>Who pays, as drafted</b>
      <p>{payer.payer}. {payer.explanation}</p>
      {d && <p className="hl-dispute-said">You disputed it: “{d.reason}”</p>}
      {d && !d.decision && <p className="hl-recheck-hint">It waits on the approving engineer, who decides with a reason.</p>}
      {d?.decision && <p data-testid="portal-dispute-decided">The approving engineer {d.decision === 'upheld' ? 'kept the draft' : `changed the cause to ${words(d.to)}`}: “{d.decisionReason}”</p>}
      {!d && !open && <button type="button" className="hl-btn" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)} data-testid="portal-dispute-open">Dispute who pays</button>}
      {!d && open && (
        <form className="hl-dispute" onSubmit={async (e) => {
          e.preventDefault();
          if (why || busy) return;
          setBusy(true);
          if (await onDispute(reason)) setOpen(false);
          setBusy(false);
        }}>
          <label className="hl-label" htmlFor="pp-r">Why is the draft wrong?</label>
          <textarea id="pp-r" className="hl-input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="portal-dispute-reason" />
          <div className="hl-recheck-actions">
            <button type="submit" className="hl-btn primary" data-variant="primary" aria-disabled={why || busy ? true : undefined} data-testid="portal-dispute-send">Send the dispute</button>
            <button type="button" className="hl-link" onClick={() => setOpen(false)}>Cancel</button>
            {why && <span className="hl-decide-why"><WhyDisabled why={why} /></span>}
          </div>
        </form>
      )}
    </section>
  );
}

/** The approver's decision, as the decision card's body: one choice, then its reason. */
export function DisputeDecide({ data, act, why }: { data: SnagChain; act: Act; why?: string }) {
  const p = data.payer!;
  const d = p.dispute!;
  const cause = data.rca?.causeClass;
  const [pick, setPick] = useState<'uphold' | 'change' | null>(null);
  const [to, setTo] = useState<CauseClass | ''>('');
  const [wo, setWo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const others = data.workorders.filter((w) => w.woId !== data.snag.woId);
  const notYet = why ?? (pick === 'change' && !to ? 'Pick the cause it should be.' : pick === 'change' && to === 'other_trade' && !wo ? 'Pick the work order of the trade that caused it.' : reason.trim().length < 5 ? 'Give the contractor a reason.' : undefined);
  const send = async () => {
    if (notYet || busy) return;
    setBusy(true);
    await act('decideDispute', { decision: pick, reason, ...(pick === 'change' ? { causeClass: to, ...(to === 'other_trade' ? { causedByWo: wo } : {}) } : {}) },
      (r: { told: boolean }) => ({ kind: 'success', text: `${pick === 'uphold' ? 'The draft stands and is confirmed.' : 'The cause is changed and the rules worked out who pays again.'}${r.told ? ' The contractor is told on its request.' : ''}` }));
    setBusy(false);
  };
  return (
    <div className="hl-dispute" data-testid="dispute-decide">
      <p className="hl-dispute-said">“{d.reason}”</p>
      <p>The draft now: {p.payer}, cause {words(cause)}.</p>
      {!pick ? (
        <div className="hl-dispute-pick">
          <button type="button" className="hl-btn primary" data-variant="primary" aria-disabled={why ? true : undefined} onClick={() => !why && setPick('uphold')} data-testid="dispute-uphold">Uphold the draft</button>
          <button type="button" className="hl-btn" aria-disabled={why ? true : undefined} onClick={() => !why && setPick('change')} data-testid="dispute-change">Change the cause</button>
          {why && <span className="hl-decide-why"><WhyDisabled why={why} /></span>}
        </div>
      ) : (
        <form className="hl-dispute" onSubmit={(e) => { e.preventDefault(); void send(); }} data-testid={`dispute-${pick}-form`}>
          {pick === 'change' && (
            <div className="hl-chips" role="group" aria-label="The cause it should be" data-testid="dispute-causes">
              {CAUSE_CLASSES.filter((c) => c !== cause || c === 'other_trade').map((c) => <button key={c} type="button" aria-pressed={to === c} onClick={() => setTo(c)} data-testid={`dispute-cause-${c}`}>{words(c)}</button>)}
            </div>
          )}
          {pick === 'change' && to === 'other_trade' && (
            <select className="hl-select" aria-label="Work order of the trade that caused it" value={wo} onChange={(e) => setWo(e.target.value)} data-testid="dispute-wo">
              <option value="">Pick the work order</option>
              {others.map((w) => <option key={w.woId} value={w.woId}>{w.woId}, {w.contractorName}</option>)}
            </select>
          )}
          <label className="hl-label" htmlFor="dd-r">Reason the contractor reads</label>
          <textarea id="dd-r" className="hl-input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="dispute-decide-reason" />
          <div className="hl-recheck-actions">
            <button type="submit" className="hl-btn primary" data-variant="primary" aria-disabled={notYet || busy ? true : undefined} aria-describedby={notYet ? 'dd-why' : undefined} data-testid="dispute-decide-send">{pick === 'uphold' ? 'Uphold the draft' : 'Change the cause'}</button>
            <button type="button" className="hl-link" onClick={() => { setPick(null); setTo(''); setWo(''); }}>Back</button>
            {notYet && <span id="dd-why" className="hl-decide-why"><WhyDisabled why={notYet} /></span>}
          </div>
        </form>
      )}
    </div>
  );
}
