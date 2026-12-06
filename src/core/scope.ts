// Scope map: which work order covers a tower, floor and discipline.
import type { Discipline, Unit, WorkOrder } from './types';

export function findWorkOrder(workorders: WorkOrder[], unit: Pick<Unit, 'tower' | 'floor'>, discipline: Discipline | string): WorkOrder | undefined {
  return workorders
    .filter((w) => w.tower === unit.tower && w.discipline === discipline && unit.floor >= w.floorFrom && unit.floor <= w.floorTo)
    .sort((a, b) => a.floorTo - a.floorFrom - (b.floorTo - b.floorFrom))[0];
}

/** Guess discipline and defect words from the raw text (UI default only; the user can change it). */
export function guessDiscipline(text: string): Discipline {
  const t = text.toLowerCase();
  if (/(leak|seep|damp|water|stain|drain|trap|pipe|tap|shower|ponding|wet)/.test(t)) return 'plumbing';
  if (/(socket|switch|wiring|light|point|mcb|db |earth|electric)/.test(t)) return 'electrical';
  if (/(crack|beam|column|slab|rebar|honeycomb|spall)/.test(t)) return 'structural';
  if (/(ac |hvac|duct|fan|exhaust|lift|pump)/.test(t)) return 'mechanical';
  return 'architectural';
}
