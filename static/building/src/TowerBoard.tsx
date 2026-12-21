// The dashboard tower: every unit in one of four colors (white no issues, green all fixed, yellow some left, red many
// open), a one-line hover, a tap on a floor slices it open, a click opens the unit. Reduced motion, no WebGL or a slow
// device get the same colors and line on a flat floor-by-unit grid. The rule is src/core/unitTone.ts.
import { Suspense, lazy, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Role } from '@app/core/types';
import type { UnitTone } from '@app/core/unitTone';
import { TOWER } from '@app/core/layout';
import type { PlanUnit, PlanView } from '@app/service/service';
import { call } from './api';
import { countedUnits } from './counts';
import { Skeleton } from './ui';
import { lineOf, toneOf, TONES, worstTone } from './tone';
import { TONE_WORD } from './tone';
import { plural } from './words';
import { webglAvailable } from './webgl';
import type { MoneyLens, RuleTone } from './Tower3D';

/** The 3D tower's code (three.js), fetched as soon as the builder's view starts so it arrives with the data. */
export const preload3D = () => import('./Tower3D');
const Tower3D = lazy(preload3D);

/** While the tower loads: the frame of the grid view, in neutral blocks. */
/**
 * While the 3D code loads: with the units, a flat picture of the tower (a floor a row, each unit in its color), so the
 * counts and the colors show before three.js arrives; without them, grey rows.
 */
