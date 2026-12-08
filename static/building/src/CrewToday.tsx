// Site > Crew on site today: the site engineer (QA) counts each contractor's crew once a day. One card per contractor
// with work today: big minus and plus, pre-filled (today's count, else the last one, else the crew claimed today), one
// Save, an optional crew photo. The server checks the role, stamps the time and the day. Only QA gets cards back.
import { useEffect, useRef, useState } from 'react';
import type { MusterToday } from '@app/service/service';
import { fmtDate } from '@app/core/rera';
import { call } from './api';
import { preparePhoto } from './photo';
import { Stepper } from './ui';

/** "7:42 AM" in the viewer's clock. */
const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function Card({ r, onSaved }: { r: MusterToday['rows'][number]; onSaved: () => void }) {
  const [n, setN] = useState(String(r.muster?.headcount ?? r.suggest ?? 0));
  const [names, setNames] = useState((r.muster?.names ?? []).join(', '));
  const [shot, setShot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const onFile = async (f?: File) => {
    if (!f) return;
    setErr(null);
    try {
      setShot((await preparePhoto(f)).dataUrl);
    } catch {
      setErr('That photo could not be read. Try another.');
    }
  };
  const save = async () => {
    setBusy(true);
    setErr(null);
    const res = await call('recordMuster', { woId: r.woId, headcount: Number(n || 0), ...(names.trim() ? { names } : {}), ...(shot ? { dataUrl: shot } : {}) });
    setBusy(false);
    if (!res.ok) return setErr(res.error.message);
    onSaved();
  };
  const id = `muster-${r.woId}`;
  const m = r.muster;
  return (
    <li className="hl-muster-row" data-testid={id}>
      <div className="hl-muster-who">
        <b>{r.contractor}</b>
        <small>{r.woId} · {r.trade}</small>
      </div>
      <div className="hl-muster-act">
        <label htmlFor={`${id}-n`} className="hl-sr">Crew seen on site for {r.contractor}</label>
        <Stepper id={`${id}-n`} value={n} onChange={setN} label={`crew for ${r.contractor}`} testId={`${id}-count`} big />
        <button className="hl-btn primary hl-muster-save" disabled={busy} onClick={save} data-testid={`${id}-save`}>{m ? 'Update' : 'Save'}</button>
      </div>
      {m && <div className="hl-muster-saved" data-testid={`${id}-saved`}>Saved {clock(m.recordedAt)} by {m.by.replace(/ \(\w+\)$/, "")}{m.photo ? ' · photo' : ''}{m.edits ? ` · edited ${m.edits === 1 ? 'once' : `${m.edits} times`}` : ''}</div>}
      <div className="hl-muster-foot">
        <div className="hl-muster-photo">
          <input ref={file} type="file" accept="image/*" capture="environment" hidden data-testid={`${id}-file`} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          {shot ? <img src={shot} alt={`Crew photo for ${r.contractor}, not saved yet`} data-testid={`${id}-shot`} /> : null}
          <button type="button" className="hl-btn subtle" onClick={() => file.current?.click()} data-testid={`${id}-photo`}>
            {shot ? 'Retake photo' : m?.photo ? 'Replace crew photo' : 'Add a photo of the crew'}
          </button>
        </div>
        <details className="hl-muster-more">
          <summary>Names (optional)</summary>
          <input className="hl-input" value={names} placeholder="Sam, Lee, Ana" onChange={(e) => setNames(e.target.value)} aria-label={`Names of the crew for ${r.contractor}`} />
        </details>
      </div>
      {err && <div className="hl-msg error" role="alert">{err}</div>}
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
    <section className="hl-dcard wide hl-crew" data-testid="crew-today">
      <h2>Crew on site today <small>{fmtDate(`${d.day}T12:00:00Z`)} · count who you see</small></h2>
      {!d.rows.length && <div className="hl-cq-empty">No contractor has work on site today.</div>}
      <ul className="hl-muster">
        {d.rows.map((r) => <Card key={`${r.woId}-${r.muster?.recordedAt ?? ''}`} r={r} onSaved={() => { setTick((t) => t + 1); onSaved(); }} />)}
      </ul>
    </section>
  );
}
