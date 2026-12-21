// First open and setting up your own property. One goal per screen, one main button.
import { useEffect, useRef, useState } from 'react';
import { commonRoomsFor, LAYOUTS, type Layout, type PropertyKind, type RoomBox } from '@app/core/property';
import { FLAT_TYPES, TOWER } from '@app/core/layout';
import { SEED_SNAGS } from '@app/seed/demodev';
import type { BookPage } from '@app/core/propertyBook';
import { demoPlanBoxes, demoPlanUrl } from '@app/seed/demoPlan';
import { PICK_RULES } from './rulesPick';
import type { LayoutDraft } from '@app/service/ports';
import { askAgent, call, isForge, workspaceInParts } from './api';
import { DONE_CHECK } from './demoLoad';
import { Icon } from './icons';
import { planFromUrl, preparePlan } from './photo';
import { RoomBoxEditor } from './RoomBoxes';
import { PropertyBookCard } from './PropertyBook';
import { PunchImport } from './PunchImport';
import { DemoBack } from './Settings';
import { setupOutcome } from './words';

type UnitType = { label: string; rooms: string[]; boxes?: RoomBox[]; drawing?: string /* data URL */ };
const DRAWING_PROMPT = "I'll attach our floor plan. Read the unit types and rooms and propose them for SmartSnagFix.";
const SHOWN = 12; // unit positions with their own type picker; later positions repeat the pattern
const PDF_MSG = 'That is a PDF. Open it, export page 1 as a PNG or JPEG, then add that image.';

type Step = 'start' | 'what' | 'units' | 'rooms' | 'run' | 'done';
type RunLine = { label: string; state: 'wait' | 'busy' | 'ok' | 'fail'; detail?: string };

export function Start({ onDemo, onSetup, busy, error, progress, unfinished, failed, onOpen }: { onDemo: () => void; onSetup: () => void; busy: boolean; error?: string; progress?: string; unfinished?: boolean; failed?: { label: string; detail: string }[]; onOpen?: () => void }) {
  const gateMissing = !!failed?.some((f) => f.label === DONE_CHECK);
  return (
    <div className="hl-onboard" data-testid="start">
      <div className="hl-onboard-card">
        <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix</div>
        <h1>Prove every repair before it closes.</h1>
        <p className="hl-start-lead">Start with Skyline, a tower set up for you. Your own property takes two screens.</p>
        <div className="hl-onboard-actions" aria-busy={busy}>
          <div className="hl-start-choice">
            <button type="button" className="hl-btn primary big" data-variant="primary" data-testid="try-demo" disabled={busy} aria-describedby="start-demo-note" onClick={onDemo}>{busy ? 'Loading Skyline…' : 'Set up Skyline'}</button>
            <p className="hl-onboard-note" id="start-demo-note">{unfinished ? 'Skyline stopped loading part way. Press Set up Skyline to finish it.' : `Skyline: a ${TOWER.floors}-floor tower with ${SEED_SNAGS.length} punch items. It takes a few minutes to load on a new site.`}</p>
            {/* The part running now, so a long first load never looks stuck. */}
            <p className="hl-onboard-note" role="status" aria-live="polite" data-testid="demo-progress">{busy ? progress : ''}</p>
          </div>
          <div className="hl-start-choice">
            <button type="button" className="hl-btn big" data-testid="setup-own" disabled={busy} aria-describedby="start-own-note" onClick={onSetup}>Set up my own property</button>
            <p className="hl-onboard-note" id="start-own-note">One home, several homes or a building.</p>
          </div>
        </div>
        {error && <div className="hl-msg error" role="alert" data-testid="demo-error"><Icon name="warning" size={14} />{error} Press Set up Skyline again: it carries on where it stopped.</div>}
        {/* A step setup could not do is said here, never dropped: without the Done check Jira would close an unproven item. */}
        {!error && !!failed?.length && (
          <div className="hl-msg warning" role="alert" data-testid="demo-failed">
            <Icon name="warning" size={14} />
            <span>{gateMissing ? 'Jira does not check the proof on Done yet. Do this, then press Set up Skyline again:' : 'Skyline is loaded. One step needs doing by hand:'}</span>
            <ul className="hl-runlist">
              {failed.map((f) => (
                <li key={f.label} className="fail"><i aria-hidden="true" /><span><b>{f.label}</b><span className="hl-sr" data-sr> failed</span><small>{f.detail}</small></span></li>
              ))}
            </ul>
            {!gateMissing && onOpen && <button type="button" className="hl-btn" data-testid="open-demo" onClick={onOpen}>Open Skyline</button>}
          </div>
        )}
      </div>
    </div>
  );
}

