// Demo sites only: one line above the tower or dashboard that tells a first-time visitor (a judge) where to click.
// It names the video's punch item and the earlier-stage one by the keys this site gave them. It goes away for good
// (in this browser) once one is opened or it is dismissed.
import { useState } from 'react';
import { Icon } from './icons';

const KEY = 'hl-start-dismissed';
const dismissed = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export default function StartHere({ story, wow, onOpen }: { story?: string; wow?: string; onOpen: (issueKey: string) => void }) {
  const [hidden, setHidden] = useState(dismissed);
  const first = story ?? wow;
  if (hidden || !first) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      // Storage off in this browser: it simply shows again next time.
    }
  };
  return (
    <div className="hl-start" role="note" data-testid="start-here">
      <Icon name="pin" size={16} />
      <span>
        <b>Start with {first}.</b> Try to close it in Jira: Jira refuses until every step is proven.
      </span>
      <button type="button" className="hl-btn primary" data-testid="start-open" onClick={() => { hide(); onOpen(first); }}>Open {first}</button>
      {story && wow && wow !== story && (
        <button type="button" className="hl-btn subtle" data-testid="start-open-early" onClick={() => { hide(); onOpen(wow); }}>Earlier stage: {wow}</button>
      )}
      <button type="button" className="hl-start-x" aria-label="Hide this tip" data-testid="start-hide" onClick={hide}>×</button>
    </div>
  );
}
