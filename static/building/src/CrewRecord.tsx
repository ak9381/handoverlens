// The crew's own record on their queue (lane F4): one cell per closed item, green when it was proven the first time,
// red when it came back. The same counts the site team sees on the scorecard (contractorScorecard, own work orders only).
import { useEffect, useState } from 'react';
import type { Scorecards } from '@app/service/service';
import { call } from './api';
import './styles/crewrec.css';

export default function CrewRecord({ refreshKey }: { refreshKey?: unknown }) {
  const [d, setD] = useState<Scorecards | null>(null);
  useEffect(() => {
    let live = true;
    void call<Scorecards>('contractorScorecard', {}).then((r) => live && setD(r.ok ? r.data : null));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  const cards = (d?.cards ?? []).filter((c) => c.closed > 0);
  if (!cards.length) return null;
  return (
    <ul className="hl-crewrec" data-testid="crew-record" aria-label="Your record">
      {cards.map((c) => {
        const back = Math.min(c.comebacks.length, c.closed);
        const first = c.closed - back;
        const words = `${c.trade}: ${first} of ${c.closed} proven the first time${back ? `, ${back} came back` : ''}`;
        return (
          <li key={c.discipline} data-testid={`crew-record-${c.discipline}`} aria-label={words} title={words}>
            <span className="hl-crewrec-trade" aria-hidden="true">{c.trade}</span>
            <span className="hl-crewrec-cells" aria-hidden="true">
              {Array.from({ length: c.closed }, (_, i) => <i key={i} className={i < first ? 'ok' : 'back'} />)}
            </span>
            <span className="hl-crewrec-n" aria-hidden="true"><b>{first}</b>/{c.closed}{back ? <em> {back} back</em> : null}</span>
          </li>
        );
      })}
    </ul>
  );
}
