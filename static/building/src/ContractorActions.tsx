// One small link under a contractor's step, "Problem with this item?", that opens the two rare actions:
// "Not our work" and "Need access". Each asks for one short line.
import { useState } from 'react';

export default function ContractorActions({ busy, onDispute, onAccess }: { busy: boolean; onDispute: (reason: string) => Promise<unknown>; onAccess: (when: string) => Promise<unknown> }) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<'dispute' | 'access' | null>(null);
  const [text, setText] = useState('');
  const go = async () => {
    await (open === 'dispute' ? onDispute(text) : onAccess(text));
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
  return (
    <div className="hl-row hl-cactions">
      <input className="hl-input" style={{ flex: 1 }} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={open === 'dispute' ? 'Whose work is it, or why not yours?' : 'When can you come? e.g. Tue 10 Dec, 9 to 11 am'} aria-label={open === 'dispute' ? 'Whose work is it, or why not yours?' : 'When can you come?'} data-testid="caction-text" />
      <button className="hl-btn primary" data-variant="primary" disabled={busy || text.trim().length < 3} onClick={go} data-testid="caction-send">Send</button>
      <button className="hl-btn" onClick={() => setOpen(null)}>Cancel</button>
    </div>
  );
}
