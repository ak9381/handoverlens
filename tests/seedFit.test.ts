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
