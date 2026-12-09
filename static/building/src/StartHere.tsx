// Demo sites only: a card at the top of the sidebar that tells a first-time visitor (a judge) where to click, in the
// README's order: first the item Jira refuses (wow, HL-3), then the claim (story, HL-10). It names them by the keys
// this site gave them. It goes away for good (in this browser) once the last of them has been opened, from here or
// from anywhere else, or it is dismissed.
import { useEffect, useState } from 'react';
import { Icon } from './icons';

const KEY = 'hl-start-dismissed';
const dismissed = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export default function StartHere({ story, wow, opened, onOpen }: { story?: string; wow?: string; opened?: string | null; onOpen: (issueKey: string) => void }) {
  const [hidden, setHidden] = useState(dismissed);
  const first = wow ?? story;
  const then = story && story !== first ? story : undefined;
  const last = then ?? first;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Storage off in this browser: it simply shows again next time.
    }
  };
  // Opened from the table, the tower or a link: once the last item is open, the tip has done its job.
  useEffect(() => {
    if (last && opened === last && !hidden) hide();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, last]);
  if (hidden || !first) return null;
  return (
    <div className="hl-start" role="note" data-testid="start-here">
      <Icon name="pin" size={16} />
      <span>
        <b>Start with {first}.</b> Try to move it to Done: Jira refuses until every step is proven.
        {then && <> Then open {then}: one step claims more crew than the procedure allows, so Jira refuses again.</>}
      </span>
      <button type="button" className="hl-start-x" aria-label="Hide this tip" data-testid="start-hide" onClick={hide}><Icon name="x" size={14} /></button>
      <div className="hl-start-actions">
        <button type="button" className="hl-btn primary" data-testid="start-open" onClick={() => { if (!then) hide(); onOpen(first); }}>Open {first}</button>
        {then && <button type="button" className="hl-btn subtle" data-testid="start-open-then" onClick={() => { hide(); onOpen(then); }}>Then {then}</button>}
      </div>
    </div>
  );
}
