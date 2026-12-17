// The seed's words, photos and plans agree (live 15 Dec: "Balcony drain slow" got the shower leak plan, "Remove the
// tile around the water stain"). Every seeded plan is MS-WP-03 (a leak repair) or MS-EL-02 (moving a point).
import { describe, expect, it } from 'vitest';
import { PROCEDURES, SEED_SNAGS } from '../src/seed/demodev';
import { scoreProcedure } from '../src/core/procedure';
import { isHazard } from '../src/core/hazard';
import { seedPhotoKey, seedSampleUrl } from '../src/seed/illustrations';
import { DEMO_HOA, DEMO_SUBCONTRACT } from '../src/seed/legalPages';
import { parseSiteRulesPage, renderSiteRulesPage } from '../src/core/legalPage';
import { checkStep, legalRules } from '../src/core/legal';
import { RULES } from '../src/core/rules';
import { procedure } from './helpers';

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
    // The step count is said once, under the card (2 of 8 steps done); the slider says what the photo is.
    expect(ba?.after.label).toBe('Work in progress');
  });
});

// Live 17 Dec (HL-48, a fresh HL-21): the Before photo's red ring circled the inside of the tub, not the stain on the wall.
// Each seeded photo that carries a ring has its defect measured here by eye, as fractions of the photo (x0..x1, y0..y1);
// every ring the seed draws must land inside its photo's box. A ring on a photo with no box fails: measure it first.
describe('every seeded ring sits on the defect in its photo', () => {
  const DEFECT: Record<string, [number, number, number, number]> = {
    './seed/damp.jpg': [0.12, 0.5, 0.25, 0.85], // the stain on the wall left of the tub
    './seed/tiles.jpg': [0.05, 0.5, 0.2, 0.9], // the same wall, repainted: where the stain was
    './seed/damp-c.jpg': [0.47, 0.75, 0.72, 0.93], // the stain along the baseboard
    './seed/gauge-c.jpg': [0.48, 0.77, 0.4, 0.88], // the wall cut open at the stain
    './seed/damp-d.jpg': [0.48, 0.68, 0.38, 0.6], // the stain at the column base by the shower
    './seed/damp-i.jpg': [0.55, 0.72, 0.4, 0.77], // the stain on the wall right of the tub, by the meter
  };
  const wp = PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!;
  const rings: [string, string, { x: number; y: number }][] = [];
  SEED_SNAGS.forEach((s, i) => {
    if (!s.photoSet) return;
    const raise = seedSampleUrl(seedPhotoKey(`HL-${i + 1}`, 'raised', s.photoSet), s.rawText)!;
    // A phone capture's pin is a point on its raise photo (core/compare.ts raiseSpot).
    if (s.phone) rings.push([`${s.unitId} phone pin`, raise, { x: s.pinX ?? -1, y: s.pinY ?? -1 }]);
    const set = seedRaiseSpot(seedPhotoKey(`HL-${i + 1}`, 'raised', s.photoSet));
    if (set) rings.push([`${s.unitId} set ${s.photoSet} raise spot`, raise, set]);
    const spots = s.sampleCompare?.spots;
    if (spots?.before) rings.push([`${s.unitId} sample before`, raise, spots.before]);
    if (spots?.after) {
      // The sample's after photo is the item's last recorded step.
      const last = s.recorded ?? wp.steps.length;
      rings.push([`${s.unitId} sample after`, seedSampleUrl(seedPhotoKey(`HL-${i + 1}`, last, s.photoSet), wp.steps[last - 1].name)!, spots.after]);
    }
  });
  it('the seed draws rings', () => expect(rings.length).toBeGreaterThanOrEqual(6));
  it.each(rings)('%s on %s', (_, photo, p) => {
    const box = DEFECT[photo];
    expect(box, `no measured defect box for ${photo}`).toBeDefined();
    const [x0, x1, y0, y1] = box;
    expect(p.x).toBeGreaterThanOrEqual(x0);
    expect(p.x).toBeLessThanOrEqual(x1);
    expect(p.y).toBeGreaterThanOrEqual(y0);
    expect(p.y).toBeLessThanOrEqual(y1);
  });
});

// The legal agent's demo (Task 8): the seeded procedure pages meet the seeded site rules pages, so the first live read
// after the pins raises no procedure flag. Clause 11.3 (ponding test at least 24 h) is the one step clause; MS-WP-03
// step 7 holds 24 h, so a Done hold can only come from an edit to the page.
describe('the seeded procedures meet the seeded site rules', () => {
  const pinned = [DEMO_HOA, DEMO_SUBCONTRACT].map((d, i) => {
    const r = parseSiteRulesPage(renderSiteRulesPage(d, 'Pinned', 'Fictional.'));
    if (!r.ok) throw new Error(r.error);
    expect(r.problems).toEqual([]);
    return { pageId: `p${i}`, url: '', title: `t${i}`, version: 1, kind: d.kind, by: 'x', at: '2026-12-18', rules: r.rules.map((x) => ({ ...x, page: { pageId: `p${i}`, title: `t${i}`, version: 1, clause: x.id.replace(/^site-/, ''), url: '' } })) };
  });
  const rules = legalRules(RULES['US-TX'], pinned);
  it.each(['MS-WP-03', 'MS-EL-02'] as const)('%s: no step is below a hold or limit rule', (id) => {
    const p = procedure(id);
    const off = p.steps.flatMap((st) => checkStep(st, id, rules).filter((f) => f.status === 'deviates' && f.rule.target.kind === 'step' && ['period', 'value'].includes(f.rule.target.on)).map((f) => `step ${st.stepNo}: ${f.line}`));
    expect(off).toEqual([]);
  });
  it('MS-WP-03 step 7 meets clause 11.3', () => {
    const p = procedure('MS-WP-03');
    const f = checkStep(p.steps.find((s) => s.stepNo === 7)!, 'MS-WP-03', rules).find((x) => x.rule.page?.clause === '11.3');
    expect(f?.status).toBe('meets');
    expect(f?.gate).toBe(false);
  });
});
