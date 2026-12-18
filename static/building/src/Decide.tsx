import { useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { Ringed } from './Clip';
import { WhyDisabled } from './ui';

/**
 * The decision card: the one decision that waits on the person reading, first on the screen. Shared by the issue
 * panel, the portal and the lists (J2 and J3 import it; changes go through J1). The card only explains a block:
 * the server refuses self-approval whatever the card shows.
 */
export type DecideProps = {
  issueKey: string;
  sentence: string; // one sentence, no dash
  photo?: { src: string; stamp: string; sample?: boolean; alt: string; /** Where the person pointed on the photo. */ spot?: { x: number; y: number } };
  reading?: { value: number; unit: string; limit: number; op: '<=' | '>=' };
  cite?: { code: string; step: number; href?: string; /** The step's name: the line's words (the code and step go in its title). */ name?: string };
  who?: string; // "Ray Kim recorded it"
  primary?: { label: string; onClick: () => Promise<void>; disabledWhy?: string; testid: string };
  secondary?: { label: string; reasons?: string[]; onSubmit: (reason: string, note: string) => Promise<void>; testid: string };
  details?: ReactNode; // behind <details>
  body?: ReactNode; // what the decision is about, above its buttons (the plan's steps, the claim's bars and reason)
  extra?: ReactNode; // the money line and the rule line, between the evidence and the buttons
  /** A third way, after the two (a critical step's Visit within 24 hours). */
  tertiary?: { label: string; onClick: () => Promise<void>; testid: string };
  undone?: string; // one sentence under the buttons: what the filled button leaves undone
  hazard?: boolean; // the words name a live hazard: marked on the card itself
};

/** The reasons a reviewer picks from when they reject a step; "Other" needs a note. */
export const REJECT_REASONS = ['Photo does not show it', 'Reading out of limit', 'Wrong place', 'Other'];

/** Why Reject cannot be sent yet, or undefined when it can. A reason is required; "Other" needs a note too. */
export function rejectWhy(reason: string, note: string): string | undefined {
  if (!reason) return 'Pick a reason.';
  if (reason === 'Other' && note.trim().length < 3) return 'Add a short note for Other.';
  return undefined;
}

/**
 * Where the reading sits against its limit. The track is scaled so the limit sits at two thirds, so "inside" and
 * "past" read the same on every bar; a value past the end is pinned to the end.
 */
export function readingState({ value, limit, op }: NonNullable<DecideProps['reading']>) {
  const max = Math.max(limit * 1.5, value, Number.EPSILON);
  const out = op === '<=' ? value > limit : value < limit;
  return {
    pct: Math.min(100, Math.max(0, (value / max) * 100)),
    limitPct: (limit / max) * 100,
    out,
    word: out ? (op === '<=' ? 'Over limit' : 'Under limit') : 'Within limit',
  };
}

const num = (n: number) => String(Number(n.toFixed(2)));

/** A measured value against its limit: value, track with the limit tick, limit. Red and hatched only when out. */
export function ReadingBar(p: NonNullable<DecideProps['reading']>) {
  const s = readingState(p);
  const text = `${num(p.value)} ${p.unit}, limit ${p.op === '<=' ? 'at most' : 'at least'} ${num(p.limit)}. ${s.word}.`;
  return (
    <div className={`hl-readbar${s.out ? ' out' : ''}`} data-testid="reading-bar">
      <span className="hl-readbar-val">{num(p.value)} {p.unit}</span>
      <span className="hl-readbar-track" role="meter" aria-valuemin={0} aria-valuemax={Math.max(p.limit * 1.5, p.value)} aria-valuenow={p.value} aria-valuetext={text} aria-label="Reading against its limit">
        <span className="hl-readbar-fill" style={{ width: `${s.pct}%` }} />
        <span className="hl-readbar-tick" style={{ left: `${s.limitPct}%` }} />
      </span>
      <span className="hl-readbar-limit">limit {num(p.limit)}</span>
      {s.out && <span className="hl-readbar-word">{s.word}</span>}
    </div>
  );
}

/** A square photo for list rows (56 desktop, 64 phone, 40 VP). No photo: a sunken square with the camera mark. */
export function Thumb({ src, alt, size }: { src?: string; alt: string; size: 40 | 56 | 64 }) {
  return src ? (
    <img className="hl-thumb" src={src} alt={alt} width={size} height={size} loading="lazy" />
  ) : (
    <span className="hl-thumb none" role="img" aria-label={alt || 'No photo'} style={{ width: size, height: size }}>
      <Icon name="camera" size={size >= 56 ? 20 : 16} />
    </span>
  );
}

export default function Decide(p: DecideProps) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // a double tap lands before React re-renders; the ref stops the second call
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const firstReason = useRef<HTMLInputElement>(null);
  const blocked = p.primary?.disabledWhy;
  const reasons = p.secondary?.reasons ?? REJECT_REASONS;
  const notYet = rejectWhy(reason, note);

  const run = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const openReject = () => {
    setRejecting(true);
    requestAnimationFrame(() => firstReason.current?.focus());
  };
  const send = () => run(async () => {
    await p.secondary!.onSubmit(reason, note.trim());
    setRejecting(false);
    setReason('');
    setNote('');
  });
  // The rule line names the step, not the page code; the page and step stay in the link's title and its target.
  const citeText = p.cite ? (p.cite.name ? `Step ${p.cite.step}: ${p.cite.name}` : `${p.cite.code}, step ${p.cite.step}`) : '';
  const citeTitle = p.cite ? `${p.cite.code}, step ${p.cite.step}` : undefined;

  // Wide: the photo on the left, the sentence and the decision on the right. Narrow: the sentence, then the photo.
  return (
    <section className={`hl-decide${p.photo ? ' has-photo' : ''}`} data-testid="decide" aria-labelledby={`${id}-s`} aria-busy={busy || undefined}>
      <h3 id={`${id}-s`} className="hl-decide-sentence">{p.sentence}</h3>
      {p.photo && (
        <figure className="hl-decide-photo hl-stamped">
          {/* An empty src is a photo still loading: the frame holds its place so nothing below moves. */}
          {p.photo.src ? <Ringed spot={p.photo.spot} className="fill"><img src={p.photo.src} alt={p.photo.alt} width={280} height={210} decoding="async" /></Ringed> : <span className="hl-decide-wait" role="img" aria-label="Loading photo" />}
          {p.photo.sample && <span className="hl-decide-sample" style={p.photo.spot && p.photo.spot.x < 0.5 ? { left: 'auto', right: 6 } : undefined}>AI sample</span>}
          <figcaption className="hl-stamp">{p.photo.stamp}</figcaption>
        </figure>
      )}
      <div className="hl-decide-main">
        {p.hazard && <p className="hl-decide-hazard" data-testid="decide-hazard">Urgent</p>}
        {p.reading && <ReadingBar {...p.reading} />}
        {(p.cite || p.who) && (
          <div className="hl-decide-meta">
            {p.cite && (p.cite.href ? (
              <a className="hl-cite-tag" href={p.cite.href} target="_blank" rel="noreferrer" title={citeTitle}><Icon name="doc" size={14} />{citeText}</a>
            ) : (
              <span className="hl-cite-tag" title={citeTitle}><Icon name="doc" size={14} />{citeText}</span>
            ))}
            {p.who && <span className="hl-decide-who">{p.who}</span>}
          </div>
        )}
        {p.body}
        {p.extra}
        {(p.primary || p.secondary) && !rejecting && (
          <div className="hl-decide-actions">
            {p.primary && (
              <button type="button" className="hl-btn primary" data-variant="primary" data-testid={p.primary.testid} aria-disabled={blocked || busy ? true : undefined}
                aria-describedby={blocked ? `${id}-why` : undefined} onClick={() => !blocked && run(p.primary!.onClick)}>
                {p.primary.label}
              </button>
            )}
            {p.secondary && (
              <button type="button" className="hl-btn subtle" data-testid={p.secondary.testid} aria-disabled={blocked || busy ? true : undefined}
                aria-describedby={blocked ? `${id}-why` : undefined} aria-expanded={false} onClick={() => !blocked && !busy && openReject()}>
                {p.secondary.label}
              </button>
            )}
            {p.tertiary && (
              <button type="button" className="hl-btn subtle" data-testid={p.tertiary.testid} aria-disabled={blocked || busy ? true : undefined} onClick={() => !blocked && run(p.tertiary!.onClick)}>
                {p.tertiary.label}
              </button>
            )}
            {blocked && <span id={`${id}-why`} className="hl-decide-why"><WhyDisabled why={blocked} /></span>}
          </div>
        )}
        {p.undone && !rejecting && <p className="hl-decide-undone" data-testid="decide-undone">{p.undone}</p>}
        {p.secondary && rejecting && (
          <form className="hl-decide-reject" data-testid={`${p.secondary.testid}-form`} onSubmit={(e) => { e.preventDefault(); if (!notYet) void send(); }}>
            <fieldset>
              <legend>{p.secondary.label}: why?</legend>
              {reasons.map((r, i) => (
                <label key={r} className="hl-decide-reason">
                  <input ref={i === 0 ? firstReason : undefined} type="radio" name={`${id}-reason`} value={r} checked={reason === r} onChange={() => setReason(r)} data-testid={`${p.secondary!.testid}-reason-${i}`} />
                  <span>{r}</span>
                </label>
              ))}
            </fieldset>
            <label className="hl-decide-notelabel" htmlFor={`${id}-note`}>Note{reason === 'Other' ? '' : ' (optional)'}</label>
            <textarea id={`${id}-note`} className="hl-textarea" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`${p.secondary.testid}-note`}
              aria-required={reason === 'Other' || undefined} aria-describedby={notYet ? `${id}-rwhy` : undefined} />
            <div className="hl-decide-actions">
              <button type="submit" className="hl-btn primary" data-variant="primary" data-testid={`${p.secondary.testid}-send`} aria-disabled={notYet || busy ? true : undefined} aria-describedby={notYet ? `${id}-rwhy` : undefined}>
                {p.secondary.label}
              </button>
              <button type="button" className="hl-btn subtle" onClick={() => { setRejecting(false); setReason(''); setNote(''); }}>Cancel</button>
              {notYet && <span id={`${id}-rwhy`} className="hl-decide-why"><WhyDisabled why={notYet} /></span>}
            </div>
          </form>
        )}
        {p.details && (
          <details className="hl-decide-more">
            <summary>Why and what else</summary>
            <div>{p.details}</div>
          </details>
        )}
      </div>
    </section>
  );
}
