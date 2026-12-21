// The Rules lens's title block (and its floor grid when there is no 3D): the lens sentence with the scale icon, and
// the one flag card a tap opens. The building itself is the sheet's tower in the flags' tones (Sheet.tsx rulesTones).
import { useState } from 'react';
import type { FlagView } from '@app/core/legalTypes';
import type { PlanUnit } from '@app/service/service';
import LegalLens from './LegalLens';
import { lensSentence } from './legalMath';
import { AckFlag } from './Rates';
import { openJql } from './api';
import { Icon } from './icons';
import type { HomeLegal } from './Dashboard';
import type { RuleTone } from './Tower3D';

export default function RulesBlock({ legal, units, grid, onChanged }: { legal: HomeLegal; units: PlanUnit[]; grid?: boolean; onChanged?: () => void }) {
  const live = legal.flags.filter((f) => !f.closed);
  // A flag with no floors (a procedure step, the Local rules page) opens by itself: the sentence names it.
  const floorless = live.find((f) => !f.ack && !(f.scope.kind === 'wo' && legal.woFloors[f.scope.woId]));
  // The lens opens on its flag card (the open one first): the reason is the point of the lens.
  const [picked, setPicked] = useState<string | null>(floorless?.id ?? (live.find((f) => !f.ack) ?? live[0])?.id ?? null);
  const sentence = lensSentence(legal.flags, legal.woFloors);
  const tone = (f: FlagView): RuleTone => (f.ack ? 'acknowledged' : 'open');
  const card = live.find((f) => f.id === picked);
  // The same items in Jira's own search, by the app's search aliases on handoverlens.legal (manifest hl-legal-index).
  const inJira = live.length > 0 && <button type="button" className="hl-link hl-legal-jql" data-testid="legal-jql" data-jql={LEGAL_JQL} onClick={() => void openJql(LEGAL_JQL)}><Icon name="search" size={16} />Open these in Jira</button>;
  // No 3D: the floor grid holds the sentence and the card, on the stage.
  if (grid) {
    const floors = live.flatMap((f) => (f.scope.kind === 'wo' && legal.woFloors[f.scope.woId] ? [{ ...legal.woFloors[f.scope.woId], tone: tone(f), flagId: f.id }] : []));
    return <><LegalLens plan={units} units={{}} floors={floors} sentence={sentence} onPick={setPicked} />{card && <AckFlag key={card.id} flag={card} floors={card.scope.kind === 'wo' ? legal.woFloors[card.scope.woId] : undefined} onDone={() => onChanged?.()} />}{inJira}</>;
  }
  const first = (live.find((f) => !f.ack) ?? live[0])?.id;
  return (
    <>
      {first
        ? <button type="button" className="hl-legal-sentence hl-sentence" data-testid="legal-sentence" onClick={() => setPicked(first)}><Icon name="scale" size={20} /><span>{sentence}</span></button>
        : <p className="hl-legal-sentence hl-sentence" data-testid="legal-sentence"><Icon name="scale" size={20} /><span>{sentence}</span></p>}
      {card && <AckFlag key={card.id} flag={card} floors={card.scope.kind === 'wo' ? legal.woFloors[card.scope.woId] : undefined} onDone={() => onChanged?.()} />}
      {inJira}
    </>
  );
}

/** Items with a legal flag, open or acknowledged, open ones first. */
export const LEGAL_JQL = 'ssfLegalOpen > 0 OR ssfLegalAck > 0 ORDER BY ssfLegalOpen DESC';
