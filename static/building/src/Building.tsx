import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Role } from '@app/core/types';
import { TOWER } from '@app/core/layout';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call, resetDemoInBatches } from './api';
import Chain from './Chain';
import Dashboard from './Dashboard';
import FlatPlan from './FlatPlan';
import Settings from './Settings';
import { SetupWizard, Start } from './Setup';
import { BUCKET_LABEL, type Bucket } from './colors';
import { ErrorMsg, Spinner } from './ui';
import { webglAvailable } from './webgl';
import { actAs, useDemoRole } from './DemoPill';
import DoorCodes from './DoorCodes';
import StartHere from './StartHere';

const Tower3D = lazy(() => import('./Tower3D'));
/** Fired once a builder's own property is set up: the shell drops the demo pill. */
export const PROPERTY_EVENT = 'hl-property-ready';
/** Roles the developer's people play. The contractor role lives in the Contractor persona. */
const DEV_ROLES: Role[] = ['qa', 'approver', 'witness'];
type Filter = 'all' | 'open' | 'fixing' | 'verified';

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
  const [filter, setFilter] = useState<Filter>('all');
  const [role, setRole] = useState<Role | null>(null);
  const [demo, setDemo] = useState(false);
  const [grid, setGrid] = useState(() => !webglAvailable() || new URLSearchParams(location.search).has('grid'));
  const [slowNote, setSlowNote] = useState(false);
  const [onboard, setOnboard] = useState<'start' | 'wizard' | null>(null);
  const [startBusy, setStartBusy] = useState(false);
  const [startErr, setStartErr] = useState<string | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [building, setBuilding] = useState<string>('');
  const [openFirst, setOpenFirst] = useState(false);
  const dragState = useRef({ moved: false });
  const rotation = useRef({ target: -0.55, idleSince: performance.now() });

  const load = useCallback(async () => {
    const [v, w] = await Promise.all([call<PlanView>('getPlanView', {}), call<any>('whoami')]);
    if (v.ok) setView(v.data);
    else setErr(v.error.message);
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
  const bMeta = buildings.find((b) => b.id === bId) ?? buildings[0];
  const projectName = view?.property?.name ?? TOWER.project;
  const isHomes = view?.property?.kind === 'home' || view?.property?.kind === 'homes';
  const allUnits = view?.units ?? [];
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
  const rows = units
    .filter((u) => (floor ? u.floor === floor : true))
    .filter((u) => (filter === 'all' ? (floor || !units.some((x) => x.snags.length) ? true : u.snags.length > 0) : u.snags.some((s) => s.bucket === filter)))
    .sort((a, b) => b.floor - a.floor || a.flat.localeCompare(b.flat));

  const pickUnit = (id: string, f: number) => {
    setFloor(f);
    setUnitId(id);
  };
  const openPlan = (id: string) => {
    const u = byId.get(id);
    if (u) setFloor(u.floor);
    setUnitId(id);
    setPlanOpen(true);
  };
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

  if (err) return <div className="hl-page"><ErrorMsg message={err} /></div>;
  if (!view) return <Spinner />;
  if ((!view.seeded && allUnits.length === 0) || onboard) {
    if (onboard === 'wizard') return <SetupWizard onCancel={() => setOnboard('start')} onDone={async () => { await call('setActingRole', { role: 'qa' }); setOnboard(null); await load(); setMode('tower'); setOpenFirst(true); window.dispatchEvent(new Event(PROPERTY_EVENT)); }} />;
    return (
      <Start
        busy={startBusy}
        error={startErr}
        onSetup={() => setOnboard('wizard')}
        onDemo={async () => {
          setStartBusy(true);
          setStartErr(undefined);
          const r = await call<{ steps?: { ok: boolean; label: string; detail: string }[]; chainsPending?: boolean }>('setupDemoDev', { deferChains: true });
          if (r.ok && r.data.chainsPending) {
            const e = await resetDemoInBatches();
            if (e) { setStartBusy(false); return setStartErr(e); }
          }
          setStartBusy(false);
          if (!r.ok) return setStartErr(r.error.message);
          const bad = r.data.steps?.find((x) => !x.ok && x.label === 'Demo data');
          if (bad) return setStartErr(bad.detail);
          setOnboard(null);
          await load();
        }}
      />
    );
  }

  return (
    <div className={`hl-app ${view.property?.kind === 'home' ? 'home' : ''} ${mode === 'overview' ? 'overview' : ''}`} data-testid="building">
      <aside className="hl-side" aria-label="Tower picker">
        <div className="hl-side-head">
          <div className="hl-brand"><span className="hl-brand-dot" />SmartSnagFix</div>
          <div className="hl-spread"><div className="hl-project">{projectName}</div><span className="hl-row" style={{ gap: 2 }}><button className="hl-btn subtle" data-testid="open-doors" onClick={() => setDoorsOpen(true)}>Door codes</button><button className="hl-btn subtle" data-testid="open-settings" onClick={() => setSettingsOpen(true)}>Settings</button></span></div>
          <div className="hl-project-sub">{isHomes ? `${units.length} ${units.length === 1 ? 'home' : 'homes'}` : `${bMeta?.name} · ${bMeta?.floors} floors · ${units.filter((u) => u.typeId !== 'common').length} units`}</div>
          <div className="hl-modes" role="tablist" aria-label="Developer view">
            <button role="tab" aria-selected={mode === 'overview'} data-testid="mode-overview" onClick={() => { setMode('overview'); setPlanOpen(false); }}>Dashboard</button>
            <button role="tab" aria-selected={mode === 'tower'} data-testid="mode-tower" onClick={() => setMode('tower')}>{isDemo ? 'Tower' : isHomes ? 'Homes' : 'Building'}</button>
          </div>
{mode !== 'overview' && (
          <div className="hl-stats">
            {(['open', 'fixing', 'verified'] as const).map((b) => (
              <button key={b} className="hl-stat" aria-pressed={filter === b} onClick={() => setFilter(filter === b ? 'all' : b)}>
                <b>{view.stats[b]}</b>
                <span><i className={`hl-dot ${b}`} />{BUCKET_LABEL[b]}</span>
              </button>
            ))}
          </div>
          )}
        </div>
        <div className="hl-side-section">
          <span className="hl-label">Find a unit</span>
          <div className="hl-picker">
            <select className="hl-select" aria-label="Building" value={bId} disabled={buildings.length < 2} onChange={(e) => { setBuilding(e.target.value); setFloor(null); setUnitId(null); }}>
              {buildings.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            {!isHomes && (
              <select className="hl-select" aria-label="Floor" value={floor ?? ''} onChange={(e) => { const f = e.target.value ? Number(e.target.value) : null; setFloor(f); setUnitId(null); }}>
                <option value="">All floors</option>
                {floorList.map((f) => (
                  <option key={f} value={f}>{f === 0 ? 'Common areas' : `Floor ${f}`}</option>
                ))}
              </select>
            )}
          </div>
        </div>
        <div className="hl-table-wrap">
          <table className="hl-flats">
            <thead>
              <tr><th>Unit</th><th>Type</th><th>Open</th><th>Status</th></tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.unitId} aria-selected={u.unitId === unitId} onClick={() => { setMode('tower'); pickUnit(u.unitId, u.floor); }} onDoubleClick={() => openPlan(u.unitId)} onMouseEnter={() => setHover(u.unitId)} onMouseLeave={() => setHover(null)}>
                  <td><b>{u.flat}</b></td>
                  <td>{isDemo ? u.typeId : u.floor === 0 ? 'Common' : ''}</td>
                  <td>{u.openSnags + u.fixingSnags || ''}</td>
                  <td><span className={`hl-tag ${u.worst}`}>{BUCKET_LABEL[u.worst as Bucket]}</span></td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={4} className="hl-empty">No units match.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {demo && isDemo && view.seeded && (
          <StartHere
            story={view.storyIssueKey}
            wow={view.wowIssueKey}
            onOpen={(key) => {
              const u = view.units.find((x) => x.snags.some((s) => s.issueKey === key));
              if (u) openSnagFrom(key, u.unitId);
              else setSnag(key);
            }}
          />
        )}
        <div className="hl-side-foot">
          <span>{isDemo ? <>Fictional DemoDev data · <button className="hl-btn subtle" data-testid="own-from-demo" onClick={() => setOnboard('wizard')}>Set up my own property</button></> : ''}</span>
          <span>{view.projectKey ? `Jira ${view.projectKey}` : ''}</span>
        </div>
      </aside>

      <main className={`hl-main ${mode}`}>
        {view.property?.kind === 'home' && (
          <div className="hl-homebar">
            <b>{projectName}</b>
            <button className="hl-btn subtle" onClick={() => setSettingsOpen(true)}>Settings</button>
            {!planOpen && unit && <button className="hl-btn primary" onClick={() => setPlanOpen(true)}>Open rooms</button>}
          </div>
        )}
        {mode === 'overview' && <Dashboard refreshKey={dashKey} role={role} onOpenSnag={openSnagFrom} onOpenFlat={(id) => { setMode('tower'); const u = byId.get(id); if (u) pickUnit(id, u.floor); }} />}
        {mode === 'tower' && (<>
        {!grid && isDemo ? (
          <Suspense fallback={<Spinner />}>
            <Tower3D units={units} selectedFloor={floor} selectedUnit={unitId} hoverUnit={hover} onHover={setHover} onPickUnit={pickUnit} onOpenPlan={openPlan} onSlow={() => setSlowNote(true)} dragState={dragState} rotation={rotation} />
          </Suspense>
        ) : (
          <FlatGrid units={units} floors={floorList} floor={floor} homes={isHomes} onPick={(id) => openPlan(id)} />
        )}

        <div className="hl-topbar">
          <nav className="hl-crumbs" aria-label="Breadcrumbs">
            <button onClick={() => { setFloor(null); setUnitId(null); setPlanOpen(false); }}>{isDemo ? TOWER.name : projectName}</button>
            {floor && (<><span className="sep">›</span><button onClick={() => { setUnitId(null); setPlanOpen(false); }}>Floor {floor}</button></>)}
            {unit && (<><span className="sep">›</span><button onClick={() => setPlanOpen(true)}>{unit.flat}</button></>)}
          </nav>
          {!grid && isDemo && <span className="hl-hint">{floor ? 'Tap a unit card to open its plan' : 'Drag or scroll to turn the tower · tap a unit to slice its floor'}</span>}
          {floor && unit && !planOpen && <button className="hl-btn primary" onClick={() => setPlanOpen(true)}>Open plan {unit.flat}</button>}
        </div>

        {isDemo && !grid && <div className="hl-pill" aria-label="Floors">
          <span className="cap">ROOF</span>
          {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).map((f) => {
            const b = floorBucket(f);
            return (
              <button key={f} aria-current={floor === f} onClick={() => { setFloor(floor === f ? null : f); setUnitId(null); }} title={`Floor ${f}: ${BUCKET_LABEL[b]}`}>
                {b !== 'none' && floor !== f && <i className={`mark hl-dot ${b}`} />}
                {f}
              </button>
            );
          })}
          <span className="cap">G</span>
        </div>}

        <div className="hl-legend">
          {(['open', 'fixing', 'verified', 'none'] as Bucket[]).map((b) => (
            <span key={b}><i className={`hl-dot ${b}`} />{BUCKET_LABEL[b]}</span>
          ))}
          {isDemo && <button className="hl-toggle" onClick={() => setGrid(!grid)}>{grid ? '3D view' : 'Grid view'}</button>}
        </div>
        {slowNote && !grid && (
          <div className="hl-msg warning" style={{ position: 'absolute', top: 64, left: 16, zIndex: 3 }}>
            3D is running slowly on this device. <button className="hl-btn subtle" onClick={() => setGrid(true)}>Switch to grid</button>
          </div>
        )}

        </>)}
        {doorsOpen && <DoorCodes onClose={() => setDoorsOpen(false)} />}
        {settingsOpen && <Settings units={allUnits} onClose={async () => { setSettingsOpen(false); await refresh(); }} />}
        {planOpen && unit && (
          <div className="hl-scrim" onClick={() => { setPlanOpen(false); setSnag(null); }}>
            <FlatPlan
              unit={unit}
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
            <div className="hl-spread" style={{ padding: '12px 24px', borderBottom: '1px solid var(--hl-border)' }}>
              <span className="hl-label" style={{ margin: 0 }}>Punch item</span>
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

function FlatGrid({ units, floors, floor, homes, onPick }: { units: PlanUnit[]; floors: number[]; floor: number | null; homes: boolean; onPick: (id: string) => void }) {
  const shown = floors.filter((f) => floor === null || f === floor);
  const cell = (u: PlanUnit) => (
    <button key={u.unitId} className={`hl-grid-cell ${u.worst === 'none' ? '' : u.worst}`} data-testid={`cell-${u.unitId}`} onClick={() => onPick(u.unitId)} title={u.waitingOn}>
      <b>{u.flat}</b> {u.openSnags + u.fixingSnags ? `· ${u.openSnags + u.fixingSnags} open` : u.verifiedSnags ? '· verified' : ''}
    </button>
  );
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
