// Seeded proof never reads as night work: every seeded time is in site hours in the property's time zone, a repair
// spreads over days, and the 24 h ponding test runs its full day before the next step.
import { describe, expect, it } from 'vitest';
import { atLocal, inSiteHours, lastSiteTime, localParts, siteClock } from '../src/core/siteTime';
import { SEED_SNAGS } from '../src/seed/demodev';
import { makeService } from './helpers';

const TZ = 'America/Chicago';
const admin = { accountId: 'akash' };

describe('site time', () => {
  it('8 AM in Austin is 14:00 UTC in winter and 13:00 UTC in summer', () => {
    expect(new Date(atLocal(Date.parse('2026-12-09T20:00:00Z'), TZ, 8)).toISOString()).toBe('2026-12-09T14:00:00.000Z');
    expect(new Date(atLocal(Date.parse('2026-07-09T20:00:00Z'), TZ, 8)).toISOString()).toBe('2026-07-09T13:00:00.000Z');
  });
  it('the latest site time before a night or a Sunday is 4:30 PM on the last working day', () => {
    // Sun 6 Dec 2026, 00:00 Chicago: back to Sat 5 Dec, 4:30 PM.
    expect(new Date(lastSiteTime(Date.parse('2026-12-06T06:00:00Z'), TZ)).toISOString()).toBe('2026-12-05T22:30:00.000Z');
    // Wed 9 Dec, 10 PM Chicago: the same day at 4:30 PM.
    expect(new Date(lastSiteTime(Date.parse('2026-12-10T04:00:00Z'), TZ)).toISOString()).toBe('2026-12-09T22:30:00.000Z');
    // In hours already: unchanged.
    expect(lastSiteTime(Date.parse('2026-12-09T17:00:00Z'), TZ)).toBe(Date.parse('2026-12-09T17:00:00Z'));
  });
  it('the preview clock keeps any real time inside 7 AM to 5 PM of the same site day, and never runs backwards', () => {
    let real = Date.parse('2026-12-09T04:00:00Z'); // 10 PM Chicago on 8 Dec
    const clock = siteClock(TZ, () => real);
    let prev = '';
    for (let i = 0; i < 48; i++) {
      const t = clock();
      expect(inSiteHours(Date.parse(t), TZ)).toBe(true);
      expect(t > prev).toBe(true);
      prev = t;
      real += 30 * 60_000;
    }
  });
});

describe('seeded demo times', () => {
  async function seeded() {
    const m = makeService(); // its clock starts at midnight Chicago time, the worst case for "an hour ago"
    await m.svc.seedDemo(admin, {});
    return m;
  }

  it('every seeded time on every item is in site hours in Texas time, never on a Sunday', async () => {
    const m = await seeded();
    const times: [string, string][] = [];
    for (const sn of await m.store.listSnags()) {
      const add = (what: string, t?: string) => t && times.push([`${sn.issueKey} ${what}`, t]);
      add('raised', sn.raisedAt);
      add('signed', sn.signedAt);
      const rca = await m.store.getRca(sn.issueKey);
      add('cause', rca?.recordedAt);
      add('cause confirmed', rca?.confirmedAt);
      add('plan approved', (await m.store.getPlan(sn.issueKey))?.approvedAt);
      for (const r of await m.store.listRecords(sn.issueKey)) {
        add(`step ${r.seq}`, r.recordedAt);
        add(`step ${r.seq} photo`, r.capturedAt);
        add(`step ${r.seq} witness`, r.witnessAt);
        add(`step ${r.seq} crew count`, r.headcountAt);
      }
    }
    let musters = 0;
    for (const w of await m.store.listWorkOrders()) for (const mu of await m.store.listMusters(w.woId)) musters += times.push([`muster ${mu.key}`, mu.recordedAt]) ? 1 : 0;
    expect(musters).toBeGreaterThan(3);
    expect(times.length).toBeGreaterThan(100);
    const bad = times.filter(([, t]) => !inSiteHours(Date.parse(t), TZ) || localParts(Date.parse(t), TZ).weekday === 0);
    expect(bad).toEqual([]);
  });

  it('a full repair spreads over several days, and the ponding test runs 24 h before the next step', async () => {
    const m = await seeded();
    const i = SEED_SNAGS.findIndex((s) => s.claim?.seen !== undefined);
    const recs = (await m.store.listRecords(`HL-${i + 1}`)).sort((a, b) => a.seq - b.seq);
    expect(recs).toHaveLength(8);
    const days = new Set(recs.map((r) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(r.recordedAt))));
    expect(days.size).toBeGreaterThanOrEqual(3);
    const at = (seq: number) => Date.parse(recs.find((r) => r.seq === seq)!.recordedAt);
    expect(at(8) - at(7)).toBeGreaterThanOrEqual(24 * 3600_000);
    // The pressure test is a held test: its reading is the drop from 100 psi over 15 min, inside the allowed 1.5 psi.
    expect(recs.find((r) => r.seq === 5)).toMatchObject({ reading: 0.6, readingUnit: 'psi drop' });
    expect(at(6) - at(5)).toBeGreaterThanOrEqual(2 * 3600_000);
    // Steps are in order and no two share a minute.
    expect(new Set(recs.map((r) => r.recordedAt.slice(0, 16))).size).toBe(8);
  });
});
