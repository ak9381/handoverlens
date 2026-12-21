import { useState } from 'react';
import { askAgent } from './api';
import { Mark } from './agentMarks';

/** Hands a just-raised punch item to the SmartSnagFix agent in Rovo, which reads its photo and asks the follow-ups. */
export default function AskWalk({ issueKey }: { issueKey: string }) {
  const [note, setNote] = useState<string | null>(null);
  const prompt = `Walk ${issueKey} with me`;
  const ask = async () => {
    const r = await askAgent(prompt);
    setNote(r === 'opened' ? null : r === 'unavailable' ? 'Rovo is not on for this site.' : `In Jira this opens SmartSnagFix in Rovo with "${prompt}".`);
  };
  return (
    <span className="hl-ask-walk">
      <button className="hl-btn" data-testid="ask-walk" onClick={ask}><Mark id="penn" size={16} />Ask Penn about {issueKey}</button>
      {note && <span className="hl-msg info" role="status" data-testid="ask-walk-note">{note}</span>}
    </span>
  );
}
