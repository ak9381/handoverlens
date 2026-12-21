// The tower page as a drawing sheet (docs/DESIGN_SPEC.md 4 to 7). The building is the drawing on the stage, the title
// block on the right says the one thing that matters now, and the sheet fills around the stage when a floor or a unit
// is picked. One canvas the whole time: a lens, a filter, a floor or a unit changes only colors, opacities and the
// camera. Ghosting is one rule used three ways (a unit, a floor, a filter); precedence is unit, then floor, then filter.
import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Role } from '@app/core/types';
import type { Dashboard as Data, PlanUnit } from '@app/service/service';
import type { FlagView } from '@app/core/legalTypes';
import type { UnitTone } from '@app/core/unitTone';
import { TRADE_NAMES } from '@app/core/scope';
import { SEVERITY_WORDS } from '@app/core/severity';
import { severityKeep } from './Severity';
import { TOWER } from '@app/core/layout';
import { call, useAfterWrite } from './api';
import { HoldTag, StatusGlyph } from './ui';
import { BottomSheet } from './Prims';
import { Icon } from './icons';
import TowerBoard, { ToneLegend } from './TowerBoard';
import { toneOf, turnToFace, turnToShow } from './tone';
import { TONE_WORD } from './tone';
import { lensSentence } from './legalMath';
import { reworkItem, reworkLens } from './reworkLens';
import type { MoneyLens, RuleTone } from './Tower3D';
import type { HomeLegal } from './Dashboard';
import type { Summary } from './VpView';
import type { Timeline } from './Replay';
import { FILTER_WORD, contractorsLens, crewLens, filterSentence, filterUnits, floorSentence, floorSums, ownersLens, rewalkLine, scheduleLens, tradesOf, type CrewRow, type FilterId } from './sheetMath';

const VpView = lazy(() => import('./VpView'));
const RulesBlock = lazy(() => import('./RulesBlock'));
const UnitView = lazy(() => import('./UnitView'));
const ProofStrip = lazy(() => import('./ProofStrip'));
const MoneyBlock = lazy(() => import('./MoneyTower'));
const WaitingStrip = lazy(() => import('./WaitingStrip'));
const OwnerUnitNext = lazy(() => import('./OwnerNext').then((m) => ({ default: m.OwnerUnitNext })));
const GraphGlance = lazy(() => import('./GraphLine').then((m) => ({ default: m.GraphGlance })));
import { AgentChains, AgentsSheet, lensSentence as agentsSentence, unitNo as agentUnitNo, useAgentsLens } from './AgentsLens';
import { plural, unitNo } from './words';

// Mock mode only: the turn rule the e2e checks compare against, so they run on a production preview too.
if (typeof window !== 'undefined' && new URLSearchParams(location.search).has('mock')) (window as unknown as { __hlTone?: unknown }).__hlTone = { turnToFace, turnToShow };

/** The lenses drawn on the sheet's own tower. */
export type SheetLens = 'items' | 'money' | 'vp' | 'rules' | 'schedule' | 'crew' | 'contractors' | 'owners' | 'agents';
type Approval = Data['approvals'][number];
const stepWords = (what: string) => what.replace(/\bstage\b/g, 'step');
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrowNow = () => typeof matchMedia === 'function' && matchMedia('(max-width: 1099px)').matches;
const SHAPE = { open: 'open', fixing: 'fixing', verified: 'verified' } as const;
const WORD = { open: 'Open', fixing: 'Being fixed', verified: 'Proven' } as const;
/** The camera's ease to a picked unit, then the stage moves inside it (spec 7). */
const EASE_MS = 500;

/** The units a Rules flag colors: a work order's flag shades the floors it covers; other flags show in the sentence. */
export function rulesTones(legal: HomeLegal, units: PlanUnit[]): Record<string, RuleTone> {
  const live = legal.flags.filter((f) => !f.closed);
  const tone = (f: FlagView): RuleTone => (f.ack ? 'acknowledged' : 'open');
  const floors = live.flatMap((f) => (f.scope.kind === 'wo' && legal.woFloors[f.scope.woId] ? [{ ...legal.woFloors[f.scope.woId], tone: tone(f) }] : []));
  const out: Record<string, RuleTone> = {};
  for (const u of units) {
    const b = floors.find((x) => x.tone === 'open' && u.floor >= x.from && u.floor <= x.to) ?? floors.find((x) => u.floor >= x.from && u.floor <= x.to);
    if (b) out[u.unitId] = b.tone;
  }
  return out;
}

/** The lens row: plain words along the stage's lower edge, the current one in weight 800 with an ink rule over it. */
export function LensRow({ lens, roles, tower = true, onLens }: { lens: SheetLens | null; roles: { rework: boolean; rules: boolean; schedule: boolean; crew: boolean; agents?: boolean }; tower?: boolean; onLens: (l: SheetLens) => void }) {
  const b = (id: SheetLens, word: string, testid: string, extra: { id?: string } = {}) => (
    <button key={id} type="button" className="hl-lens" aria-pressed={lens === id} data-testid={testid} {...extra} onClick={() => onLens(id)}>{word}</button>
  );
  return (
    <div className="hl-lensrow" role="group" aria-label="Show the building by" data-testid="lenses" data-scroll-x>
      {tower && b('items', 'Items', 'lens-items')}
      {/* Money reads for every builder role; only the approver certifies inside it. */}
      {b('money', 'Money', 'dash-tab-bills', { id: 'dash-tab-bills' })}
      {roles.rework && b('vp', 'Rework', 'dash-tab-vp', { id: 'dash-tab-vp' })}
      {roles.rules && b('rules', 'Rules', 'lens-rules')}
      {roles.agents && b('agents', 'Agents', 'lens-agents')}
      {roles.schedule && b('schedule', 'Schedule', 'lens-schedule')}
      {roles.crew && b('crew', 'Crew', 'lens-crew')}
      {tower && b('contractors', 'Contractors', 'lens-contractors')}
      {tower && b('owners', 'Owners', 'lens-owners')}
    </div>
  );
}

/**
 * The Contractors lens's riser diagram: one column per contractor, a notch per floor (floor 1 at the foot), its work
 * orders' floors filled with a gap where one ends and the next starts. Under it the items waiting on it as a numeral
 * and the items it waits on the site team for as hollow squares. The picked column marks the floors with waiting items
 * and draws up from the foot when picked (no draw with reduced motion).
 */
