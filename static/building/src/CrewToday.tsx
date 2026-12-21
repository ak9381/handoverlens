// Site > Daily headcount: the site engineer (QA) counts each contractor's crew once a day. Folded to one line ("Daily
// headcount, Dec 13: not counted yet  Count") under the work, since it is a chore, not the day's job. Count opens one compact row per
// contractor with work today: minus and plus, pre-filled (today's count, else the last one, else the crew claimed
// today), an optional crew photo, names on tap, and one Save for the whole list. The server checks the role, stamps
// the time and the day. Only QA gets rows back.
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
import { LaborReview } from './LaborEvidence';

/** "Sam Lee" gives "SL", "Ana" gives "AN". */
const initials = (name: string) => {
  const w = name.trim().split(/\s+/);
  return (w.length > 1 ? w[0][0] + w[w.length - 1][0] : w[0].slice(0, 2)).toUpperCase();
};

/** The saved crew photo, loaded once for the row's thumbnail. */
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

/** What a row would save, read by the list's one Save. */
type Saver = { changed: boolean; save: () => Promise<boolean> };

function Row({ r, timeZone, report, notify }: { r: MusterToday['rows'][number]; timeZone?: string; report: (woId: string, x: Saver) => void; notify: () => void }) {
  const [n, setN] = useState(String(r.muster?.headcount ?? r.suggest ?? 0));
  const [roster, setRoster] = useState<string[]>(r.roster ?? []);
  const [ticked, setTicked] = useState<string[]>(r.muster?.names ?? []);
  const [adds, setAdds] = useState<{ name: string; phone?: string }[]>([]);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [showNames, setShowNames] = useState(false);
  // A row nobody touched is not saved by the list's Save: its pre-filled number may be the contractor's own claim,
  // and a count nobody looked at must never confirm it.
  const [touched, setTouched] = useState(false);
  // A tap made while a save is on its way must survive the reload that follows it: the row only takes the saved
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
    setTouched(true);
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
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const onFile = async (f?: File) => {
    if (!f) return;
    setErr(null);
    try {
      setShot((await preparePhoto(f)).dataUrl);
      setTouched(true);
    } catch {
      setErr('That photo could not be read, so try another.');
    }
  };
  const save = async () => {
    dirty.current = false;
    setErr(null);
    const res = await call('recordMuster', { woId: r.woId, headcount: Number(n || 0), ...(ticked.length ? { names: ticked } : {}), ...(adds.length ? { add: adds } : {}), ...(shot ? { dataUrl: shot } : {}) });
    if (!res.ok) {
      setErr(res.error.message);
      return false;
    }
    // The new names are on the roster now: a later save must not send them again (that would re-tick them).
    setAdds([]);
    setShot(null);
    setTouched(false);
    return true;
  };
  const id = `muster-${r.woId}`;
  const m = r.muster;
  const changed = musterChanged({ n, ticked, adds: adds.length, shot: !!shot }, m);
  const due = m ? changed : touched;
  report(r.woId, { changed: due, save });
  useEffect(notify, [due]);
  const saved = useSavedPhoto(m?.photoKey);
  const photoWord = shot ? 'Retake photo' : m?.photo ? 'Replace crew photo' : 'Add a photo of the crew';
  return (
    <li className="hl-muster-row" data-testid={id}>
      <div className="hl-muster-who" title={`${r.woId}, ${r.trade}`}>
        <b>{r.contractor}</b>
        <small>{r.woId}, {r.trade}</small>
        {m && <small className="hl-muster-saved" id={`${id}-saved`} data-testid={`${id}-saved`}>Saved {clockTime(m.recordedAt, timeZone)} by {m.by.replace(/ \(\w+\)$/, '')}{m.photo ? ', photo' : ''}{m.edits ? `, edited ${m.edits === 1 ? 'once' : `${m.edits} times`}` : ''}</small>}
      </div>
      <label htmlFor={`${id}-n`} className="hl-sr" data-sr>Crew seen on site for {r.contractor}</label>
      <Stepper id={`${id}-n`} value={n} onChange={(v) => { dirty.current = true; setTouched(true); setN(v); }} label={`crew for ${r.contractor}`} describedBy={m && !changed ? `${id}-saved` : undefined} testId={`${id}-count`} />
      <input ref={file} type="file" accept="image/*" capture="environment" hidden data-testid={`${id}-file`} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <button type="button" className="hl-muster-shotbtn" onClick={() => file.current?.click()} data-testid={`${id}-photo`} aria-label={photoWord} title={photoWord}>
        {shot ? <img src={shot} alt={`Crew photo for ${r.contractor}, not saved yet`} data-testid={`${id}-shot`} /> : saved ? <img src={saved} alt={`Crew photo for ${r.contractor}, saved`} /> : <Icon name="camera" size={20} />}
      </button>
      <button type="button" className="hl-btn subtle hl-muster-names" aria-expanded={showNames} aria-controls={`${id}-names`} data-testid={`${id}-more`} onClick={() => setShowNames(!showNames)}>
        Names{ticked.length ? ` (${ticked.length})` : ''}
      </button>
      <div id={`${id}-names`} className="hl-muster-namebox" hidden={!showNames}>
        <div className="hl-chips hl-roster" role="group" aria-label={`Who is on site for ${r.contractor}`} data-testid={`${id}-roster`}>
          {roster.map((name) => (
            <button key={name} type="button" className="hl-avatar" aria-pressed={ticked.includes(name)} aria-label={name} title={name} data-testid={`${id}-name-${name}`} onClick={() => tick(name)}>
              {initials(name)}
            </button>
          ))}
          <small className="hl-roster-note">{!roster.length ? 'No names yet. Add them once.' : ticked.length ? `${ticked.length} named` : 'Tap who you see'}</small>
        </div>
        <div className="hl-roster-add">
          <input className="hl-input" value={newName} placeholder="Name" data-testid={`${id}-new-name`} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addName()} aria-label={`Name of a crew member for ${r.contractor}`} />
          <input className="hl-input" value={newPhone} placeholder="Phone (optional)" inputMode="tel" data-testid={`${id}-new-phone`} onChange={(e) => setNewPhone(e.target.value)} aria-label="Phone (optional)" />
          <button type="button" className="hl-btn" data-testid={`${id}-add-name`} onClick={addName} disabled={!newName.trim()}>Add</button>
        </div>
      </div>
      {err && <div className="hl-msg error" role="alert">{err}</div>}
    </li>
  );
}

