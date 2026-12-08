// Contractor records, counted from stored punch items and claims: the Overview card, and the one-line record
// shown when QA picks a contractor and on the bill check. Read only.
import { useEffect, useState } from 'react';
import type { Scorecards } from '@app/service/service';
import type { Scorecard } from '@app/core/scorecard';
import { call } from './api';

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

export default function ContractorsCard({ refreshKey, onOpenSnag }: { refreshKey: number; onOpenSnag: (issueKey: string, unitId: string) => void }) {
  const d = useScorecards(refreshKey);
  const [open, setOpen] = useState<string | null>(null);
  if (!d?.cards.length) return null;
  // Busiest first: where most work went is where a record means most.
  const cards = [...d.cards].filter((c) => c.assigned).sort((a, b) => b.assigned - a.assigned || a.contractor.localeCompare(b.contractor));
  return (
    <section className="hl-dcard wide" data-testid="scorecards">
      <h2>Contractors <small>counted from punch items and claims</small></h2>
      <ul className="hl-dlist hl-score">
        {cards.map((c) => {
          const k = `${c.contractor}|${c.discipline}`;
          return (
            <li key={k}>
              <button onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k} data-testid={`score-${c.woIds[0]}`}>
                <span className="what">{c.contractor} · {c.trade}</span>
                <span className="where">{c.line}</span>
              </button>
              {open === k && (
                <div className="hl-score-more" data-testid="score-open">
                  <div>{c.detail}{c.withheld !== undefined && d.ratesNote ? ` (${d.ratesNote.toLowerCase()})` : ''}</div>
                  {c.comebacks.map((x) => (
                    <div key={x.issueKey}>
                      <button className="hl-link" onClick={() => onOpenSnag(x.issueKey, x.unitId)}>{x.issueKey}</button> came back after{' '}
                      <button className="hl-link" onClick={() => onOpenSnag(x.of, x.unitId)}>{x.of}</button>
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="hl-bill-note">{d.note}</p>
    </section>
  );
}
