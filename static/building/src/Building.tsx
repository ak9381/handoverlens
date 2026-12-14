import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Role } from '@app/core/types';
import { TOWER } from '@app/core/layout';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call, loadDemoInParts } from './api';
import Chain from './Chain';
import Dashboard, { type DashTab } from './Dashboard';
import FlatPlan from './FlatPlan';
import Settings from './Settings';
import { SetupWizard, Start } from './Setup';
import { BUCKET_LABEL, type Bucket } from './colors';
import { ErrorMsg, Skeleton, StatusGlyph } from './ui';
import { Icon } from './icons';
import { webglAvailable } from './webgl';
import { actAs, useDemoRole } from './DemoPill';
import DoorCodes from './DoorCodes';
import StartHere from './StartHere';
import { unitCount } from './words';
import { countedUnits, unitStats } from './counts';
import { useSnagUrl } from './snagUrl';

const Tower3D = lazy(() => import('./Tower3D'));
/** Fired once a builder's own property is set up: the shell drops the demo pill. */
export const PROPERTY_EVENT = 'hl-property-ready';
/** Says whether a building is on screen (true) or the first choice and setup are (false). */
export const BUILDING_EVENT = 'hl-building-shown';
/** Roles the developer's people play. The contractor role lives in the Contractor persona. */
const DEV_ROLES: Role[] = ['qa', 'approver', 'witness'];
type Filter = 'all' | 'open' | 'fixing' | 'verified';
/** The canvas hint is shown until the first drag, once per browser. */
const HINT_KEY = 'hl-hint-seen';
const hintSeenBefore = () => {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
};

