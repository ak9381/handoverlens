// The sheet's lenses and filters, worked out in the page from the opening call (and the three first-open reads).
// Pure: tests/sheetMath.test.ts runs it without a browser. One rule (ghosting) used three ways: a unit, a floor, a filter.
import type { UnitTone } from '../../../src/core/unitTone';
import { severityOf } from '../../../src/core/severity';
import { TRADE_NAMES } from '../../../src/core/scope';
import { DONE_STATES } from '../../../src/core/state';
import type { SnagState } from '../../../src/core/types';

type Snag = { issueKey: string; state: SnagState; bucket: 'open' | 'fixing' | 'verified'; discipline: string; source: string; triage?: string; comeback?: true; severity?: 'cosmetic' | 'standard' | 'urgent'; urgent?: true; rawText?: string; waitingOn?: string; rail?: string[] };
type Unit = { unitId: string; floor: number; flat: string; snags: Snag[] };
export type Late = { issueKey: string; unitId: string; daysLate: number };
export type CrewRow = { unitId: string; crewClaimed?: number; crewAllowed?: number; crewOver?: number; status: string; withheldAmount?: number };

export type FilterId = 'all' | 'urgent' | 'standard' | 'cosmetic' | 'overdue' | 'legal' | 'money' | 'rework' | 'owner';
export const FILTER_WORD: Record<FilterId, string> = { all: 'All', urgent: 'Critical', standard: 'Standard', cosmetic: 'Cosmetic', overdue: 'Late', legal: 'Legal flag', money: 'Money held', rework: 'Came back', owner: 'Owner reports' };
/** Sentence words for a filter's count ("3 units have a critical item."). */
const FILTER_SAYS: Record<Exclude<FilterId, 'all'>, string> = { urgent: 'a critical item', standard: 'a standard item', cosmetic: 'a cosmetic item', overdue: 'a late item', legal: 'a legal flag', money: 'money held', rework: 'an item that came back', owner: 'an owner report' };