export function CanvasWait({ units }: { units?: PlanUnit[] }) {
  if (units?.length) {
    const floors = [...new Set(units.map((u) => u.floor))].sort((a, b) => b - a);
    return (
      <div className="hl-canvas-wait hl-tower-shell" role="status" aria-label="Loading the 3D tower" data-testid="tower-shell">
        {floors.map((f) => (
          <div key={f} aria-hidden="true">
            {units.filter((u) => u.floor === f).sort((a, b) => a.flat.localeCompare(b.flat)).map((u) => <i key={u.unitId} className={`tone-${toneOf(u).tone}`} />)}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="hl-canvas-wait" role="status" aria-label="Loading">
      {Array.from({ length: 24 }, (_, i) => <Skeleton key={i} height={44} />)}
    </div>
  );
}

/**
 * The four colors with how many units are in each. On the sheet (onPick) it is one progress bar: the units with work, fixed
 * first, then some open, then many open, with the share fixed at one end and how many are left at the other. Each part and
 * each key below it is a button that shows only those units on the building. Without onPick, plain words with swatches.
 */
export function ToneLegend({ units, children, onPick, picked }: { units: PlanUnit[]; children?: ReactNode; onPick?: (t: UnitTone) => void; picked?: UnitTone | null }) {
  const n = (t: UnitTone) => units.filter((u) => toneOf(u).tone === t).length;
  if (onPick) {
    const order: UnitTone[] = ['fixed', 'some', 'many'];
    const total = order.reduce((a, t) => a + n(t), 0);
    const left = n('some') + n('many');
    const pct = total ? Math.round((n('fixed') / total) * 100) : 0;
    return (
      <div className="hl-legend hl-tone-legend hl-tone-progress" role="group" aria-label="Units fixed and left" data-testid="tone-legend">
        <div className="hl-tp-head">
          <span><b>{pct}%</b> of units fixed</span>
          <span><b>{left}</b> {left === 1 ? 'unit' : 'units'} left</span>
        </div>
        <div className="hl-tp-bar" aria-hidden="true">
          {order.filter((t) => n(t)).map((t) => <i key={t} className={`tone-${t}${picked === t ? ' on' : ''}`} style={{ flexGrow: n(t) }} onClick={() => onPick(t)} />)}
        </div>
        <div className="hl-tp-keys">
          {[...order].reverse().map((t) => n(t) ? (
            <button key={t} type="button" className="hl-tone-count" data-testid={`tone-count-${t}`} data-n={n(t)} aria-pressed={picked === t} onClick={() => onPick(t)}>
              <i className={`hl-swatch hl-sq tone-${t}`} aria-hidden="true" />{TONE_WORD[t]} <b>{n(t)}</b>
            </button>
          ) : null)}
          <span className="hl-sr" data-sr data-testid="tone-count-clear" data-n={n('clear')}>{TONE_WORD.clear} {n('clear')}</span>
        </div>
        {children}
      </div>
    );
  }
  return (
    <div className="hl-legend hl-tone-legend" role="group" aria-label="Unit colors" data-testid="tone-legend">
      {TONES.map((t) => <span key={t} data-testid={`tone-count-${t}`} data-n={n(t)}><i className={`hl-swatch hl-sq tone-${t}`} aria-hidden="true" />{TONE_WORD[t]} <b>{n(t)}</b></span>)}
      {children}
    </div>
  );
}

/** One button per floor; the current one slices the tower there, a second tap closes it again. */
/** marks: the Items colors beside each floor; another lens shows the numbers in ink only (its own colors are on the units). */
/** counts: a lens's own number per floor (Contractors: items waiting), shown in place of the mark even when the lens paints. */
export function FloorRail({ units, floor, onFloor, marks = true, counts }: { units: PlanUnit[]; floor: number | null; onFloor: (f: number | null) => void; marks?: boolean; counts?: Record<number, number> }) {
  const box = useRef<HTMLDivElement>(null);
  // The rail scrolls on a short screen: keep the picked floor in sight without moving the page.
  useEffect(() => {
    const el = box.current;
    const cur = el?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!el || !cur) return;
    if (cur.offsetTop < el.scrollTop) el.scrollTop = cur.offsetTop - 4;
    else if (cur.offsetTop + cur.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = cur.offsetTop + cur.offsetHeight - el.clientHeight + 4;
  }, [floor]);
  return (
    <div className={`hl-floorrail${counts ? ' counts' : ''}`} aria-label="Floors" role="group" ref={box} data-testid="floor-rail">
      <span className="cap">Roof</span>
      {Array.from({ length: TOWER.floors }, (_, i) => TOWER.floors - i).map((f) => {
        const t = worstTone(units.filter((u) => u.floor === f));
        const words = counts ? `Floor ${f}: ${plural(counts[f] ?? 0, 'item waits', 'items wait')}` : `Floor ${f}: ${TONE_WORD[t]}`;
        return (
          <button key={f} type="button" aria-current={floor === f} aria-label={words} title={words} data-testid={`floor-${f}`} data-n={counts ? counts[f] ?? 0 : undefined} onClick={() => onFloor(floor === f ? null : f)}>
            {counts ? <i className="mark n" aria-hidden="true">{counts[f] || ''}</i> : marks ? <i className={`mark hl-dot tone-${t}`} /> : <i className="mark none" aria-hidden="true" />}
            {f}
          </button>
        );
      })}
      <span className="cap">G</span>
    </div>
  );
}

const tapOpen = { current: null as string | null };
/** Touch has no hover: the first tap shows the line, a second tap on the same unit opens it. */
function tapThenOpen(e: { nativeEvent: Event }, id: string, onHover: (id: string) => void, onOpen: (id: string) => void) {
  if ((e.nativeEvent as PointerEvent).pointerType === 'touch' && tapOpen.current !== id) {
    tapOpen.current = id;
    return onHover(id);
  }
  onOpen(id);
}

/** Floors as rows, units as colored cells with the unit number. Hover or focus a cell for its line. */
/** paint and counts: a lens's colors and its number per floor, as the 3D tower and its rail show them. */
export function UnitGrid({ units, floor, homes, role, onHover, onOpen, solid, paint, paintLine, counts }: { units: PlanUnit[]; floor: number | null; homes: boolean; role?: Role | null; onHover?: (id: string | null) => void; onOpen: (id: string) => void; solid?: ReadonlySet<string> | null; paint?: Record<string, UnitTone>; paintLine?: (flat: string, unitId: string) => string; counts?: Record<number, number> }) {
  const [at, setAt] = useState<string | null>(null);
  const show = (id: string | null) => {
    setAt(id);
    onHover?.(id);
  };
  const floors = [...new Set(units.map((u) => u.floor))].sort((a, b) => b - a).filter((f) => floor === null || f === floor);
  const shown = units.find((u) => u.unitId === at);
  const toneAt = (u: PlanUnit) => (paint ? paint[u.unitId] ?? 'clear' : toneOf(u).tone);
  const words = (u: PlanUnit) => (paint && paintLine ? paintLine(u.flat, u.unitId) : lineOf(u, role));
  const cell = (u: PlanUnit) => {
    const tone = toneAt(u);
    return (
      <button key={u.unitId} type="button" className={`hl-grid-cell tone-${tone}${solid && !solid.has(u.unitId) ? ' ghost' : ''}`} data-testid={`cell-${u.unitId}`} data-tone={tone} aria-label={words(u)} title={words(u)}
        onClick={(e) => tapThenOpen(e, u.unitId, show, onOpen)} onMouseEnter={() => show(u.unitId)} onMouseLeave={() => show(null)} onFocus={() => show(u.unitId)} onBlur={() => show(null)}>
        <b>{u.flat}</b>
      </button>
    );
  };
  const lineEl = (
    <p className="hl-board-line" data-testid="tower-line" aria-live="polite">
      {shown ? <><i className={`hl-dot tone-${toneAt(shown)}`} />{words(shown)}</> :<span className="hl-sr" data-sr>Hover or focus a unit for its counts.</span>}
    </p>
  );
  if (homes) return <div className="hl-grid" data-testid="flat-grid">{lineEl}<div className="hl-grid-cards">{units.map(cell)}</div></div>;
  const cols = Math.max(1, ...floors.map((f) => units.filter((u) => u.floor === f).length));
  return (
    <div className="hl-grid" data-testid="flat-grid">
      {lineEl}
      <div className="hl-grid-inner" style={{ gridTemplateColumns: `48px repeat(${cols}, minmax(52px, 96px))` }}>
        {floors.map((f) => (
          <div key={f} style={{ display: 'contents' }}>
            <span className="hl-grid-floor" data-n={counts ? counts[f] ?? 0 : undefined}>{f === 0 ? 'Common' : f}{!!counts?.[f] && <b className="n" aria-label={`, ${plural(counts[f], 'item waits', 'items wait')}`}>{counts[f]}</b>}</span>
            {units.filter((u) => u.floor === f).map(cell)}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The 3D tower's keyboard path: one tab stop, arrow keys move unit by unit and floor by floor, Enter opens. The focused
 * unit is lit on the tower with its line beside it, as a hover is. The buttons themselves are for screen readers.
 */
function UnitKeys({ units, role, onHover, onOpen }: { units: PlanUnit[]; role?: Role | null; onHover: (id: string | null) => void; onOpen: (id: string) => void }) {
  const rows = useMemo(() => {
    const floors = [...new Set(units.map((u) => u.floor))].sort((a, b) => b - a);
    return floors.map((f) => units.filter((u) => u.floor === f).sort((a, b) => a.flat.localeCompare(b.flat)));
  }, [units]);
  const [at, setAt] = useState<string | null>(null);
  const cur = at ?? rows[0]?.[0]?.unitId ?? null;
  const box = useRef<HTMLDivElement>(null);
  const move = (e: KeyboardEvent, r: number, c: number) => {
    const to = e.key === 'ArrowRight' ? [r, c + 1] : e.key === 'ArrowLeft' ? [r, c - 1] : e.key === 'ArrowUp' ? [r - 1, c] : e.key === 'ArrowDown' ? [r + 1, c] : e.key === 'Home' ? [r, 0] : e.key === 'End' ? [r, rows[r].length - 1] : null;
    if (!to) return;
    e.preventDefault();
    const row = rows[Math.max(0, Math.min(rows.length - 1, to[0]))];
    const u = row[Math.max(0, Math.min(row.length - 1, to[1]))];
    setAt(u.unitId);
    box.current?.querySelector<HTMLElement>(`[data-key="${u.unitId}"]`)?.focus();
  };
  return (
    <div className="hl-unitkeys hl-sr" data-sr role="group" aria-label="Units. Arrow keys move between units and floors, Enter opens one." ref={box}>
      {rows.map((row, r) => row.map((u, c) => (
        <button key={u.unitId} type="button" data-key={u.unitId} data-testid={`key-${u.unitId}`} data-tone={toneOf(u).tone} tabIndex={u.unitId === cur ? 0 : -1} aria-label={lineOf(u, role)}
          onFocus={() => { setAt(u.unitId); onHover(u.unitId); }} onBlur={() => onHover(null)} onKeyDown={(e) => move(e, r, c)} onClick={() => onOpen(u.unitId)}>
          {u.flat}
        </button>
      )))}
    </div>
  );
}

export type BoardProps = {
  units: PlanUnit[];
  role?: Role | null;
  /** The flat grid instead of the 3D tower: reduced motion, no WebGL, a slow device, or a builder's own property. */
  flat: boolean;
  homes?: boolean;
  floor: number | null;
  onFloor: (f: number | null) => void;
  hover: string | null;
  onHover: (id: string | null) => void;
  onOpenUnit: (id: string) => void;
  onSlow: () => void;
  paused?: boolean;
  dragState: { current: { moved: boolean } };
  rotation: { current: { target: number; idleSince: number } };
  /** The sheet draws the counts in its own supporting line: no legend under the board. */
  legend?: boolean;
  solid?: ReadonlySet<string> | null;
  focusUnit?: string | null;
  selectedUnit?: string | null;
  paint?: Record<string, UnitTone>;
  paintLine?: (flat: string, unitId: string) => string;
  money?: MoneyLens;
  rules?: Record<string, RuleTone>;
  callout?: string | null;
  onCallout?: (p: { x: number; y: number } | null) => void;
  anchors?: string[];
  onAnchors?: (p: Record<string, { x: number; y: number } | null>, size: { width: number; height: number }) => void;
  /** A lens's number per floor, on the rail and the grid (Contractors). */
  counts?: Record<number, number>;
  /** The rail's colored marks (Items lens with items); off, the numbers in ink. */
  railMarks?: boolean;
};

export default function TowerBoard({ units, role, flat, homes = false, floor, onFloor, hover, onHover, onOpenUnit, onSlow, dragState, rotation, paused, legend = true, solid, focusUnit, selectedUnit = null, paint, paintLine, money, rules, callout, onCallout, anchors, onAnchors, railMarks = true, counts }: BoardProps) {
  // The 3D tower draws the typical floors; a lobby or other common area is on the grid and in the lists.
  const drawn = useMemo(() => units.filter((u) => u.typeId !== 'common' && u.floor >= 1), [units]);
  return (
    <div className={`hl-board${flat ? ' flat' : ''}`} data-testid="tower-board">
      {flat ? (
        <UnitGrid units={units} floor={null} homes={homes} role={role} onHover={onHover} onOpen={onOpenUnit} solid={solid} paint={paint} paintLine={paintLine} counts={counts} />
      ) : (
        <>
          <Suspense fallback={<CanvasWait units={drawn} />}>
            <Tower3D units={drawn} role={role} selectedFloor={floor} selectedUnit={selectedUnit} hoverUnit={hover} onHover={onHover} onPickUnit={(id) => onOpenUnit(id)} onOpenPlan={onOpenUnit} onSlow={onSlow} dragState={dragState} rotation={rotation} paused={paused} solid={solid} focusUnit={focusUnit} paint={paint} paintLine={paintLine} money={money} rules={rules} callout={callout} onCallout={onCallout} anchors={anchors} onAnchors={onAnchors} />
          </Suspense>
          <UnitKeys units={drawn} role={role} onHover={onHover} onOpen={onOpenUnit} />
          <FloorRail units={drawn} floor={floor} onFloor={onFloor} marks={railMarks && !paint && !money && !rules} counts={counts} />
        </>
      )}
      {legend && <ToneLegend units={flat ? units : drawn} />}
    </div>
  );
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The tower on its own, for context under a contractor's queue: it loads its own units and keeps its own floor. */
export function ContextTower({ role, onOpenUnit }: { role: Role; onOpenUnit: (unit: PlanUnit) => void }) {
  const [view, setView] = useState<PlanView | null>(null);
  const [floor, setFloor] = useState<number | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const dragState = useRef({ moved: false });
  const rotation = useRef({ target: -0.55, idleSince: performance.now() });
  useEffect(() => {
    call<PlanView>('getPlanView', {}).then((r) => r.ok && setView(r.data));
  }, []);
  const units = useMemo(() => {
    const all = countedUnits(view?.units ?? []);
    const first = view?.property?.buildings?.[0]?.id ?? all[0]?.tower;
    return all.filter((u) => u.tower === first);
  }, [view]);
  if (!view) return <div className="hl-board"><CanvasWait /></div>;
  const byId = new Map(units.map((u) => [u.unitId, u]));
  return (
    <TowerBoard units={units} role={role} flat={slow || reduced() || !webglAvailable() || !!view.property} homes={view.property?.kind === 'home' || view.property?.kind === 'homes'} floor={floor} onFloor={setFloor} hover={hover} onHover={setHover}
      onOpenUnit={(id) => { const u = byId.get(id); if (u) onOpenUnit(u); }} onSlow={() => setSlow(true)} dragState={dragState} rotation={rotation} />
  );
}
