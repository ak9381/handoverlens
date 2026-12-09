// Clock times and dates in the property's own time zone (the rules pack's IANA zone, e.g. America/Chicago), so a
// step photo taken at 10 AM in Texas reads 10 AM to a reviewer in India too. With no zone, the browser's zone.
// Pure functions with no imports: tests/uiClock.test.ts runs them without a browser.

/** The zone a view's rules summary carries, when it carries one. */
export const zoneOf = (rules?: { timeZone?: string } | null): string | undefined => rules?.timeZone || undefined;

/** Intl options with the zone added, or without it when the zone is missing or not one Intl knows. */
function withZone(opts: Intl.DateTimeFormatOptions, timeZone?: string): Intl.DateTimeFormatOptions {
  if (!timeZone) return opts;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return { ...opts, timeZone };
  } catch {
    // An unknown zone name: fall back to the browser's zone rather than break the screen.
    return opts;
  }
}

// Some ICU versions put a narrow no-break space before AM/PM: a plain space reads and matches the same everywhere.
const fmt = (iso: string, opts: Intl.DateTimeFormatOptions, timeZone?: string, locale = 'en-US') => new Intl.DateTimeFormat(locale, withZone(opts, timeZone)).format(new Date(iso)).replace(/[  ]/g, ' ');

/** "2:14 PM" */
export const clockTime = (iso: string, timeZone?: string) => fmt(iso, { hour: 'numeric', minute: '2-digit' }, timeZone);

/** "Dec 6, 2:14 PM" */
export const dayTime = (iso: string, timeZone?: string) => fmt(iso, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }, timeZone);

/** "Dec 6, 2026" */
export const dayDate = (iso: string, timeZone?: string, locale?: string) => fmt(iso, { month: 'short', day: 'numeric', year: 'numeric' }, timeZone, locale);

/** The calendar day an instant falls on in the zone, as YYYY-MM-DD. */
export const dayKey = (iso: string, timeZone?: string) => fmt(iso, { year: 'numeric', month: '2-digit', day: '2-digit' }, timeZone, 'en-CA');

/** "2:14 PM" when it is the same day as now in the zone, else "Dec 6, 2:14 PM". */
export function shortTime(iso: string, timeZone?: string, now: string = new Date().toISOString()): string {
  return dayKey(iso, timeZone) === dayKey(now, timeZone) ? clockTime(iso, timeZone) : dayTime(iso, timeZone);
}
