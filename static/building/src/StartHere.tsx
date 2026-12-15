// Demo sites only: a card at the top of the sidebar that tells a first-time visitor (a judge) where to click, in one
// sentence and two buttons, in the README's order: first the item Jira refuses (wow, HL-3), then the claim (story, HL-10). It names them by the keys
// this site gave them. It shows on every visit until the person uses it (opens an item from it, or hides it). Opening an
// item anywhere else hides it for this visit only. A used tip stays away in this browser for a day, or until the demo
// is reset (the setup page clears it), so a browser that ran the demo before still shows it to the next judge.
import { useEffect, useState } from 'react';
import { Icon } from './icons';

const KEY = 'hl-start-used:';
const DAY_MS = 24 * 60 * 60 * 1000;
const usedBefore = (wow?: string) => {
  try {
    const at = Number(localStorage.getItem(KEY + wow));
    return !!wow && at > 0 && Date.now() - at < DAY_MS;
  } catch {
    return false;
  }
};
/** The demo was reset: the tip shows again (the setup page calls it; same origin as the dashboard). */
export function startTipAgain() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(KEY)) localStorage.removeItem(k);
  } catch {
    // Storage off: nothing was kept.
  }
}

export default function StartHere({ story, wow, opened, onOpen }: { story?: string; wow?: string; opened?: string | null; onOpen: (issueKey: string) => void }) {
  const [hidden, setHidden] = useState(() => usedBefore(wow));
  const first = wow ?? story;
  const then = story && story !== first ? story : undefined;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY + wow, String(Date.now()));
    } catch {
      // Storage off in this browser: it simply shows again next time.
    }
  };
  // Opened from the table, the tower or a link: the tip steps aside for this visit.
  useEffect(() => {
    if (opened) setHidden(true);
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