export default function Building() {
  const [view, setView] = useState<PlanView | null>(null);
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
  const [filter, setFilter] = useState<Filter>('all');
  const [role, setRole] = useState<Role | null>(null);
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
  const [dashTab, setDashTab] = useState<DashTab | null>(null);
  const [find, setFind] = useState('');
  // Whether the hint was already used up when the page loaded (then it is not drawn at all), and whether it is now.
  const [hintAtLoad] = useState(hintSeenBefore);
  const [hintDone, setHintDone] = useState(hintAtLoad);
  const floorsRef = useRef<HTMLDivElement>(null);
  const dragState = useRef({ moved: false });
  const rotation = useRef({ target: -0.55, idleSince: performance.now() });

  const load = useCallback(async () => {
    const [v, w] = await Promise.all([call<PlanView>('getPlanView', {}), call<any>('whoami')]);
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
  useEffect(() => {
    load();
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
  const allUnits = useMemo(() => countedUnits(view?.units ?? []), [view]);
  const stats = unitStats(allUnits);
  const units = allUnits.filter((u) => u.tower === bId);
  const floorList = [...new Set(units.map((u) => u.floor))].sort((a, b) => b - a);
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  const unit = unitId ? byId.get(unitId) : undefined;
  const floorUnits = (f: number) => units.filter((u) => u.floor === f);
  const floorBucket = (f: number): Bucket => {
    const list = floorUnits(f);
    if (list.some((u) => u.worst === 'open')) return 'open';
    if (list.some((u) => u.worst === 'fixing')) return 'fixing';
    if (list.some((u) => u.worst === 'verified')) return 'verified';
    return 'none';
  };
  // The list leads with the units that still have work (open or being fixed); a search or a floor shows every unit.
  const q = find.trim().toLowerCase();
  const working = (u: PlanUnit) => u.openSnags + u.fixingSnags > 0;
  const rows = units
    .filter((u) => (floor ? u.floor === floor : true))
    .filter((u) => (q ? u.flat.toLowerCase().includes(q) || u.unitId.toLowerCase().includes(q) : true))
    .filter((u) => (filter === 'all' ? (floor || q || !units.some(working) ? true : working(u)) : u.snags.some((s) => s.bucket === filter)))
    .sort((a, b) => b.floor - a.floor || a.flat.localeCompare(b.flat));

  const pickUnit = (id: string, f: number) => {
    setFloor(f);
    setUnitId(id);
    if (raising) openPlan(id);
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
  function openPlan(id: string) {
    const u = byId.get(id);
    if (u) setFloor(u.floor);
    setUnitId(id);
    setPlanOpen(true);
  }
  const changeRole = async (r: Role) => {
    if (await actAs(r)) setRole(r);
  };
  // The demo pill switched the role: the open punch item reloads as that role.
  useDemoRole(setRole);
  const refresh = async () => {
    await load();
    setDashKey((k) => k + 1);
  };
  const openSnagFrom = async (issueKey: string, id: string, asRole?: Role) => {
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

  // The floor scrubber scrolls on a short screen: keep the picked floor in sight without moving the page.
  useEffect(() => {
    const box = floorsRef.current;
    const cur = box?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!box || !cur) return;
    if (cur.offsetTop < box.scrollTop) box.scrollTop = cur.offsetTop - 4;
    else if (cur.offsetTop + cur.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = cur.offsetTop + cur.offsetHeight - box.clientHeight + 4;
  }, [floor, mode, view]);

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
  const noItems = !allUnits.some((u) => u.snags.length);
  const onVp = mode === 'overview' && dashTab === 'vp';

  return (
    <div className={`hl-app ${view.property?.kind === 'home' ? 'home' : ''} ${mode === 'overview' ? 'overview' : ''}`} data-testid="building">
      <aside className="hl-side" aria-label="Tower picker">
        <div className="hl-side-head">
          <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix</div>
          <div className="hl-project">{projectName}</div>
          <div className="hl-side-nav">
            <div className="hl-modes" role="tablist" aria-label="Developer view">
              <button role="tab" aria-selected={mode === 'overview'} data-testid="mode-overview" onClick={() => { setMode('overview'); setPlanOpen(false); setRaising(false); }}>Dashboard</button>
              <button role="tab" aria-selected={mode === 'tower'} data-testid="mode-tower" onClick={() => setMode('tower')}>{isDemo ? 'Tower' : isHomes ? 'Homes' : 'Building'}</button>
            </div>
            <span className="hl-side-tools">
              <button type="button" className="hl-tool" data-testid="open-doors" title="Door codes" onClick={() => setDoorsOpen(true)}><Icon name="key" size={18} /><span className="hl-tool-text">Door codes</span></button>
              <button type="button" className="hl-tool" data-testid="open-settings" title="Settings" onClick={() => setSettingsOpen(true)}><Icon name="sliders" size={18} /><span className="hl-tool-text">Settings</span></button>
            </span>
          </div>
        </div>
        {/* The VP reads numbers, not units: no demo tip and no unit list beside the VP tab. */}
        {demo && isDemo && view.seeded && !onVp && (
          <StartHere
            story={view.storyIssueKey}
            wow={view.wowIssueKey}
            opened={snag}
            onOpen={(key) => {
              const u = view.units.find((x) => x.snags.some((s) => s.issueKey === key));
              if (u) openSnagFrom(key, u.unitId);
              else setSnag(key);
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
        {/* One tower: no tower picker (a select that cannot change is noise). */}
        {!onVp && (
        <div className="hl-side-section" role="group" aria-labelledby="hl-find-label">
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
        {!onVp && <div className="hl-table-wrap">
          <table className="hl-flats" aria-label="Units">
            <thead>
              <tr><th scope="col">Unit</th><th scope="col">To fix</th><th scope="col">Status</th></tr>
            </thead>
            <tbody>
              {noItems && filter === 'all' && rows.length > 0 && (
                <tr className="note"><td colSpan={cols} className="hl-empty">No punch items yet. Open a unit and tap a room.</td></tr>
              )}
              {rows.map((u) => (
                <tr key={u.unitId} aria-selected={u.unitId === unitId} onClick={() => { setMode('tower'); pickUnit(u.unitId, u.floor); }} onDoubleClick={() => openPlan(u.unitId)} onMouseEnter={() => setHover(u.unitId)} onMouseLeave={() => setHover(null)}>
                  {/* The button gives the row a keyboard path; its click bubbles to the row. */}
                  <td><button type="button" className="hl-unit" aria-current={u.unitId === unitId ? 'true' : undefined}>{u.flat}</button></td>
                  <td>{u.openSnags + u.fixingSnags || ''}</td>
                  <td><span className={`hl-tag ${u.worst}`}><StatusGlyph shape={u.worst as Bucket} />{BUCKET_LABEL[u.worst as Bucket]}</span></td>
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
        {mode === 'overview' && <Dashboard refreshKey={dashKey} role={role} onRaised={load} onTab={setDashTab} onRaiseFromTower={raiseFromTower} onOpenSnag={openSnagFrom} onOpenFlat={(id) => { setMode('tower'); const u = byId.get(id); if (u) pickUnit(id, u.floor); }} />}
        {mode === 'tower' && (<>
        {!grid && isDemo ? (
          <Suspense fallback={<CanvasWait />}>
            <Tower3D units={units} selectedFloor={floor} selectedUnit={unitId} hoverUnit={hover} onHover={setHover} onPickUnit={pickUnit} onOpenPlan={openPlan} onSlow={() => (raising ? setGrid(true) : setSlowNote(true))} dragState={dragState} rotation={rotation} />
          </Suspense>
        ) : (
          <FlatGrid units={units} floors={floorList} floor={floor} homes={isHomes} onPick={(id) => openPlan(id)} />
        )}

        <div className="hl-topbar">
          <nav className="hl-crumbs" aria-label="Breadcrumbs">
            <button type="button" aria-current={level === 'top' ? 'page' : undefined} onClick={() => { setFloor(null); setUnitId(null); setPlanOpen(false); }}>{isDemo ? TOWER.name : projectName}</button>
            {floor && (<><Icon name="chevron" size={12} className="sep" /><button type="button" aria-current={level === 'floor' ? 'page' : undefined} onClick={() => { setUnitId(null); setPlanOpen(false); }}>Floor {floor}</button></>)}
            {unit && (<><Icon name="chevron" size={12} className="sep" /><button type="button" aria-current="page" onClick={() => setPlanOpen(true)}>{unit.flat}</button></>)}
          </nav>
          {!grid && isDemo && !hintAtLoad && <span className={`hl-hint${hintDone ? ' gone' : ''}`} aria-hidden={hintDone || undefined}>{floor ? 'Tap a unit card to open its plan' : 'Drag or scroll to turn the tower, tap a unit to slice its floor'}</span>}
          {floor && unit && !planOpen && <button className="hl-btn primary" onClick={() => setPlanOpen(true)}>Open plan {unit.flat}</button>}
        </div>

        {isDemo && !grid && <div className="hl-pill" aria-label="Floors" role="group" ref={floorsRef}>
          <span className="cap">Roof</span>
          {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).map((f) => {
            const b = floorBucket(f);
            return (
              <button key={f} type="button" aria-current={floor === f} aria-label={`Floor ${f}: ${BUCKET_LABEL[b]}`} onClick={() => { setFloor(floor === f ? null : f); setUnitId(null); }} title={`Floor ${f}: ${BUCKET_LABEL[b]}`}>
                <i className={`mark hl-dot ${b}`} />
                {f}
              </button>
            );
          })}
          <span className="cap">G</span>
        </div>}

        <div className="hl-legend" role="group" aria-label="Status colours">
          {(['open', 'fixing', 'verified', 'none'] as Bucket[]).map((b) => (
            <span key={b}><i className={`hl-dot ${b}`} />{BUCKET_LABEL[b]}</span>
          ))}
          {isDemo && <><i className="rule" aria-hidden="true" /><button type="button" className="hl-toggle" onClick={() => setGrid(!grid)}>{grid ? '3D view' : 'Grid view'}</button></>}
        </div>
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
        {planOpen && unit && (
          <div className="hl-scrim" onClick={() => { setPlanOpen(false); setSnag(null); }}>
            <FlatPlan
              unit={view.units.find((x) => x.unitId === unit.unitId) ?? unit}
              view={view}
              role={role ?? undefined}
              selectedSnag={snag}
              onPickSnag={setSnag}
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
              <button className="hl-btn subtle" onClick={() => setSnag(null)}>Close</button>
            </div>
            <div className="hl-drawer-body">
              <Chain key={`${snag}-${role}`} issueKey={snag} onChanged={refresh} roles={DEV_ROLES} hideRoles />
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}

/** While the tower loads: the frame of the grid view, in neutral blocks. */
function CanvasWait() {
  return (
    <div className="hl-canvas-wait" role="status" aria-label="Loading">
      {Array.from({ length: 24 }, (_, i) => <Skeleton key={i} height={44} />)}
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

function FlatGrid({ units, floors, floor, homes, onPick }: { units: PlanUnit[]; floors: number[]; floor: number | null; homes: boolean; onPick: (id: string) => void }) {
  const shown = floors.filter((f) => floor === null || f === floor);
  const cell = (u: PlanUnit) => {
    // The word follows the glyph: the worst state's count, so a half ring never sits beside "open".
    const waiting = unitCount(u.openSnags, u.fixingSnags);
    return (
      <button key={u.unitId} type="button" className={`hl-grid-cell ${u.worst === 'none' ? '' : u.worst}`} data-testid={`cell-${u.unitId}`} onClick={() => onPick(u.unitId)} title={waiting ? `${waiting.text}${u.waitingOn ? `, waiting on ${u.waitingOn}` : ''}` : u.waitingOn}>
        <b>{u.flat}</b>
        {waiting ? <span><StatusGlyph shape={waiting.shape} />{waiting.shape === 'open' ? `${u.openSnags} open` : `${u.fixingSnags} being fixed`}</span> : u.verifiedSnags ? <span><StatusGlyph shape="verified" />Proven</span> : null}
      </button>
    );
  };
  if (homes) return <div className="hl-grid" data-testid="flat-grid"><div className="hl-grid-cards">{units.map(cell)}</div></div>;
  return (
    <div className="hl-grid" data-testid="flat-grid">
      <div className="hl-grid-inner" style={{ gridTemplateColumns: `56px repeat(${Math.max(1, ...shown.map((f) => units.filter((u) => u.floor === f).length))}, minmax(72px, 130px))` }}>
        {shown.map((f) => (
          <div key={f} style={{ display: 'contents' }}>
            <span className="hl-grid-floor">{f === 0 ? 'Common' : f}</span>
            {units.filter((u) => u.floor === f).map(cell)}
          </div>
        ))}
      </div>
    </div>
  );
}
