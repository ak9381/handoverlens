// A unit's dashboard color and hover line, from the same rule on the 3D tower and the flat grid (src/core/unitTone.ts).
import { DONE_STATES } from '@app/core/state';
import { TONE_LABEL, unitLine, unitTone, waitsOn, type ToneCounts, type UnitTone } from '@app/core/unitTone';
/** The four colors in the page's words: a white unit has no punch items (the item's own name, not "issues"). */
export const TONE_WORD: Record<UnitTone, string> = { ...TONE_LABEL, clear: 'No punch items' };
import type { PlanUnit } from '@app/service/service';
import { FLAT_SLOTS, FLAT_TYPES, PLATE } from '@app/core/layout';

type Unit = Pick<PlanUnit, 'flat' | 'snags'>;

/** A turned-down owner report is no punch item, here as in every count (counts.ts). */
const live = (u: Unit) => u.snags.filter((s) => s.triage !== 'rejected');
export const toneOf = (u: Unit | undefined): ToneCounts => unitTone(u ? live(u) : []);
export const waitingOnYou = (u: Unit, role: string | null | undefined) => live(u).filter((s) => !DONE_STATES.includes(s.state) && waitsOn(s.waitingOn, role)).length;
export const lineOf = (u: Unit, role: string | null | undefined) => unitLine(u.flat, toneOf(u), waitingOnYou(u, role));

const RANK: Record<UnitTone, number> = { clear: 0, fixed: 1, some: 2, many: 3 };
/** A floor takes the color of its unit with the most left to do. */
export const worstTone = (units: Unit[]): UnitTone => units.map((u) => toneOf(u).tone).reduce<UnitTone>((w, t) => (RANK[t] > RANK[w] ? t : w), 'clear');
export const TONES: UnitTone[] = ['many', 'some', 'fixed', 'clear'];

/** The unit with the most left to do: the worst color first, then the most open and being fixed. Undefined when every unit is clear. */
export function worstUnit<U extends Unit & Pick<PlanUnit, 'unitId' | 'openSnags' | 'fixingSnags'>>(units: U[]): U | undefined {
  const left = (u: U) => u.openSnags + u.fixingSnags;
  const w = units.reduce<U | undefined>((b, u) => (!b || RANK[toneOf(u).tone] > RANK[toneOf(b).tone] || (toneOf(u).tone === toneOf(b).tone && left(u) > left(b)) ? u : b), undefined);
  return w && toneOf(w).tone !== 'clear' ? w : undefined;
}

/**
 * The turn of the demo tower (radians about its axis) that brings a unit's outside corner to face the camera, so both
 * of its outside walls show. The camera looks at the tower along the diagonal the tower's +x and +z sides face (the
 * same frame as MONEY_TURN below: -3/4 pi shows the 01 and 02 side flat on). Undefined for a unit not on the plate.
 */
export function turnToFace(unitId: string): number | undefined {
  const slot = FLAT_SLOTS.find((s) => unitId.endsWith(s.suffix));
  const t = slot && FLAT_TYPES[slot.typeId];
  if (!slot || !t) return undefined;
  return Math.atan2(slot.z + t.d / 2 - PLATE.d / 2, slot.x + t.w / 2 - PLATE.w / 2) - Math.PI / 4;
}

/**
 * The corner turn (as turnToFace) that shows the most of these units: a corner view shows the outside walls of three
 * units a floor and hides only the one diagonally across the plate. lead's corner wins a tie.
 */
export function turnToShow(unitIds: string[], lead?: string): number | undefined {
  const across = (a: string, b: string) => FLAT_SLOTS.findIndex((s) => s.suffix === a) + FLAT_SLOTS.findIndex((s) => s.suffix === b) === 3;
  const corners = [...new Set([lead?.slice(-2), ...FLAT_SLOTS.map((s) => s.suffix)].filter((c): c is string => !!c && FLAT_SLOTS.some((s) => s.suffix === c)))];
  const seen = (c: string) => unitIds.filter((id) => !across(c, id.slice(-2))).length;
  const best = corners.reduce<string | undefined>((b, c) => (b === undefined || seen(c) > seen(b) ? c : b), undefined);
  return best === undefined ? undefined : turnToFace(best);
}

/**
 * The turn that brings a side of the tower to face the camera with the blocks out to the left and right: 'front' holds
 * units 01 and 02. Here, not in Tower3D, so the money lens can use it without loading three.js.
 */
export const MONEY_TURN = { front: -2.356, back: 0.785 } as const;