/** timeZone: the property's zone, so "Saved 7:42 AM" is site time wherever the reviewer sits. */
/** `initial`: the dashboard fetched the list with its own data, so it is in place at first paint and nothing below it jumps. */
export default function CrewToday({ refreshKey, onSaved, timeZone, initial, onTower }: { refreshKey: number; onSaved: () => void; timeZone?: string; initial?: MusterToday | null; /** The Crew lens on the tower. */ onTower?: () => void }) {
  const [d, setD] = useState<MusterToday | null>(initial ?? null);
  const [tick, setTick] = useState(0);
  // The dashboard's first fetch already brought `initial`: skip the duplicate musterToday call on mount only.
  const skipFirst = useRef(!!initial);
  useEffect(() => {
    if (skipFirst.current) { skipFirst.current = false; return; }
    call<MusterToday>('musterToday').then((r) => setD(r.ok ? r.data : null));
  }, [refreshKey, tick]);
  // Each row reports what it would save; a row's change re-renders the list so the one Save knows.
  const rows = useRef(new Map<string, Saver>());
  const [, setVersion] = useState(0);
  const notify = () => setVersion((v) => v + 1);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const saving = useRef(false);
  // Crew evidence waiting on QA sits under the headcount; it asks the server itself who may review.
  const review = <LaborReview refreshKey={refreshKey + tick} timeZone={timeZone} />;
  if (!d || !d.on) return review;
  const live = new Set(d.rows.map((r) => r.woId));
  const pending = [...rows.current].filter(([wo, x]) => live.has(wo) && x.changed);
  const saveAll = async () => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    // Read the rows now, not from this render: a photo taken since then lives only in the row's latest save.
    for (const [wo, x] of [...rows.current]) if (live.has(wo) && x.changed) await x.save();
    saving.current = false;
    setBusy(false);
    setTick((t) => t + 1);
    onSaved();
  };
  const counted = d.rows.filter((r) => r.muster).length;
  const state = !d.rows.length ? 'no crew on site today' : counted === d.rows.length ? 'every crew counted' : counted ? `${counted} of ${d.rows.length} counted` : 'not counted yet';
  // The rows stay mounted while folded: a count typed and then folded away is still there for Save.
  return (
    <>
    <section className={`hl-dcard wide hl-crew${open ? ' open' : ''}`} data-testid="crew-today">
      <h2>
        <Icon name="crew" size={16} /> Daily crew count, {fmtDate(`${d.day}T12:00:00Z`)}: <small className="hl-crew-state">{state}</small>
        {d.rows.length > 0 && <> <button type="button" className="hl-link" aria-expanded={open} aria-controls="crew-rows" data-testid="crew-today-open" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Count'}</button></>}
        {/* With crews to count, the way to the Crew lens sits with the counters: one control in the line, not two. */}
        {onTower && !d.rows.length && <> <button type="button" className="hl-link" data-testid="crew-today-tower" onClick={onTower}>Crew on the tower</button></>}
      </h2>
      <div id="crew-rows" hidden={!open}>
      <ul className="hl-muster">
        {d.rows.map((r) => <Row key={r.woId} r={r} timeZone={timeZone} report={(wo, x) => rows.current.set(wo, x)} notify={notify} />)}
      </ul>
      {d.rows.length > 0 && (
        <div className="hl-muster-foot">
          <button type="button" className="hl-btn primary" data-variant="primary" disabled={busy || pending.length === 0} onClick={saveAll} data-testid="muster-save">Save</button>
          <small className="hl-muster-left" aria-live="polite">{busy ? 'Saving…' : pending.length === 0 ? (d.rows.every((r) => r.muster) ? 'Every count is saved.' : 'Count a crew, then Save.') : pending.length === 1 ? '1 count to save.' : `${pending.length} counts to save.`}</small>
          {onTower && <button type="button" className="hl-link" data-testid="crew-today-tower" onClick={onTower}>Crew on the tower</button>}
        </div>
      )}
      </div>
    </section>
    {review}
    </>
  );
}