const KINDS: { kind: PropertyKind; label: string; hint: string }[] = [
  { kind: 'home', label: 'One home', hint: 'An apartment or house, e.g. an interior fit-out' },
  { kind: 'homes', label: 'Several homes', hint: 'Townhouses or a street of houses' },
  { kind: 'building', label: 'A building', hint: 'Floors and units' },
];

const WIZARD: Step[] = ['what', 'units', 'rooms'];
/**
 * Browser Back walks the wizard's steps, as snagUrl.ts does for an open punch item: each step forward pushes one
 * history entry (same URL), Back shows the step before, and Back from the first step leaves the wizard for the start
 * screen instead of the page. Once the property is being made (run, done) Back no longer reopens a form. Off inside
 * Jira: the app is an iframe there and the browser history belongs to Jira.
 */
function useWizardHistory(step: Step, setStep: (s: Step) => void, onCancel: () => void) {
  const now = useRef(step);
  now.current = step;
  useEffect(() => {
    if (isForge) return;
    const onPop = (e: PopStateEvent) => {
      if (now.current === 'run' || now.current === 'done') return;
      const s = (e.state as { hlSetup?: Step } | null)?.hlSetup;
      if (s) setStep(s);
      else onCancel();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [setStep, onCancel]);
  useEffect(() => {
    if (isForge || !WIZARD.includes(step)) return;
    const at = (history.state as { hlSetup?: Step } | null)?.hlSetup;
    if (at === step) return;
    try {
      if (!at || WIZARD.indexOf(step) > WIZARD.indexOf(at)) history.pushState({ hlSetup: step }, '');
      else history.replaceState({ hlSetup: step }, '');
    } catch {
      /* history blocked (a sandboxed frame): the wizard still works, only Back leaves it */
    }
  }, [step]);
}

/** replacesDemo: the demo is loaded here, so setup says plainly that it puts the demo away (and offers it back at the end). */
export function SetupWizard({ onDone, onCancel, replacesDemo }: { onDone: () => void; onCancel: () => void; replacesDemo?: boolean }) {
  const [step, setStep] = useState<Step>('what');
  useWizardHistory(step, setStep, onCancel);
  const [kind, setKind] = useState<PropertyKind>('building');
  const [name, setName] = useState('');
  const [imported, setImported] = useState(false);
  const [pack, setPack] = useState('US-TX');
  const [types, setTypes] = useState<UnitType[]>([{ label: LAYOUTS[2].label, rooms: LAYOUTS[2].rooms }]);
  const [active, setActive] = useState(0);
  const [order, setOrder] = useState<number[]>([]);
  const [draft, setDraft] = useState<LayoutDraft | null>(null);
  const [usedDraft, setUsedDraft] = useState(false);
  const [naming, setNaming] = useState(false);
  // The rooms come from the layout; their list opens only to change it.
  const [editRooms, setEditRooms] = useState(false);
  const [sampleUsed, setSampleUsed] = useState(false);
  const [rovoMsg, setRovoMsg] = useState<string | null>(null);
  const [extraRoom, setExtraRoom] = useState('');
  const [count, setCount] = useState(12);
  const [floors, setFloors] = useState(8);
  const [perFloor, setPerFloor] = useState(4);
  const [handover, setHandover] = useState('');
  const [csv, setCsv] = useState<string | null>(null);
  const [lines, setLines] = useState<RunLine[]>([]);
  const [uploading, setUploading] = useState(false);
  const [noConfluence, setNoConfluence] = useState(false);
  const [drawMsg, setDrawMsg] = useState<{ kind: 'warning' | 'error'; text: string } | null>(null);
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

  // The judge path: our drawn Type A and Type B, each with its rooms already boxed on the drawing.
  const useSample = async () => {
    setDrawMsg(null);
    try {
      const ids = ['A', 'B'] as const;
      const drawings = await Promise.all(ids.map((id) => planFromUrl(demoPlanUrl(id, true))));
      setTypes(ids.map((id, i) => ({ label: FLAT_TYPES[id].label, rooms: FLAT_TYPES[id].rooms.map((r) => r.room), boxes: demoPlanBoxes(id), drawing: drawings[i] })));
      setOrder([]);
      setActive(0);
      setNaming(false);
      setUploading(false);
      setSampleUsed(true);
    } catch {
      setDrawMsg({ kind: 'error', text: 'The Skyline drawings did not load, so try again.' });
    }
  };
  const addDrawing = async (i: number, f?: File) => {
    if (!f) return;
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) return setDrawMsg({ kind: 'warning', text: PDF_MSG });
    setDrawMsg(null);
    try {
      const drawing = await preparePlan(f);
      setTypes((ts) => ts.map((t, j) => (j === i ? { ...t, drawing, boxes: [] } : t)));
      setSampleUsed(false);
    } catch {
      setDrawMsg({ kind: 'error', text: `${f.name} is not an image we can read. Use a PNG or JPEG.` });
    }
  };
  const drawn = types.some((t) => t.drawing);

  const run = async () => {
    setStep('run');
    const plan: RunLine[] = [
      { label: 'Units and rooms', state: 'wait' },
      ...(drawn && !csv ? [{ label: 'Drawings', state: 'wait' as const }] : []),
      { label: 'Jira: closing needs proof', state: 'wait' },
      { label: 'Repair procedures', state: 'wait' },
      { label: 'Property book', state: 'wait' },
    ];
    setLines(plan);
    const mark = markLine;
    mark('Units and rooms', 'busy');
    const several = types.length > 1 || usedDraft || drawn; // boxes travel only with the layouts list
    // A room removed on the units screen takes its box with it.
    const layouts = types.map(({ label, rooms, boxes = [] }) => ({ label, rooms, boxes: boxes.filter((b) => rooms.includes(b.room)) }));
    const spec = { name: name.trim(), kind, rooms: types[0].rooms, layoutLabel: types[0].label, count, prefix: 'Home ', floors, unitsPerFloor: perFloor, ...(several ? { layouts, typeOrder: Array.from({ length: shown }, (_, i) => orderFor(i)) } : {}) };
    const made = await call<{ units: number; rooms: number; common: number; layouts: Layout[] }>('createProperty', csv ? { name: name.trim(), csv, handoverDate: handover || undefined } : { spec, handoverDate: handover || undefined, usedDraft: usedDraft || undefined });
    if (!made.ok) return mark('Units and rooms', 'fail', made.error.message);
    mark('Units and rooms', 'ok', `${made.data.units} ${made.data.units === 1 ? 'unit' : 'units'}, ${made.data.rooms} rooms${made.data.common ? ` + ${made.data.common} common areas` : ''}`);
    await call('saveSetup', { rulesPack: pack });
    if (drawn && !csv) {
      mark('Drawings', 'busy');
      const withDrawing = types.filter((t) => t.drawing);
      let failed = '';
      for (const t of withDrawing) {
        // The server names each type from its label (cleaned), so match on the label; one type is the only one.
        const typeId = made.data.layouts.length === 1 ? made.data.layouts[0].id : made.data.layouts.find((l) => l.label === t.label.trim())?.id;
        const r = typeId ? await call('savePlanImage', { typeId, dataUrl: t.drawing }) : { ok: false as const, error: { message: `${t.label} has no units, so its drawing is not saved.` } };
        if (!r.ok) failed = r.error.message;
      }
      mark('Drawings', failed ? 'fail' : 'ok', failed || `${withDrawing.length} ${withDrawing.length === 1 ? 'plan' : 'plans'}, rooms placed`);
    }
    await finish(mark);
  };

  // The parts after the units: the Done gate, the procedures and the property book. Try again runs only these.
  const finish = async (mark: (label: string, state: RunLine['state'], detail?: string) => void) => {
    mark('Jira: closing needs proof', 'busy');
    // One part a call (project, space, gate, portal), each named on the row while it runs.
    const ws = await workspaceInParts((text) => mark('Jira: closing needs proof', 'busy', text));
    // The gate row is Jira's: the project and the validator. A missing Confluence is said on the rows that need it.
    const jiraBad = ws.steps.find((x) => !x.ok && (x.label === 'Jira project' || x.label === 'Validator on Done'));
    const conf = ws.steps.find((x) => x.label === 'Confluence space' && !x.ok);
    mark('Jira: closing needs proof', !ws.error && !jiraBad ? 'ok' : 'fail', ws.error ?? (jiraBad ? `${jiraBad.label}: ${jiraBad.detail}` : ws.steps.filter((x) => x.label === 'Jira project' || x.label === 'Validator on Done').map((x) => x.detail).join(', ')));
    if (ws.error) {
      // The pages go to the property's own space, which that step makes: never write them anywhere else.
      mark('Repair procedures', 'fail', 'Waits for the Jira step above. Press Try again.');
      mark('Property book', 'fail', 'Waits for the Jira step above. Press Try again.');
      return setStep('done');
    }
    setNoConfluence(!!conf);
    if (conf) {
      mark('Repair procedures', 'fail', 'Needs Confluence, which SmartSnagFix cannot reach on this site.');
      mark('Property book', 'fail', 'Needs Confluence, which SmartSnagFix cannot reach on this site.');
      return setStep('done');
    }
    mark('Repair procedures', 'busy');
    const pr = await call<{ created: number; kept: number }>('createStarterProcedures');
    mark('Repair procedures', pr.ok ? 'ok' : 'fail', pr.ok ? (pr.data.created ? `${pr.data.created} starter procedures` : `Using your ${pr.data.kept} procedures`) : pr.error.message);
    mark('Property book', 'busy');
    const book = await call<{ pages: BookPage[] }>('writePropertyBook');
    mark('Property book', book.ok ? 'ok' : 'fail', book.ok ? `${book.data.pages.length} pages in Confluence` : book.error.message);
    setStep('done');
  };
  const markLine = (label: string, state: RunLine['state'], detail?: string) => setLines((l) => l.map((x) => (x.label === label ? { ...x, state, detail } : x)));
  const tryAgain = async () => {
    setStep('run');
    await finish(markLine);
  };

  const second = kind === 'home' ? 'Rooms' : kind === 'homes' ? 'Homes and rooms' : 'Floors and units';
  const steps = drawn && !csv ? ['Property', second, 'Place rooms'] : ['Property', second];
  const stepLine = (n: number) => (
    <ol className="hl-stepline" aria-label={`Step ${n} of ${steps.length}`}>
      {steps.map((label, i) => (
        <li key={label} className={i + 1 === n ? 'now' : i + 1 < n ? 'done' : ''} aria-current={i + 1 === n ? 'step' : undefined}>
          <span className="n" aria-hidden="true">{i + 1 < n ? <Icon name="check" size={12} /> : i + 1}</span>
          <span className="l">{label}</span>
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
          {replacesDemo && <div className="hl-msg warning" role="note" data-testid="replaces-demo"><Icon name="warning" size={14} /><span>This puts Skyline away: its punch items stop working until you press Bring Skyline back (in Settings). Your own property replaces it.</span></div>}
          <div className="hl-wiz-pair wide-first">
            <div className="hl-field">
              <label htmlFor="pn">Name</label>
              <input id="pn" className="hl-input" data-testid="prop-name" value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} placeholder={kind === 'home' ? '12 Elm Street, Apt 4' : 'Maple Court'} />
            </div>
            <div className="hl-field">
              <label htmlFor="pst">Where</label>
              <select id="pst" className="hl-select" value={pack} aria-describedby="pst-help" onChange={(e) => setPack(e.target.value)}>
                {PICK_RULES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </div>
            <p className="hl-field-help" id="pst-help">Where it is sets the local rules for due dates. You can change it in Settings.</p>
          </div>
          <div className="hl-wiz-foot">
            <button type="button" className="hl-btn" onClick={onCancel}>Back</button>
            <span className="hl-wiz-go">
              {!name.trim() && <span className="hl-wiz-sum" id="next-why">Name it to go on.</span>}
              <button type="button" className="hl-btn primary" data-variant="primary" data-testid="next" disabled={!name.trim()} aria-describedby={!name.trim() ? 'next-why' : undefined} onClick={() => setStep('units')}>Next</button>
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
          {!csv && (
            <p className="hl-wiz-ways">
              {!draft && <button type="button" className="hl-link" data-testid="read-drawing" onClick={readDrawing}>Or read a drawing with Rovo</button>}
              {rovoMsg && <button type="button" className="hl-link" onClick={async () => { if (await loadDraft()) setRovoMsg(null); }}>Check again</button>}
              {kind !== 'home' && (
                <>
                  <button type="button" className="hl-link" onClick={() => csvFile.current?.click()}>Upload a unit list (CSV)</button>
                  <input ref={csvFile} type="file" accept=".csv,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); }} />
                </>
              )}
            </p>
          )}
          {rovoMsg && !csv && <div className="hl-msg info" data-testid="rovo-msg" role="status"><Icon name="info" size={14} />{rovoMsg}</div>}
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
                  <b className="hl-draft-label">From your drawing (Rovo)</b>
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
                      {types.map((t, i) => <button key={i} type="button" aria-pressed={i === active} onClick={() => { setActive(i); setNaming(false); }}>{t.label || 'Unnamed'}</button>)}
                    </div>
                    <button type="button" className="hl-btn subtle" data-testid="type-rename" aria-expanded={naming} onClick={() => setNaming(!naming)}>Rename</button>
                    <button type="button" className="hl-btn subtle" onClick={() => { setTypes([...types, { label: `Type ${types.length + 1}`, rooms: [] }]); setActive(types.length); setNaming(true); }}>Add a type</button>
                  </div>
                </div>
              )}
              {naming && (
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
                {editRooms || !rooms.length ? (
                  <>
                    <ul className="hl-chips" aria-labelledby="rooms-label">
                      {rooms.map((r) => <li key={r} className="hl-chip">{r}<button type="button" aria-label={`Remove ${r}`} onClick={() => setRooms(rooms.filter((x) => x !== r))}><Icon name="x" size={12} /></button></li>)}
                      {!rooms.length && <li className="hl-chips-none">No rooms yet.</li>}
                    </ul>
                    <div className="hl-row hl-addroom">
                      <input className="hl-input" autoFocus={editRooms} value={extraRoom} aria-label="Add a room" placeholder="Add a room, like Study" maxLength={40} onChange={(e) => setExtraRoom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addRoom(); }} />
                      <button type="button" className="hl-btn" disabled={!extraRoom.trim()} onClick={addRoom}>Add</button>
                    </div>
                  </>
                ) : (
                  <p className="hl-wiz-line" data-testid="rooms-line">
                    <span title={rooms.join(', ')}>{rooms.length} {rooms.length === 1 ? 'room' : 'rooms'}</span>
                    <button type="button" className="hl-link" data-testid="rooms-edit" onClick={() => setEditRooms(true)}>Edit<span className="hl-sr" data-sr> the rooms of {cur.label}</span></button>
                  </p>
                )}
                {types.length === 1 && <button type="button" className="hl-btn subtle hl-wiz-addtype" data-testid="add-type" onClick={() => { setTypes([...types, { label: 'Type 2', rooms: [] }]); setActive(1); setNaming(true); }}>Add another unit type</button>}
              </div>
              {types.length > 1 && (
                <details className="hl-field hl-wiz-fold" data-testid="type-order">
                  <summary>Mix types by position</summary>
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
                </details>
              )}
              <div className="hl-field hl-wiz-drawings">
                <p className="hl-wiz-line" role="group" aria-label="Drawings">
                  <span className="hl-field-label">Drawings</span>
                  <span className="hl-wiz-drawn" role="status">{drawn ? `${sampleUsed ? 'Skyline drawings' : 'Drawings'} for ${types.filter((t) => t.drawing).map((t) => t.label).join(', ')}. Next, place the rooms.` : 'No drawings yet.'}</span>
                  {!sampleUsed && <button type="button" className="hl-link" data-testid="sample-drawings" onClick={useSample}>Use the Skyline drawings</button>}
                  <button type="button" className="hl-link" data-testid="upload-drawings" aria-expanded={uploading} onClick={() => setUploading(!uploading)}>Upload yours</button>
                </p>
                {uploading && (
                  <ul className="hl-wiz-drawlist">
                    {types.map((t, i) => (
                      <li key={i}>
                        <span>{t.label || 'Unnamed'}</span>
                        <span className="hl-wiz-drawstate">{t.drawing ? 'Added' : 'No drawing'}</span>
                        <label className="hl-btn hl-filebtn">
                          {t.drawing ? 'Replace' : 'Add'}<span className="hl-sr" data-sr> the {t.label} drawing</span>
                          <input type="file" className="hl-sr" data-sr accept="image/png,image/jpeg,application/pdf" data-testid={`drawing-file-${i}`} onChange={(e) => addDrawing(i, e.target.files?.[0])} />
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                {drawMsg && <div className={`hl-msg ${drawMsg.kind}`} role="alert"><Icon name="warning" size={14} />{drawMsg.text}</div>}
              </div>
            </>
          )}
          {/* Optional, and per unit in Settings, Owners: folded so the screen stays on floors and units. */}
          <details className="hl-field hl-wiz-narrow hl-wiz-fold">
            <summary>Handover date (optional)</summary>
            <label htmlFor="hd" className="hl-sr" data-sr>Handover date</label>
            <input id="hd" type="date" className="hl-input" value={handover} onChange={(e) => setHandover(e.target.value)} />
          </details>
          {whyNoCreate && <p className="hl-field-err hl-wiz-why" id="create-why" role="status">{whyNoCreate}</p>}
          <div className="hl-wiz-foot">
            <button type="button" className="hl-btn" onClick={() => setStep('what')}>Back</button>
            <span className="hl-wiz-go">
              <span className="hl-wiz-sum" data-testid="preview">
                {csv ? 'From your unit list' : `${unitsCount} ${unitsCount === 1 ? 'unit' : 'units'}, ${roomCount} rooms${kind === 'building' ? ` + ${commonCount} common areas` : ''}`}
                {tooMany && ', too many: upload a unit list instead'}
              </span>
              {drawn && !csv ? (
                <button type="button" className="hl-btn primary" data-variant="primary" data-testid="next-rooms" disabled={!typesOk || tooMany || unitsCount < 1} aria-describedby={whyNoCreate ? 'create-why' : undefined} onClick={() => setStep('rooms')}>Next</button>
              ) : (
                <button type="button" className="hl-btn primary" data-variant="primary" data-testid="create" disabled={(!csv && (!typesOk || tooMany || unitsCount < 1))} aria-describedby={whyNoCreate ? 'create-why' : undefined} onClick={run}>Create</button>
              )}
            </span>
          </div>
        </div>
      </div>
    );

  if (step === 'rooms')
    return (
      <div className="hl-onboard" data-testid="setup-rooms">
        <div className="hl-onboard-card wide">
          {stepLine(3)}
          <h2 ref={title} tabIndex={-1}>Place the rooms</h2>
          <p className="hl-start-lead">Drag each box onto its room. Pins land in the right room.</p>
          {types.length > 1 && (
            <div className="hl-pick" role="group" aria-label="Unit type" data-testid="room-types">
              {types.map((t, i) => <button key={i} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>{t.label || 'Unnamed'}</button>)}
            </div>
          )}
          {cur.drawing ? (
            <RoomBoxEditor key={active} src={cur.drawing} alt={`Drawing of ${cur.label}`} rooms={cur.rooms} boxes={cur.boxes ?? []} onChange={(boxes, rooms) => setCur({ boxes, rooms })} />
          ) : (
            <div className="hl-field">
              <p className="hl-field-help">{cur.label} has no drawing. Its units walk on a room list.</p>
              <ul className="hl-chips" aria-label={`Rooms of ${cur.label}`}>{cur.rooms.map((r) => <li key={r} className="hl-chip">{r}</li>)}</ul>
            </div>
          )}
          <div className="hl-wiz-foot">
            <button type="button" className="hl-btn" onClick={() => setStep('units')}>Back</button>
            <span className="hl-wiz-go">
              <span className="hl-wiz-sum">{types.filter((t) => t.drawing).map((t) => `${t.label}: ${(t.boxes ?? []).length} of ${t.rooms.length} placed`).join(', ')}</span>
              <button type="button" className="hl-btn primary" data-variant="primary" data-testid="create" onClick={run}>Create</button>
            </span>
          </div>
        </div>
      </div>
    );

  const outcome = setupOutcome(name.trim(), lines, noConfluence);
  return (
    <div className="hl-onboard" data-testid={step === 'done' ? 'setup-done' : 'setup-run'}>
      <div className="hl-onboard-card">
        <h2 ref={title} tabIndex={-1}>{step === 'done' ? outcome.title : `Setting up ${name}…`}</h2>
        <ul className={`hl-runlist${step === 'done' ? ' final' : ''}`} aria-live="polite">
          {lines.map((l) => (
            <li key={l.label} className={l.state}>
              <i aria-hidden="true" />
              <span><b>{l.label}</b><span className="hl-sr" data-sr> {l.state === 'ok' ? 'done' : l.state === 'fail' ? 'failed' : l.state === 'busy' ? 'in progress' : 'waiting'}</span>{l.detail && <small>{l.detail}</small>}</span>
            </li>
          ))}
        </ul>
        {step === 'run' && lines.some((l) => l.state === 'fail') && <button type="button" className="hl-btn" onClick={() => setStep('units')}>Back</button>}
        {step === 'done' && outcome.todo && (
          <div className="hl-msg warning" role="status" data-testid="setup-todo">
            <Icon name="warning" size={14} />
            <span>{outcome.worked && <>{outcome.worked} </>}{outcome.todo}</span>
            <button type="button" className="hl-btn" data-testid="setup-retry" onClick={tryAgain}>Try again</button>
          </div>
        )}
        {step === 'done' && (
          <>
            {/* The one next action sits right under what was made; the book, the import and the way back follow. */}
            <button type="button" className="hl-btn primary big hl-done-go" data-variant="primary" data-testid="first-raise" onClick={onDone}>{imported ? 'Raise a punch item' : 'Raise your first punch item'}</button>
            <PropertyBookCard />
            <PunchImport onDone={() => setImported(true)} />
            {replacesDemo && <DemoBack name={name.trim()} />}
          </>
        )}
      </div>
    </div>
  );
}
