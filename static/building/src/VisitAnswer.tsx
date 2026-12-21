// The owner answers the crew's proposed visit (lane H: F14): Suits me or Another time, stored with the visit; the crew
// sees the answer as a green or amber cell on their clock face. The answer shows here as the same cell.
import { useState } from 'react';
import type { VisitAnswer as Answer } from '@app/core/visitTime';
import { call } from './api';
import { ErrorMsg } from './ui';
import './styles/visit.css';

/** portal: the owner's request key in the JSM portal, where the portal's own call answers. */
export default function VisitAnswer({ itemRef, reply, onDone, portal }: { itemRef: string; reply?: Answer; onDone?: () => void; portal?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [shown, setShown] = useState<Answer | undefined>(reply);
  const answer = async (a: Answer) => {
    setBusy(true);
    setErr(null);
    const r = await call<{ answer: Answer }>(portal ? 'ownerAnswerVisit' : 'answerVisit', portal ? { requestKey: portal, answer: a } : { ref: itemRef, answer: a });
    if (r.ok) {
      setShown(r.data.answer);
      onDone?.();
    } else setErr(r.error.message);
    setBusy(false);
  };
  return (
    <div className="hl-visit-answer" data-testid={`tvisit-answer-${itemRef}`} role="group" aria-label="Does the visit time suit you?">
      <button type="button" className={`hl-btn${shown === 'suits' ? ' primary' : ''}`} aria-pressed={shown === 'suits'} disabled={busy} data-testid="visit-suits" onClick={() => answer('suits')}>Suits me</button>
      <button type="button" className={`hl-btn${shown === 'another' ? ' primary' : ''}`} aria-pressed={shown === 'another'} disabled={busy} data-testid="visit-another" onClick={() => answer('another')}>Another time</button>
      {shown && <span className={`hl-visit-reply ${shown === 'suits' ? 'yes' : 'no'}`} role="status">{shown === 'suits' ? 'The crew knows it suits you' : 'The crew is asked for another time'}</span>}
      {err && <ErrorMsg message={err} />}
    </div>
  );
}
