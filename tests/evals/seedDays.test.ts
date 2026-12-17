import { describe, expect, it, vi, afterEach } from 'vitest';
import { freshSite, site } from './harness';

// The demo's crew story needs HL-10 step 6 alone on its site day: the headcount there is the one the bill compares.
// Seeded times move with the weekday (Sundays are skipped), so check a whole week of "today"s, morning and evening.
describe('seeded crew days', () => {
  afterEach(() => vi.useRealTimers());
  const week = [14, 15, 16, 17, 18, 19, 20].flatMap((d) => [`2026-12-${d}T15:00:00Z`, `2026-12-${d}T23:30:00Z`]);
  it.each(week)('on %s no other WO-113 crew record shares the HL-10 step 6 day', async (now) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(now));
    await freshSite();
    const keys = (await site.store.getSettings()).seedKeys ?? [];
    const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date(iso));
    const rows: [string, number, string][] = [];
    for (const k of keys) {
      if ((await site.store.getSnag(k))?.woId !== 'WO-113') continue;
      for (const r of await site.store.listRecords(k)) if (r.crew !== undefined && !r.superseded) rows.push([k, r.seq, day(r.recordedAt)]);
    }
    const story = rows.find(([k, seq]) => k === 'HL-10' && seq === 6)!;
    expect(rows.filter(([k, seq, d]) => d === story[2] && !(k === 'HL-10' && seq === 6))).toEqual([]);
  }, 30_000);
});
