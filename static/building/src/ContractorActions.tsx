// Two small links under a contractor's step: "Not our work" and "Need access". Each asks for one short line.
import { useState } from 'react';

export default function ContractorActions({ busy, onDispute, onAccess }: { busy: boolean; onDispute: (reason: string) => Promise<unknown>; onAccess: (when: string) => Promise<unknown> }) {
  const [open, setOpen] = useState<'dispute' | 'access' | null>(null);
  const [text, setText] = useState('');
  const go = async () => {
    await (open === 'dispute' ? onDispute(text) : onAccess(text));
    setOpen(null);
    setText('');
  };
  if (!open)
    return (
      <div className="hl-row hl-cactions">
        <button className="hl-btn subtle" data-testid="not-ours" onClick={() => setOpen('dispute')}>Not our work</button>
        <button className="hl-btn subtle" data-testid="need-access" onClick={() => setOpen('access')}>Need access</button>
      </div>
    );
  return (
    <div className="hl-row hl-cactions">
      <input className="hl-input" style={{ flex: 1 }} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={open === 'dispute' ? 'Whose work is it, or why not yours?' : 'When can you come? e.g. Tue 10 Dec, 9 to 11 am'} data-testid="caction-text" />
      <button className="hl-btn primary" disabled={busy || text.trim().length < 3} onClick={go} data-testid="caction-send">Send</button>
      <button className="hl-btn" onClick={() => setOpen(null)}>Cancel</button>
    </div>
  );
}
