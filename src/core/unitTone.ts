// One color per unit on the dashboard tower, from its punch items. Rules, not a model: the same items always give the
// same color, on the 3D tower and on the flat grid that stands in for it.
//   clear (white): no punch items, or not inspected yet
//   fixed (green): at least one item, and every item proven (signed, closed, no defect or a duplicate)
//   some (yellow): work left but not many open: some open and some proven, 1 or 2 open, or only being fixed
//   many (red): 3 or more open, or any urgent or hazard item open
// "Open" is the app's one meaning (state.ts STATUS_WORD, decisions.md 15 Dec): reported and not started. A comeback
// (an item the owner said is not fixed) counts as open until it is proven again.
import type { SnagState } from './types';
import { DONE_STATES, OPEN_STATES } from './state';
import { isHazard } from './hazard';

export type UnitTone = 'clear' | 'fixed' | 'some' | 'many';
/** This many open items or more turn a unit red. */
export const MANY_OPEN = 3;

export type ToneItem = { state: SnagState; urgent?: boolean; rawText?: string; comeback?: boolean; duplicate?: boolean };
export type ToneCounts = { tone: UnitTone; open: number; fixing: number; proven: number };

const proven = (i: ToneItem) => i.duplicate === true || DONE_STATES.includes(i.state);
/** Open: not started, or a comeback that is not proven again. */
export const isOpenItem = (i: ToneItem) => !proven(i) && (OPEN_STATES.includes(i.state) || i.comeback === true);
const urgent = (i: ToneItem) => i.urgent === true || (!!i.rawText && isHazard(i.rawText));

export function unitTone(items: ToneItem[]): ToneCounts {
  const open = items.filter(isOpenItem);
  const done = items.filter(proven).length;
  const counts = { open: open.length, fixing: items.length - open.length - done, proven: done };
  if (!items.length) return { tone: 'clear', ...counts };
  if (done === items.length) return { tone: 'fixed', ...counts };
  if (open.length >= MANY_OPEN || open.some(urgent)) return { tone: 'many', ...counts };
  return { tone: 'some', ...counts };
}

export const TONE_LABEL: Record<UnitTone, string> = { clear: 'No issues', fixed: 'All fixed', some: 'Some open', many: 'Many open' };

/** The one hover line: "Unit 1204: 2 open, 3 proven, 1 waiting on you". Zero counts are left out. */
export function unitLine(flat: string, c: Omit<ToneCounts, 'tone'>, waitingOnYou = 0): string {
  const parts = [c.open && `${c.open} open`, c.fixing && `${c.fixing} being fixed`, c.proven && `${c.proven} proven`, waitingOnYou && `${waitingOnYou} waiting on you`].filter(Boolean);
  const name = /^\d/.test(flat) ? `Unit ${flat}` : flat;
  return `${name}: ${parts.length ? parts.join(', ') : 'no punch items'}`;
}

/** Whose move an item's waiting line names ("QA: confirm cause" is QA's). The role words are the service's own. */
const WAIT_ROLE: Record<string, string> = { qa: 'QA', approver: 'approver', witness: 'witness', contractor: 'contractor' };
export const waitsOn = (waitingOn: string, role: string | null | undefined) => !!role && !!WAIT_ROLE[role] && waitingOn.startsWith(`${WAIT_ROLE[role]}:`);
