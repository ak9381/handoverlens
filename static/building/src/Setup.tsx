// First open and setting up your own property. One goal per screen, one main button.
import { useState } from 'react';
import { LAYOUTS, type PropertyKind } from '@app/core/property';
import { RULES } from '@app/core/rules';
import { call, isForge } from './api';

type Step = 'start' | 'what' | 'units' | 'run' | 'done';
type RunLine = { label: string; state: 'wait' | 'busy' | 'ok' | 'fail'; detail?: string };

export function Start({ onDemo, onSetup, busy, error }: { onDemo: () => void; onSetup: () => void; busy: boolean; error?: string }) {
  return (
    <div className="hl-onboard" data-testid="start">
      <div className="hl-onboard-card">
        <div className="hl-brand"><span className="hl-brand-dot" />HandoverLens</div>
        <h1>Prove every repair before it closes.</h1>
        <div className="hl-onboard-actions">
          <button className="hl-btn primary big" data-testid="try-demo" disabled={busy} onClick={onDemo}>{busy ? 'Loading the demo…' : 'Try the demo'}</button>
          <button className="hl-btn big" data-testid="setup-own" disabled={busy} onClick={onSetup}>Set up my property</button>
        </div>
        <p className="hl-onboard-note">The demo is a 20-floor tower with 20 punch items. You can reset it any time.</p>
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
  const [layout, setLayout] = useState('2bed');
  const [rooms, setRooms] = useState<string[]>(LAYOUTS.find((l) => l.id === '2bed')!.rooms);
  const [extraRoom, setExtraRoom] = useState('');
  const [count, setCount] = useState(12);
  const [floors, setFloors] = useState(8);
  const [perFloor, setPerFloor] = useState(4);
  const [handover, setHandover] = useState('');
  const [csv, setCsv] = useState<string | null>(null);
  const [lines, setLines] = useState<RunLine[]>([]);
  const [summary, setSummary] = useState<string>('');

  const pickLayout = (id: string) => {
    setLayout(id);
    setRooms(LAYOUTS.find((l) => l.id === id)!.rooms);
  };
  const unitsCount = kind === 'home' ? 1 : kind === 'homes' ? count : floors * perFloor;
  const tooMany = unitsCount > 2000;

  const run = async () => {
    setStep('run');
    const plan: RunLine[] = [
      { label: 'Units and rooms', state: 'wait' },
      { label: 'Jira project, gate on Done, portal', state: 'wait' },
      { label: 'Repair procedures in Confluence', state: 'wait' },
    ];
    setLines(plan);
    const mark = (i: number, state: RunLine['state'], detail?: string) => setLines((l) => l.map((x, j) => (j === i ? { ...x, state, detail } : x)));
    mark(0, 'busy');
    const spec = { name: name.trim(), kind, rooms, layoutLabel: LAYOUTS.find((l) => l.id === layout)?.label, count, prefix: 'Home ', floors, unitsPerFloor: perFloor };
    const made = await call<{ units: number; rooms: number }>('createProperty', csv ? { name: name.trim(), csv, handoverDate: handover || undefined } : { spec, handoverDate: handover || undefined });
    if (!made.ok) return mark(0, 'fail', made.error.message);
    mark(0, 'ok', `${made.data.units} units · ${made.data.rooms} rooms`);
    await call('saveSetup', { rulesPack: pack });
    mark(1, 'busy');
    const ws = await call<{ steps: { label: string; ok: boolean; detail: string }[] }>('setupWorkspace', {});
    const bad = ws.ok ? ws.data.steps.find((s) => !s.ok) : undefined;
    mark(1, ws.ok && !bad ? 'ok' : 'fail', ws.ok ? (bad ? `${bad.label}: ${bad.detail}` : ws.data.steps.map((s) => s.detail).join(' · ')) : ws.error.message);
    mark(2, 'busy');
    const pr = await call<{ created: number; kept: number }>('createStarterProcedures');
    mark(2, pr.ok ? 'ok' : 'fail', pr.ok ? `${pr.data.created + pr.data.kept} starter procedures` : pr.error.message);
    setSummary(`Rules: ${RULES[pack as keyof typeof RULES]?.label ?? pack} · Procedures: ${pr.ok ? pr.data.created + pr.data.kept : 0} · Contractors: none yet`);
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
              <div className="hl-field">
                <label>Layout</label>
                <div className="hl-trades" role="group" aria-label="Layout">
                  {LAYOUTS.map((l) => <button key={l.id} type="button" aria-pressed={layout === l.id} onClick={() => pickLayout(l.id)}>{l.label}</button>)}
                </div>
              </div>
              <div className="hl-chips" aria-label="Rooms">
                {rooms.map((r) => <span key={r} className="hl-chip">{r}<button aria-label={`Remove ${r}`} onClick={() => setRooms(rooms.filter((x) => x !== r))}>×</button></span>)}
                <input className="hl-chip-input" value={extraRoom} placeholder="+ room" onChange={(e) => setExtraRoom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && extraRoom.trim()) { setRooms([...new Set([...rooms, extraRoom.trim()])]); setExtraRoom(''); } }} />
              </div>
            </>
          )}
          <div className="hl-field" style={{ maxWidth: 220 }}>
            <label htmlFor="hd">{kind === 'home' ? 'Handover date (optional)' : 'Handover date (optional)'}</label>
            <input id="hd" type="date" className="hl-input" value={handover} onChange={(e) => setHandover(e.target.value)} />
          </div>
          <p className="hl-onboard-note" data-testid="preview">
            {csv ? 'From your unit list' : `${unitsCount} ${unitsCount === 1 ? 'unit' : 'units'} · ${unitsCount * rooms.length} rooms${kind === 'building' ? ' · plus common areas' : ''}`}
            {tooMany && ' · too many: upload a unit list instead'}
            {kind !== 'home' && (
              <label className="hl-linkish">
                {' · '}Upload a unit list (CSV)
                <input type="file" accept=".csv,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
              </label>
            )}
          </p>
          <div className="hl-row" style={{ justifyContent: 'space-between' }}>
            <button className="hl-btn subtle" onClick={() => setStep('what')}>Back</button>
            <button className="hl-btn primary" data-testid="create" disabled={(!csv && (!rooms.length || tooMany || unitsCount < 1))} onClick={run}>Create</button>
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
            <p className="hl-onboard-note">{summary}{isForge ? '' : ' (local mode)'}. Change any of it in Settings.</p>
            <button className="hl-btn primary big" data-testid="first-raise" onClick={onDone}>Raise your first punch item</button>
          </>
        )}
      </div>
    </div>
  );
}
