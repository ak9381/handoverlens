import { describe, expect, it } from 'vitest';
import { clockTime, dayDate, dayKey, dayTime, shortTime, zoneOf } from '../static/building/src/clock';

// 11:30 PM in India on Dec 9 is noon the same day in Texas (Central time).
const LATE_IN_INDIA = '2026-12-09T18:00:00Z';

describe('clock times in the property time zone', () => {
  it('a run at 11 PM in India shows Texas daytime', () => {
    expect(clockTime(LATE_IN_INDIA, 'Asia/Kolkata')).toBe('11:30 PM');
    expect(clockTime(LATE_IN_INDIA, 'America/Chicago')).toBe('12:00 PM');
    expect(dayTime('2026-12-09T16:10:00Z', 'America/Chicago')).toBe('Dec 9, 10:10 AM');
  });

  it('the calendar day is the zone day, not the UTC day', () => {
    // 3 AM UTC on Dec 10 is still Dec 9 in Texas.
    expect(dayKey('2026-12-10T03:00:00Z', 'America/Chicago')).toBe('2026-12-09');
    expect(dayDate('2026-12-10T03:00:00Z', 'America/Chicago')).toBe('Dec 9, 2026');
  });

  it('short time drops the date only on the same zone day', () => {
    expect(shortTime('2026-12-09T16:10:00Z', 'America/Chicago', '2026-12-09T22:00:00Z')).toBe('10:10 AM');
    expect(shortTime('2026-12-08T16:10:00Z', 'America/Chicago', '2026-12-09T22:00:00Z')).toBe('Dec 8, 10:10 AM');
  });

  it('no zone or an unknown one falls back to the browser zone instead of failing', () => {
    expect(zoneOf({ timeZone: 'America/Chicago' })).toBe('America/Chicago');
    expect(zoneOf({})).toBeUndefined();
    expect(zoneOf(null)).toBeUndefined();
    expect(clockTime(LATE_IN_INDIA, 'Not/AZone')).toBe(clockTime(LATE_IN_INDIA));
    expect(clockTime(LATE_IN_INDIA, '')).toMatch(/^\d{1,2}:\d{2} [AP]M$/);
  });
});
