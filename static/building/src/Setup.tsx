// First open and setting up your own property. One goal per screen, one main button.
import { useEffect, useState } from 'react';
import { LAYOUTS, type PropertyKind } from '@app/core/property';
import { FLAT_TYPES } from '@app/core/layout';
import { RULES } from '@app/core/rules';
import type { LayoutDraft } from '@app/service/ports';
import { askAgent, call } from './api';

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
        <div className="hl-onboard-actions">
          <button className="hl-btn primary big" data-testid="try-demo" disabled={busy} onClick={onDemo}>{busy ? 'Loading the demo…' : 'Try the demo'}</button>
          <button className="hl-btn big" data-testid="setup-own" disabled={busy} onClick={onSetup}>Set up my property</button>
        </div>
        <p className="hl-onboard-note">The demo: a 20-floor tower with 20 punch items.</p>
        {error && <div className="hl-msg error">{error}</div>}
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
    // Local preview: the same action Rovo calls, with what it would read off the fictional DemoDev plans.
    const read = ['A', 'B'].map((id) => `${FLAT_TYPES[id].label}: ${FLAT_TYPES[id].rooms.map((x) => x.room).join(', ')}`).join('; ');
    await call('proposeLayouts', { types: read, notes: 'Local preview: a simulated Rovo read of the DemoDev plans.' });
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

  const dots = (n: number) => (
    <div className="hl-stepdots" aria-label={`Step ${n} of 2`}>
      <i className={n >= 1 ? 'on' : ''} /><i className={n >= 2 ? 'on' : ''} />
    </div>
  );

  if (step === 'what')
    return (
      <div className="hl-onboard" data-testid="setup-what">
        <div className="hl-onboard-card">
          {dots(1)}
          <h2>What are you checking?</h2>
          <div className="hl-choice" role="radiogroup">
            {KINDS.map((k) => (
              <button key={k.kind} role="radio" aria-checked={kind === k.kind} data-testid={`kind-${k.kind}`} onClick={() => { setKind(k.kind); if (k.kind === 'home') pickLayout('2bed'); if (k.kind === 'homes') pickLayout('house'); }}>
                <b>{k.label}</b>
                <span>{k.hint}</span>
              </button>
            ))}
          </div>
          <div className="hl-picker" style={{ gridTemplateColumns: '2fr 1fr' }}>
            <div className="hl-field">
              <label htmlFor="pn">Name</label>
              <input id="pn" className="hl-input" data-testid="prop-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'home' ? '12 Elm Street, Apt 4' : 'Maple Court'} />
            </div>
            <div className="hl-field">
              <label htmlFor="pst">Where</label>
              <select id="pst" className="hl-input" value={pack} onChange={(e) => setPack(e.target.value)}>
                {Object.values(RULES).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </div>
          </div>
          <div className="hl-row" style={{ justifyContent: 'space-between' }}>
            <button className="hl-btn subtle" onClick={onCancel}>Back</button>
            <button className="hl-btn primary" data-testid="next" disabled={!name.trim()} onClick={() => setStep('units')}>Next</button>
          </div>
        </div>
      </div>
    );

  if (step === 'units')
    return (
      <div className="hl-onboard" data-testid="setup-units">
        <div className="hl-onboard-card">
          {dots(2)}
          <h2>{kind === 'home' ? 'Which rooms?' : kind === 'homes' ? 'How many homes?' : 'Floors and units'}</h2>
          {csv ? (
            <div className="hl-msg success">Unit list loaded: {csv.split(/\r?\n/).filter(Boolean).length - 1} rows. <button className="hl-btn subtle" onClick={() => setCsv(null)}>Remove</button></div>
          ) : (
            <>
              {kind === 'homes' && (
                <div className="hl-field"><label htmlFor="hc">Homes</label><input id="hc" type="number" min={1} className="hl-input" value={count} onChange={(e) => setCount(Number(e.target.value))} /></div>
              )}
              {kind === 'building' && (
                <div className="hl-picker" style={{ gridTemplateColumns: '1fr 1fr' }}>
                  <div className="hl-field"><label htmlFor="bf">Floors</label><input id="bf" data-testid="floors" type="number" min={1} className="hl-input" value={floors} onChange={(e) => setFloors(Number(e.target.value))} /></div>
                  <div className="hl-field"><label htmlFor="bu">Units per floor</label><input id="bu" data-testid="per-floor" type="number" min={1} className="hl-input" value={perFloor} onChange={(e) => setPerFloor(Number(e.target.value))} /></div>
                </div>
              )}
              {draft && !usedDraft && (
                <div className="hl-draftcard" data-testid="layout-draft">
                  <b>From your drawing (Rovo)</b>
                  <ul>{draft.types.map((t) => <li key={t.name}><b>{t.name}:</b> {t.rooms.join(', ')}</li>)}</ul>
                  {draft.notes && <small>Rovo's note: {draft.notes}</small>}
                  <div className="hl-row">
                    <button className="hl-btn primary" data-testid="draft-use" onClick={() => applyDraft(false)}>Use these</button>
                    <button className="hl-btn" data-testid="draft-edit" onClick={() => applyDraft(true)}>Edit</button>
                    <button className="hl-btn subtle" data-testid="draft-discard" onClick={discardDraft}>Discard</button>
                  </div>
                </div>
              )}
              {types.length > 1 && (
                <div className="hl-field">
                  <label>Unit types</label>
                  <div className="hl-trades" role="group" aria-label="Unit types" data-testid="unit-types">
                    {types.map((t, i) => <button key={i} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>{t.label || 'Unnamed'}</button>)}
                    <button type="button" onClick={() => { setTypes([...types, { label: `Type ${types.length + 1}`, rooms: [] }]); setActive(types.length); setNaming(true); }}>+ Type</button>
                  </div>
                </div>
              )}
              {(types.length > 1 || naming) && (
                <div className="hl-row" style={{ marginBottom: 8 }}>
                  <input className="hl-input" style={{ maxWidth: 240 }} aria-label="Unit type name" data-testid="type-name" autoFocus={naming} value={cur.label} onChange={(e) => setCur({ label: e.target.value.slice(0, 40) })} />
                  {types.length > 1 && <button className="hl-btn subtle" onClick={() => { setTypes(types.filter((_, i) => i !== active)); setOrder([]); setActive(0); }}>Remove this type</button>}
                </div>
              )}
              <div className="hl-field">
                <label>Layout</label>
                <div className="hl-trades" role="group" aria-label="Layout">
                  {LAYOUTS.map((l) => <button key={l.id} type="button" aria-pressed={cur.label === l.label && cur.rooms.join() === l.rooms.join()} onClick={() => pickLayout(l.id)}>{l.label}</button>)}
                </div>
              </div>
              <div className="hl-chips" aria-label="Rooms">
                {rooms.map((r) => <span key={r} className="hl-chip">{r}<button aria-label={`Remove ${r}`} onClick={() => setRooms(rooms.filter((x) => x !== r))}>×</button></span>)}
                <input className="hl-chip-input" value={extraRoom} placeholder="+ room" onChange={(e) => setExtraRoom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && extraRoom.trim()) { setRooms([...new Set([...rooms, extraRoom.trim()])]); setExtraRoom(''); } }} />
              </div>
              {types.length > 1 && (
                <div className="hl-field">
                  <label>{kind === 'building' ? 'Unit type by position on each floor' : kind === 'homes' ? 'Unit type of each home' : 'Unit type'}</label>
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
                  {positions > shown && <small className="hl-onboard-note">Then the same order repeats.</small>}
                </div>
              )}
              <div className="hl-row hl-drawing-row">
                {types.length === 1 && <button className="hl-linkish" data-testid="add-type" onClick={() => { setTypes([...types, { label: 'Type 2', rooms: [] }]); setActive(1); setNaming(true); }}>+ Another unit type</button>}
                {!draft && <button className="hl-linkish" data-testid="read-drawing" onClick={readDrawing}>Read a drawing with Rovo</button>}
                {rovoMsg && <button className="hl-linkish" onClick={async () => { if (await loadDraft()) setRovoMsg(null); }}>Check again</button>}
              </div>
              {rovoMsg && <div className="hl-msg info" data-testid="rovo-msg">{rovoMsg}</div>}
            </>
          )}
          <div className="hl-field" style={{ maxWidth: 220 }}>
            <label htmlFor="hd">Handover date (optional)</label>
            <input id="hd" type="date" className="hl-input" value={handover} onChange={(e) => setHandover(e.target.value)} />
          </div>
          <p className="hl-onboard-note" data-testid="preview">
            {csv ? 'From your unit list' : `${unitsCount} ${unitsCount === 1 ? 'unit' : 'units'} · ${roomCount} rooms${kind === 'building' ? ' + 7 common areas' : ''}`}
            {tooMany && ' · too many: upload a unit list instead'}
          </p>
          {kind !== 'home' && !csv && (
            <label className="hl-linkish hl-csv">
              Or upload a unit list (CSV)
              <input type="file" accept=".csv,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
            </label>
          )}
          <div className="hl-row" style={{ justifyContent: 'space-between' }}>
            <button className="hl-btn subtle" onClick={() => setStep('what')}>Back</button>
            <button className="hl-btn primary" data-testid="create" disabled={(!csv && (!typesOk || tooMany || unitsCount < 1))} onClick={run}>Create</button>
          </div>
        </div>
      </div>
    );

  return (
    <div className="hl-onboard" data-testid={step === 'done' ? 'setup-done' : 'setup-run'}>
      <div className="hl-onboard-card">
        <h2>{step === 'done' ? `${name} is ready.` : `Setting up ${name}…`}</h2>
        <ul className="hl-runlist">
          {lines.map((l) => (
            <li key={l.label} className={l.state}>
              <i />
              <span><b>{l.label}</b>{l.detail && <small>{l.detail}</small>}</span>
            </li>
          ))}
        </ul>
        {step === 'run' && lines.some((l) => l.state === 'fail') && <button className="hl-btn" onClick={() => setStep('units')}>Back</button>}
        {step === 'done' && (
          <>
            <button className="hl-btn primary big" data-testid="first-raise" onClick={onDone}>Raise your first punch item</button>
          </>
        )}
      </div>
    </div>
  );
}
