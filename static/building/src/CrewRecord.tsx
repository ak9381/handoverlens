// The crew's own record on their queue (lane F4): one cell per closed item, green when it was proven the first time,
// red when it came back. The same counts the site team sees on the scorecard (contractorScorecard, own work orders only).
// RecordBar is that record's one look everywhere a contractor's record is drawn (A9): the crew's queue, the portal, the
// Rework rows and roll-up, the VP gadget and Who can fix this.
import { useEffect, useState } from 'react';
import type { Scorecards } from '@app/service/service';
import { call } from './api';
import './styles/crewrec.css';

/** Above this many items the cells would wrap: the bar is drawn as three lengths instead. */
const MAX_CELLS = 40;

/**
 * A contractor's record: green proven the first time, red came back, grey still open; the count after it. label: the
 * same in words for assistive tech (the drawing is hidden from it). closed defaults to proven plus came back.
 */
export function RecordBar({ proven, back, open = 0, closed = proven + back, label, testid }: { proven: number; back: number; open?: number; closed?: number; label: string; testid?: string }) {
  const n = (v: number) => Math.max(0, Math.round(v));
  const parts: [number, string][] = [[n(proven), 'ok'], [n(back), 'back'], [n(open), 'open']];
  const total = parts.reduce((t, [v]) => t + v, 0);
  return (
    <span className="hl-recbar" role="img" aria-label={label} title={label} data-testid={testid}>
      <span className={`hl-crewrec-cells${total > MAX_CELLS ? ' whole' : ''}`} aria-hidden="true">
        {total > MAX_CELLS
          ? parts.filter(([v]) => v).map(([v, c]) => <i key={c} className={c} style={{ flexGrow: v }} />)
          : parts.flatMap(([v, c]) => Array.from({ length: v }, (_, i) => <i key={`${c}${i}`} className={c} />))}
      </span>
      {/* Nothing closed yet: the count says how many are open, never 0/0. */}
      <span className="hl-crewrec-n" aria-hidden="true">{n(closed) ? <><b>{n(proven)}</b>/{n(closed)}{back ? <em> {n(back)} back</em> : null}</> : `${n(open)} open`}</span>
    </span>
  );
}

/** One row per trade: the trade, then its record bar. The crew's queue reads it here; the portal list gets it served. */
export function RecordList({ rows }: { rows: { trade: string; discipline: string; closed: number; first: number; back: number }[] }) {
  if (!rows.length) return null;
  return (
    <ul className="hl-crewrec" data-testid="crew-record" aria-label="Your record">
      {rows.map((c) => {
        const words = `${c.trade}: ${c.first} of ${c.closed} proven the first time${c.back ? `, ${c.back} came back` : ''}`;
        return (
          <li key={c.discipline} data-testid={`crew-record-${c.discipline}`} aria-label={words} title={words}>
            <span className="hl-crewrec-trade" aria-hidden="true">{c.trade}</span>
            <RecordBar proven={c.first} back={c.back} label={words} />
          </li>
        );
      })}
    </ul>
  );
}

export default function CrewRecord({ refreshKey }: { refreshKey?: unknown }) {
  const [d, setD] = useState<Scorecards | null>(null);
  useEffect(() => {
    let live = true;
    void call<Scorecards>('contractorScorecard', {}).then((r) => live && setD(r.ok ? r.data : null));
    return () => {
      live = false;
    };
  }, [refreshKey]);
  const rows = (d?.cards ?? []).filter((c) => c.closed > 0).map((c) => {
    const back = Math.min(c.comebacks.length, c.closed);
    return { trade: c.trade, discipline: c.discipline, closed: c.closed, first: c.closed - back, back };
  });
  return <RecordList rows={rows} />;
}
