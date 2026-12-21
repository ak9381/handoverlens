import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Result, Role } from '@app/core/types';
import { TOWER, typeFor } from '@app/core/layout';
import type { PlanView } from '@app/service/service';
import { drive } from './AgentCursor';
import { screenMove } from '@app/core/screens';
import { call, legalPart, loadDemoInParts, onScreen, useAfterWrite } from './api';
import type { FlagView } from '@app/core/legalTypes';
// The punch item drawer and the lists load after the tower: the landing paints without them.
const loadChain = () => import('./Chain');
const Chain = lazy(loadChain);
export const loadLists = () => import('./Dashboard');
const Lists = lazy(loadLists);
// A procedure change opened by its link (?change=, the byline or Vera): its card over the Rework lens.
const ProcedureChanges = lazy(() => import('./ProcedureChanges'));
const MoneyLines = lazy(() => import('./MoneyTower').then((m) => ({ default: m.MoneyLines })));
import type { DashTab, HomeLegal } from './Dashboard';
import FlatPlan from './FlatPlan';
import Settings from './Settings';
import { SetupWizard, Start } from './Setup';
import { ErrorMsg, Skeleton } from './ui';
import { Drawer } from './Prims';
import { preload3D } from './TowerBoard';
import { turnToFace, worstUnit } from './tone';
import { Icon } from './icons';
import { webglAvailable } from './webgl';
import { actAs, sayRole, useDemoRole } from './DemoPill';
import DoorCodes from './DoorCodes';
import StartHere from './StartHere';
import { countedUnits } from './counts';
import { useSnagUrl } from './snagUrl';
import Sheet, { FindUnit, SheetLoading, type SheetLens } from './Sheet';

/** Fired once a builder's own property is set up: the shell drops the demo pill. */
export const PROPERTY_EVENT = 'hl-property-ready';
/** Says whether a building is on screen (true) or the first choice and setup are (false). */
export const BUILDING_EVENT = 'hl-building-shown';
/** Fired by the demo pill when the role is switched there: the page opens that role's lens or list. */
export const TAB_EVENT = 'hl-demo-tab';
/** Roles the developer's people play. The contractor role lives in the Contractor persona. */
const DEV_ROLES: Role[] = ['qa', 'approver'];
/** The dashboard opens on the tower on every visit (the owner's rule); the lists are one tap away; ?tab= links to one. */
export type DashView = 'tower' | 'list';
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const SHEET_LENSES: SheetLens[] = ['items', 'money', 'vp', 'rules', 'schedule', 'crew', 'contractors', 'owners', 'agents'];
const LIST_TABS: DashTab[] = ['site', 'overview', 'agent'];
/** ?tab= names a lens or a list; the Money lens keeps its old link name, bills. */
const lensOf = (q: string | null): SheetLens | null => (q === 'bills' ? 'money' : SHEET_LENSES.includes(q as SheetLens) ? (q as SheetLens) : null);
const TAB_KEY = 'hl-dash-tab';
/** The opening link's move (src/core/screens.ts): a change rides on the Rework lens; a list tab opens the list. */
const opening = () => screenMove(location.search.slice(1));
const linked = () => opening().tab ?? null;

