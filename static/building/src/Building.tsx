import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Result, Role } from '@app/core/types';
import { TOWER, typeFor } from '@app/core/layout';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call, legalPart, loadDemoInParts, useAfterWrite } from './api';
import type { FlagView } from '@app/core/legalTypes';
// The punch item drawer and the Bills and VP tabs load after the tower: the landing paints without them.
const loadChain = () => import('./Chain');
const Chain = lazy(loadChain);
import Dashboard, { loadBills, loadVp, type DashTab } from './Dashboard';
import FlatPlan, { SnagLines } from './FlatPlan';
import Settings from './Settings';
import { SetupWizard, Start } from './Setup';
import { BUCKET_LABEL } from './colors';
import { ErrorMsg, Skeleton, StatusGlyph } from './ui';
import TowerBoard, { CanvasWait, FloorRail, ToneLegend, UnitGrid, preload3D } from './TowerBoard';
import { toneOf, turnToFace, worstUnit } from './tone';
import { SeverityFilter, severityKeep, type SeverityFilterValue } from './Severity';
import { TONE_LABEL } from '@app/core/unitTone';
import { Icon } from './icons';
import { webglAvailable } from './webgl';
import { actAs, sayRole, useDemoRole } from './DemoPill';
import DoorCodes from './DoorCodes';
import StartHere from './StartHere';
import { countedUnits, unitStats } from './counts';
import { useSnagUrl } from './snagUrl';

const Tower3D = lazy(preload3D);
const UnitView = lazy(() => import('./UnitView'));
/** Fired once a builder's own property is set up: the shell drops the demo pill. */
export const PROPERTY_EVENT = 'hl-property-ready';
/** Says whether a building is on screen (true) or the first choice and setup are (false). */
export const BUILDING_EVENT = 'hl-building-shown';
/** Roles the developer's people play. The contractor role lives in the Contractor persona. */
const DEV_ROLES: Role[] = ['qa', 'approver', 'witness'];
type Filter = 'all' | 'open' | 'fixing' | 'verified';
/** The canvas hint is shown until the first drag, once per browser. */
const HINT_KEY = 'hl-hint-seen';
/** The dashboard opens on the tower on every visit (the owner's rule); List shows the lists; ?tab= links to a list. */
export type DashView = 'tower' | 'list';
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const hintSeenBefore = () => {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
};

