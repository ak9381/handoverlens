// Rework on the building (the VP's Rework lens): the money lens's own drawing, lit where a repair came back. Its own
// file so the 3D code loads only where this is drawn (the VP gadget shows the numbers without it).
import { Suspense, lazy, useMemo, useRef, useState } from 'react';
import type { PlanUnit } from '@app/service/service';
import { MoneyGrid } from './MoneyTower';
import { CanvasWait, preload3D } from './TowerBoard';
import { turnToFace } from './tone';
import type { MoneyLens } from './Tower3D';
import type { Summary } from './VpView';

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
  const rotation = useRef({ target: (worst ? turnToFace(worst) : undefined) ?? -0.55, idleSince: performance.now() });
  const flatOf = useMemo(() => new Map(units.map((u) => [u.unitId, u.flat])), [units]);
  const lens = useMemo<MoneyLens>(() => {
    const paid = new Map(s.rework.byUnit.map((u) => [u.unitId, u]));
    return {
      // The VP reads the tower in its frame: the camera fits the lit floors, the tags stand beside them.
      aside: true,
      max: Math.max(1, ...s.rework.byUnit.map((u) => u.n)),
      // A unit that came back with nothing billed yet is lit with a short block and says so.
      units: Object.fromEntries(s.rework.units.map((id) => {
        const u = paid.get(id);
        const flat = flatOf.get(id) ?? id.split('-').pop() ?? id;
        return [id, { tag: u?.text ?? '', line: u ? `Unit ${flat}: ${u.text} rework.` : `Unit ${flat}: a repair came back, nothing billed yet.`, parts: [{ amount: u?.n || 1, kind: 'back' as const }] }];
      })),
    };
  }, [s.rework, flatOf]);
  if (!s.rework.units.length || !units.length) return null;
  // The item to open for a unit: the one its dollars sit on, else the comeback raised there.
  const open = (unitId: string) => {
    const key = s.rework.byUnit.find((u) => u.unitId === unitId)?.sources.at(-1) ?? units.find((u) => u.unitId === unitId)?.snags.find((x) => s.numbers.comebacks.sources.includes(x.issueKey) || s.rework.reopened.sources.includes(x.issueKey))?.issueKey;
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
      <p className="hl-sr">Units where a repair came back are red, with the rework dollars billed there.</p>
    </div>
  );
}
