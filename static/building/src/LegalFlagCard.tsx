import { useId, useState } from 'react';
import type { FlagView } from '@app/core/legalTypes';
import { Icon } from './icons';
import { ErrorMsg, WhyDisabled } from './ui';
import { flagBars, LEGAL_LABEL, reasonWhy } from './legalMath';
import { Glyph } from './agentMarks';
import { TOWER } from '@app/core/layout';
import './styles/legal.css';

/** The status sentence under the flag's line: who can acknowledge, who did, or why it closed. */
function status(f: FlagView) {
  if (f.closed) return f.closed.why === 'restored' ? 'The value was restored, so this flag is closed.' : 'The rule changed, so this flag is closed.';
  if (f.ack) return `Acknowledged by ${f.ackName ?? 'a second person'}: ${f.ack.reason.trim().replace(/([A-Za-z0-9])$/, '$1.')}`;
  return `${f.who} can acknowledge it.`;
}

const num = (n: number, unit: string) => (unit === '%' ? `${n}%` : `${n} ${unit}`);
const day = (at: string) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/**
 * The picture (review 6, D5): an outline bar to what the rule asks and a filled bar to what this holds, on one scale
 * from 0, the gap hatched; beside it the building's floors as a column, the work order's floors in the flag's tone.
 */
function FlagPicture({ flag, floors, tone }: { flag: FlagView; floors?: { from: number; to: number }; tone: string }) {
  const b = flagBars(flag);
  if (!b) return null;
  const pct = (n: number) => `${(n / b.scale) * 100}%`;
  const wo = flag.scope.kind === 'wo' ? flag.scope.woId : null;
  return (
    <div className="hl-legal-pic" aria-hidden="true">
      <div className="bars">
        <div className="bar ask"><span className="track"><i style={{ width: pct(b.ask) }} /></span><b>{num(b.ask, b.unit)}</b><span>terms ask</span></div>
        <div className={`bar is tone-${tone}`}>
          <span className="track">
            <i style={{ width: pct(b.is) }} />
            {b.is !== b.ask && <i className="gap" style={{ left: pct(Math.min(b.is, b.ask)), width: pct(Math.abs(b.ask - b.is)) }} />}
          </span>
          <b>{num(b.is, b.unit)}</b><span>{wo ?? 'this setting'}</span>
        </div>
      </div>
      {floors && (
        <div className="floors" title={`Floors ${floors.from} to ${floors.to}`}>
          {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).map((f) => <i key={f} className={f >= floors.from && f <= floors.to ? `on tone-${tone}` : undefined} />)}
          <span>{floors.from === floors.to ? `${floors.from}` : `${floors.from} to ${floors.to}`}</span>
        </div>
      )}
    </div>
  );
}

/**
 * One legal flag: the line with its cite, who can acknowledge, the reasons behind a tap. Acknowledge shows only when
 * the server says this viewer can (flag.canAck); the server refuses anyone else whatever the card shows.
 */
export default function LegalFlagCard({ flag, onAck, floors }: { flag: FlagView; onAck: (reason: string) => Promise<void>; floors?: { from: number; to: number } }) {
  const [asking, setAsking] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  const why = reasonWhy(text);
  const tone = flag.closed ? 'clear' : flag.ack ? 'some' : 'many';
  const pic = flag.closed ? null : FlagPicture({ flag, floors, tone });
  const save = async () => {
    if (why || busy) return;
    setBusy(true);
    setErr(null);
    // A refused save keeps the typed reason in the box.
    try { await onAck(text.trim()); setAsking(false); } catch (e) { setErr(e instanceof Error ? e.message : 'The acknowledgment was not saved. Try again.'); } finally { setBusy(false); }
  };
  return (
    <section className={`hl-legal-flag tone-${tone}`} data-testid="legal-flag" aria-label={`Legal flag, ${flag.cite}`}>
      {pic ? (
        <p className="hl-legal-row"><Icon name="scale" size={16} />{flag.url ? <a className="hl-legal-cite" href={flag.url} target="_blank" rel="noreferrer">{flag.cite}</a> : <span className="hl-legal-cite">{flag.cite}</span>}<span className="hl-sr">{flag.line}</span></p>
      ) : <p className="hl-legal-row"><Icon name="scale" size={16} /><span>{flag.line}</span></p>}
      {pic}
      {flag.ack && !flag.closed ? (
        <p className="hl-legal-status hl-legal-signed" data-testid="legal-status">
          <Glyph g="person" size={18} /><b aria-hidden="true">{flag.ackName ?? 'A second person'}</b><span className="when" aria-hidden="true">{day(flag.ack.at)}</span><i className={`hl-sq tone-${tone}`} aria-hidden="true" />
          <span className="hl-sr">{status(flag)}</span>
        </p>
      ) : <p className="hl-legal-status" data-testid="legal-status"><i className={`hl-sq tone-${tone}`} aria-hidden="true" />{status(flag)}</p>}
      <details className="hl-legal-more">
        <summary>Read the reasons</summary>
        <div className="hl-legal-detail">
          {flag.ack && <p>Acknowledged: {flag.ack.reason}</p>}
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
