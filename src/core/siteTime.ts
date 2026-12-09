// Wall-clock time at the site, in the rules pack's IANA time zone. Pure, no Forge imports.
// Seeded work and sample clocks fall in site hours there, so a Texas demo never shows proof stamped at night.

/** Site hours: work, musters and store issues happen from 7 AM to before 5 PM local time. */
export const SITE_OPEN_HOUR = 7;
export const SITE_CLOSE_HOUR = 17;

type Parts = { y: number; m: number; d: number; hour: number; minute: number; weekday: number };

/** The local date and time at the site for an instant. */
export function localParts(ms: number, timeZone: string): Parts {
  const f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const get = (parts: Intl.DateTimeFormatPart[], t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const parts = f.formatToParts(new Date(ms));
  const y = get(parts, 'year');
  const m = get(parts, 'month');
  const d = get(parts, 'day');
  return { y, m, d, hour: get(parts, 'hour') % 24, minute: get(parts, 'minute'), weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** Minutes the zone is ahead of UTC at an instant (Chicago in winter: -360). */
function offsetMin(ms: number, timeZone: string): number {
  const p = localParts(ms, timeZone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute);
  return Math.round((asUtc - Math.floor(ms / 60_000) * 60_000) / 60_000);
}

/** The instant of hour:minute local time on the site day that holds ms, moved by dayShift days. Daylight saving safe. */
export function atLocal(ms: number, timeZone: string, hour: number, minute = 0, dayShift = 0): number {
  const p = localParts(ms, timeZone);
  const wall = Date.UTC(p.y, p.m - 1, p.d + dayShift, hour, minute);
  let t = wall - offsetMin(wall, timeZone) * 60_000;
  const again = wall - offsetMin(t, timeZone) * 60_000;
  if (again !== t) t = again;
  return t;
}

/** Local hour of an instant as a fraction (2:30 PM is 14.5). */
export function localHour(ms: number, timeZone: string): number {
  const p = localParts(ms, timeZone);
  return p.hour + p.minute / 60;
}

/** Inside site hours (7 AM to before 5 PM local)? */
export function inSiteHours(ms: number, timeZone: string): boolean {
  const h = localHour(ms, timeZone);
  return h >= SITE_OPEN_HOUR && h < SITE_CLOSE_HOUR;
}

/**
 * The latest instant at or before ms that falls in site hours on a working day (Monday to Saturday): ms itself when it
 * does, else 4:30 PM on the last working day before it.
 */
export function lastSiteTime(ms: number, timeZone: string): number {
  if (inSiteHours(ms, timeZone) && localParts(ms, timeZone).weekday !== 0) return ms;
  const before = localHour(ms, timeZone) < SITE_OPEN_HOUR || localParts(ms, timeZone).weekday === 0;
  let t = atLocal(ms, timeZone, SITE_CLOSE_HOUR - 1, 30, before ? -1 : 0);
  while (localParts(t, timeZone).weekday === 0) t = atLocal(t, timeZone, SITE_CLOSE_HOUR - 1, 30, -1);
  return t;
}

/**
 * A clock for sample data and the in-browser preview: real time pressed into the site's working hours. Each local day's
 * 24 hours map onto 7 AM to 5 PM of the same day, so it never runs backwards across reloads and never shows night work.
 */
export function siteClock(timeZone: string, realNow: () => number = Date.now): () => string {
  return () => {
    const ms = realNow();
    const midnight = atLocal(ms, timeZone, 0, 0);
    const nextMidnight = atLocal(ms, timeZone, 0, 0, 1);
    const frac = (ms - midnight) / (nextMidnight - midnight);
    const open = atLocal(ms, timeZone, SITE_OPEN_HOUR);
    const close = atLocal(ms, timeZone, SITE_CLOSE_HOUR);
    return new Date(open + Math.floor(frac * (close - open))).toISOString();
  };
}
