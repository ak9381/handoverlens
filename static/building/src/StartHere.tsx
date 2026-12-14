// Demo sites only: a card at the top of the sidebar that tells a first-time visitor (a judge) where to click, in one
// sentence and two buttons, in the README's order: first the item Jira refuses (wow, HL-3), then the claim (story, HL-10). It names them by the keys
// this site gave them. It shows on every visit until the person opens their first punch item, from here or from
// anywhere else, or dismisses it; then it goes away for good (in this browser).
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
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Storage off in this browser: it simply shows again next time.
    }
  };
  // Opened from here, the table, the tower or a link: once any item is open, the tip has done its job.
  useEffect(() => {
    if (opened && !hidden) hide();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  if (hidden || !first) return null;
  return (
    <div className="hl-start" role="note" data-testid="start-here">
      <Icon name="pin" size={16} />
      <span><b>Try to close {first}</b> and watch Jira refuse it.</span>
      <button type="button" className="hl-start-x" aria-label="Hide this tip" data-testid="start-hide" onClick={hide}><Icon name="x" size={14} /></button>
      <div className="hl-start-actions">
        <button type="button" className="hl-btn primary" data-testid="start-open" onClick={() => { hide(); onOpen(first); }}>Open {first}</button>
        {then && <button type="button" className="hl-btn subtle" data-testid="start-open-then" onClick={() => { hide(); onOpen(then); }}>Then {then}</button>}
      </div>
    </div>
  );
}
