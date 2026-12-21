// The Check tile's look (WaitingStrip): the outside fixer's done photo against the owner's report photo on one slider,
// the unit lit on the tower, and QA's two answers. A look, never a sign: the item stays where the gate keeps it, and
// the owner's card shows the answer. Its own chunk, with the slider.
import { useState } from 'react';
import type { RowPhoto } from './Rows';
import { CompareSlider } from './BeforeAfter';
import { call } from './api';
import { Icon } from './icons';
import { ErrorMsg } from './ui';
import { unitNo } from './words';

type Item = { issueKey: string; unitId: string; what: string; photo?: RowPhoto; done?: RowPhoto };

export default function FixerCheck({ a, onOpen, onDone }: { a: Item; onOpen: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const answer = async (looksDone: boolean) => {
    setBusy(true);
    setErr(null);
    const r = await call('checkFixerWork', { issueKey: a.issueKey, looksDone });
    setBusy(false);
    if (r.ok) onDone();
    else setErr(r.error.message);
  };
  return (
    <section className="hl-fxcheck" data-testid={`fixer-check-${a.issueKey}`} aria-label={`Unit ${unitNo(a.unitId)}, ${a.issueKey}: ${a.what}`}>
      <CompareSlider before={{ photoKey: a.photo?.key, hint: a.photo?.hint, label: 'The owner\'s report', spot: a.photo?.spot }} after={{ photoKey: a.done?.key, hint: a.done?.hint, label: 'The fixer\'s photo' }} testid={`fixer-check-ba-${a.issueKey}`} middle />
      <p className="hl-fxcheck-q">Does the fixer's photo show it fixed?</p>
      <div className="hl-fxcheck-act">
        <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy} data-testid="fixer-check-yes" onClick={() => answer(true)}><Icon name="check" size={16} />Looks done</button>
        <button type="button" className="hl-btn" disabled={busy} data-testid="fixer-check-no" onClick={() => answer(false)}><Icon name="x" size={16} />Not done</button>
        <button type="button" className="hl-link" data-testid="fixer-check-open" onClick={onOpen}>Open Unit {unitNo(a.unitId)}</button>
      </div>
      {err && <ErrorMsg message={err} />}
    </section>
  );
}
