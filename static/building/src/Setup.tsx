// First open and setting up your own property. One goal per screen, one main button.
import { useEffect, useRef, useState } from 'react';
import { commonRoomsFor, LAYOUTS, type PropertyKind } from '@app/core/property';
import { FLAT_TYPES } from '@app/core/layout';
import { RULES } from '@app/core/rules';
import type { LayoutDraft } from '@app/service/ports';
import { askAgent, call } from './api';
import { Icon } from './icons';

type UnitType = { label: string; rooms: string[] };
const DRAWING_PROMPT = "I'll attach our floor plan. Read the unit types and rooms and propose them for SmartSnagFix.";
const SHOWN = 12; // unit positions with their own type picker; later positions repeat the pattern

type Step = 'start' | 'what' | 'units' | 'run' | 'done';
type RunLine = { label: string; state: 'wait' | 'busy' | 'ok' | 'fail'; detail?: string };

export function Start({ onDemo, onSetup, busy, error }: { onDemo: () => void; onSetup: () => void; busy: boolean; error?: string }) {
  return (
    <div className="hl-onboard" data-testid="start">
      <div className="hl-onboard-card">
        <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix</div>
        <h1>Prove every repair before it closes.</h1>
        <p className="hl-start-lead">Start with the demo. Your own property takes two screens.</p>
        <div className="hl-onboard-actions" aria-busy={busy}>
          <div className="hl-start-choice">
            <button type="button" className="hl-btn primary big" data-testid="try-demo" disabled={busy} aria-describedby="start-demo-note" onClick={onDemo}>{busy ? 'Loading the demo…' : 'Try the demo'}</button>
            <p className="hl-onboard-note" id="start-demo-note">The demo: a 20-floor tower with 20 punch items. About a minute to load.</p>
          </div>
          <div className="hl-start-choice">
            <button type="button" className="hl-btn big" data-testid="setup-own" disabled={busy} aria-describedby="start-own-note" onClick={onSetup}>Set up my own property</button>
            <p className="hl-onboard-note" id="start-own-note">One home, several homes or a building. No demo data.</p>
          </div>
        </div>
        {error && <div className="hl-msg error" role="alert"><Icon name="warning" size={14} />{error}</div>}
      </div>
    </div>
  );
}

const KINDS: { kind: PropertyKind; label: string; hint: string }[] = [
  { kind: 'home', label: 'One home', hint: 'An apartment or house, e.g. an interior fit-out' },
  { kind: 'homes', label: 'Several homes', hint: 'Townhouses or a street of houses' },
  { kind: 'building', label: 'A building', hint: 'Floors and units' },
];