export default function Building() {
  const [view, setView] = useState<PlanView | null>(null);
  // The legal flags for the Rules lens, from the same getHome (staff only; absent on a server without them).
  const [legalFlags, setLegalFlags] = useState<FlagView[] | undefined>();
  const [err, setErr] = useState<string | null>(null);
  const [dashKey, setDashKey] = useState(0);
  const [floor, setFloor] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  // The unit plan (2D, tap to raise) for one unit.
  const [planUnit, setPlanUnit] = useState<string | null>(null);
  const [snag, setSnag] = useState<string | null>(null);
  useSnagUrl(snag, setSnag);
  // A punch item opened from a unit's plan or stage takes that window's place; closing the item goes back to it.
  const [backTo, setBackTo] = useState<{ unitId: string; model?: boolean; item?: string } | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  // The lens on the sheet, and the list (or the Money page) behind "See all".
  const [lens, setLens] = useState<SheetLens>(() => lensOf(linked()) ?? 'items');
  // The contractor picked on the Contractors lens (?tab=contractors&pick=<name>); none picks the one most waited on.
  const [contractor, setContractor] = useState<string | null>(() => new URLSearchParams(location.search).get('pick'));
  // Every line of the pay app, in the drawer over the sheet (?lines links to it).
  const [lines, setLines] = useState(() => new URLSearchParams(location.search).has('lines') && linked() === 'bills');
  const [listTab, setListTab] = useState<DashTab>(() => {
    const q = linked();
    if (LIST_TABS.includes(q as DashTab)) return q as DashTab;
    try {
      const saved = sessionStorage.getItem(TAB_KEY);
      if (LIST_TABS.includes(saved as DashTab)) return saved as DashTab;
    } catch {
      /* storage blocked: the role's list */
    }
    return 'site';
  });
  const [dashView, setDashView] = useState<DashView>(() => opening().view);
  // The procedure change whose card is open over the Rework lens (?change=<procedure id>).
  const [change, setChange] = useState<string | null>(() => opening().change ?? null);
  // The open change's comeback units: the Rework lens keeps only those red while its card is open.
  const [changeUnits, setChangeUnits] = useState<string[] | null>(null);
  // The unit on the stage: the sheet fills around it (context, detail, proof).
  // A link to a unit (?flat=, without &plan) opens on the unit from the first paint, so nothing moves into place.
  const [unitView, setUnitView] = useState<string | null>(() => { const q = new URLSearchParams(location.search); return q.get('plan') ? null : q.get('flat'); });
  // Back from a punch item opened on the stage: the stage opens on that item again.
  // ?replay=1 with flat and snag (an agent's "Watch the repair" link): the unit opens and that item's repair plays.
  const [unitFocus, setUnitFocus] = useState<string | undefined>(() => { const q = new URLSearchParams(location.search); return (q.has('replay') && q.get('snag')) || undefined; });
  const unitViewFrom = useRef<HTMLElement | null>(null);
  const [demo, setDemo] = useState(false);
  const [grid, setGrid] = useState(() => !webglAvailable() || new URLSearchParams(location.search).has('grid'));
  const [onboard, setOnboard] = useState<'start' | 'wizard' | null>(null);
  const [startBusy, setStartBusy] = useState(false);
  const [startErr, setStartErr] = useState<string | undefined>();
  const [startFailed, setStartFailed] = useState<{ label: string; detail: string }[] | undefined>();
  // The GPU dropped the 3D tower (Tower3D's 'ssf-tower-lost'): the grid shows, with a button to draw the tower again.
  const [towerLost, setTowerLost] = useState(false);
  useEffect(() => {
    const lost = () => { setTowerLost(true); setGrid(true); };
    window.addEventListener('ssf-tower-lost', lost);
    return () => window.removeEventListener('ssf-tower-lost', lost);
  }, []);
  const [startNow, setStartNow] = useState<string | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(() => new URLSearchParams(location.search).has('settings'));
  const [settingsTab, setSettingsTab] = useState<'fixers' | undefined>(undefined);
  const [doorsOpen, setDoorsOpen] = useState(() => new URLSearchParams(location.search).has('doors'));
  const [openFirst, setOpenFirst] = useState(false);
  // Raise from the Site list: the tower opens and the first tap on a unit opens its plan (tower, unit, spot, photo, send).
  const [raising, setRaising] = useState(false);
  // "See all" opens the list looked at last.
  const lastList = useRef<DashTab>('site');
  lastList.current = listTab;
  // The Rework lens's one read (getVpSummary), kept while the page is open.
  const [vp, setVp] = useState<import('./VpView').Summary | null>(null);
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
    // The tower's code loads beside the data; then the drawer and the lists, so a tap opens them at once.
    const later = () => void Promise.all([loadChain(), loadLists(), import('./UnitView')]).catch(() => undefined);
    if (!reducedMotion() && webglAvailable()) void preload3D().then(later, later);
    else later();
  }, [load]);
  // The VP reads: the Rework lens is their landing; the approver checks claims and bills (the costing engineer), so
  // they land on the Money lens. A link that names a lens wins.
  useEffect(() => {
    if (role === 'vp' && !linked()) setLens('vp');
    if (role === 'approver' && !linked()) setLens('money');
  }, [role]);
  // The list you are on is kept for a reload in this browser tab.
  useEffect(() => {
    try {
      sessionStorage.setItem(TAB_KEY, listTab);
    } catch {
      /* storage blocked: the list still switches */
    }
  }, [listTab]);
  // Demo: switching the role in the pill opens that role's lens and list.
  useEffect(() => {
    const h = (e: Event) => {
      const r = (e as CustomEvent<Role>).detail;
      setListTab('site');
      if (r === 'vp') {
        setLens('vp');
        setDashView('tower');
      }
    };
    window.addEventListener(TAB_EVENT, h);
    return () => window.removeEventListener(TAB_EVENT, h);
  }, []);

  // An agent's open-screen moves this page while it is open (the same words as the link it gives).
  useEffect(() => {
    let off: () => void = () => undefined;
    void onScreen((q, agent) => {
      // The page goes to the list or back to the tower before the cursor plays, so it aims at what is on screen.
      const m = screenMove(q.toString());
      setDashView(m.view);
      if (m.view === 'list') setListTab(m.tab as DashTab);
      setTimeout(() => void drive(agent, q, () => {
      setChange(m.change ?? null);
      if (m.view === 'list') return;
      const l = lensOf(m.tab ?? null);
      if (l) setLens(l);
      if (q.get('pick')) setContractor(q.get('pick'));
      setLines(q.has('lines'));
      if (q.get('floor')) setFloor(Number(q.get('floor')));
      setUnitView(q.get('flat'));
      setUnitFocus((q.has('replay') && q.get('snag')) || undefined);
      // The step an agent named opens on the item (Chain.tsx reads it from the address once).
      const u = new URL(location.href);
      if (q.get('step')) u.searchParams.set('step', q.get('step')!);
      else u.searchParams.delete('step');
      history.replaceState(history.state, '', u);
      setSnag(q.has('replay') ? null : q.get('snag'));
      setDoorsOpen(q.has('doors'));
      setSettingsOpen(q.has('settings'));
      }), 60);
    }).then((f) => (off = f)).catch(() => undefined);
    return () => off();
  }, []);

  // Deep links for demos and screenshots: ?floor=12&flat=A-12-1204&plan=1&snag=HL-3
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get('floor')) setFloor(Number(q.get('floor')));
    if (q.get('plan') && q.get('flat')) setPlanUnit(q.get('flat'));
    // drei labels mounted in the same frame as the canvas come up empty, so apply the hover once the scene is up
    // (the tower's chunk and the opening call can take longer than any fixed wait on a slow machine).
    const h = q.get('hover');
    const t0 = Date.now();
    const sceneUp = () => !!(window as { __hlTower3d?: unknown }).__hlTower3d;
    const apply = () => (sceneUp() || Date.now() - t0 > 20000 ? setTimeout(() => setHover(h), 500) : setTimeout(apply, 100));
    if (h) apply();
    if (q.get('snag') && !q.has('replay')) setSnag(q.get('snag'));
  }, []);

  // The demo tower has a 3D layout; a builder's own property is drawn as a grid from its numbers.
  const isDemo = !view?.property;
  const bId = view?.property?.buildings?.[0]?.id || 'A';
  const projectName = view?.property?.name ?? TOWER.project;
  const isHomes = view?.property?.kind === 'home' || view?.property?.kind === 'homes';
  // Counted like the dashboard: a turned-down owner report is in no count and colours no unit.
  const allUnits = useMemo(() => countedUnits(view?.units ?? []), [view]);
  const units = useMemo(() => allUnits.filter((u) => u.tower === bId), [allUnits, bId]);
  // A work order's flag shades the floors it covers in this building (tower '*' covers every building).
  const legal: HomeLegal | undefined = useMemo(() => (legalFlags && view ? { flags: legalFlags, woFloors: Object.fromEntries(view.workorders.filter((w) => w.tower === bId || w.tower === '*').map((w) => [w.woId, { from: w.floorFrom, to: w.floorTo }])) } : undefined), [legalFlags, view, bId]);
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  // The tower opens turned to the unit with the most left to do, so the one red unit never faces away. Once per load,
  // on the demo tower, and never after the person has turned it.
  const faced = useRef(false);
  useEffect(() => {
    if (faced.current || !units.length || view?.property) return;
    faced.current = true;
    // A link to another lens turns the tower to that lens's units (Sheet), not to the worst one.
    if (lens !== 'items') return;
    const worst = worstUnit(units.filter((u) => u.typeId !== 'common' && u.floor >= 1));
    const turn = worst && turnToFace(worst.unitId);
    if (turn !== undefined && !dragState.current.moved) rotation.current.target = turn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units.length]);

  const has3D = (id: string) => isDemo && !!typeFor(id);
  // A linked unit the building does not have (or has no model of) closes again once the building is read.
  useEffect(() => {
    if (view && unitView && (!byId.has(unitView) || !has3D(unitView))) setUnitView(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  /** The unit plan: tap a room or a spot to raise a punch item. */
  function openFlat(id: string) {
    const u = byId.get(id);
    if (u) setFloor(u.floor);
    setPlanUnit(id);
  }
  /** A contractor's row anywhere (Overview, Settings): the tower on the Contractors lens with it picked. */
  function pickContractor(name: string) {
    setContractor(name);
    setLens('contractors');
    setUnitView(null);
    setFloor(null);
    setDashView('tower');
  }
  /** A unit picked on the tower, the grid, a floor or the finder: the sheet fills around it. Raising opens its plan. */
  function openUnit(id: string, issueKey?: string) {
    if (raising || !has3D(id)) return openFlat(id);
    unitViewFrom.current = document.activeElement as HTMLElement | null;
    setDashView('tower');
    setUnitFocus(issueKey);
    setUnitView(id);
  }
  /** The unit's key on the tower (or what opened the unit): where focus goes back to when the unit or its plan closes. */
  const unitKey = (id: string | null) => document.querySelector<HTMLElement>(`[data-key="${id}"]`) ?? unitViewFrom.current;
  const closeUnit = () => {
    const id = unitView;
    setUnitView(null);
    setUnitFocus(undefined);
    // Back to the unit's key on the tower (or what opened it), for the keyboard.
    setTimeout(() => unitKey(id)?.focus?.(), 0);
  };
  const raiseFromTower = () => {
    setRaising(true);
    setFloor(null);
    setUnitView(null);
    setPlanUnit(null);
    // Reduced motion: the floor list instead of a turning tower, the same taps after it.
    if (reducedMotion()) setGrid(true);
    setDashView('tower');
    setLens('items');
  };
  const changeRole = async (r: Role) => {
    if (await actAs(r)) setRole(r);
  };
  // The demo pill switched the role: the open punch item and the lists reload as that role.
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
    setPlanUnit(null);
    setUnitView(null);
    setSnag(issueKey);
  };
  // The item closed (its Back button, Escape or the browser's back): the unit's plan or stage comes back.
  useEffect(() => {
    if (snag || !backTo) return;
    if (backTo.model) {
      setUnitFocus(backTo.item);
      setUnitView(backTo.unitId);
    } else setPlanUnit(backTo.unitId);
    setBackTo(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snag]);
  const openSnagFrom = async (issueKey: string, id: string, asRole?: Role) => {
    setBackTo(null);
    if (asRole && demo && asRole !== role) await changeRole(asRole);
    setSnag(issueKey);
  };

  // After setup, or for a single home: go straight to the first unit's rooms, ready to raise. A home opens its rooms
  // once per visit: closing them stays closed when the data is read again.
  const homeOpened = useRef(false);
  useEffect(() => {
    if (!view?.property) return;
    const first = view.units.find((u) => u.typeId !== 'common');
    const home = view.property.kind === 'home' && !planUnit && !homeOpened.current;
    if (first && (openFirst || home)) {
      homeOpened.current = true;
      setOpenFirst(false);
      setPlanUnit(first.unitId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, openFirst]);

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
  if (!view) return <SheetLoading />;
  if (firstScreen || onboard) {
    if (onboard === 'wizard') return <SetupWizard replacesDemo={!!view.seeded && !view.property} onCancel={() => setOnboard('start')} onDone={async () => { await call('setActingRole', { role: 'qa' }); setOnboard(null); await load(); setOpenFirst(true); window.dispatchEvent(new Event(PROPERTY_EVENT)); }} />;
    return (
      <Start
        busy={startBusy}
        error={startErr}
        progress={startNow}
        unfinished={!!view.demoUnfinished}
        failed={startFailed}
        onOpen={async () => { setStartFailed(undefined); setOnboard(null); await load(); }}
        onSetup={() => setOnboard('wizard')}
        onDemo={async () => {
          setStartBusy(true);
          setStartErr(undefined);
          setStartFailed(undefined);
          const r = await loadDemoInParts(setStartNow);
          setStartBusy(false);
          setStartNow(undefined);
          if (r.error) return setStartErr(r.error);
          // A step setup could not do keeps this screen up with its manual line (the Admin page says the same).
          const failed = r.steps.filter((x) => !x.ok);
          if (failed.length) return setStartFailed(failed);
          setOnboard(null);
          await load();
        }}
      />
    );
  }

  const planU = planUnit ? view.units.find((x) => x.unitId === planUnit) ?? byId.get(planUnit) : undefined;
  // Door codes and Settings: an icon with its word beside it.
  const tools = (
    <div className="hl-tools">
      <button type="button" className="hl-tool" data-testid="open-doors" onClick={() => setDoorsOpen(true)}><Icon name="key" size={18} /><span>Door codes</span></button>
      <button type="button" className="hl-tool" data-testid="open-settings" onClick={() => setSettingsOpen(true)}><Icon name="sliders" size={18} /><span>Settings</span></button>
      {/* On the list, Back to the tower draws it again (onTower below): one way back, not two. */}
      {towerLost && dashView !== 'list' && <button type="button" className="hl-tool" data-testid="reload-tower" onClick={() => { setTowerLost(false); setGrid(false); }}><Icon name="cube" size={18} /><span>Reload the tower</span></button>}
    </div>
  );
  const empty = !view.units.some((u) => u.snags.length);
  const tip = demo && isDemo && view.seeded && !empty ? (
    <StartHere
      story={view.storyIssueKey}
      wow={view.wowIssueKey}
      opened={snag}
      onOpen={async (key) => {
        // "Try to close" opens the item as the site engineer, the role with Sign and close, so the next tap is the
        // gate's refusal. The server still refuses the close; no self-approval is skipped.
        const as: Role | undefined = key === view.wowIssueKey && role !== 'qa' ? 'qa' : undefined;
        const u = view.units.find((x) => x.snags.some((s) => s.issueKey === key));
        if (u) await openSnagFrom(key, u.unitId, as);
        else {
          if (as && demo) await changeRole(as);
          setSnag(key);
        }
        // Said whenever the tip opens it, also when the role already was the site engineer.
        if (key === view.wowIssueKey && demo) sayRole('You are the site engineer, who signs and closes.');
      }}
    />
  ) : null;
  const foot = (
    <footer className="hl-sheet-foot">
      <b>{projectName}</b>
      {isDemo && <button type="button" className="hl-link" data-testid="own-from-demo" onClick={() => setOnboard('wizard')}>Set up my own property</button>}
    </footer>
  );

  return (
    <div className={`hl-app hl-sheetapp ${view.property?.kind === 'home' ? 'home' : ''}`} data-testid="building">
      {dashView === 'list' ? (
        <Suspense fallback={<SheetLoading />}>
          <Lists tab={listTab} onTab={setListTab} lens={null} onLens={(l) => { setLens(l); setDashView('tower'); }} onTower={() => { if (towerLost) { setTowerLost(false); setGrid(false); } setLens('items'); setDashView('tower'); }}
            title={projectName} units={units} can3d={isDemo && !grid} legal={legal} refreshKey={dashKey} role={role} onRaised={load} onRaiseFromTower={raiseFromTower}
            onOpenSnag={openSnagFrom} onOpenFlat={(id) => openUnit(id)} onContractor={pickContractor} find={<>{tools}<FindUnit units={units} onOpen={(u) => openUnit(u.unitId)} quiet /></>} />
        </Suspense>
      ) : (
        <Sheet units={units} role={role} flat={grid || reducedMotion() || !isDemo} homes={isHomes} onlyUnits={change && !snag ? changeUnits : null} isDemo={isDemo} legal={legal} onLegal={load} projectName={projectName} refreshKey={dashKey}
          lens={lens} onLens={(l) => { setLens(l); setFloor(null); setLines(false); }} onList={() => { setListTab(lastList.current); setDashView('list'); }} onReview={() => { setListTab('site'); setDashView('list'); }} onFixers={() => { setSettingsTab('fixers'); setSettingsOpen(true); }} onLines={() => setLines(true)}
          floor={floor} onFloor={(f) => { setUnitView(null); setFloor(f); }} unitId={unitView} unitFocus={unitFocus} onOpenUnit={openUnit} onCloseUnit={closeUnit}
          onOpenItem={(k, u) => openFromUnit(k, { unitId: u, model: true, item: k })} onOpenSnag={(k, u) => void openSnagFrom(k, u)} onFlatPlan={(id) => { setUnitView(null); unitKey(id)?.focus?.({ preventScroll: true }); openFlat(id); }}
          hover={hover} onHover={setHover} onSlow={() => setGrid(true)} dragState={dragState} rotation={rotation} paused={!!planUnit} tools={tools} tip={tip} foot={foot} raising={raising} vp={vp} onVp={setVp} drawerOpen={!!snag || settingsOpen || doorsOpen}
          workorders={view.workorders} contractor={contractor} onContractor={setContractor} />
      )}
      {err && (
        <div className="hl-main-err">
          <ErrorMsg message={err} />
          <button type="button" className="hl-btn" onClick={retry}>Try again</button>
        </div>
      )}
      {doorsOpen && <DoorCodes onClose={() => setDoorsOpen(false)} onUnit={(id) => { setDoorsOpen(false); openUnit(id); }} />}
      {settingsOpen && <Settings units={allUnits} start={settingsTab} onClose={async () => { setSettingsOpen(false); setSettingsTab(undefined); await refresh(); }} onContractor={(c) => { setSettingsOpen(false); pickContractor(c); }} />}
      {planU && (
        <div className="hl-scrim" onClick={() => { setPlanUnit(null); setSnag(null); }}>
          <FlatPlan
            onModel={has3D(planU.unitId) ? () => { setPlanUnit(null); setSnag(null); setRaising(false); openUnit(planU.unitId); } : undefined}
            unit={planU}
            view={view}
            role={role ?? undefined}
            selectedSnag={snag}
            onPickSnag={(k) => openFromUnit(k, { unitId: planU.unitId })}
            onClose={() => { setPlanUnit(null); setSnag(null); setRaising(false); }}
            onCreated={async () => { await refresh(); }}
            onActAsQa={demo ? async () => { await changeRole('qa'); } : undefined}
          />
        </div>
      )}
      {lines && !snag && dashView === 'tower' && lens === 'money' && (
        <Suspense fallback={null}>
          <MoneyLines refreshKey={dashKey} onClose={(changed) => { setLines(false); if (changed) setDashKey((k) => k + 1); }} onOpenSnag={(k, u) => { setLines(false); void openSnagFrom(k, u); }} />
        </Suspense>
      )}
      {change && !snag && dashView === 'tower' && (
        <Drawer label="Procedure change" onClose={() => setChange(null)} close="Close">
          <Suspense fallback={<Skeleton lines={6} />}>
            <ProcedureChanges only={change} onUnits={setChangeUnits} refreshKey={dashKey} ownProperty={!isDemo} onOpenSnag={(k, u) => { setChange(null); void openSnagFrom(k, u); }} />
          </Suspense>
        </Drawer>
      )}
      {snag && (
        <Drawer label="Punch item" onClose={() => setSnag(null)} close={backTo ? <>Back to {((f) => (/^\d/.test(f) ? `unit ${f}` : f))(byId.get(backTo.unitId)?.flat ?? 'the unit')}</> : 'Close'}>
          <Suspense fallback={<Skeleton lines={6} />}>
            <Chain key={`${snag}-${role}`} issueKey={snag} onChanged={refresh} roles={DEV_ROLES} hideRoles />
          </Suspense>
        </Drawer>
      )}
    </div>
  );
}
