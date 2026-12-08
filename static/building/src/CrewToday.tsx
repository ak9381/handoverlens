// Overview > Crew on site today: the site engineer (QA) counts each contractor's crew once a day, one row per work
// order with work on site. A stepper and Save: one tap per contractor. The server stamps the time and the day.
// Only QA gets rows back; everyone else sees nothing here.
import { useEffect, useState } from 'react';
import type { MusterToday } from '@app/service/service';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import { Stepper, fmtTime } from './ui';

function Row({ r, onSaved }: { r: MusterToday['rows'][number]; onSaved: () => void }) {
  const [n, setN] = useState(String(r.muster?.headcount ?? 0));
  const [names, setNames] = useState((r.muster?.names ?? []).join(', '));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setErr(null);
    const res = await call('recordMuster', { woId: r.woId, headcount: Number(n || 0), ...(names.trim() ? { names } : {}) });
    setBusy(false);
    if (!res.ok) return setErr(res.error.message);
    onSaved();
  };
  const id = `muster-${r.woId}`;
  return (
    <li className="hl-muster-row" data-testid={id}>
      <div className="hl-muster-who">
        <b>{r.contractor}</b>
        <small>{r.woId} · {r.trade} · {r.work}</small>
        {r.muster && <small data-testid={`${id}-saved`}>Saved {r.muster.headcount} at {fmtTime(r.muster.recordedAt)} by {r.muster.by}{r.muster.edits ? ` · edited ${r.muster.edits} ${r.muster.edits === 1 ? 'time' : 'times'}` : ''}</small>}
      </div>
      <div className="hl-muster-act">
        <label htmlFor={`${id}-n`} className="hl-sr">Crew seen on site for {r.contractor}</label>
        <Stepper id={`${id}-n`} value={n} onChange={setN} label={`crew for ${r.contractor}`} testId={`${id}-count`} />
        <button className="hl-btn primary" disabled={busy} onClick={save} data-testid={`${id}-save`}>{r.muster ? 'Update' : 'Save'}</button>
      </div>
      <details className="hl-muster-more">
        <summary>Names (optional)</summary>
        <input className="hl-input" value={names} placeholder="Sam, Lee, Ana" onChange={(e) => setNames(e.target.value)} aria-label={`Names of the crew for ${r.contractor}`} />
      </details>
      {err && <div className="hl-msg error">{err}</div>}
    </li>
  );
}

export default function CrewToday({ refreshKey, onSaved }: { refreshKey: number; onSaved: () => void }) {
  const [d, setD] = useState<MusterToday | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    call<MusterToday>('musterToday').then((r) => setD(r.ok ? r.data : null));
  }, [refreshKey, tick]);
  if (!d || !d.on) return null;
  return (
    <section className="hl-dcard wide" data-testid="crew-today">
      <h2>Crew on site today <small>{fmtDate(`${d.day}T12:00:00Z`)} · count what you see; contractors never enter this</small></h2>
      {!d.rows.length && <div className="hl-cq-empty">No contractor has work on site today.</div>}
      <ul className="hl-muster">
        {d.rows.map((r) => <Row key={`${r.woId}-${r.muster?.recordedAt ?? ''}`} r={r} onSaved={() => { setTick((t) => t + 1); onSaved(); }} />)}
      </ul>
      <p className="hl-bill-note">The bill check certifies labour for a day up to the crew counted here. A day with steps but no count is not certified.</p>
    </section>
  );
}