export function ContractorRisers({ rows, picked, counts, onPick }: { rows: import('./sheetMath').ContractorRow[]; picked: string | null; counts: Record<number, number>; onPick: (name: string) => void }) {
  if (!rows.length) return null;
  const floors = Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i);
  return (
    <div className="hl-risers" role="group" aria-label="Contractors" data-testid="contractor-rows">
      {rows.map((r) => {
        const on = r.name === picked;
        const spanOf = (f: number) => r.spans.findIndex(([a, b]) => f >= a && f <= b);
        const words = `${plural(r.waiting, 'item waits', 'items wait')} on ${r.name} (${r.trade}).${r.withSite ? ` ${r.withSite} more ${r.withSite === 1 ? 'waits' : 'wait'} on the site team.` : ''}`;
        return (
          <button key={r.name} type="button" className="hl-riser" aria-pressed={on} aria-label={words} title={words} data-testid="contractor-row" data-name={r.name} data-waiting={r.waiting} onClick={() => onPick(r.name)}>
            <span key={on ? 'on' : 'off'} className="hl-riser-bar" aria-hidden="true">
              {floors.map((f) => {
                const at = spanOf(f);
                const cut = at >= 0 && r.spans[at][1] === f && f < TOWER.floors && spanOf(f + 1) >= 0;
                const n = on ? counts[f] ?? 0 : 0;
                return <i key={f} className={`${at >= 0 ? 'held' : ''}${cut ? ' cut' : ''}${n ? ` tone-${n >= 2 ? 'many' : 'some'}` : ''}`} />;
              })}
            </span>
            <span className="hl-riser-n" aria-hidden="true"><b>{r.waiting}</b>{r.withSite ? <small>+{r.withSite}</small> : null}</span>
            <span className="hl-riser-name" aria-hidden="true">{r.name.split(' ')[0]}</span>
            <span className="hl-riser-trade" aria-hidden="true">{r.trade}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Find a unit: a number or its first digits. The matches list in the tower's words; a match opens that unit. */
export function FindUnit({ units, onOpen, quiet }: { units: PlanUnit[]; onOpen: (u: PlanUnit) => void; quiet?: boolean }) {
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const rows = !q ? [] : units.filter((u) => u.flat.toLowerCase().includes(q) || u.unitId.toLowerCase().includes(q)).sort((a, b) => b.floor - a.floor || a.flat.localeCompare(b.flat));
  return (
    <div className="hl-findunit">
      <label htmlFor="hl-find" className={quiet ? 'hl-sr' : undefined} data-sr={quiet || undefined}>Find a unit</label>
      <input id="hl-find" type="search" className="hl-select hl-find" data-testid="find-unit" value={find} onChange={(e) => setFind(e.target.value)} />
      {q && (
        <ul className="hl-unitresults" data-testid="unit-results" aria-label="Units that match">
          {rows.map((u) => (
            <li key={u.unitId} data-testid={`unit-row-${u.unitId}`}>
              <button type="button" className="hl-unit" onClick={() => onOpen(u)}>{u.flat}</button>
              <span className="hl-unit-tone" data-testid={`unit-tone-${u.unitId}`} data-tone={toneOf(u).tone}><i className={`hl-sq tone-${toneOf(u).tone}`} aria-hidden="true" />{TONE_WORD[toneOf(u).tone]}</span>
            </li>
          ))}
          {!rows.length && <li className="note" data-testid="empty">No units match.</li>}
        </ul>
      )}
    </div>
  );
}

/** The tower docked as a small 2D elevation: the picked unit filled, the others in outline. A tap goes back. */
function Elevation({ units, unitId, floor, onBack, onFloor }: { units: PlanUnit[]; unitId: string | null; floor: number | null; onBack: () => void; onFloor: (f: number) => void }) {
  const floors = Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i);
  return (
    <div className="hl-elev">
      <div className="hl-elev-draw" aria-hidden="true">
        {floors.map((f) => (
          <span key={f} className={`hl-elev-floor${f === floor ? ' on' : ''}`} onClick={() => onFloor(f)}>
            {units.filter((u) => u.floor === f).sort((a, b) => a.flat.localeCompare(b.flat)).map((u) => <i key={u.unitId} className={u.unitId === unitId ? `at tone-${toneOf(u).tone}` : undefined} />)}
          </span>
        ))}
      </div>
      <button type="button" className="hl-link" data-testid="sheet-tower" onClick={onBack}>Tower</button>
    </div>
  );
}

export type SheetProps = {
  /** A procedure change's card is open: only its comeback units stay red on the Rework lens. */
  onlyUnits?: string[] | null;
  units: PlanUnit[];
  role: Role | null;
  flat: boolean;
  homes: boolean;
  isDemo: boolean;
  legal?: HomeLegal;
  onLegal: () => void;
  projectName: string;
  refreshKey: number;
  lens: SheetLens;
  onLens: (l: SheetLens) => void;
  onList: () => void;
  /** QA's crew evidence review, from a held piece on the Money lens (the Site list). */
  onReview: () => void;
  /** Settings at the Fixers tab: the waiting strip's fixers who asked to join (lane H F7). */
  onFixers?: () => void;
  /** Every line of the pay app, in the drawer. */
  onLines: () => void;
  floor: number | null;
  onFloor: (f: number | null) => void;
  unitId: string | null;
  unitFocus?: string;
  onOpenUnit: (id: string, issueKey?: string) => void;
  onCloseUnit: () => void;
  onOpenItem: (issueKey: string, unitId: string) => void;
  /** A punch item in the drawer on its own (no unit to come back to). */
  onOpenSnag: (issueKey: string, unitId: string) => void;
  onFlatPlan: (unitId: string) => void;
  hover: string | null;
  onHover: (id: string | null) => void;
  onSlow: () => void;
  dragState: { current: { moved: boolean } };
  rotation: { current: { target: number; idleSince: number } };
  /** A punch item drawer is open over the sheet: the canvas stops drawing under it. */
  paused: boolean;
  tools: ReactNode;
  tip?: ReactNode;
  foot?: ReactNode;
  raising: boolean;
  /** The Rework lens's one read, kept by the page so a second open reads nothing. */
  vp: Summary | null;
  onVp: (s: Summary) => void;
  /** The punch item drawer is open: the leader steps away. */
  drawerOpen?: boolean;
  /** The Contractors lens: the work orders it reads, and the contractor picked there (?pick= links to one). */
  workorders?: import('@app/core/types').WorkOrder[];
  contractor?: string | null;
  onContractor?: (name: string) => void;
};

export default function Sheet(p: SheetProps) {
  const { units, role, lens, floor, unitId } = p;
  const [d, setD] = useState<Data | null>(null);
  const load = useCallback(async () => {
    const r = await call<Data>('getDashboard');
    if (r.ok) setD(r.data);
  }, []);
  useEffect(() => void load(), [load, p.refreshKey]);
  useAfterWrite(load);

  // The three first-open reads (spec 5): the bill's crew rows (Crew, and Money held), the rework summary (Rework).
  const [crewRows, setCrewRows] = useState<CrewRow[] | null>(null);
  const crewAsked = useRef(false);
  const readCrew = useCallback(() => {
    if (crewAsked.current) return;
    crewAsked.current = true;
    void call<{ statements: { rows: CrewRow[] }[] }>('billStatement', {}).then((r) => setCrewRows(r.ok ? r.data.statements.flatMap((s) => s.rows) : []));
  }, []);
  const { vp } = p;
  // The Money lens: its title block reads the pay app and hands up the tower's coloring; a tap on a unit goes back down.
  const moneyOn = lens === 'money';
  const [moneyPaint, setMoneyPaint] = useState<MoneyLens | null>(null);
  const moneyTap = useRef<(unitId: string) => void>(undefined);
  // The Money, Rules and Contractors lenses show no filter row and no unit finder: their colors are the lens.
  const contractorsOn = lens === 'contractors';
  const bare = moneyOn || lens === 'rules' || contractorsOn;
  // Without 3D the money grid stands on the stage; the lens's own chunk draws it there.
  const [gridSlot, setGridSlot] = useState<HTMLDivElement | null>(null);

  const [filter, setFilter] = useState<FilterId>('all');
  const [trade, setTrade] = useState<string | null>(null);
  const [toneOnly, setToneOnly] = useState<UnitTone | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterBtn = useRef<HTMLButtonElement>(null);
  const [inside, setInside] = useState(false);
  const [pick, setPick] = useState<string | undefined>(p.unitFocus);
  // A pick from the title block, the unit line or the strip drives the unit view as a marker tap does.
  const choose = (k: string) => {
    setPick(k);
    setInside(true);
  };
  useEffect(() => setPick(p.unitFocus), [p.unitFocus, unitId]);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  // On a phone the proof band is one row until tapped (spec 8).
  const [bandOpen, setBandOpen] = useState(false);
  // "See all waiting on you" as photo tiles under the tower; the units with a tile stay solid.
  const [strip, setStrip] = useState(false);
  useEffect(() => {
    setTimeline(null);
    setBandOpen(false);
  }, [unitId]);

  const drawn = useMemo(() => units.filter((u) => u.typeId !== 'common' && u.floor >= 1), [units]);
  const byId = useMemo(() => new Map(units.map((u) => [u.unitId, u])), [units]);
  const flatOf = useCallback((id: string) => byId.get(id)?.flat ?? unitNo(id), [byId]);
  const late = d?.overdue ?? [];
  const rules = useMemo(() => (p.legal ? rulesTones(p.legal, drawn) : {}), [p.legal, drawn]);
  const legalUnits = useMemo(() => new Set(Object.keys(rules)), [rules]);
  const crew = useMemo(() => (crewRows ? crewLens(crewRows, flatOf) : null), [crewRows, flatOf]);
  const cl = useMemo(() => (contractorsOn ? contractorsLens(drawn, p.workorders ?? [], p.contractor ?? null) : null), [contractorsOn, drawn, p.workorders, p.contractor]);
  const staff = true;
  const roles = { rework: staff, rules: !!p.legal && p.legal.flags.some((f) => !f.closed), schedule: staff, crew: role === 'qa' || role === 'approver', agents: staff };
  // The Agents lens: its one read, the chain lit by a hover, a focus or a hop that just arrived, and its job card.
  const agentsOn = lens === 'agents';
  const [agentHover, setAgentHover] = useState<string | null>(null);
  const [agentView, setAgentView] = useState<{ card: string } | { how: true } | null>(null);
  // Read while the lens is on screen; the job card and How it runs make their own one call (or none).
  const agents = useAgentsLens(agentsOn && !agentView);
  useEffect(() => setAgentView(null), [lens]);
  const placer = useRef<(pts: Record<string, { x: number; y: number } | null>) => void>(() => {});
  const agentUnits = useMemo(() => (agentsOn && agents.units ? agents.units : []), [agentsOn, agents.units]);
  const towerHover = p.hover ? agentUnits.find((u) => u.unitId === p.hover)?.issueKey : undefined;
  const litKey = agentHover ?? towerHover ?? agents.arrived;
  const litUnit = agentUnits.find((u) => u.issueKey === litKey);
  const agentAnchors = useMemo(() => agentUnits.slice(0, 6).map((u) => u.unitId), [agentUnits]);
  const onAgentAnchors = useCallback((pts: Record<string, { x: number; y: number } | null>) => placer.current(Object.fromEntries(agentUnits.map((u) => [u.issueKey, pts[u.unitId] ?? null]))), [agentUnits]);
  const closeAgents = (v: { card: string } | { how: true } | null) => {
    const was = agentView;
    setAgentView(v);
    // Back on the tower: focus goes to what opened the card or the drawing.
    if (!v && was) setTimeout(() => document.querySelector<HTMLElement>('card' in was ? `[data-chain="${was.card}"]` : '[data-testid="agents-how"]')?.focus(), 0);
  };

  // A lens that needs its read asks for it the first time it opens.
  useEffect(() => {
    if (lens === 'crew') readCrew();
  }, [lens, readCrew]);
  useEffect(() => {
    if (filter === 'money') readCrew();
  }, [filter, readCrew]);
  useEffect(() => {
    if (!unitId) return setInside(false);
    const t = turnToFace(unitId);
    if (t !== undefined) p.rotation.current.target = t;
    setInside(false);
    // After the ease the stage moves inside the unit when it has an item; reduced motion gets there at once.
    const has = (byId.get(unitId)?.snags.length ?? 0) > 0;
    if (!has) return;
    const k = window.setTimeout(() => setInside(true), reduced() ? 0 : EASE_MS);
    return () => clearTimeout(k);
  }, [unitId]);

  // On a phone the unit view covers the app bar: the role menu under it leaves the tab order until the unit closes.
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('.hl-personabar');
    if (!bar || !unitId || !narrowNow()) return;
    bar.inert = true;
    return () => void (bar.inert = false);
  }, [unitId]);

  // Escape steps back one level: the unit to the tower (or its floor), the floor to the tower at rest.
  useEffect(() => {
    if (!unitId && !floor) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.('dialog, .hl-drawer, .hl-scrim, .hl-demo-pill')) return;
      e.preventDefault();
      if (unitId) p.onCloseUnit();
      else p.onFloor(null);
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [unitId, floor]);

  // Ghosting: a unit beats a floor beats a filter.
  const filtered = useMemo(() => {
    if (toneOnly) return new Set(drawn.filter((u) => toneOf(u).tone === toneOnly).map((u) => u.unitId));
    return filterUnits(drawn, filter, { late, legalUnits, heldUnits: crew?.held, trade, keep: severityKeep });
  }, [drawn, filter, trade, toneOnly, late, legalUnits, crew]);
  // The Agents lens: the units agents touched keep their color, every other is glass (all glass when none did).
  const solid = useMemo(() => (unitId ? new Set([unitId]) : floor ? new Set(drawn.filter((u) => u.floor === floor).map((u) => u.unitId)) : agentsOn && agents.units ? new Set(agents.units.map((u) => u.unitId)) : moneyOn && moneyPaint ? new Set(moneyPaint.picked ? [moneyPaint.picked] : Object.keys(moneyPaint.units)) : cl ? cl.solid : filtered), [unitId, floor, drawn, filtered, agentsOn, agents.units, moneyOn, moneyPaint, cl]);

  // The lens's colors and its one sentence (a baseline in every one).
  const schedule = useMemo(() => scheduleLens(late), [late]);
  const owners = useMemo(() => ownersLens(drawn), [drawn]);
  const onlyKey = p.onlyUnits?.join(' ') ?? '';
  const rework = useMemo<MoneyLens | undefined>(() => {
    if (lens === 'vp' && vp && !p.flat) {
      const r = reworkLens(vp, flatOf);
      const only = onlyKey ? new Set(onlyKey.split(' ')) : null;
      return { ...r, units: only ? Object.fromEntries(Object.entries(r.units).filter(([id]) => only.has(id))) : r.units, inPlace: true };
    }
    return moneyOn && !p.flat ? moneyPaint ?? undefined : undefined;
  }, [lens, vp, p.flat, flatOf, moneyOn, moneyPaint, onlyKey]);
  const paint = lens === 'schedule' ? schedule.paint : lens === 'owners' ? owners.paint : lens === 'crew' && crew ? crew.paint : cl ? cl.paint : undefined;
  const painted = paint ? Object.keys(paint).filter((id) => paint[id] !== 'clear') : [];
  const paintLine = (flat: string, id: string) => `Unit ${flat}: ${cl ? (cl.paint[id] && cl.paint[id] !== 'clear' ? `items wait on ${cl.picked}.` : `nothing waits on ${cl.picked ?? 'a contractor'}.`) : lens === 'schedule' ? (paint?.[id] ? `${late.filter((l) => l.unitId === id).length} late.` : 'nothing late.') : lens === 'owners' ? (paint?.[id] ? 'an owner report is not proven yet.' : 'no owner report waiting.') : paint?.[id] === 'many' ? 'a crew claim is over its allowance.' : paint?.[id] === 'some' ? 'crew evidence waits on review.' : 'no crew claim over.'}`;

  // A filter or a lens turns the tower to the corner that shows the most of its matches (a corner hides one unit a floor).
  const matchKey = !unitId && !floor ? [...(filtered ?? []), ...painted, ...(moneyOn && moneyPaint ? Object.keys(moneyPaint.units) : []), ...(lens === 'vp' && vp ? vp.rework.units : []), ...(lens === 'agents' && agents.units ? agents.units.map((u) => u.unitId) : [])].sort().join(' ') : '';
  useEffect(() => {
    if (!matchKey || p.dragState.current.moved) return;
    const lead = lens === 'vp' && vp ? vp.rework.byUnit[0]?.unitId : lens === 'agents' ? agents.units?.[0]?.unitId : undefined;
    const t = turnToShow(matchKey.split(' '), lead);
    if (t !== undefined) p.rotation.current.target = t;
  }, [matchKey]);

  const mine = useMemo(() => (d?.approvals ?? []).filter((a) => !role || a.role === role), [d, role]);
  const mineUnits = useMemo(() => new Set(mine.map((a) => a.unitId)), [mine]);
  // Decisions that are not one item's (crew evidence, pay apps, fixers who asked to join): tiles in the same strip (lane H F7).
  const desk = useMemo(() => (d?.desk ?? []).filter((a) => !role || a.role === role), [d, role]);
  const waits = mine.length + desk.length;
  const openDesk = (go: 'review' | 'money' | 'fixers') => {
    setStrip(false);
    if (go === 'money') p.onLens('money');
    else if (go === 'review') p.onReview();
    else p.onFixers?.();
  };
  // The sentence leads with a decision a person makes, one with its photo first; asking the agent for a plan is not one.
  const decision = (a: Approval) => !/fix plan$/i.test(a.what) || /^Approve/i.test(a.what);
  const top: Approval | undefined = mine.find((a) => decision(a) && a.photo) ?? mine.find(decision) ?? mine[0];
  const open = drawn.reduce((n, u) => n + u.snags.filter((s) => s.triage !== 'rejected' && s.bucket === 'open').length, 0);
  const left = drawn.reduce((n, u) => n + u.openSnags + u.fixingSnags, 0);
  const narrow = narrowNow();

  const atRestNow = !unitId && !floor;
  // The sentence for each lens, then its supporting line and its one filled button.
  let sentence = '';
  let support: ReactNode = null;
  let action: { word: string; go: () => void; unit?: string } | null = null;
  if (lens === 'items') {
    sentence = top ? `${stepWords(top.what).replace(/\.$/, '')} in Unit ${unitNo(top.unitId)}.` : 'Nothing waits on you today.';
    // One count everywhere: the punch items that wait on you (one item can wait on two decisions), plus the decisions that
    // are not one item's (crew evidence, pay apps, fixers). The bar below counts units, and says so; it has no "open".
    const waitingItems = new Set(mine.map((a) => a.issueKey)).size;
    support = <><b data-testid="tower-open">{waitingItems}</b> punch {waitingItems === 1 ? 'item' : 'items'}{desk.length ? <> and <b>{desk.length}</b> {desk.length === 1 ? 'other decision' : 'other decisions'}</> : null} {waitingItems + desk.length === 1 ? 'waits' : 'wait'} on you.</>;
    if (top) action = { word: `Open Unit ${unitNo(top.unitId)}`, go: () => p.onOpenUnit(top.unitId, top.issueKey), unit: top.unitId };
  } else if (lens === 'schedule') {
    sentence = d ? schedule.sentence : ' ';
    const oldest = [...late].sort((a, b) => b.daysLate - a.daysLate)[0];
    support = d ? <>{late.length} of {left} items left {late.length === 1 ? 'is' : 'are'} late.</> : null;
    if (oldest) action = { word: `Open Unit ${unitNo(oldest.unitId)}`, go: () => p.onOpenUnit(oldest.unitId, oldest.issueKey), unit: oldest.unitId };
  } else if (lens === 'owners') {
    sentence = owners.sentence;
    const ids = Object.keys(owners.paint);
    support = <>{ids.length} of {drawn.length} units {ids.length === 1 ? 'has' : 'have'} an owner report not proven yet.</>;
    if (ids[0] && ids.length === 1) action = { word: `Open Unit ${flatOf(ids[0])}`, go: () => p.onOpenUnit(ids[0]), unit: ids[0] };
    else if (ids[0]) action = { word: `Open Unit ${flatOf(ids[0])}`, go: () => p.onOpenUnit(ids[0]) };
  } else if (lens === 'crew') {
    sentence = crew ? crew.sentence : 'Reading the crew claims on the pay app.';
    const over = crew ? Object.values(crew.paint).filter((t) => t === 'many').length : 0;
    support = crew ? <>{over} of {new Set(crewRows!.map((r) => r.unitId)).size} units on the bill {over === 1 ? 'has' : 'have'} a claim over what the step allows.</> : null;
    const first = crew && Object.entries(crew.paint).find(([, t]) => t === 'many')?.[0];
    if (first) action = { word: `Open Unit ${flatOf(first)}`, go: () => p.onOpenUnit(first), unit: first };
  } else if (lens === 'rules') {
    sentence = p.legal ? lensSentence(p.legal.flags, p.legal.woFloors) : '';
  } else if (cl) {
    sentence = cl.sentence;
    const l = cl.lead;
    if (l) action = { word: `Open Unit ${flatOf(l.unitId)}`, go: () => p.onOpenUnit(l.unitId, l.issueKey), unit: l.unitId };
  }
  // A filter narrows what is solid inside the lens: its sentence leads, the lens's own follows, and the filled button
  // opens a unit that matches (the lens's own unit when it matches, else the highest match).
  let narrowed = filtered ? filterSentence(toneOnly ? 'all' : filter, filtered.size, trade) : null;
  if (filtered && narrowed && lens !== 'vp' && lens !== 'rules' && !contractorsOn) {
    const keep = sentence;
    sentence = narrowed;
    narrowed = keep;
    const match = action?.unit && filtered.has(action.unit) ? action.unit : [...filtered].sort((a, b) => (byId.get(b)?.floor ?? 0) - (byId.get(a)?.floor ?? 0) || a.localeCompare(b))[0];
    action = match ? { word: `Open Unit ${flatOf(match)}`, go: () => p.onOpenUnit(match), unit: match } : null;
  }

  // The leader (spec 4, 7): a 1 px ink line from the unit the sentence is about to the sentence. No single unit, no line.
  const calloutUnit = unitId ?? (atRestNow && !filtered && d ? action?.unit ?? null : null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const sentenceRef = useRef<HTMLHeadingElement>(null);
  const leaderRef = useRef<SVGPolylineElement>(null);
  const leaderFloorRef = useRef<number | null>(null);
  leaderFloorRef.current = drawn.find((u) => u.unitId === calloutUnit)?.floor ?? null;
  const bodyRef = useRef<HTMLDivElement>(null);
  // A unit opened by keyboard: the key that opened it sits on the tower, which goes inert once the stage moves inside
  // (and a finder row is gone), so focus moves into the unit stage instead of falling to the page. Escape brings it
  // back to the unit's key.
  useEffect(() => {
    if (!unitId) return;
    const a = document.activeElement;
    if (!a || a === document.body || !a.isConnected || a.closest('.hl-stage-tower')) bodyRef.current?.focus({ preventScroll: true });
  }, [unitId, inside]);
  const drawLeader = useCallback((pt: { x: number; y: number } | null) => {
    const line = leaderRef.current;
    const sh = sheetRef.current;
    const t = sentenceRef.current;
    if (!line) return;
    const hide = () => line.setAttribute('visibility', 'hidden');
    if (!sh || !t || narrowNow()) return hide();
    const sr = sh.getBoundingClientRect();
    const tr = t.getBoundingClientRect();
    const ax = tr.left - sr.left - 6;
    const ay = tr.top - sr.top + 22;
    let pts: number[][];
    const cell = sh.querySelector<HTMLElement>('.hl-elev-draw i.at');
    if (cell) {
      // From the unit on the elevation, along the top of the stage, to the sentence.
      // From the drawing's right edge at the unit's floor, so the line never crosses the other units.
      const c = cell.getBoundingClientRect();
      const draw = cell.closest('.hl-elev-draw')?.getBoundingClientRect() ?? c;
      const x = draw.right - sr.left;
      const y = c.top + c.height / 2 - sr.top;
      // Above the Building / Inside the unit switch (it starts 16 px down the stage).
      const top = 8;
      pts = [[x, y], [x + 12, y], [x + 12, top], [ax - 24, top], [ax - 24, ay], [ax, ay]];
    } else {
      const c = sh.querySelector('.hl-sheet-stage canvas')?.getBoundingClientRect();
      if (!pt || !c) return hide();
      const ux = c.left - sr.left + pt.x;
      const uy = c.top - sr.top + pt.y;
      // From the unit to its own floor number on the rail, never into the side panel (Akash, 21 Dec: the old route
      // ran over the rail's top and down the panel edge). No rail row in sight: no line.
      const row = leaderFloorRef.current ? sh.querySelector(`.hl-floorrail [data-testid="floor-${leaderFloorRef.current}"]`)?.getBoundingClientRect() : null;
      if (!row || !row.width) return hide();
      const rx = row.left - sr.left;
      const ry = row.top + row.height / 2 - sr.top;
      const bend = rx - 16;
      pts = Math.abs(ry - uy) < 1 ? [[ux, uy], [rx, ry]] : [[ux, uy], [bend, uy], [bend, ry], [rx, ry]];
    }
    // Half pixels: a 1 px line drawn on the pixel grid, not smeared over two.
    line.setAttribute('points', pts.map((q) => q.map((v) => Math.round(v) + 0.5).join(',')).join(' '));
    line.setAttribute('visibility', 'visible');
  }, []);
  // The unit stage draws from the elevation, which needs no frame: redraw on its own changes and on a resize.
  useEffect(() => {
    if (!calloutUnit) return drawLeader(null);
    if (!unitId) return;
    const k = requestAnimationFrame(() => drawLeader(null));
    const r = () => drawLeader(null);
    window.addEventListener('resize', r);
    return () => {
      cancelAnimationFrame(k);
      window.removeEventListener('resize', r);
    };
  }, [calloutUnit, unitId, pick, inside, drawLeader]);

  // In the Rework lens a lit unit opens the item that came back there, on its thread; anywhere else, the unit.
  const pickOnTower = (id: string) => {
    const agentKey = agentsOn ? agentUnits.find((u) => u.unitId === id)?.issueKey : undefined;
    if (agentKey) return setAgentView({ card: agentKey });
    if (moneyOn && moneyPaint?.units[id]) return moneyTap.current?.(id);
    const key = lens === 'vp' && vp ? reworkItem(vp, id, (u) => byId.get(u)?.snags ?? []) : undefined;
    if (!key) return p.onOpenUnit(id);
    void import('./Trail').then((m) => {
      m.requestThread(key);
      p.onOpenSnag(key, id);
    });
  };
  const pickFilter = (f: FilterId) => {
    setToneOnly(null);
    setFilter(filter === f && f !== 'all' ? 'all' : f);
    if (f === 'all') setTrade(null);
  };
  const stageTest = lens === 'vp' && !p.flat ? 'vp-tower' : lens === 'rules' ? 'rules-lens' : moneyOn ? 'money-board' : undefined;
  const unitSnags = unitId ? (byId.get(unitId)?.snags ?? []).filter((s) => s.triage !== 'rejected') : [];
  const picked = pick ? unitSnags.find((s) => s.issueKey === pick) : undefined;
  const sums = floor ? floorSums(drawn, floor, late, legalUnits) : null;
  const floorHeld = floor && crewRows ? crewRows.filter((r) => Number(r.unitId.split('-')[1]) === floor).reduce((n, r) => n + (r.withheldAmount ?? 0), 0) : 0;
  const filterCount = (f: FilterId) => filterUnits(drawn, f, { late, legalUnits, heldUnits: crew?.held, trade: null, keep: severityKeep })?.size;
  const trades = tradesOf(drawn);

  // The lists behind every lens's title block (spec 4).
  const noItemsNow = !units.some((u) => u.snags.length);
  const stripOn = strip && atRestNow && lens === 'items' && waits > 1;
  const seeAll = <button type="button" className="hl-link hl-seeall" data-testid="view-list" aria-pressed="false" onClick={p.onList}>{lens === 'items' && mine.length > 1 ? 'Open as a list' : 'See the lists'}</button>;
  const filterWord = toneOnly ? TONE_WORD[toneOnly] : filter !== 'all' ? (filter === 'urgent' ? 'Critical' : FILTER_WORD[filter]) : trade ? TRADE_NAMES[trade] ?? trade : null;
  // The unit's one filled button: in the title block on a wide sheet, in a bar pinned to the bottom edge on a phone.
  // A unit with no item: the unit plan is the one way on (raise from it).
  const unitAction = !unitId ? null : !unitSnags.length
    ? <button type="button" className="hl-btn primary" data-variant="primary" data-testid="unit-plan-open" onClick={() => p.onFlatPlan(unitId)}>Open the unit plan</button>
    : picked
    ? <button type="button" className="hl-btn primary" data-variant="primary" data-testid="unit-card-open" onClick={() => p.onOpenItem(picked.issueKey, unitId)}>Open punch item</button>
    : unitSnags[0] ? <button type="button" className="hl-btn primary" data-variant="primary" data-testid="unit-show" onClick={() => choose(unitSnags[0].issueKey)}>Show {unitSnags[0].issueKey}</button> : null;

  const filterRow = noItemsNow ? null : (
    <div className="hl-filterrow" role="group" aria-label="Show units with" data-testid="severity-filter" data-scroll-x>
      <span className="hl-filter-label" aria-hidden="true">Units with:</span>
      {(['all', 'urgent', 'standard', 'cosmetic', 'overdue', 'legal', 'money', 'rework', 'owner', 'handback'] as FilterId[]).filter((f) => (f !== 'overdue' || roles.schedule) && (f !== 'legal' || roles.rules) && (f !== 'money' || roles.crew) && (f !== 'handback' || !!filterCount(f))).map((f) => {
        const n = f === 'all' || f === 'legal' ? null : f === 'money' && !crew ? null : filterCount(f);
        const word = f === 'urgent' ? 'Critical' : f === 'standard' || f === 'cosmetic' ? SEVERITY_WORDS[f] : FILTER_WORD[f];
        return (
          <button key={f} type="button" className="hl-filter" aria-pressed={!toneOnly && filter === f} data-testid={`sevf-${f}`} onClick={() => pickFilter(f)}>
            {word}{!!n && <span className="n"> {n}</span>}
          </button>
        );
      })}
      {trades.length > 1 && (
        <label className="hl-filter-trade">
          <select className="hl-select" aria-label="Trade" value={trade ?? ''} data-testid="filter-trade" onChange={(e) => { setToneOnly(null); setTrade(e.target.value || null); }}>
            <option value="">Every trade</option>
            {trades.map((t) => <option key={t} value={t}>{TRADE_NAMES[t] ?? t}</option>)}
          </select>
        </label>
      )}
    </div>
  );

  return (
    <div ref={sheetRef} className={`hl-sheet${unitId ? ' is-unit' : floor ? ' is-floor' : ''}${inside ? ' inside' : ''}`} data-testid="dashboard" data-view="tower" data-tab={lens === 'items' ? 'site' : moneyOn ? 'bills' : lens} data-lens={lens} data-leader={calloutUnit ?? undefined} data-painted={paint ? painted.length : undefined}>
      <svg className="hl-leader" aria-hidden="true" visibility={p.drawerOpen ? 'hidden' : undefined}><defs><marker id="hl-leader-dot" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse"><circle cx="4" cy="4" r="3" /></marker></defs><polyline ref={leaderRef} visibility="hidden" markerStart="url(#hl-leader-dot)" /></svg>
      {agentsOn && agentView && <AgentsSheet view={agentView} units={agentUnits} onView={closeAgents} onOpenItem={(k, u) => p.onOpenSnag(k, u)} foot={p.foot} demo={p.isDemo} />}
      <div ref={bodyRef} className="hl-sheet-body" inert={(agentsOn && !!agentView) || undefined} data-testid={unitId ? 'unit-view' : undefined} role={unitId ? 'region' : undefined} aria-label={unitId ? `Unit ${flatOf(unitId)}` : undefined} tabIndex={unitId ? -1 : undefined}>
        {/* Left: the unit's or the floor's context (spec 7). */}
        {/* On a phone this row is always there (the floor menu and Filter at rest), so picking a floor moves nothing. */}
        {(unitId || floor || (narrow && !bare)) && (
          <nav className="hl-sheet-context" data-scroll-x aria-label={unitId ? 'The unit in the tower' : floor ? 'The floor in the tower' : 'Floor and filter'}>
            {!unitId && !floor ? (
              <>
                {!p.flat && (
                  <select className="hl-select hl-floorselect" aria-label="Floor" data-testid="floor-select" value="" onChange={(e) => e.target.value && p.onFloor(Number(e.target.value))}>
                    <option value="">Pick a floor</option>
                    {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).map((f) => <option key={f} value={f}>Floor {f}</option>)}
                  </select>
                )}
                {!p.raising && <button ref={filterBtn} type="button" className="hl-link hl-filter-open" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><Icon name="sliders" size={16} />{filterWord ? `Filter: ${filterWord}` : 'Filter'}</button>}
                {filtersOpen && <BottomSheet label="Show units" onClose={() => { setFiltersOpen(false); filterBtn.current?.focus(); }}>{filterRow}</BottomSheet>}
              </>
            ) : <>
            {!narrow && <Elevation units={drawn} unitId={unitId} floor={floor ?? (unitId ? byId.get(unitId)?.floor ?? null : null)} onBack={() => (unitId ? p.onCloseUnit() : p.onFloor(null))} onFloor={(f) => p.onFloor(f)} />}
            {narrow && <button type="button" className="hl-link" data-testid="sheet-tower" onClick={() => (unitId ? p.onCloseUnit() : p.onFloor(null))}>Tower</button>}
            {unitId ? (
              <>
                <h2 className="hl-ctx-name">Unit {flatOf(unitId)}{!narrow && <span>, floor {byId.get(unitId)?.floor}</span>}</h2>
                {!narrow && <ul className="hl-ctx-items" aria-label="Punch items here">
                  {unitSnags.map((s) => (
                    <li key={s.issueKey}><button type="button" className="hl-link" aria-pressed={pick === s.issueKey} onClick={() => choose(s.issueKey)}><StatusGlyph shape={SHAPE[s.bucket]} />{s.issueKey} {WORD[s.bucket]}</button></li>
                  ))}
                </ul>}
                {unitSnags.length > 0 && <button type="button" className="hl-link" data-testid="unit-flat-plan" onClick={() => p.onFlatPlan(unitId)}>Unit plan</button>}
              </>
            ) : (
              <>
                <h2 className="hl-ctx-name">Floor {floor}</h2>
                {narrow && !p.flat && (
                  <select className="hl-select hl-floorselect" aria-label="Floor" data-testid="floor-select" value={floor ?? ''} onChange={(e) => p.onFloor(Number(e.target.value))}>
                    {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).map((f) => <option key={f} value={f}>Floor {f}</option>)}
                  </select>
                )}
              </>
            )}
            </>}
          </nav>
        )}

        {/* The stage: one canvas for every lens, filter, floor and unit. */}
        <div className="hl-sheet-stage" data-testid={stageTest} data-units={lens === 'vp' && vp ? vp.rework.units.length : undefined} data-view={stageTest ? (p.flat ? 'grid' : '3d') : undefined}>
          {unitId && (
            <div className="hl-stage-views" role="group" aria-label="Show">
              <button type="button" className="hl-link" aria-pressed={!inside} onClick={() => setInside(false)}>Building</button>
              <button type="button" className="hl-link" aria-pressed={inside} onClick={() => setInside(true)}>Inside the unit</button>
            </div>
          )}
          {lens === 'rules' && p.flat && p.legal ? (
            <Suspense fallback={null}><RulesBlock legal={p.legal} units={drawn} grid onChanged={p.onLegal} /></Suspense>
          ) : moneyOn && p.flat ? (
            <div ref={setGridSlot} className="hl-money-gridslot" />
          ) : (
            <div className="hl-stage-tower" inert={(!!unitId && inside) || undefined}>
            <TowerBoard units={units} role={role} flat={p.flat} homes={p.homes} floor={floor} onFloor={(f) => p.onFloor(f)} hover={p.hover} onHover={p.onHover} onOpenUnit={pickOnTower} onSlow={p.onSlow} dragState={p.dragState} rotation={p.rotation}
              paused={p.paused || (!!unitId && inside) || (agentsOn && !!agentView)} legend={false} solid={stripOn ? mineUnits : solid} focusUnit={unitId} selectedUnit={unitId} paint={paint} paintLine={paintLine} money={rework} rules={lens === 'rules' ? rules : undefined}
              callout={unitId ? null : calloutUnit} onCallout={unitId ? undefined : drawLeader} railMarks={!noItemsNow} counts={cl && !unitId ? cl.counts : undefined}
              anchors={agentsOn && atRestNow ? agentAnchors : undefined} onAnchors={agentsOn && atRestNow ? onAgentAnchors : undefined} />
            </div>
          )}
          {agentsOn && atRestNow && (
            <>
              <button type="button" className="hl-link hl-ahow" data-testid="agents-how" onClick={() => setAgentView({ how: true })}>How it runs</button>
              {agents.units && <AgentChains units={agents.units} lit={litKey} arrived={agents.arrived} onLit={setAgentHover} onOpen={(u) => setAgentView({ card: u.issueKey })} flat={p.flat} setPlacer={(f) => void (placer.current = f)} />}
            </>
          )}
          {/* Inside the unit: the unit model over the stage, loading while the camera eases. */}
          {unitId && (
            <div className="hl-stage-inside" inert={!inside || undefined}>
              <Suspense fallback={null}>
                <UnitView unitId={unitId} focusIssueKey={pick} role={role ?? undefined} onClose={p.onCloseUnit} onItem={setPick} onTimeline={setTimeline} />
              </Suspense>
            </div>
          )}
          {atRestNow && (
            <div className="hl-stage-foot">
              {/* With the opening call's counts, not before them: a count arriving later would push its neighbours. */}
              {!narrow && !p.raising && !agentsOn && !bare && (d ? filterRow : <div className="hl-filterrow hl-filterrow-wait" aria-hidden="true" />)}
              {!p.raising && <LensRow lens={lens} roles={roles} onLens={p.onLens} />}
            </div>
          )}
          {stripOn && <Suspense fallback={null}><WaitingStrip items={[...mine, ...desk]} onHover={p.onHover} onOpen={(a) => (a.desk ? openDesk(a.desk.go) : p.onOpenUnit(a.unitId, a.issueKey))} onClose={() => setStrip(false)} /></Suspense>}
        </div>

        {/* Bottom: the proof strip of the unit (before the title block, so the tab order follows the page on a phone). */}
        {unitId && unitSnags.length > 0 && (
          <div className={`hl-sheet-band${narrow && !bandOpen ? ' folded' : ''}`}>
            {narrow && <button type="button" className="hl-link hl-band-toggle" aria-expanded={bandOpen} data-testid="band-toggle" onClick={() => setBandOpen(!bandOpen)}>{bandOpen ? 'Hide the proof photos' : 'Show the proof photos'}</button>}
            {(!narrow || bandOpen) && (
              <Suspense fallback={null}>
                <ProofStrip unitId={unitId} items={unitSnags} pick={pick} onPick={choose} photos={d?.approvals ?? []} timeline={timeline} />
              </Suspense>
            )}
          </div>
        )}
        {/* Right: the title block. */}
        <aside className="hl-titleblock" aria-label={unitId ? `Unit ${flatOf(unitId)}` : floor ? `Floor ${floor}` : 'What matters now'}>
          {/* On a phone the tools and the tip follow the sentence: they wait for it, so nothing moves when it arrives. */}
          {atRestNow && (d || !narrow) && p.tools}
          {unitId ? (
            <>
              {picked ? (
                <div className="hl-unit-card" data-testid={`unit-card-${picked.issueKey}`} data-state={picked.bucket}>
                  <h1 ref={sentenceRef} className={`hl-sentence${picked.rawText.length > 48 ? ' long' : ''}`}>{picked.room}: {picked.rawText}</h1>
                  <p className="hl-support hl-marked"><StatusGlyph shape={SHAPE[picked.bucket]} /><span><HoldTag issueKey={picked.issueKey} proven={picked.bucket === 'verified'} onOpen={(k) => p.onOpenItem(k, unitId)} jira /> is {WORD[picked.bucket].toLowerCase()}.</span></p>
                  {!narrow && unitAction}
                </div>
              ) : (
                <>
                  <h1 ref={sentenceRef} className="hl-sentence">Unit {flatOf(unitId)} has {unitSnags.length ? `${unitSnags.filter((s) => s.bucket !== 'verified').length} of ${unitSnags.length} punch ${unitSnags.length === 1 ? 'item' : 'items'} left` : 'no punch items'}.</h1>
                  {!narrow && unitAction}
                </>
              )}
              {/* The Owners lens on a unit: what each owner report's owner sees next, read only (B2, tab=owners&flat=). */}
              {lens === 'owners' && <Suspense fallback={null}><OwnerUnitNext unitId={unitId} /></Suspense>}
            </>
          ) : floor && sums ? (
            <>
              <h1 className="hl-sentence" data-testid="floor-sentence">{floorSentence(floor, sums, floorHeld ? `$${floorHeld.toLocaleString('en-US')}` : undefined)}</h1>
              <ul className="hl-floorsums" data-testid="floor-sums">
                {sums.open > 0 && <li><StatusGlyph shape="open" />{sums.open} open</li>}
                {sums.fixing > 0 && <li><StatusGlyph shape="fixing" />{sums.fixing} being fixed</li>}
                {sums.proven > 0 && <li><StatusGlyph shape="verified" />{sums.proven} proven</li>}
                {floorHeld > 0 && <li>${floorHeld.toLocaleString('en-US')} held on the bill</li>}
                {sums.legal > 0 && <li>{sums.legal} {sums.legal === 1 ? 'unit is' : 'units are'} under a legal flag</li>}
                {sums.back > 0 && <li>{sums.back} {sums.back === 1 ? 'item' : 'items'} came back</li>}
                {sums.late > 0 && <li>{sums.late} {sums.late === 1 ? 'item is' : 'items are'} late</li>}
              </ul>
              <ul className="hl-floorunits" aria-label={`Units on floor ${floor}`}>
                {sums.units.sort((a, b) => a.flat.localeCompare(b.flat)).map((u) => (
                  <li key={u.unitId}><button type="button" className="hl-link" data-testid={`floor-unit-${u.unitId}`} onClick={() => p.onOpenUnit(u.unitId)}><i className={`hl-sq tone-${toneOf(u).tone}`} aria-hidden="true" />{u.flat} {TONE_WORD[toneOf(u).tone]}</button></li>
                ))}
              </ul>
            </>
          ) : lens === 'vp' ? (
            <Suspense fallback={<p className="hl-support" role="status">Reading what came back.</p>}>
              <VpView refreshKey={p.refreshKey} role={role} units={p.flat ? units : []} can3d={false} initial={vp} onSummary={p.onVp}
                onOpenSnag={(k, u) => p.onOpenSnag(k, u)} />
              {/* With the summary, not before it: the line under it never moves when it arrives. */}
              {vp && seeAll}
            </Suspense>
          ) : agentsOn ? (
            <div className="hl-agents-tb" data-testid="agents-lens">
              {agents.err && !agents.units ? (
                <>
                  <h1 ref={sentenceRef} className="hl-sentence" data-testid="agents-sentence">{agents.err}</h1>
                  <button type="button" className="hl-btn" data-testid="agents-retry" onClick={() => void agents.retry()}>Try again</button>
                </>
              ) : (
                <>
                  <h1 ref={sentenceRef} className="hl-sentence" data-testid="agents-sentence">{agents.units ? agentsSentence(agents.units, litUnit) : ' '}</h1>
                  {agents.units && <Suspense fallback={null}><GraphGlance /></Suspense>}
                  {agents.units?.[0] && ((u) => <button type="button" className="hl-btn primary" data-variant="primary" data-testid="agents-open" onClick={() => setAgentView({ card: u.issueKey })}>Open Unit {agentUnitNo(u.unitId)}</button>)(litUnit ?? agents.units[0])}
                </>
              )}
            </div>
          ) : moneyOn ? (
            // The approver lands on Money: the start tip leads here too, as on Items.
            // On a phone the tip sits after the money (sheet.css order): it waits for the money's paint, so the block
            // loading above never pushes it down.
            <>{(!narrow || moneyPaint) && p.tip}<Suspense fallback={null}>
              <MoneyBlock refreshKey={p.refreshKey} units={units} role={role} tap={moneyTap} grid={p.flat ? gridSlot : null} onPaint={setMoneyPaint} onOpenSnag={p.onOpenSnag} onReview={p.onReview} onLines={p.onLines} lists={seeAll} />
            </Suspense></>
          ) : lens === 'rules' && p.legal ? (
            <>
              <Suspense fallback={null}>
                {!p.flat && <RulesBlock legal={p.legal} units={drawn} onChanged={p.onLegal} />}
                {seeAll}
              </Suspense>
            </>
          ) : !d ? (
            // Nothing that the opening call will move: the sentence and its lines come in together. The tip sits first in
            // a fragment, as it does once the data is in, so it stays mounted when the sentence arrives.
            <>{narrow ? null : p.tip}</>
          ) : (
            <>
              {!noItemsNow && p.tip}
              <h1 ref={sentenceRef} className={`hl-sentence${contractorsOn ? ' long' : ''}`} data-testid={noItemsNow ? 'tower-empty' : 'sheet-sentence'}>{noItemsNow ? 'No punch items yet. Raise the first one from a unit.' : sentence || ' '}</h1>
              {!noItemsNow && narrowed && <p className="hl-support" data-testid="filter-sentence">{narrowed}</p>}
              {!noItemsNow && support && <p className="hl-support">{support}</p>}
              {cl && <ContractorRisers rows={cl.rows} picked={cl.picked} counts={cl.counts} onPick={(n) => p.onContractor?.(n)} />}
              {lens === 'items' && !noItemsNow && <p className="hl-sr" data-sr data-testid="rewalk-line">{rewalkLine(drawn)}</p>}
              {lens === 'items' && !noItemsNow && <ToneLegend units={drawn} picked={toneOnly} onPick={(t) => { setToneOnly(toneOnly === t ? null : t); setFilter('all'); }} />}
              {action && <button type="button" className="hl-btn primary" data-variant="primary" data-testid="sheet-open" onClick={action.go}>{action.word}</button>}
              {lens === 'items' && waits > 1 && <button type="button" className="hl-link hl-seeall" data-testid="waiting-open" aria-expanded={stripOn} onClick={() => setStrip(!strip)}>See them as photos</button>}
              {seeAll}
            </>
          )}
          {lens === 'vp' && rework && atRestNow && <p className="hl-sr" data-sr>Units where a repair came back are red, with the rework dollars billed there.</p>}
          {d && !unitId && lens !== 'vp' && !bare && <FindUnit units={units} onOpen={(u) => p.onOpenUnit(u.unitId)} />}
          {d && (lens === 'items' || !narrow) && p.foot}
        </aside>

        {unitId && narrow && unitAction && <div className="hl-actionbar">{unitAction}</div>}
      </div>
    </div>
  );
}

/** The sheet while the opening call runs: the building in outline and one sentence (spec 3). */
export function SheetLoading() {
  return (
    <div className="hl-sheet loading" aria-busy="true">
      <div className="hl-sheet-body">
        <div className="hl-sheet-stage">
          <div className="hl-outline" aria-hidden="true">
            {Array.from({ length: TOWER.floors }, (_, i) => <span key={i}><i /><i /><i /><i /></span>)}
          </div>
        </div>
        <aside className="hl-titleblock">
          <p className="hl-sentence" role="status">Drawing the building.</p>
        </aside>
      </div>
    </div>
  );
}
