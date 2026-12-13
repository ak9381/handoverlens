// Routing: which contractor scope covers a unit and a trade. The narrowest matching area wins.
import type { Discipline, Unit, WorkOrder } from './types';

/**
 * One name per trade, everywhere SmartSnagFix writes one (work orders, Jira text, screens). "HVAC" is the US word a
 * homeowner and a site team both use, so mechanical work is HVAC, never "Mechanical". A work order's scope may say more
 * ("Plumbing and waterproofing repairs"); its trade stays the one name.
 */
export const TRADE_NAMES: Record<string, string> = { plumbing: 'Plumbing', electrical: 'Electrical', architectural: 'Finishes', structural: 'Structure', mechanical: 'HVAC' };
export const tradeName = (discipline: string) => TRADE_NAMES[discipline] ?? discipline;

const size = (w: WorkOrder) => (w.units?.length ? w.units.length : (w.tower === '*' ? 100000 : 1000) + (w.floorTo - w.floorFrom));

export function covers(w: WorkOrder, unit: Pick<Unit, 'tower' | 'floor'> & { unitId?: string }): boolean {
  if (w.units?.length) return !!unit.unitId && w.units.includes(unit.unitId);
  return (w.tower === '*' || w.tower === unit.tower) && unit.floor >= w.floorFrom && unit.floor <= w.floorTo;
}

export function findWorkOrder(workorders: WorkOrder[], unit: Pick<Unit, 'tower' | 'floor'> & { unitId?: string }, discipline: Discipline | string): WorkOrder | undefined {
  return workorders.filter((w) => w.discipline === discipline && covers(w, unit)).sort((a, b) => size(a) - size(b))[0];
}

const TRADE_WORDS: [Discipline, RegExp][] = [
  ['plumbing', /(leak|seep|damp|water|stain|drain|trap|pipe|tap|faucet|toilet|shower|ponding|wet)/],
  ['electrical', /(socket|outlet|switch|wiring|light|point|breaker|gfci|mcb|db |earth|electric)/],
  ['structural', /(crack|beam|column|slab|rebar|honeycomb|spall|foundation)/],
  ['mechanical', /(ac |a\/c|hvac|duct|fan|exhaust|lift|elevator|pump|heater|furnace)/],
];

/** The trade the rules read from the words, and the word that decided it (no word: the architectural default). */
export function tradeEvidence(text: string): { discipline: Discipline; word?: string } {
  const t = text.toLowerCase();
  for (const [discipline, re] of TRADE_WORDS) {
    const m = re.exec(t);
    if (m) return { discipline, word: m[1].trim() };
  }
  return { discipline: 'architectural' };
}

/** Guess discipline from the raw text (UI default only; the user can change it). */
export function guessDiscipline(text: string): Discipline {
  return tradeEvidence(text).discipline;
}
