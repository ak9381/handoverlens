import { useId, useState } from 'react';
import type { FlagView } from '@app/core/legalTypes';
import { Icon } from './icons';
import { ErrorMsg, WhyDisabled } from './ui';
import { LEGAL_LABEL, reasonWhy } from './legalMath';
import './styles/legal.css';

/** The status sentence under the flag's line: who can acknowledge, who did, or why it closed. */
function status(f: FlagView) {
  if (f.closed) return f.closed.why === 'restored' ? 'The value was restored, so this flag is closed.' : 'The rule changed, so this flag is closed.';
  if (f.ack) return `Acknowledged by ${f.ackName ?? 'a second person'}: ${f.ack.reason.trim().replace(/([A-Za-z0-9])$/, '$1.')}`;
  return `${f.who} can acknowledge it.`;
}

/**
 * One legal flag: the line with its cite, who can acknowledge, the reasons behind a tap. Acknowledge shows only when
 * the server says this viewer can (flag.canAck); the server refuses anyone else whatever the card shows.
 */
export default function LegalFlagCard({ flag, onAck }: { flag: FlagView; onAck: (reason: string) => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  const why = reasonWhy(text);
  const tone = flag.closed ? 'clear' : flag.ack ? 'some' : 'many';
  const save = async () => {
    if (why || busy) return;
    setBusy(true);
    setErr(null);
    // A refused save keeps the typed reason in the box.
    try { await onAck(text.trim()); setAsking(false); } catch (e) { setErr(e instanceof Error ? e.message : 'The acknowledgment was not saved. Try again.'); } finally { setBusy(false); }
  };
  return (
    <section className={`hl-legal-flag tone-${tone}`} data-testid="legal-flag" aria-label={`Legal flag, ${flag.cite}`}>
      <p className="hl-legal-row"><Icon name="scale" size={16} /><span>{flag.line}</span></p>
      <p className="hl-legal-status" data-testid="legal-status"><i className={`hl-sq tone-${tone}`} aria-hidden="true" />{status(flag)}</p>
      <details className="hl-legal-more">
        <summary>Read the reasons</summary>
        <div className="hl-legal-detail">
          {flag.reason && <p>{flag.byName} wrote: {flag.reason}</p>}
          <p>{flag.url ? <a href={flag.url} target="_blank" rel="noreferrer">{flag.cite}</a> : flag.cite}</p>
          <p className="hl-legal-label">{LEGAL_LABEL}</p>
        </div>
      </details>
      {flag.canAck && !flag.ack && !flag.closed && (asking ? (
        <div className="hl-legal-ask">
          <label className="hl-legal-asklabel" htmlFor={id}>Why you acknowledge it</label>
          <textarea id={id} className="hl-textarea" data-testid="legal-reason" value={text} maxLength={400} aria-describedby={`${id}-why`} aria-invalid={!!err || undefined} onChange={(e) => setText(e.target.value)} />
          <div className="hl-legal-actions">
            <button type="button" className="hl-btn primary" data-variant="primary" data-testid="legal-save-reason" disabled={!!why || busy} onClick={() => void save()}>{busy ? 'Saving' : 'Acknowledge with this reason'}</button>
            <button type="button" className="hl-btn subtle" onClick={() => setAsking(false)}>Cancel</button>
            <span id={`${id}-why`} aria-live="polite"><WhyDisabled why={why} /></span>
          </div>
          {err && <ErrorMsg message={err} />}
        </div>
      ) : (
        <button type="button" className="hl-btn" data-testid="legal-ack" onClick={() => setAsking(true)}>Acknowledge</button>
      ))}
    </section>
  );
}
