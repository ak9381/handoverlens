import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Role } from '@app/core/types';
import { TOWER } from '@app/core/layout';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call } from './api';
import Chain from './Chain';
import Dashboard from './Dashboard';
import FlatPlan from './FlatPlan';
import { BUCKET_LABEL, type Bucket } from './colors';
import { ErrorMsg, Spinner } from './ui';
import { webglAvailable } from './webgl';

const Tower3D = lazy(() => import('./Tower3D'));
const ROLE_LABEL: Record<Role, string> = { qa: 'QA', contractor: 'Contractor', approver: 'Approver', witness: 'Witness' };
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
  const dragState = useRef({ moved: false });
  const rotation = useRef({ target: -0.55, idleSince: performance.now() });

  const load = useCallback(async () => {
    const [v, w] = await Promise.all([call<PlanView>('getPlanView', { tower: 'A' }), call<any>('whoami')]);
    if (v.ok) setView(v.data);
    else setErr(v.error.message);
    if (w.ok) {
      setRole(w.data.role);
      setDemo(!!w.data.demoMode);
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

  const units = view?.units ?? [];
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
    .filter((u) => (filter === 'all' ? (floor ? true : u.snags.length > 0) : u.snags.some((s) => s.bucket === filter)))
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
    const res = await call('setActingRole', { role: r });
    if (res.ok) setRole(r);
  };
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

  if (err) return <div className="hl-page"><ErrorMsg message={err} /></div>;
  if (!view) return <Spinner />;
  if (!view.seeded && units.length === 0) {
    return (
      <div className="hl-page">
        <div className="hl-empty">
          <h2>No building data yet</h2>
          <p>Open Apps › HandoverLens setup, enter the project and space keys, then press Load demo data.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="hl-app" data-testid="building">
      <aside className="hl-side" aria-label="Tower picker">
        <div className="hl-side-head">
          <div className="hl-brand"><span className="hl-brand-dot" />HandoverLens</div>
          <div className="hl-project">{TOWER.project}</div>
          <div className="hl-project-sub">{TOWER.name} · {TOWER.floors} floors · {units.length} flats</div>
          <div className="hl-modes" role="tablist" aria-label="Developer view">
            <button role="tab" aria-selected={mode === 'overview'} data-testid="mode-overview" onClick={() => { setMode('overview'); setPlanOpen(false); }}>Overview</button>
            <button role="tab" aria-selected={mode === 'tower'} data-testid="mode-tower" onClick={() => setMode('tower')}>Tower</button>
          </div>
          <div className="hl-stats">
            {(['open', 'fixing', 'verified'] as const).map((b) => (
              <button key={b} className="hl-stat" aria-pressed={filter === b} onClick={() => setFilter(filter === b ? 'all' : b)}>
                <b>{view.stats[b]}</b>
                <span><i className={`hl-dot ${b}`} />{BUCKET_LABEL[b]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="hl-side-section">
          <span className="hl-label">Find a unit</span>
          <div className="hl-picker">
            <select className="hl-select" aria-label="Tower" value="A" onChange={() => undefined}>
              <option value="A">{TOWER.name}</option>
            </select>
            <select className="hl-select" aria-label="Floor" value={floor ?? ''} onChange={(e) => { const f = e.target.value ? Number(e.target.value) : null; setFloor(f); setUnitId(null); }}>
              <option value="">All floors</option>
              {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).map((f) => (
                <option key={f} value={f}>Floor {f}</option>
              ))}
            </select>
          </div>
          {demo && role && (
            <>
              <span className="hl-label">Acting as (demo mode)</span>
              <div className="hl-roles" role="group" aria-label="Demo role">
                {DEV_ROLES.map((r) => (
                  <button key={r} aria-pressed={role === r} onClick={() => changeRole(r)}>{ROLE_LABEL[r]}</button>
                ))}
              </div>
            </>
          )}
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
                  <td>{u.typeId}</td>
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
        <div className="hl-side-foot">
          <span>Fictional DemoDev data</span>
          <span>{view.projectKey ? `Jira ${view.projectKey}` : ''}</span>
        </div>
      </aside>

      <main className={`hl-main ${mode}`}>
        {mode === 'overview' && <Dashboard refreshKey={dashKey} onOpenSnag={openSnagFrom} onOpenFlat={(id) => { setMode('tower'); const u = byId.get(id); if (u) pickUnit(id, u.floor); }} />}
        {mode === 'tower' && (<>
        {!grid ? (
          <Suspense fallback={<Spinner />}>
            <Tower3D units={units} selectedFloor={floor} selectedUnit={unitId} hoverUnit={hover} onHover={setHover} onPickUnit={pickUnit} onOpenPlan={openPlan} onSlow={() => setSlowNote(true)} dragState={dragState} rotation={rotation} />
          </Suspense>
        ) : (
          <FlatGrid units={units} floor={floor} onPick={(id) => openPlan(id)} />
        )}

        <div className="hl-topbar">
          <nav className="hl-crumbs" aria-label="Breadcrumbs">
            <button onClick={() => { setFloor(null); setUnitId(null); setPlanOpen(false); }}>{TOWER.name}</button>
            {floor && (<><span className="sep">›</span><button onClick={() => { setUnitId(null); setPlanOpen(false); }}>Floor {floor}</button></>)}
            {unit && (<><span className="sep">›</span><button onClick={() => setPlanOpen(true)}>{unit.flat}</button></>)}
          </nav>
          {!grid && <span className="hl-hint">{floor ? 'Tap a unit card to open its plan' : 'Drag or scroll to turn the tower · tap a unit to slice its floor'}</span>}
          {floor && unit && !planOpen && <button className="hl-btn primary" onClick={() => setPlanOpen(true)}>Open plan {unit.flat}</button>}
        </div>

        <div className="hl-pill" aria-label="Floors">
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
        </div>

        <div className="hl-legend">
          {(['open', 'fixing', 'verified', 'none'] as Bucket[]).map((b) => (
            <span key={b}><i className={`hl-dot ${b}`} />{BUCKET_LABEL[b]}</span>
          ))}
          <button className="hl-toggle" onClick={() => setGrid(!grid)}>{grid ? '3D view' : 'Grid view'}</button>
        </div>
        {slowNote && !grid && (
          <div className="hl-msg warning" style={{ position: 'absolute', top: 64, left: 16, zIndex: 3 }}>
            3D is running slowly on this device. <button className="hl-btn subtle" onClick={() => setGrid(true)}>Switch to grid</button>
          </div>
        )}

        </>)}
        {planOpen && unit && (
          <div className="hl-scrim" onClick={() => { setPlanOpen(false); setSnag(null); }}>
            <FlatPlan
              unit={unit}
              view={view}
              role={role ?? undefined}
              selectedSnag={snag}
              onPickSnag={setSnag}
              onClose={() => { setPlanOpen(false); setSnag(null); }}
              onCreated={async (key) => { await refresh(); setSnag(key); }}
            />
          </div>
        )}
        {snag && (
          <aside className="hl-drawer" aria-label="Fix chain">
            <div className="hl-spread" style={{ padding: '12px 24px', borderBottom: '1px solid var(--hl-border)' }}>
              <span className="hl-label" style={{ margin: 0 }}>Fix chain</span>
              <button className="hl-btn subtle" onClick={() => setSnag(null)}>Close</button>
            </div>
            <div className="hl-drawer-body">
              <Chain issueKey={snag} onChanged={refresh} roles={DEV_ROLES} />
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}

function FlatGrid({ units, floor, onPick }: { units: PlanUnit[]; floor: number | null; onPick: (id: string) => void }) {
  const floors = Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).filter((f) => !floor || f === floor);
  return (
    <div className="hl-grid" data-testid="flat-grid">
      <div className="hl-grid-inner">
        {floors.map((f) => (
          <div key={f} style={{ display: 'contents' }}>
            <span className="hl-grid-floor">{f}</span>
            {units.filter((u) => u.floor === f).map((u) => (
              <button key={u.unitId} className={`hl-grid-cell ${u.worst === 'none' ? '' : u.worst}`} onClick={() => onPick(u.unitId)} title={u.waitingOn}>
                <b>{u.flat}</b> {u.openSnags + u.fixingSnags ? `· ${u.openSnags + u.fixingSnags} open` : u.verifiedSnags ? '· verified' : ''}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
