// The QA walk checklist (owner, 7 Dec: "QA does a check through with a checklist which we should provide as well").
// A unit's rooms come from its type in the property book; each room gets the standard check points for its kind.
// QA marks each point Pass, Fail (which raises a punch item there) or Not checked. Pure TypeScript, no Forge imports.
import type { Discipline } from './types';

export type WalkMark = 'pass' | 'fail' | 'none';
export const WALK_MARKS: WalkMark[] = ['pass', 'fail', 'none'];
/** id: stable per room kind, so a saved mark still finds its point after the words change. */
export type CheckPoint = { id: string; name: string; discipline: Discipline };
export type PointMark = { mark: WalkMark; by: string; at: string; issueKey?: string };
/** One finished walk on the unit's details: who, when and the counts. */
export type WalkDone = { by: string; at: string; pass: number; fail: number; none: number; failed?: string[] };
/** Stored per unit. marks: room, then point id. walks: each finished walk, newest last. */
export type WalkRecord = { unitId: string; startedBy?: string; startedAt?: string; marks: Record<string, Record<string, PointMark>>; walks: WalkDone[] };
export type WalkRoom = { room: string; points: (CheckPoint & { mark?: WalkMark; issueKey?: string })[]; checked: number; failed: number };

const p = (id: string, name: string, discipline: Discipline): CheckPoint => ({ id, name, discipline });
const WALLS = p('walls', 'Walls and paint', 'architectural');
const CEILING = p('ceiling', 'Ceiling', 'architectural');
const FLOOR = p('floor', 'Floor', 'architectural');
const DOOR = p('door', 'Door and hardware', 'architectural');
const WINDOW = p('window', 'Window and seal', 'architectural');
const POWER = p('power', 'Outlets and switches', 'electrical');
const LIGHT = p('light', 'Light fixture', 'electrical');
const GFCI = p('gfci', 'GFCI outlets', 'electrical');
const FAUCET = p('faucet', 'Sink and faucet', 'plumbing');
const AIR = p('air', 'Air vent', 'mechanical');

/** First match wins: a "Bath 1" is a bath, a "Bedroom 2" a bedroom. Anything else gets the general points. */
const KINDS: [RegExp, CheckPoint[]][] = [
  [/bath|powder|toilet|wc|shower/i, [p('toilet', 'Toilet', 'plumbing'), FAUCET, p('shower', 'Shower or tub and grout', 'plumbing'), p('fan', 'Exhaust fan', 'mechanical'), GFCI, p('tile', 'Floor tile', 'architectural'), WALLS, DOOR]],
  [/kitchen/i, [p('cabinets', 'Cabinets and doors', 'architectural'), p('counter', 'Countertop and backsplash', 'architectural'), FAUCET, p('appliances', 'Appliances', 'electrical'), GFCI, p('hood', 'Range hood', 'mechanical'), FLOOR, WALLS]],
  [/laundry|utility/i, [p('hookups', 'Washer hookups and drain', 'plumbing'), p('dryer', 'Dryer vent', 'mechanical'), POWER, FLOOR, WALLS]],
  [/bed/i, [WALLS, CEILING, FLOOR, DOOR, WINDOW, p('closet', 'Closet', 'architectural'), POWER, AIR]],
  [/balcony|patio|terrace|deck/i, [p('railing', 'Railing', 'structural'), p('drain', 'Floor and drain', 'plumbing'), p('slider', 'Door and seal', 'architectural'), LIGHT]],
  [/garage|parking/i, [p('opener', 'Garage door and opener', 'electrical'), p('slab', 'Floor slab', 'structural'), POWER, WALLS]],
  [/exterior|roof|facade/i, [p('siding', 'Siding and trim', 'architectural'), p('gutters', 'Gutters and downspouts', 'plumbing'), p('walkway', 'Walkway and steps', 'structural'), LIGHT]],
];
const GENERAL: CheckPoint[] = [WALLS, CEILING, FLOOR, DOOR, WINDOW, POWER, LIGHT, AIR];

export function checkPointsFor(room: string): CheckPoint[] {
  return KINDS.find(([re]) => re.test(room))?.[1] ?? GENERAL;
}

/** The walk as the screen shows it: each room with its points, their marks, and how many are checked or failed. */
export function walkRooms(rooms: string[], rec?: WalkRecord): WalkRoom[] {
  return rooms.map((room) => {
    const marks = rec?.marks[room] ?? {};
    const points = checkPointsFor(room).map((cp) => ({ ...cp, ...(marks[cp.id] ? { mark: marks[cp.id].mark, ...(marks[cp.id].issueKey ? { issueKey: marks[cp.id].issueKey } : {}) } : {}) }));
    return { room, points, checked: points.filter((x) => x.mark === 'pass' || x.mark === 'fail').length, failed: points.filter((x) => x.mark === 'fail').length };
  });
}

/** Counts for a finished walk. A point never marked counts as not checked. */
export function walkCounts(rooms: WalkRoom[]): { pass: number; fail: number; none: number } {
  const all = rooms.flatMap((r) => r.points);
  const pass = all.filter((x) => x.mark === 'pass').length;
  const fail = all.filter((x) => x.mark === 'fail').length;
  return { pass, fail, none: all.length - pass - fail };
}

/** The punch item's words for a failed point: the place and point first, then what QA typed. */
export function failWords(room: string, point: CheckPoint, words: string): string {
  const said = words.replace(/\s+/g, ' ').trim();
  return `${point.name} in ${room} failed the QA walk${said ? `: ${said}` : '.'}`;
}