export function SetupWizard({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [step, setStep] = useState<Step>('what');
  const [kind, setKind] = useState<PropertyKind>('building');
  const [name, setName] = useState('');
  const [pack, setPack] = useState('US-TX');
  const [types, setTypes] = useState<UnitType[]>([{ label: LAYOUTS[2].label, rooms: LAYOUTS[2].rooms }]);
  const [active, setActive] = useState(0);
  const [order, setOrder] = useState<number[]>([]);
  const [draft, setDraft] = useState<LayoutDraft | null>(null);
  const [usedDraft, setUsedDraft] = useState(false);
  const [naming, setNaming] = useState(false);
  const [rovoMsg, setRovoMsg] = useState<string | null>(null);
  const [extraRoom, setExtraRoom] = useState('');
  const [count, setCount] = useState(12);
  const [floors, setFloors] = useState(8);
  const [perFloor, setPerFloor] = useState(4);
  const [handover, setHandover] = useState('');
  const [csv, setCsv] = useState<string | null>(null);
  const [lines, setLines] = useState<RunLine[]>([]);
  const title = useRef<HTMLHeadingElement>(null);
  const csvFile = useRef<HTMLInputElement>(null);
  // Each screen starts at its title, so a keyboard or screen reader user lands on the new question.
  useEffect(() => { title.current?.focus(); }, [step]);

  const cur = types[Math.min(active, types.length - 1)];
  const rooms = cur.rooms;
  const setCur = (t: Partial<UnitType>) => setTypes(types.map((x, i) => (i === active ? { ...x, ...t } : x)));
  const setRooms = (r: string[]) => setCur({ rooms: r });
  const pickLayout = (id: string) => {
    const l = LAYOUTS.find((x) => x.id === id)!;
    setCur({ label: l.label, rooms: l.rooms });
  };
  const unitsCount = kind === 'home' ? 1 : kind === 'homes' ? count : floors * perFloor;
  const tooMany = unitsCount > 2000;
  // Which unit type each position takes: unit 1, 2, 3 on every floor, or home 1, 2, 3. Unset positions alternate.
  const positions = kind === 'building' ? perFloor : kind === 'homes' ? count : 1;
  const shown = Math.max(1, Math.min(positions, SHOWN));
  const orderFor = (i: number) => Math.min(order[i] ?? i % types.length, types.length - 1);
  const typeAt = (n: number) => types[orderFor((n - 1) % shown)];
  const roomCount = kind === 'building' ? floors * Array.from({ length: perFloor }, (_, u) => typeAt(u + 1).rooms.length).reduce((a, b) => a + b, 0) : Array.from({ length: unitsCount }, (_, i) => typeAt(i + 1).rooms.length).reduce((a, b) => a + b, 0);
  const typesOk = types.every((t) => t.label.trim() && t.rooms.length);
  const whole = (n: number) => Number.isInteger(n) && n >= 1;
  // The building's own common areas (a small one has fewer than the tower's seven), counted as the server makes them.
  const commonCount = commonRoomsFor({ floors: whole(floors) ? floors : 1, unitsPerFloor: whole(perFloor) ? perFloor : 1 }).length;
  const countBad = kind === 'homes' && !whole(count);
  const floorsBad = kind === 'building' && !whole(floors);
  const perFloorBad = kind === 'building' && !whole(perFloor);
  const emptyType = types.find((t) => !t.label.trim() || !t.rooms.length);
  const addRoom = () => { if (extraRoom.trim()) { setRooms([...new Set([...rooms, extraRoom.trim()])]); setExtraRoom(''); } };
  const pickKind = (k: PropertyKind) => { setKind(k); if (k === 'home') pickLayout('2bed'); if (k === 'homes') pickLayout('house'); };
  // Why Create is off, said next to it. The server checks the same things again.
  const whyNoCreate = csv ? undefined : countBad || floorsBad || perFloorBad || unitsCount < 1 ? 'Enter whole numbers, 1 or more.' : tooMany ? 'Over 2,000 units. Upload a unit list instead.' : emptyType ? (emptyType.label.trim() ? `Add a room to ${emptyType.label}.` : 'Name every unit type.') : undefined;

  const loadDraft = async () => {
    const r = await call<LayoutDraft | null>('getLayoutDraft');
    if (r.ok) setDraft(r.data);
    return r.ok ? r.data : null;
  };
  useEffect(() => {
    loadDraft();
    // Rovo saves the draft while this screen is open (in its side panel or another tab): load it again on return.
    const again = () => { if (document.visibilityState === 'visible') loadDraft(); };
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', again);
    return () => { window.removeEventListener('focus', again); document.removeEventListener('visibilitychange', again); };
  }, []);
  const applyDraft = (edit: boolean) => {
    if (!draft) return;
    setTypes(draft.types.map((t) => ({ label: t.name, rooms: t.rooms })));
    setOrder([]);
    setActive(0);
    setUsedDraft(true);
    setNaming(edit);
  };
  const discardDraft = async () => {
    await call('clearLayoutDraft');
    setDraft(null);
  };
  const readDrawing = async () => {
    const r = await askAgent(DRAWING_PROMPT);
    if (r === 'opened') return setRovoMsg('Rovo is open. Attach the plan there. When it has proposed the rooms, press Check again.');
    if (r === 'unavailable') return setRovoMsg('Rovo is not on for this site. Add the unit types here instead.');
    // Local preview: the same action Rovo calls, with what it would read off the fictional DemoDev plans. No note: a
    // builder setting up their own property sees no demo aids, and the draft is theirs to use, edit or discard.
    const read = ['A', 'B'].map((id) => `${FLAT_TYPES[id].label}: ${FLAT_TYPES[id].rooms.map((x) => x.room).join(', ')}`).join('; ');
    await call('proposeLayouts', { types: read });
    setRovoMsg(null);
    await loadDraft();
  };

  const run = async () => {
    setStep('run');
    const plan: RunLine[] = [
      { label: 'Units and rooms', state: 'wait' },
      { label: 'Jira: closing needs proof', state: 'wait' },
      { label: 'Repair procedures', state: 'wait' },
    ];
    setLines(plan);
    const mark = (i: number, state: RunLine['state'], detail?: string) => setLines((l) => l.map((x, j) => (j === i ? { ...x, state, detail } : x)));
    mark(0, 'busy');
    const several = types.length > 1 || usedDraft;
    const spec = { name: name.trim(), kind, rooms: types[0].rooms, layoutLabel: types[0].label, count, prefix: 'Home ', floors, unitsPerFloor: perFloor, ...(several ? { layouts: types, typeOrder: Array.from({ length: shown }, (_, i) => orderFor(i)) } : {}) };
    const made = await call<{ units: number; rooms: number; common: number }>('createProperty', csv ? { name: name.trim(), csv, handoverDate: handover || undefined } : { spec, handoverDate: handover || undefined, usedDraft: usedDraft || undefined });
    if (!made.ok) return mark(0, 'fail', made.error.message);
    mark(0, 'ok', `${made.data.units} ${made.data.units === 1 ? 'unit' : 'units'} · ${made.data.rooms} rooms${made.data.common ? ` + ${made.data.common} common areas` : ''}`);
    await call('saveSetup', { rulesPack: pack });
    mark(1, 'busy');
    const ws = await call<{ steps: { label: string; ok: boolean; detail: string }[] }>('setupWorkspace', {});
    const bad = ws.ok ? ws.data.steps.find((s) => !s.ok) : undefined;
    mark(1, ws.ok && !bad ? 'ok' : 'fail', ws.ok ? (bad ? `${bad.label}: ${bad.detail}` : ws.data.steps.map((s) => s.detail).join(' · ')) : ws.error.message);
    mark(2, 'busy');
    const pr = await call<{ created: number; kept: number }>('createStarterProcedures');
    mark(2, pr.ok ? 'ok' : 'fail', pr.ok ? (pr.data.created ? `${pr.data.created} starter procedures` : `Using your ${pr.data.kept} procedures`) : pr.error.message);
    setStep('done');
  };

  const second = kind === 'home' ? 'Rooms' : kind === 'homes' ? 'Homes and rooms' : 'Floors and units';
  const stepLine = (n: number) => (
    <ol className="hl-stepline" aria-label={`Step ${n} of 2`}>
      {['Property', second].map((label, i) => (
        <li key={label} className={i + 1 === n ? 'now' : i + 1 < n ? 'done' : ''} aria-current={i + 1 === n ? 'step' : undefined}>
          <span className="n" aria-hidden="true">{i + 1 < n ? <Icon name="check" size={12} /> : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );

  if (step === 'what')
    return (
      <div className="hl-onboard" data-testid="setup-what">
        <div className="hl-onboard-card">
          {stepLine(1)}
          <h2 id="wiz-title" ref={title} tabIndex={-1}>What are you checking?</h2>
          <div
            className="hl-choice"
            role="radiogroup"
            aria-labelledby="wiz-title"
            onKeyDown={(e) => {
              const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
              if (!d) return;
              e.preventDefault();
              const next = KINDS[(KINDS.findIndex((k) => k.kind === kind) + d + KINDS.length) % KINDS.length].kind;
              pickKind(next);
              e.currentTarget.querySelector<HTMLElement>(`[data-testid="kind-${next}"]`)?.focus();
            }}
          >
            {KINDS.map((k) => (
              <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} tabIndex={kind === k.kind ? 0 : -1} data-testid={`kind-${k.kind}`} onClick={() => pickKind(k.kind)}>
                <span className="mark" aria-hidden="true" />
                <b>{k.label}</b>
                <span>{k.hint}</span>
              </button>
            ))}
          </div>
          <div className="hl-wiz-pair wide-first">
            <div className="hl-field">
              <label htmlFor="pn">Name</label>
              <input id="pn" className="hl-input" data-testid="prop-name" value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} placeholder={kind === 'home' ? '12 Elm Street, Apt 4' : 'Maple Court'} />
            </div>
            <div className="hl-field">
              <label htmlFor="pst">Where</label>
              <select id="pst" className="hl-select" value={pack} aria-describedby="pst-help" onChange={(e) => setPack(e.target.value)}>
                {Object.values(RULES).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </div>
            <p className="hl-field-help" id="pst-help">Where it is sets the local rules for due dates. You can change it in Settings.</p>
          </div>
          <div className="hl-wiz-foot">
            <button type="button" className="hl-btn" onClick={onCancel}>Back</button>
            <span className="hl-wiz-go">
              {!name.trim() && <span className="hl-wiz-sum" id="next-why">Name it to go on.</span>}
              <button type="button" className="hl-btn primary" data-testid="next" disabled={!name.trim()} aria-describedby={!name.trim() ? 'next-why' : undefined} onClick={() => setStep('units')}>Next</button>
            </span>
          </div>
        </div>
      </div>
    );

  if (step === 'units')
    return (
      <div className="hl-onboard" data-testid="setup-units">
        <div className="hl-onboard-card">
          {stepLine(2)}
          <h2 ref={title} tabIndex={-1}>{kind === 'home' ? 'Which rooms?' : kind === 'homes' ? 'How many homes?' : 'Floors and units'}</h2>
          {csv ? (
            <div className="hl-msg success hl-wiz-csv" role="status"><Icon name="check" size={14} /><span>Unit list loaded: {csv.split(/\r?\n/).filter(Boolean).length - 1} rows.</span><button type="button" className="hl-btn subtle" onClick={() => setCsv(null)}>Remove</button></div>
          ) : (
            <>
              {kind === 'homes' && (
                <div className="hl-field hl-wiz-narrow">
                  <label htmlFor="hc">Homes</label>
                  <input id="hc" type="number" min={1} inputMode="numeric" className="hl-input" value={count} aria-invalid={countBad} aria-describedby={countBad ? 'hc-err' : undefined} onChange={(e) => setCount(Number(e.target.value))} />
                  {countBad && <span className="hl-field-err" id="hc-err">Enter 1 or more.</span>}
                </div>
              )}
              {kind === 'building' && (
                <div className="hl-wiz-pair">
                  <div className="hl-field">
                    <label htmlFor="bf">Floors</label>
                    <input id="bf" data-testid="floors" type="number" min={1} inputMode="numeric" className="hl-input" value={floors} aria-invalid={floorsBad} aria-describedby={floorsBad ? 'bf-err' : undefined} onChange={(e) => setFloors(Number(e.target.value))} />
                    {floorsBad && <span className="hl-field-err" id="bf-err">Enter 1 or more.</span>}
                  </div>
                  <div className="hl-field">
                    <label htmlFor="bu">Units per floor</label>
                    <input id="bu" data-testid="per-floor" type="number" min={1} inputMode="numeric" className="hl-input" value={perFloor} aria-invalid={perFloorBad} aria-describedby={perFloorBad ? 'bu-err' : undefined} onChange={(e) => setPerFloor(Number(e.target.value))} />
                    {perFloorBad && <span className="hl-field-err" id="bu-err">Enter 1 or more.</span>}
                  </div>
                </div>
              )}
              {draft && !usedDraft && (
                <div className="hl-draftcard" data-testid="layout-draft">
                  <b className="hl-draft-label"><Icon name="spark" size={14} />From your drawing (Rovo)</b>
                  <ul>{draft.types.map((t) => <li key={t.name}><b>{t.name}:</b> {t.rooms.join(', ')}</li>)}</ul>
                  {draft.notes && <small>Rovo's note: {draft.notes}</small>}
                  <div className="hl-row">
                    <button type="button" className="hl-btn" data-testid="draft-use" onClick={() => applyDraft(false)}>Use these</button>
                    <button type="button" className="hl-btn" data-testid="draft-edit" onClick={() => applyDraft(true)}>Edit</button>
                    <button type="button" className="hl-btn subtle" data-testid="draft-discard" onClick={discardDraft}>Discard</button>
                  </div>
                </div>
              )}
              {types.length > 1 && (
                <div className="hl-field">
                  <span className="hl-field-label" id="ut-label">Unit types</span>
                  <div className="hl-row">
                    <div className="hl-pick" role="group" aria-labelledby="ut-label" data-testid="unit-types">
                      {types.map((t, i) => <button key={i} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>{t.label || 'Unnamed'}</button>)}
                    </div>
                    <button type="button" className="hl-btn subtle" onClick={() => { setTypes([...types, { label: `Type ${types.length + 1}`, rooms: [] }]); setActive(types.length); setNaming(true); }}>Add a type</button>
                  </div>
                </div>
              )}
              {(types.length > 1 || naming) && (
                <div className="hl-field">
                  <label htmlFor="tn">Unit type name</label>
                  <div className="hl-row">
                    <input id="tn" className="hl-input hl-wiz-typename" data-testid="type-name" autoFocus={naming} value={cur.label} aria-invalid={!cur.label.trim()} onChange={(e) => setCur({ label: e.target.value.slice(0, 40) })} />
                    {types.length > 1 && <button type="button" className="hl-btn subtle" onClick={() => { setTypes(types.filter((_, i) => i !== active)); setOrder([]); setActive(0); }}>Remove this type</button>}
                  </div>
                </div>
              )}
              <div className="hl-field">
                <span className="hl-field-label" id="lay-label">Layout</span>
                <div className="hl-pick" role="group" aria-labelledby="lay-label">
                  {LAYOUTS.map((l) => <button key={l.id} type="button" aria-pressed={cur.label === l.label && cur.rooms.join() === l.rooms.join()} onClick={() => pickLayout(l.id)}>{l.label}</button>)}
                </div>
              </div>
              <div className="hl-field">
                <span className="hl-field-label" id="rooms-label">Rooms</span>
                <ul className="hl-chips" aria-labelledby="rooms-label">
                  {rooms.map((r) => <li key={r} className="hl-chip">{r}<button type="button" aria-label={`Remove ${r}`} onClick={() => setRooms(rooms.filter((x) => x !== r))}><Icon name="x" size={12} /></button></li>)}
                  {!rooms.length && <li className="hl-chips-none">No rooms yet.</li>}
                </ul>
                <div className="hl-row hl-addroom">
                  <input className="hl-input" value={extraRoom} aria-label="Add a room" placeholder="Add a room, like Study" maxLength={40} onChange={(e) => setExtraRoom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addRoom(); }} />
                  <button type="button" className="hl-btn" disabled={!extraRoom.trim()} onClick={addRoom}>Add</button>
                </div>
              </div>
              {types.length > 1 && (
                <div className="hl-field">
                  <span className="hl-field-label">{kind === 'building' ? 'Unit type by position on each floor' : kind === 'homes' ? 'Unit type of each home' : 'Unit type'}</span>
                  <div className="hl-typeorder">
                    {Array.from({ length: shown }, (_, i) => (
                      <label key={i}>
                        <span>{kind === 'building' ? `Unit ${i + 1}` : kind === 'homes' ? `Home ${i + 1}` : 'This home'}</span>
                        <select className="hl-select" value={orderFor(i)} onChange={(e) => { const o = Array.from({ length: shown }, (_, j) => orderFor(j)); o[i] = Number(e.target.value); setOrder(o); }}>
                          {types.map((t, j) => <option key={j} value={j}>{t.label || 'Unnamed'}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                  {positions > shown && <span className="hl-field-help">Then the same order repeats.</span>}
                </div>
              )}
              <div className="hl-row hl-drawing-row">
                {types.length === 1 && <button type="button" className="hl-btn subtle" data-testid="add-type" onClick={() => { setTypes([...types, { label: 'Type 2', rooms: [] }]); setActive(1); setNaming(true); }}>Add another unit type</button>}
                {!draft && <button type="button" className="hl-btn subtle" data-testid="read-drawing" onClick={readDrawing}><Icon name="spark" size={14} />Read a drawing with Rovo</button>}
                {rovoMsg && <button type="button" className="hl-btn subtle" onClick={async () => { if (await loadDraft()) setRovoMsg(null); }}>Check again</button>}
                {kind !== 'home' && (
                  <>
                    <button type="button" className="hl-btn subtle hl-csv" onClick={() => csvFile.current?.click()}>Upload a unit list (CSV)</button>
                    <input ref={csvFile} type="file" accept=".csv,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
                  </>
                )}
              </div>
              {rovoMsg && <div className="hl-msg info" data-testid="rovo-msg" role="status"><Icon name="info" size={14} />{rovoMsg}</div>}
            </>
          )}
          <div className="hl-field hl-wiz-narrow">
            <label htmlFor="hd">Handover date (optional)</label>
            <input id="hd" type="date" className="hl-input" value={handover} onChange={(e) => setHandover(e.target.value)} />
          </div>
          {whyNoCreate && <p className="hl-field-err hl-wiz-why" id="create-why" role="status">{whyNoCreate}</p>}
          <div className="hl-wiz-foot">
            <button type="button" className="hl-btn" onClick={() => setStep('what')}>Back</button>
            <span className="hl-wiz-go">
              <span className="hl-wiz-sum" data-testid="preview">
                {csv ? 'From your unit list' : `${unitsCount} ${unitsCount === 1 ? 'unit' : 'units'} · ${roomCount} rooms${kind === 'building' ? ` + ${commonCount} common areas` : ''}`}
                {tooMany && ' · too many: upload a unit list instead'}
              </span>
              <button type="button" className="hl-btn primary" data-testid="create" disabled={(!csv && (!typesOk || tooMany || unitsCount < 1))} aria-describedby={whyNoCreate ? 'create-why' : undefined} onClick={run}>Create</button>
            </span>
          </div>
        </div>
      </div>
    );

  return (
    <div className="hl-onboard" data-testid={step === 'done' ? 'setup-done' : 'setup-run'}>
      <div className="hl-onboard-card">
        <h2 ref={title} tabIndex={-1}>{step === 'done' ? `${name} is ready.` : `Setting up ${name}…`}</h2>
        <ul className="hl-runlist" aria-live="polite">
          {lines.map((l) => (
            <li key={l.label} className={l.state}>
              <i aria-hidden="true">{l.state === 'ok' ? <Icon name="check" size={12} /> : l.state === 'fail' ? <Icon name="x" size={12} /> : null}</i>
              <span><b>{l.label}</b><span className="hl-sr"> {l.state === 'ok' ? 'done' : l.state === 'fail' ? 'failed' : l.state === 'busy' ? 'in progress' : 'waiting'}</span>{l.detail && <small>{l.detail}</small>}</span>
            </li>
          ))}
        </ul>
        {step === 'run' && lines.some((l) => l.state === 'fail') && <button type="button" className="hl-btn" onClick={() => setStep('units')}>Back</button>}
        {step === 'done' && (
          <>
            <p className="hl-onboard-note">Contractors, owners and plan images are in Settings, whenever you need them.</p>
            <button type="button" className="hl-btn primary big" data-testid="first-raise" onClick={onDone}>Raise your first punch item</button>
          </>
        )}
      </div>
    </div>
  );
}
