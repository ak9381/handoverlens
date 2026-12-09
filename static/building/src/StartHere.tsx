// Demo sites only: a card at the top of the sidebar that tells a first-time visitor (a judge) where to click.
// It names the video's punch item and the earlier-stage one by the keys this site gave them. It goes away for good
// (in this browser) once that item has been opened, from here or from anywhere else, or it is dismissed.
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
  const first = story ?? wow;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Storage off in this browser: it simply shows again next time.
    }
  };
  // Opened from the table, the tower or a link: the tip has done its job.
  useEffect(() => {
    if (first && opened === first && !hidden) hide();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, first]);
  if (hidden || !first) return null;
  return (
    <div className="hl-start" role="note" data-testid="start-here">
      <Icon name="pin" size={16} />
      <span>
        <b>Start with {first}.</b> Try to close it in Jira: Jira refuses until every step is proven.
      </span>
      <button type="button" className="hl-start-x" aria-label="Hide this tip" data-testid="start-hide" onClick={hide}><Icon name="x" size={14} /></button>
      <div className="hl-start-actions">
        <button type="button" className="hl-btn primary" data-testid="start-open" onClick={() => { hide(); onOpen(first); }}>Open {first}</button>
        {story && wow && wow !== story && (
          <button type="button" className="hl-btn subtle" data-testid="start-open-early" onClick={() => { hide(); onOpen(wow); }}>Earlier stage: {wow}</button>
        )}
      </div>
    </div>
  );
}