const live = (s: Snag) => s.triage !== 'rejected';
const open = (s: Snag) => live(s) && !DONE_STATES.includes(s.state);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The re-walk in one sentence: "7 proven, 2 still open, 3 need a look." Need a look: the repair is in and a person
 * checks it now (a step's video, claim or crew on the rail, the after photo, or sign-off). Still open: every other item not done.
 */
export function rewalkLine(units: Unit[]): string {
  const all = units.flatMap((u) => u.snags).filter(live);
  if (!all.length) return '';
  const proven = all.filter((s) => DONE_STATES.includes(s.state)).length;
  // A step on the rail that waits (a video, claim or crew check) is waiting on an engineer, as is the final check.
  const look = all.filter((s) => open(s) && (s.state === 'chain_complete' || !!s.rail?.includes('wait') || /^QA: check/.test(s.waitingOn ?? ''))).length;
  return `${proven} proven, ${all.length - proven - look} still open, ${look} ${look === 1 ? 'needs' : 'need'} a look.`;
}

/** The units a filter keeps solid. trade narrows any filter to the units with an open item of that trade. */
/** keep: the tower's severity filter rule (Severity.tsx severityKeep); the core rule when absent. */
export function filterUnits(units: Unit[], f: FilterId, ctx: { late: Late[]; legalUnits: Set<string>; heldUnits?: Set<string>; trade?: string | null; keep?: (v: 'urgent' | 'standard' | 'cosmetic') => (s: Snag) => boolean }): Set<string> | null {
  if (f === 'all' && !ctx.trade) return null;
  const lateUnits = new Set(ctx.late.map((l) => l.unitId));
  const hit = (u: Unit): boolean => {
    switch (f) {
      case 'all': return true;
      case 'urgent': case 'standard': case 'cosmetic': return u.snags.some((s) => open(s) && (ctx.keep ? ctx.keep(f)(s) : severityOf(s) === f));
      case 'overdue': return lateUnits.has(u.unitId);
      case 'legal': return ctx.legalUnits.has(u.unitId);
      case 'money': return !!ctx.heldUnits?.has(u.unitId);
      case 'rework': return u.snags.some((s) => live(s) && s.comeback);
      case 'owner': return u.snags.some((s) => open(s) && s.source === 'tenant');
    }
  };
  const inTrade = (u: Unit) => !ctx.trade || u.snags.some((s) => open(s) && s.discipline === ctx.trade);
  return new Set(units.filter((u) => hit(u) && inTrade(u)).map((u) => u.unitId));
}

/** "3 units have a critical item." The sentence a filter adds under the lens's own. */
export function filterSentence(f: FilterId, n: number, trade?: string | null): string {
  const t = trade ? ` in ${TRADE_NAMES[trade] ?? trade}` : '';
  if (f === 'all') return `${plural(n, 'unit has', 'units have')} an open item${t}.`;
  return `${plural(n, 'unit has', 'units have')} ${FILTER_SAYS[f]}${t}.`;
}

/** The trades with an open item somewhere on the building, in a stable order. */
export const tradesOf = (units: Unit[]) => [...new Set(units.flatMap((u) => u.snags.filter(open).map((s) => s.discipline)))].sort();

/** Schedule: late units by days late (6 or more is brick, less is ochre), and the sentence with its oldest. */
export function scheduleLens(late: Late[]): { paint: Record<string, UnitTone>; sentence: string } {
  const paint: Record<string, UnitTone> = {};
  for (const l of late) {
    const t: UnitTone = l.daysLate >= 6 ? 'many' : 'some';
    if (paint[l.unitId] !== 'many') paint[l.unitId] = t;
  }
  if (!late.length) return { paint, sentence: 'No item is late.' };
  const oldest = Math.max(...late.map((l) => l.daysLate));
  return { paint, sentence: `${plural(late.length, 'item is', 'items are')} late, the oldest by ${plural(oldest, 'day')}.` };
}

/** Owners: units with an owner report open; brick where the owner says a fix did not hold. */
export function ownersLens(units: Unit[]): { paint: Record<string, UnitTone>; sentence: string } {
  const paint: Record<string, UnitTone> = {};
  let n = 0;
  let back = 0;
  for (const u of units) {
    const mine = u.snags.filter((s) => open(s) && s.source === 'tenant');
    if (!mine.length) continue;
    n += mine.length;
    const didNotHold = mine.filter((s) => s.comeback).length;
    back += didNotHold;
    paint[u.unitId] = didNotHold ? 'many' : 'some';
  }
  if (!n) return { paint, sentence: 'No owner report is open.' };
  return { paint, sentence: `${plural(n, 'owner report is', 'owner reports are')} open${back ? `, ${back} ${back === 1 ? 'says' : 'say'} a fix did not hold` : ''}.` };
}

/** Crew (the bill's crew rows, one read): brick where a claim is over what the step allows and not accepted; ochre
 * where an accepted claim still holds money until its crew evidence is reviewed. */
export function crewLens(rows: CrewRow[], flatOf: (unitId: string) => string): { paint: Record<string, UnitTone>; sentence: string; held: Set<string> } {
  const paint: Record<string, UnitTone> = {};
  const held = new Set<string>();
  let worst: CrewRow | undefined;
  for (const r of rows) {
    // Money held: a claim that waits on an engineer or was sent back, or dollars the bill withholds.
    if ((r.withheldAmount ?? 0) > 0 || r.status === 'waiting' || r.status === 'sent_back') held.add(r.unitId);
    if ((r.crewOver ?? 0) > 0 && r.status !== 'accepted') {
      paint[r.unitId] = 'many';
      if (!worst || (r.crewOver ?? 0) > (worst.crewOver ?? 0)) worst = r;
    } else if (r.status === 'accepted' && (r.withheldAmount ?? 0) > 0 && paint[r.unitId] !== 'many') paint[r.unitId] = 'some';
  }
  if (!worst) return { paint, held, sentence: 'No crew claim is over what its step allows.' };
  return { paint, held, sentence: `Unit ${flatOf(worst.unitId)} claims ${plural(worst.crewClaimed ?? 0, 'crew', 'crew')} where the step allows ${worst.crewAllowed ?? 0}.` };
}

/** A floor, added up: open items by state, items that came back, items late, units with a legal flag. */
export function floorSums<U extends Unit>(units: U[], floor: number, late: Late[], legalUnits: Set<string>) {
  const here = units.filter((u) => u.floor === floor);
  const items = here.flatMap((u) => u.snags.filter(live));
  const n = (b: Snag['bucket']) => items.filter((s) => s.bucket === b && !DONE_STATES.includes(s.state)).length;
  return {
    units: here,
    open: n('open'),
    fixing: n('fixing'),
    proven: items.filter((s) => DONE_STATES.includes(s.state) || s.bucket === 'verified').length,
    back: items.filter((s) => s.comeback).length,
    late: late.filter((l) => here.some((u) => u.unitId === l.unitId)).length,
    legal: here.filter((u) => legalUnits.has(u.unitId)).length,
  };
}

/** "Floor 14 has 3 open items and $960 held." */
export function floorSentence(floor: number, sums: { open: number; fixing: number }, held?: string): string {
  const left = sums.open + sums.fixing;
  if (!left && !held) return `Floor ${floor} has no open item.`;
  return `Floor ${floor} has ${plural(left, 'open item')}${held ? ` and ${held} held` : ''}.`;
}
