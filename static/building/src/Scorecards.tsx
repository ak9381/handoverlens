// Contractor records, counted from stored punch items and claims: the record that opens under a contractor's bar on
// the Overview, and the one-line record shown when QA picks a contractor on a punch item. The record ends with
// "Send AquaSeal their list" (SendList.tsx).
import { useEffect, useState } from 'react';
import type { Scorecards } from '@app/service/service';
import type { Scorecard } from '@app/core/scorecard';
import { call } from './api';
import { SendList } from './SendList';
import './styles/ledger.css';

/** Cards the caller may see, or null (none yet, or not allowed: owners and witnesses get nothing). A null key skips the call. */
export function useScorecards(refreshKey?: unknown): Scorecards | null {
  const [data, setData] = useState<Scorecards | null>(null);
  useEffect(() => {
    let live = true;
    if (refreshKey === null) return setData(null);
    call<Scorecards>('contractorScorecard', {}).then((r) => live && setData(r.ok ? r.data : null));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  return data;
}

/** The card for a work order's contractor and trade. */
export const cardFor = (d: Scorecards | null, woId: string): Scorecard | undefined => d?.cards.find((c) => c.woIds.includes(woId));

/** A contractor's cards, busiest trade first: where most work went is where a record means most. */
export const cardsOf = (d: Scorecards | null, contractor: string): Scorecard[] =>
  (d?.cards ?? []).filter((c) => c.contractor === contractor && c.assigned).sort((a, b) => b.assigned - a.assigned || a.trade.localeCompare(b.trade));

/** The record under a contractor's bar: per trade its counts, then each comeback as a link to both punch items. */
export function ContractorRecord({ id, cards, d, onOpenSnag }: { id: string; cards: Scorecard[]; d: Scorecards; onOpenSnag: (issueKey: string, unitId: string) => void }) {
  return (
    <div className="hl-score-more" id={id} data-testid="score-open">
      {cards.map((c) => (
        <div key={c.discipline}>
          <b>{c.trade}</b>, {c.line}, {c.detail}{c.withheld !== undefined && d.ratesNote ? ` (${d.ratesNote.toLowerCase()})` : ''}
          {c.chargeLine && (
            <div className="hl-score-ledger" data-testid="score-ledger">
              <b>Back-charges</b>: {c.chargeLine.slice(c.contractor.length + 2)}
              {(c.charges ?? []).filter((r) => r.status !== 'cured').map((r) => (
                <div key={r.issueKey}>
                  <button className="hl-link" onClick={() => onOpenSnag(r.issueKey, r.unitId)}>{r.issueKey}</button>{r.line.slice(r.issueKey.length)}
                </div>
              ))}
            </div>
          )}
          {c.comebacks.map((x) => (
            <div key={x.issueKey}>
              <button className="hl-link" onClick={() => onOpenSnag(x.issueKey, x.unitId)}>{x.issueKey}</button> came back after{' '}
              <button className="hl-link" onClick={() => onOpenSnag(x.of, x.unitId)}>{x.of}</button>
            </div>
          ))}
        </div>
      ))}
      {cards[0] && <SendList company={cards[0].contractor} />}
    </div>
  );
}
