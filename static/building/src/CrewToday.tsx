// Site > Crew on site today: the site engineer (QA) counts each contractor's crew once a day. One card per contractor
// with work today: big minus and plus, pre-filled (today's count, else the last one, else the crew claimed today), one
// Save, an optional crew photo. The server checks the role, stamps the time and the day. Only QA gets cards back.
// Names typed once join the work order's roster: the next day each name is one tap, and the count follows the ticks.
import { useEffect, useRef, useState } from 'react';
import type { MusterToday } from '@app/service/service';
import { fmtDate } from '@app/core/rera';
import { clockTime } from './clock';
import { call } from './api';
import { preparePhoto } from './photo';
import { Stepper } from './ui';
import { Icon } from './icons';
import { musterChanged } from './words';

/** "Sam Lee" gives "SL", "Ana" gives "AN". */
const initials = (name: string) => {
  const w = name.trim().split(/\s+/);
  return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase();
};

/** The saved crew photo, loaded once for the card's thumbnail. */
function useSavedPhoto(photoKey?: string): string | undefined {
  const [src, setSrc] = useState<string | undefined>();
  useEffect(() => {
    if (!photoKey) return setSrc(undefined);
    let live = true;
    call<{ dataUrl?: string }>('getPhoto', { photoKey }).then((r) => live && r.ok && setSrc(r.data.dataUrl));
    return () => {
      live = false;
    };
  }, [photoKey]);
  return src;
}

function Card({ r, onSaved, timeZone }: { r: MusterToday['rows'][number]; onSaved: () => void; timeZone?: string }) {
  const [n, setN] = useState(String(r.muster?.headcount ?? r.suggest ?? 0));
  const [roster, setRoster] = useState<string[]>(r.roster ?? []);
  const [ticked, setTicked] = useState<string[]>(r.muster?.names ?? []);
  const [adds, setAdds] = useState<{ name: string; phone?: string }[]>([]);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  // A tap made while a save is on its way must survive the reload that follows it: the card only takes the saved
  // values from the server when nothing changed here since the last save (or when someone else saved).
  const dirty = useRef(false);
  useEffect(() => {
    if (dirty.current) return;
    setN(String(r.muster?.headcount ?? r.suggest ?? 0));
    setTicked(r.muster?.names ?? []);
    setRoster(r.roster ?? []);
  }, [r.muster?.recordedAt]);
  // Ticking names sets the count; the number can still be used on its own.
  const setTicks = (next: string[]) => {
    dirty.current = true;
    setTicked(next);
    setN(String(next.length));
  };
  const tick = (name: string) => setTicks(ticked.includes(name) ? ticked.filter((x) => x !== name) : [...ticked, name]);
  const addName = () => {
    const name = newName.trim().replace(/\s+/g, ' ');
    if (!name) return;
    dirty.current = true;
    if (!roster.some((x) => x.toLowerCase() === name.toLowerCase())) setRoster([...roster, name]);
    setAdds([...adds, { name, ...(newPhone.trim() ? { phone: newPhone.trim() } : {}) }]);
    if (!ticked.some((x) => x.toLowerCase() === name.toLowerCase())) setTicks([...ticked, name]);
    setNewName('');
    setNewPhone('');
  };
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
    dirty.current = false;
    setBusy(true);
    setErr(null);
    const res = await call('recordMuster', { woId: r.woId, headcount: Number(n || 0), ...(ticked.length ? { names: ticked } : {}), ...(adds.length ? { add: adds } : {}), ...(shot ? { dataUrl: shot } : {}) });
    setBusy(false);
    if (!res.ok) return setErr(res.error.message);
    // The new names are on the roster now: a later save must not send them again (that would re-tick them).
    setAdds([]);
    setShot(null);
    onSaved();
  };
  const id = `muster-${r.woId}`;
  const m = r.muster;
  // One Save button: live while there is something new to save, plainly disabled once it is saved.
  const changed = musterChanged({ n, ticked, adds: adds.length, shot: !!shot }, m);
  const saved = useSavedPhoto(m?.photoKey);
  return (
    <li className="hl-muster-row" data-testid={id}>
      <div className="hl-muster-top">
        <div className="hl-muster-who" title={`${r.woId} · ${r.trade}`}>
          <b>{r.contractor}</b>
          <small>{r.woId} · {r.trade}</small>
        </div>
        <div className="hl-muster-photo">
          <input ref={file} type="file" accept="image/*" capture="environment" hidden data-testid={`${id}-file`} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="hl-muster-shotbtn" onClick={() => file.current?.click()} data-testid={`${id}-photo`} aria-label={shot ? 'Retake photo' : m?.photo ? 'Replace crew photo' : 'Add a photo of the crew'} title={shot ? 'Retake photo' : m?.photo ? 'Replace crew photo' : 'Add a photo of the crew'}>
            {shot ? <img src={shot} alt={`Crew photo for ${r.contractor}, not saved yet`} data-testid={`${id}-shot`} /> : saved ? <img src={saved} alt={`Crew photo for ${r.contractor}, saved`} /> : <Icon name="camera" size={22} />}
          </button>
        </div>
      </div>
      <div className="hl-muster-act">
        <label htmlFor={`${id}-n`} className="hl-sr">Crew seen on site for {r.contractor}</label>
        <Stepper id={`${id}-n`} value={n} onChange={(v) => { dirty.current = true; setN(v); }} label={`crew for ${r.contractor}`} testId={`${id}-count`} big />
        <button className="hl-btn primary hl-muster-save" disabled={busy || !changed} aria-describedby={m && !changed ? `${id}-saved` : undefined} onClick={save} data-testid={`${id}-save`}>Save</button>
      </div>
      <div className="hl-chips hl-roster" role="group" aria-label={`Who is on site for ${r.contractor}`} data-testid={`${id}-roster`}>
        {roster.map((name) => (
          <button key={name} type="button" className="hl-avatar" aria-pressed={ticked.includes(name)} aria-label={name} title={name} data-testid={`${id}-name-${name}`} onClick={() => tick(name)}>
            {initials(name)}
          </button>
        ))}
        <details className="hl-muster-more" data-testid={`${id}-more`}>
          <summary className="hl-avatar add" aria-label={roster.length ? 'Add a name' : 'Names (optional)'} title={roster.length ? 'Add a name' : 'Names (optional)'}>+</summary>
          <div className="hl-roster-add">
            <input className="hl-input" value={newName} placeholder="Name" data-testid={`${id}-new-name`} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addName()} aria-label={`Name of a crew member for ${r.contractor}`} />
            <input className="hl-input" value={newPhone} placeholder="Phone (optional)" inputMode="tel" data-testid={`${id}-new-phone`} onChange={(e) => setNewPhone(e.target.value)} aria-label="Phone (optional)" />
            <button type="button" className="hl-btn" data-testid={`${id}-add-name`} onClick={addName} disabled={!newName.trim()}>Add</button>
          </div>
        </details>
        <small className="hl-roster-note">{!roster.length ? 'Add names' : ticked.length ? `${ticked.length} named` : 'Tap who you see'}</small>
      </div>
      {m && <div className="hl-muster-saved"><Icon name="check" size={14} /> <span data-testid={`${id}-saved`}>Saved {clockTime(m.recordedAt, timeZone)} by {m.by.replace(/ \(\w+\)$/, "")}{m.photo ? ' · photo' : ''}{m.edits ? ` · edited ${m.edits === 1 ? 'once' : `${m.edits} times`}` : ''}</span></div>}
      {err && <div className="hl-msg error" role="alert">{err}</div>}
    </li>
  );
}

