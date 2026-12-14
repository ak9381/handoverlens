// A unit's dashboard color and hover line, from the same rule on the 3D tower and the flat grid (src/core/unitTone.ts).
import { DONE_STATES } from '@app/core/state';
import { unitLine, unitTone, waitsOn, type ToneCounts, type UnitTone } from '@app/core/unitTone';
import type { PlanUnit } from '@app/service/service';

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
