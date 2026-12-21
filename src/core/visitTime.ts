// The crew's proposed visit to a home (lane H: F14, F15): a day and time picked on the site's own clock, set against
// the checked work-hours rule, and the owner's answer. Pure, no Forge imports.
import type { Hours } from './legalTypes';

/** "2026-12-22T09:30", as a time picker gives it, on the site's clock. */
export const VISIT_AT = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;
export type VisitAnswer = 'suits' | 'another';
export type VisitReply = { answer: VisitAnswer; at: string };
/** Stored beside the item (meta visit:<key>; the snag entity's fields are fixed by the manifest): the picked time and the answer. */
export type VisitMeta = { at?: string; reply?: VisitReply };
export const visitKey = (issueKey: string) => `visit:${issueKey}`;

export const validVisit = (at: unknown): at is string => typeof at === 'string' && VISIT_AT.test(at) && !Number.isNaN(Date.parse(`${at}:00Z`));

/** Inside the hours: a working day (1 = Monday, 7 or 0 = Sunday) and from <= time < to. Undefined with no rule or no time. */
export function inHours(at: string | undefined, h: Hours | undefined): boolean | undefined {
  if (!h || !validVisit(at)) return undefined;
  const wd = new Date(`${at.slice(0, 10)}T12:00:00Z`).getUTCDay();
  const day = wd === 0 ? 7 : wd;
  const working = h.days.includes(day) || (day === 7 && h.days.includes(0));
  const hhmm = at.slice(11, 16);
  return working && hhmm >= h.from && hhmm < h.to;
}

/** "Tue, Dec 22, 9:30 AM" for the owner's portal comment and the trail. */
export function visitWords(at: string): string {
  const d = new Date(`${at}:00Z`);
  return d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}