export default function Building() {
  const [view, setView] = useState<PlanView | null>(null);
  // The legal flags for the Rules lens, from the same getHome (staff only; absent on a server without them).
  const [legalFlags, setLegalFlags] = useState<FlagView[] | undefined>();
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<'overview' | 'tower'>(() => {
    const q = new URLSearchParams(location.search);
    return ['floor', 'flat', 'plan', 'snag', 'hover', 'grid', 'tower'].some((k) => q.has(k)) ? 'tower' : 'overview';
  });
  const [dashKey, setDashKey] = useState(0);
  const [floor, setFloor] = useState<number | null>(null);
  const [unitId, setUnitId] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [snag, setSnag] = useState<string | null>(null);
  useSnagUrl(snag, setSnag);
  // A punch item opened from a unit's plan or model takes that window's place; closing the item goes back to it.
  const [backTo, setBackTo] = useState<{ unitId: string; model?: boolean; item?: string } | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [role, setRole] = useState<Role | null>(null);
  // A link to a dashboard tab (?tab=bills) is a link to the lists.
  const [dashView, setDashView] = useState<DashView>(() => (new URLSearchParams(location.search).has('tab') ? 'list' : 'tower'));
  const [dashFloor, setDashFloor] = useState<number | null>(null);
  // The unit opened from the dashboard tower: the whole unit as a model, a marker for every item.
  const [unitView, setUnitView] = useState<string | null>(null);
  // The punch item picked on that model: its card shows under the caption.
  const [unitItem, setUnitItem] = useState<string | undefined>();
  // Back from a punch item opened on the model: the model opens on that item again.
  const [unitFocus, setUnitFocus] = useState<string | undefined>();
  const unitViewFrom = useRef<HTMLElement | null>(null);
  const [demo, setDemo] = useState(false);
  const [grid, setGrid] = useState(() => !webglAvailable() || new URLSearchParams(location.search).has('grid'));
  const [slowNote, setSlowNote] = useState(false);
  const [onboard, setOnboard] = useState<'start' | 'wizard' | null>(null);
  const [startBusy, setStartBusy] = useState(false);
  const [startErr, setStartErr] = useState<string | undefined>();
  const [startNow, setStartNow] = useState<string | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [building, setBuilding] = useState<string>('');
  const [openFirst, setOpenFirst] = useState(false);
  // Raise from the Site tab: the tower opens and the first tap on a unit opens its plan (tower, unit, spot, photo, send).
  const [raising, setRaising] = useState(false);
  // From the link at once (?tab=vp), so the sidebar is right on the first paint and nothing moves when the tab reports in.
  const [dashTab, setDashTab] = useState<DashTab | null>(() => (new URLSearchParams(location.search).get('tab') as DashTab | null));
  const [find, setFind] = useState('');
  // Whether the hint was already used up when the page loaded (then it is not drawn at all), and whether it is now.
  const [hintAtLoad] = useState(hintSeenBefore);
  const [hintDone, setHintDone] = useState(hintAtLoad);
  const dragState = useRef({ moved: false });
  const rotation = useRef({ target: -0.55, idleSince: performance.now() });

  const load = useCallback(async () => {
    // One call for the whole tower page (KVS reads are billed by size): the lists under it take their parts from it.
    const h = await call<{ plan: Result<PlanView>; whoami: Result<any>; legal?: unknown }>('getHome');
    const [v, w] = h.ok ? [h.data.plan, h.data.whoami] : [h, h];
    setLegalFlags(h.ok ? legalPart<{ flags: FlagView[] }>(h.data.legal)?.flags : undefined);
    if (v.ok) {
      setView(v.data);
      setErr(null);
    } else setErr(v.error.message);
    if (w.ok) {
      setRole(w.data.role);
      // A builder's own property never shows demo aids, even with demo mode on.
      setDemo(!!w.data.demoMode && !w.data.ownProperty);
    }
  }, []);
  useAfterWrite(load, 'getHome');
  useEffect(() => {
    load();
    // The dashboard is the tower: its code loads beside the data, not after it.
    // Then the drawer and the tabs, so a tap opens them at once (after three.js, which the tower needs first).
    const later = () => void Promise.all([loadChain(), loadBills(), loadVp()]).catch(() => undefined);
    if (!reducedMotion() && webglAvailable()) void preload3D().then(later, later);
    else later();
  }, [load]);

  // Deep links for demos and screenshots: ?floor=12&flat=A-12-1204&snag=HL-3
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('floor')) setFloor(Number(q.get('floor')));
    if (q.get('flat')) setUnitId(q.get('flat'));
    if (q.get('plan')) setPlanOpen(true);
    // drei labels mounted in the same frame as the canvas come up empty, so apply the hover once the scene is up.
    const h = q.get('hover');
    if (h) setTimeout(() => setHover(h), 1500);
    if (q.get('snag')) {
      setSnag(q.get('snag'));
    }
  }, []);

  // The demo tower has a real 3D layout; a builder's own property is drawn as a grid from its numbers.
  const isDemo = !view?.property;
  const buildings = view?.property?.buildings ?? [{ id: 'A', name: TOWER.name, floors: TOWER.floors, unitsPerFloor: 4 }];
  const bId = building || buildings[0]?.id || 'A';
  const projectName = view?.property?.name ?? TOWER.project;
  const isHomes = view?.property?.kind === 'home' || view?.property?.kind === 'homes';
  // Counted like the dashboard: a turned-down owner report is in no tile and colours no unit. The plan still lists it.
  // Severity filter (Severity.tsx): the tower, the unit list and their counts show only items of that severity.
  const [sev, setSev] = useState<SeverityFilterValue>('all');
  const allUnits = useMemo(() => countedUnits(view?.units ?? [], severityKeep(sev)), [view, sev]);
  const stats = unitStats(allUnits);
  const units = allUnits.filter((u) => u.tower === bId);
  // A work order's flag shades the floors it covers in this building (tower '*' covers every building).
  const legal = legalFlags && view ? { flags: legalFlags, woFloors: Object.fromEntries(view.workorders.filter((w) => w.tower === bId || w.tower === '*').map((w) => [w.woId, { from: w.floorFrom, to: w.floorTo }])) } : undefined;
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  const unit = unitId ? byId.get(unitId) : undefined;
  // The tower opens turned to the unit with the most left to do, so the one red unit never faces away. Once per load,
  // on the demo tower, and never after the person has turned it.
  const faced = useRef(false);
  useEffect(() => {
    if (faced.current || !units.length || view?.property) return;
    faced.current = true;
    const worst = worstUnit(units.filter((u) => u.typeId !== 'common' && u.floor >= 1));
    const turn = worst && turnToFace(worst.unitId);
    if (turn !== undefined && !dragState.current.moved) rotation.current.target = turn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units.length]);
  // The unit finder: no list beside the building until the person asks. A search (a unit number or its first digits,
  // the floor) or a status count lists the units that match; the building itself shows the rest.
  const q = find.trim().toLowerCase();
  const asked = !!q || filter !== 'all';
  const rows = !asked ? [] : units
    .filter((u) => (q ? u.flat.toLowerCase().includes(q) || u.unitId.toLowerCase().includes(q) : true))
    .filter((u) => (filter === 'all' ? true : u.snags.some((s) => s.bucket === filter)))
    .sort((a, b) => b.floor - a.floor || a.flat.localeCompare(b.flat));

  const pickUnit = (id: string, f: number) => {
    setFloor(f);
    setUnitId(id);
    if (raising) openFlat(id);
  };
  const raiseFromTower = () => {
    setRaising(true);
    setFloor(null);
    setUnitId(null);
    setPlanOpen(false);
    // Reduced motion: the floor list instead of a turning tower, the same taps after it.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setGrid(true);
    setMode('tower');
  };
  /** Opens a unit from either tower: the whole unit as a model with every item's marker (tap one to fly to it). */
  function openUnit(id: string) {
    unitViewFrom.current = document.activeElement as HTMLElement | null;
    setUnitItem(undefined);
    setUnitFocus(undefined);
    setUnitView(id);
  }
  const closeUnit = () => {
    setUnitView(null);
    setUnitItem(undefined);
    // Back to the unit it was opened from (a grid cell or the tower's unit key), for the keyboard.
    setTimeout(() => unitViewFrom.current?.focus?.(), 0);
  };
  const pickView = setDashView;
  /** The flat plan: tap a room or a spot to raise a punch item. */
  function openFlat(id: string) {
    const u = byId.get(id);
    if (u) setFloor(u.floor);
    setUnitId(id);
    setPlanOpen(true);
  }
  // A demo unit has its own model: it opens in 3D, with Unit plan one tap away. A builder's own units open on the plan,
  // and so does any unit while raising from the Site tab (the raise is on the plan).
  const has3D = (id: string) => isDemo && !!typeFor(id);
  function openPlan(id: string) {
    if (!has3D(id) || raising) return openFlat(id);
    const u = byId.get(id);
    if (u) setFloor(u.floor);
    setUnitId(id);
    openUnit(id);
  }
  const changeRole = async (r: Role) => {
    if (await actAs(r)) setRole(r);
  };
  // The demo pill switched the role: the open punch item and the dashboard (the headcount, the crew evidence) reload as that role.
  useDemoRole((r) => {
    setRole(r);
    setDashKey((k) => k + 1);
  });
  const refresh = async () => {
    await load();
    setDashKey((k) => k + 1);
  };
  const openFromUnit = (issueKey: string, from: { unitId: string; model?: boolean; item?: string }) => {
    setBackTo(from);
    setPlanOpen(false);
    setUnitView(null);
    setUnitItem(undefined);
    setSnag(issueKey);
  };
  // The item closed (its Back button, Escape or the browser's back): the unit's plan or model comes back.
  useEffect(() => {
    if (snag || !backTo) return;
    setUnitId(backTo.unitId);
    if (backTo.model) {
      setUnitItem(backTo.item);
      setUnitFocus(backTo.item);
      setUnitView(backTo.unitId);
    } else setPlanOpen(true);
    setBackTo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snag]);
  const openSnagFrom = async (issueKey: string, id: string, asRole?: Role) => {
    setBackTo(null);
    if (asRole && demo && asRole !== role) await changeRole(asRole);
    const u = byId.get(id);
    if (u) setFloor(u.floor);
    setUnitId(id);
    setSnag(issueKey);
  };

  // After setup, or for a single home: go straight to the first unit's rooms, ready to raise.
  useEffect(() => {
    if (!view?.property) return;
    const first = view.units.find((u) => u.typeId !== 'common');
    if (first && (openFirst || (view.property.kind === 'home' && !unitId))) {
      setOpenFirst(false);
      setMode('tower');
      setUnitId(first.unitId);
      setPlanOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, openFirst]);

  const endHint = () => {
    if (hintDone) return;
    setHintDone(true);
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch {
      // Storage off in this browser: the hint simply shows again next time.
    }
  };
  const retry = () => {
    setErr(null);
    load();
  };

  // The first choice and the setup wizard are not the demo: the shell shows its demo pill only once a building is up.
  // A demo load that stopped part way shows the start screen again: Try the demo finishes it.
  const firstScreen = !!view && ((!view.seeded && allUnits.length === 0) || !!view.demoUnfinished);
  const onStart = firstScreen || !!onboard;
  useEffect(() => {
    if (view) window.dispatchEvent(new CustomEvent<boolean>(BUILDING_EVENT, { detail: !onStart }));
  }, [view, onStart]);

  if (err && !view) return <div className="hl-page hl-loaderr"><ErrorMsg message={err} /><button type="button" className="hl-btn" onClick={retry}>Try again</button></div>;
  if (!view) return <ShellSkeleton />;
  if (firstScreen || onboard) {
    if (onboard === 'wizard') return <SetupWizard replacesDemo={!!view.seeded && !view.property} onCancel={() => setOnboard('start')} onDone={async () => { await call('setActingRole', { role: 'qa' }); setOnboard(null); await load(); setMode('tower'); setOpenFirst(true); window.dispatchEvent(new Event(PROPERTY_EVENT)); }} />;
    return (
      <Start
        busy={startBusy}
        error={startErr}
        progress={startNow}
        unfinished={!!view.demoUnfinished}
        onSetup={() => setOnboard('wizard')}
        onDemo={async () => {
          setStartBusy(true);
          setStartErr(undefined);
          const r = await loadDemoInParts(setStartNow);
          setStartBusy(false);
          setStartNow(undefined);
          if (r.error) return setStartErr(r.error);
          setOnboard(null);
          await load();
        }}
      />
    );
  }

  const level = unit ? 'unit' : floor ? 'floor' : 'top';
  // Unit, to fix, status: the unit's type is on its plan, not needed to pick it here.
  const cols = 3;
  const onVp = mode === 'overview' && dashTab === 'vp' && dashView === 'list';
  // Rework, Money and Rules are their own pictures of the building: no unit finder beside them.
  const noUnitList = onVp || (mode === 'overview' && (dashTab === 'bills' || dashTab === 'rules') && dashView === 'list');

  return (
    <div className={`hl-app ${view.property?.kind === 'home' ? 'home' : ''} ${mode === 'overview' ? 'overview' : ''}`} data-testid="building">
      <aside className="hl-side" aria-label="Tower picker">
        <div className="hl-side-head">
          <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix</div>
          <div className="hl-project">{projectName}</div>
          <div className="hl-side-nav">
            {/* One building: the dashboard is the tower. A floor or a unit picked on it (or a raise) opens the working view; this goes back. */}
            {mode === 'tower'
              ? <button type="button" className="hl-btn subtle hl-side-back" data-testid="mode-overview" onClick={() => { setMode('overview'); setPlanOpen(false); setRaising(false); }}><Icon name="chevron" size={14} className="hl-back-chev" />Dashboard</button>
              : <span />}
            <span className="hl-side-tools">
              <button type="button" className="hl-tool" data-testid="open-doors" title="Door codes" onClick={() => setDoorsOpen(true)}><Icon name="key" size={18} /><span className="hl-tool-text">Door codes</span></button>
              <button type="button" className="hl-tool" data-testid="open-settings" title="Settings" onClick={() => setSettingsOpen(true)}><Icon name="sliders" size={18} /><span className="hl-tool-text">Settings</span></button>
            </span>
          </div>
        </div>
        {/* The VP reads numbers, not units: no demo tip and no unit list beside the VP tab. */}
        {/* No punch items at all: one sentence says so, and the tip that opens one is not shown. */}
        {!onVp && !view.units.some((u) => u.snags.length) && <p className="hl-empty hl-side-empty" data-testid="tower-empty">No punch items yet. Raise the first one from a unit.</p>}
        {demo && isDemo && view.seeded && !onVp && view.units.some((u) => u.snags.length) && (
          <StartHere
            story={view.storyIssueKey}
            wow={view.wowIssueKey}
            opened={snag}
            onOpen={async (key) => {
              // "Try to close" opens the item as the Witness, the role with Sign and close, so the next tap is the
              // gate's refusal. The server still refuses the close; no self-approval is skipped.
              const as: Role | undefined = key === view.wowIssueKey && role !== 'witness' ? 'witness' : undefined;
              const u = view.units.find((x) => x.snags.some((s) => s.issueKey === key));
              if (u) await openSnagFrom(key, u.unitId, as);
              else {
                if (as && demo) await changeRole(as);
                setSnag(key);
              }
              // Said whenever the tip opens it, also when the role already was the Witness.
              if (key === view.wowIssueKey && demo) sayRole('You are the Witness, who signs and closes.');
            }}
          />
        )}
        {mode !== 'overview' && (
          <div className="hl-stats" role="group" aria-label="Show units by status">
            {(['open', 'fixing', 'verified'] as const).map((b) => (
              <button key={b} type="button" className={`hl-stat ${b}`} aria-pressed={filter === b} onClick={() => setFilter(filter === b ? 'all' : b)}>
                <b>{stats[b]}</b>
                <span><StatusGlyph shape={b} />{BUCKET_LABEL[b]}</span>
              </button>
            ))}
          </div>
        )}
        {mode !== 'overview' && !noUnitList && <SeverityFilter value={sev} onChange={setSev} />}
        {/* One tower: no tower picker (a select that cannot change is noise). */}
        {!noUnitList && (
        <div className="hl-side-section hl-finder" role="group" aria-labelledby="hl-find-label">
          <span className="hl-label" id="hl-find-label">Find a unit</span>
          <div className="hl-picker">
            {buildings.length > 1 && (
              <select className="hl-select" aria-label="Building" value={bId} onChange={(e) => { setBuilding(e.target.value); setFloor(null); setUnitId(null); }}>
                {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            )}
            {/* A unit number or its first digits (the floor): the floors are on the tower beside it. */}
            <input type="search" className="hl-select hl-find" aria-labelledby="hl-find-label" data-testid="find-unit" value={find} onChange={(e) => setFind(e.target.value)} />
          </div>
        </div>
        )}
        {!noUnitList && asked && <div className="hl-table-wrap" data-testid="unit-results">
          <table className="hl-flats" aria-label="Units">
            <thead>
              <tr><th scope="col">Unit</th><th scope="col">To fix</th><th scope="col">Status</th></tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.unitId} aria-selected={u.unitId === unitId} onClick={() => { setMode('tower'); pickUnit(u.unitId, u.floor); }} onDoubleClick={() => openPlan(u.unitId)} onMouseEnter={() => setHover(u.unitId)} onMouseLeave={() => setHover(null)}>
                  {/* The button gives the row a keyboard path; its click bubbles to the row. */}
                  <td><button type="button" className="hl-unit" aria-current={u.unitId === unitId ? 'true' : undefined}>{u.flat}</button></td>
                  <td>{u.openSnags + u.fixingSnags || ''}</td>
                  {/* The tower's own rule and words: the dot here is the dot on the unit's tag and its color on the tower. */}
                  <td><span className="hl-unit-tone" data-tone={toneOf(u).tone}><i className={`hl-dot tone-${toneOf(u).tone}`} aria-hidden="true" />{TONE_LABEL[toneOf(u).tone]}</span></td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr className="note"><td colSpan={cols} className="hl-empty">No units match.</td></tr>
              )}
            </tbody>
          </table>
        </div>}
        {isDemo && (
          <div className="hl-side-foot">
            <span>Fictional DemoDev data.</span>
            <button className="hl-btn subtle" data-testid="own-from-demo" onClick={() => setOnboard('wizard')}>Set up my own property</button>
          </div>
        )}
      </aside>

      <main
        className={`hl-main ${mode}${planOpen && unit ? ' plan-open' : ''}`}
        onPointerMove={(e) => { if (e.buttons && (e.target as HTMLElement).tagName === 'CANVAS') endHint(); }}
        onWheel={(e) => { if ((e.target as HTMLElement).tagName === 'CANVAS') endHint(); }}
      >
        {view.property?.kind === 'home' && (
          <div className="hl-homebar">
            <b>{projectName}</b>
            <button className="hl-btn subtle" onClick={() => setSettingsOpen(true)}>Settings</button>
            {!planOpen && unit && <button className="hl-btn primary" onClick={() => setPlanOpen(true)}>Open rooms</button>}
          </div>
        )}
        {mode === 'overview' && <Dashboard view={dashView} onView={pickView} title={projectName} units={units} can3d={isDemo && !grid} tower={<>
          <SeverityFilter value={sev} onChange={setSev} />
          <TowerBoard units={units} role={role} flat={grid || reducedMotion() || !isDemo} homes={isHomes} floor={dashFloor} onFloor={setDashFloor} hover={hover} onHover={setHover} onOpenUnit={openPlan} onSlow={() => !unitView && setGrid(true)} dragState={dragState} rotation={rotation} paused={!!unitView} />
        </>} legal={legal} onLegal={load} refreshKey={dashKey} role={role} onRaised={load} onTab={setDashTab} onRaiseFromTower={raiseFromTower} onOpenSnag={openSnagFrom} onOpenFlat={(id) => { setMode('tower'); const u = byId.get(id); if (u) pickUnit(id, u.floor); }} />}
        {mode === 'tower' && (<>
        {!grid && isDemo ? (
          <Suspense fallback={<CanvasWait units={units.filter((u) => u.typeId !== 'common' && u.floor >= 1)} />}>
            <Tower3D units={units} role={role} selectedFloor={floor} selectedUnit={unitId} hoverUnit={hover} onHover={setHover} onPickUnit={pickUnit} onOpenPlan={openPlan} onSlow={() => (raising ? setGrid(true) : setSlowNote(true))} dragState={dragState} rotation={rotation} paused={!!unitView} />
          </Suspense>
        ) : (
          <UnitGrid units={units} floor={floor} homes={isHomes} role={role} onHover={setHover} onOpen={(id) => openPlan(id)} />
        )}

        <div className="hl-topbar">
          <nav className="hl-crumbs" aria-label="Breadcrumbs">
            <button type="button" aria-current={level === 'top' ? 'page' : undefined} onClick={() => { setFloor(null); setUnitId(null); setPlanOpen(false); }}>{isDemo ? TOWER.name : projectName}</button>
            {floor && (<><Icon name="chevron" size={12} className="sep" /><button type="button" aria-current={level === 'floor' ? 'page' : undefined} onClick={() => { setUnitId(null); setPlanOpen(false); }}>Floor {floor}</button></>)}
            {unit && (<><Icon name="chevron" size={12} className="sep" /><button type="button" aria-current="page" onClick={() => openPlan(unit.unitId)}>{unit.flat}</button></>)}
          </nav>
          {!grid && isDemo && !hintAtLoad && <span className={`hl-hint${hintDone ? ' gone' : ''}`} aria-hidden={hintDone || undefined}>{floor ? 'Tap a unit card to open it in 3D' : 'Drag or scroll to turn the tower, tap a unit to slice its floor'}</span>}
          {floor && unit && !planOpen && !unitView && <button className="hl-btn primary" data-testid="open-unit" onClick={() => openPlan(unit.unitId)}>Open unit {unit.flat}</button>}
        </div>

        {isDemo && !grid && <FloorRail units={units} floor={floor} onFloor={(f) => { setFloor(f); setUnitId(null); }} />}

        <ToneLegend units={units}>
          {isDemo && <><i className="rule" aria-hidden="true" /><button type="button" className="hl-toggle" onClick={() => setGrid(!grid)}>{grid ? '3D view' : 'Grid view'}</button></>}
        </ToneLegend>
        {slowNote && !grid && (
          <div className="hl-msg warning hl-slow">
            3D is running slowly on this device. <button className="hl-btn subtle" onClick={() => setGrid(true)}>Switch to grid</button>
          </div>
        )}

        </>)}
        {err && (
          <div className="hl-main-err">
            <ErrorMsg message={err} />
            <button type="button" className="hl-btn" onClick={retry}>Try again</button>
          </div>
        )}
        {doorsOpen && <DoorCodes onClose={() => setDoorsOpen(false)} />}
        {settingsOpen && <Settings units={allUnits} onClose={async () => { setSettingsOpen(false); await refresh(); }} />}
        {unitView && (() => {
          const picked = unitItem ? view.units.find((x) => x.unitId === unitView)?.snags.find((x) => x.issueKey === unitItem) : undefined;
          return (
            <div className={`hl-scrim hl-unitview-scrim${snag ? ' with-drawer' : ''}`} onClick={closeUnit}>
              <div className="hl-unitview" role="dialog" aria-modal={snag ? undefined : true} aria-label={`Unit ${unitView.split('-')[2] ?? unitView}`} data-testid="unit-view" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && !snag && closeUnit()}>
                <Suspense fallback={<CanvasWait />}>
                  <UnitView
                    unitId={unitView}
                    focusIssueKey={unitFocus}
                    role={role ?? undefined}
                    onClose={closeUnit}
                    onItem={setUnitItem}
                    actions={
                      // The flat plan keeps tap to raise; its 3D view button comes back here.
                      <button type="button" className="hl-btn" data-testid="unit-flat-plan" onClick={() => { const id = unitView; setUnitView(null); setUnitItem(undefined); unitViewFrom.current?.focus?.({ preventScroll: true }); openFlat(id); }}>Unit plan</button>
                    }
                    card={picked && (
                      <div className="hl-plan-snag hl-unit-card" data-testid={`unit-card-${picked.issueKey}`}>
                        <SnagLines s={picked} view={view} />
                        <button type="button" className="hl-btn primary" data-testid="unit-card-open" onClick={() => openFromUnit(picked.issueKey, { unitId: unitView, model: true, item: picked.issueKey })}>Open punch item</button>
                      </div>
                    )}
                  />
                </Suspense>
              </div>
            </div>
          );
        })()}
        {planOpen && unit && (
          <div className="hl-scrim" onClick={() => { setPlanOpen(false); setSnag(null); }}>
            <FlatPlan
              onModel={has3D(unit.unitId) ? () => { setPlanOpen(false); setSnag(null); openUnit(unit.unitId); } : undefined}
              unit={view.units.find((x) => x.unitId === unit.unitId) ?? unit}
              view={view}
              role={role ?? undefined}
              selectedSnag={snag}
              onPickSnag={(k) => openFromUnit(k, { unitId: unit.unitId })}
              onClose={() => { setPlanOpen(false); setSnag(null); }}
              onCreated={async () => { await refresh(); }}
              onActAsQa={demo ? async () => { await changeRole('qa'); } : undefined}
            />
          </div>
        )}
        {snag && (
          <aside className="hl-drawer" aria-label="Fix chain">
            <div className="hl-spread hl-drawer-head">
              <span className="hl-label">Punch item</span>
              <button className="hl-btn subtle" data-testid="drawer-close" onClick={() => setSnag(null)}>{backTo ? <><Icon name="chevron" size={14} className="hl-back-chev" />Back to {((f) => (/^\d/.test(f) ? `unit ${f}` : f))(byId.get(backTo.unitId)?.flat ?? 'the unit')}</> : 'Close'}</button>
            </div>
            <div className="hl-drawer-body">
              <Suspense fallback={<Skeleton lines={6} />}>
                <Chain key={`${snag}-${role}`} issueKey={snag} onChanged={refresh} roles={DEV_ROLES} hideRoles />
              </Suspense>
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}

/** The first load, in the shape of the page: sidebar rows and the canvas frame. */
function ShellSkeleton() {
  return (
    <div className="hl-app" aria-busy="true">
      <aside className="hl-side" aria-label="Tower picker">
        <div className="hl-side-head">
          <Skeleton width={168} height={24} />
          <Skeleton width={196} height={12} className="gap" />
          <Skeleton width={160} height={32} className="gap" />
        </div>
        <div className="hl-side-skel">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} height={20} />)}
        </div>
      </aside>
      <main className="hl-main tower"><CanvasWait /></main>
    </div>
  );
}