/** timeZone: the property's zone, so "Saved 7:42 AM" is site time wherever the reviewer sits. */
/** `initial`: the dashboard fetched the card with its own data, so the card is in place at first paint and nothing below it jumps. */
export default function CrewToday({ refreshKey, onSaved, timeZone, initial }: { refreshKey: number; onSaved: () => void; timeZone?: string; initial?: MusterToday | null }) {
  const [d, setD] = useState<MusterToday | null>(initial ?? null);
  const [tick, setTick] = useState(0);
  // The dashboard's first fetch already brought `initial`: skip the duplicate musterToday call on mount only.
  const skipFirst = useRef(!!initial);
  useEffect(() => {
    if (skipFirst.current) { skipFirst.current = false; return; }
    call<MusterToday>('musterToday').then((r) => setD(r.ok ? r.data : null));
  }, [refreshKey, tick]);
  if (!d || !d.on) return null;
  return (
    <section className="hl-dcard wide hl-crew" data-testid="crew-today">
      <h2><Icon name="crew" size={16} /> Daily headcount <small>{fmtDate(`${d.day}T12:00:00Z`)}</small></h2>
      {!d.rows.length && <div className="hl-cq-empty">No contractor has work on site today.</div>}
      <ul className="hl-muster">
        {d.rows.map((r) => <Card key={r.woId} r={r} timeZone={timeZone} onSaved={() => { setTick((t) => t + 1); onSaved(); }} />)}
      </ul>
    </section>
  );
}
