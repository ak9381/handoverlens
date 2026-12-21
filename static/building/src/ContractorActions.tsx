// One small link under a contractor's step, "Problem with this item?", that opens the two rare actions:
// "Not our work" asks for one short line; "Need access" asks for a day and time on a picker, set on a clock face
// against the site's work hours (amber outside them) before it is sent.
import { useState } from 'react';
import type { Hours } from '@app/core/legalTypes';
import { validVisit, visitWords } from '@app/core/visitTime';
import VisitClock from './VisitClock';

export default function ContractorActions({ busy, onDispute, onAccess, hours }: { busy: boolean; onDispute: (reason: string) => Promise<unknown>; onAccess: (when: string, at?: string) => Promise<unknown>; hours?: Hours & { cite?: string } }) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<'dispute' | 'access' | null>(null);
  const [text, setText] = useState('');
  const go = async () => {
    await (open === 'dispute' ? onDispute(text) : onAccess(visitWords(text), text));
    setOpen(null);
    setMenu(false);
    setText('');
  };
  if (!open)
    return (
      <div className="hl-row hl-cactions">
        {menu ? (
          <>
            <button className="hl-btn subtle" data-testid="not-ours" autoFocus onClick={() => setOpen('dispute')}>Not our work</button>
            <button className="hl-btn subtle" data-testid="need-access" onClick={() => setOpen('access')}>Need access</button>
          </>
        ) : (
          <button className="hl-btn subtle" data-testid="item-problem" onClick={() => setMenu(true)}>Problem with this item?</button>
        )}
      </div>
    );
  const ready = open === 'dispute' ? text.trim().length >= 3 : validVisit(text);
  return (
    <div className="hl-cactions-open">
      <div className="hl-row hl-cactions">
        {open === 'dispute' ? (
          <input className="hl-input" style={{ flex: 1 }} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Whose work is it, or why not yours?" aria-label="Whose work is it, or why not yours?" data-testid="caction-text" />
        ) : (
          <input className="hl-input" type="datetime-local" style={{ flex: 1 }} autoFocus value={text} onChange={(e) => setText(e.target.value.slice(0, 16))} aria-label="When can you come? Day and time" data-testid="visit-at" />
        )}
        <button className="hl-btn primary" data-variant="primary" disabled={busy || !ready} onClick={go} data-testid="caction-send">Send</button>
        <button className="hl-btn" onClick={() => { setOpen(null); setText(''); }}>Cancel</button>
      </div>
      {open === 'access' && validVisit(text) && <VisitClock at={text} when={visitWords(text)} hours={hours} />}
    </div>
  );
}
