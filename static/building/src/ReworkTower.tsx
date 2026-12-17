// Rework on the building (the VP's Rework lens): the money lens's own drawing, lit where a repair came back. Its own
// file so the 3D code loads only where this is drawn (the VP gadget shows the numbers without it).
import { Suspense, lazy, useMemo, useRef, useState } from 'react';
import type { PlanUnit } from '@app/service/service';
import { MoneyGrid } from './MoneyTower';
import { CanvasWait, preload3D } from './TowerBoard';
import { turnToShow } from './tone';
import type { MoneyLens } from './Tower3D';
import type { Summary } from './VpView';
import { reworkItem, reworkLens } from './reworkLens';

const Tower3D = lazy(preload3D);
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Rework on the building: each unit where a repair came back is lit, and the dollars billed on it stand out from the
 * unit as a block (the money lens's own drawing). A tap opens the item that came back there. No 3D: the floor grid.
 */
export default function ReworkTower({ s, units, can3d, onKey }: { s: Summary; units: PlanUnit[]; can3d: boolean; onKey: (k: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const dragState = useRef({ moved: false });
  const worst = s.rework.byUnit[0]?.unitId ?? s.rework.units[0];
  // The corner that shows every lit unit's outside wall where one does (a corner hides only the unit across from it).
  const rotation = useRef({ target: turnToShow(s.rework.units, worst) ?? -0.55, idleSince: performance.now() });
  const flatOf = useMemo(() => new Map(units.map((u) => [u.unitId, u.flat])), [units]);
  const lens = useMemo<MoneyLens>(() => reworkLens(s, (id) => flatOf.get(id) ?? id.split('-').pop() ?? id), [s.rework, flatOf]);
  if (!s.rework.units.length || !units.length) return null;
  const open = (unitId: string) => {
    const key = reworkItem(s, unitId, (id) => units.find((u) => u.unitId === id)?.snags ?? []);
    if (key) onKey(key);
  };
  const flat = slow || !can3d || reduced();
  const drawn = units.filter((u) => u.typeId !== 'common' && u.floor >= 1);
  return (
    <div className={`hl-money-board hl-vp-tower${flat ? ' flat' : ''}`} data-testid="vp-tower" data-view={flat ? 'grid' : '3d'} data-units={s.rework.units.length}>
      {flat ? <MoneyGrid units={units} lens={lens} onPick={open} /> : (
        <Suspense fallback={<CanvasWait />}>
          <Tower3D units={drawn} money={lens} selectedFloor={null} selectedUnit={null} hoverUnit={hover} onHover={setHover} onPickUnit={open} onOpenPlan={open} onSlow={() => setSlow(true)} dragState={dragState} rotation={rotation} />
        </Suspense>
      )}
      {/* The top line names what the red blocks are; the key is said once more for screen readers only. */}
      <p className="hl-sr" data-sr>Units where a repair came back are red, with the rework dollars billed there.</p>
    </div>
  );
}
