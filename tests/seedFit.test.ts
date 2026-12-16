// The seed's words, photos and plans agree (live 15 Dec: "Balcony drain slow" got the shower leak plan, "Remove the
// tile around the water stain"). Every seeded plan is MS-WP-03 (a leak repair) or MS-EL-02 (moving a point).
import { describe, expect, it } from 'vitest';
import { PROCEDURES, SEED_SNAGS } from '../src/seed/demodev';
import { scoreProcedure } from '../src/core/procedure';
import { isHazard } from '../src/core/hazard';
import { seedPhotoKey, seedSampleUrl } from '../src/seed/illustrations';

const SIGNS: Record<string, RegExp> = { 'MS-WP-03': /leak|stain|seep|wet|damp/i, 'MS-EL-02': /outlet|switch|light box/i };

describe('seeded items fit the plan they get', () => {
  const planned = SEED_SNAGS.filter((s) => s.target !== 'raised' || s.wow);
  it.each(planned.map((s) => [s.rawText, s] as const))('%s', (_, s) => {
    const proc = PROCEDURES.find((p) => p.discipline === s.discipline);
    expect(proc, 'a planned item needs a procedure for its trade').toBeDefined();
    expect(s.rawText).toMatch(SIGNS[proc!.procedureId]);
    // The same match a live item gets: the procedure scores, so the plan would be found for these words too.
    expect(scoreProcedure(`${s.rawText} ${s.room}`, proc!, s.discipline)).toBeGreaterThan(0);
  });
});

describe('a seeded raise photo shows the stain, whatever the words name', () => {
  it('"Leak at the shower valve inside the wall" raises with the wall stain, not the opened pipe', () => {
    expect(seedSampleUrl(seedPhotoKey('HL-10', 'raised', 'a'), 'Leak at the shower valve inside the wall, wall wet outside the bath')).toBe('./seed/damp.jpg');
    // Steps still pick by their own names.
    expect(seedSampleUrl(seedPhotoKey('HL-10', 3, 'a'), 'Open up and photograph the leak source')).toBe('./seed/pipe.jpg');
  });
});

describe('seeded words trip the hazard rule only where the seed means it', () => {
  it('only electrical seed items read as a hazard (15 Dec: "drain leaking at the outlet" turned a unit red)', () => {
    const hazards = SEED_SNAGS.filter((s) => isHazard(s.rawText)).map((s) => `${s.discipline}: ${s.rawText}`);
    expect(hazards.filter((h) => !h.startsWith('electrical'))).toEqual([]);
  });
});

// Live 16 Dec (HL-49, a fresh HL-22): the seeded phone capture was a ceiling stain, but its step 8 read "Lay the mortar
// bed, retile, grout" and its clip showed a stained wall beside a tub. The capture is one wet-area wall stain now.
describe('the seeded phone capture: words, photos, steps and clip agree', () => {
  const caps = SEED_SNAGS.filter((s) => s.phone);
  it('there is one, a tub-wall stain that MS-WP-03 covers, with nothing about a ceiling', () => {
    expect(caps).toHaveLength(1);
    const [c] = caps;
    const words = [c.rawText, c.phone!.seen, ...c.phone!.answers.flatMap((x) => [x.q, x.a])].join(' ');
    expect(words).not.toMatch(/ceiling/i);
    // The clip (clip-sample.mp4) is a damp wall beside a tub: the words say so.
    expect(c.rawText).toMatch(/wall beside the tub/);
    expect(c.phone!.seen).toMatch(/wall beside the tub/);
    const proc = PROCEDURES.find((p) => p.discipline === c.discipline)!;
    expect(proc.procedureId).toBe('MS-WP-03');
    expect(scoreProcedure(`${c.rawText} ${c.room}`, proc, c.discipline)).toBeGreaterThan(0);
    // Step 8 retiles: the item is tile in a wet area, and the answers end in a full stop (no cut sentence).
    expect(proc.steps[7].name).toMatch(/retile/);
    expect(c.rawText).toMatch(/tub|shower/);
    for (const x of c.phone!.answers) expect(x.a).toMatch(/[.?]$/);
  });
  it('its photos are set i, the tub wall: the stain at raise, the wall opened at the valve, and the retiled tub', () => {
    const [c] = caps;
    expect(c.photoSet).toBe('i');
    expect(seedSampleUrl(seedPhotoKey('HL-21', 'raised', c.photoSet), c.rawText)).toBe('./seed/damp-i.jpg');
    expect(seedSampleUrl(seedPhotoKey('HL-21', 3, c.photoSet), 'Open up and photograph the leak source')).toBe('./seed/pipe-i.jpg');
    expect(seedSampleUrl(seedPhotoKey('HL-21', 8, c.photoSet), 'Lay the mortar bed, retile, grout, photograph the finished area')).toBe('./seed/tiles-i.jpg');
  });
});

// 17 Dec competitor re-score: the story item's sample AI line said "Cannot tell" (its last photo was the finished floor),
// and the owner of 1204 saw a clean shower as "Reported" beside a torn-open wall as "Latest repair photo".
import { HandoverService } from '../src/service/service';
import { FakeConfluence, FakeJira, FakeJiraAdmin, MemoryStore } from '../src/service/memory';
import { seedRaiseSpot } from '../src/seed/illustrations';

describe('the demo story photos say what they show', () => {
  const site = async () => {
    const svc = new HandoverService({ store: new MemoryStore(), jira: new FakeJira('HL'), confluence: new FakeConfluence(), jiraAdmin: new FakeJiraAdmin(), now: () => '2026-12-15T15:00:00.000Z' });
    const me = { accountId: 'akash' };
    expect((await svc.seedDemo(me, {})).ok).toBe(true);
    return { svc, me };
  };

  it("HL-10's sample pair is the tub wall stained, then the same wall finished: the sample reads Looks fixed about that wall", () => {
    const i = SEED_SNAGS.findIndex((s) => s.claim?.seen !== undefined);
    const s = SEED_SNAGS[i];
    expect(s.sampleCompare).toMatchObject({ verdict: 'looks_fixed' });
    expect(s.sampleCompare!.sentence).toMatch(/wall beside the tub/);
    // Raise: the stained wall (damp.jpg). Step 8, "photograph the finished area": the same wall, dry (tiles.jpg).
    expect(seedSampleUrl(seedPhotoKey('HL-10', 'raised', s.photoSet), s.rawText)).toBe('./seed/damp.jpg');
    expect(seedSampleUrl(seedPhotoKey('HL-10', 8, s.photoSet), PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!.steps[7].name)).toBe('./seed/tiles.jpg');
  });

  it("1204's owner sees the leak ringed as Reported, and the opened wall labelled as work in progress", async () => {
    const { svc, me } = await site();
    expect((await svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' })).ok).toBe(true);
    const v = await svc.tenantView(me);
    if (!v.ok) throw new Error(JSON.stringify(v));
    const ba = v.data.snags.find((x) => x.beforeAfter)?.beforeAfter;
    expect(ba?.before).toMatchObject({ label: 'Reported', spot: { x: 0.58, y: 0.5 } });
    expect(ba?.before.photoKey && seedRaiseSpot(ba.before.photoKey)).toEqual({ x: 0.58, y: 0.5 });
    expect(ba?.after.label).toBe('Work in progress, step 2 of 8');
  });
});
