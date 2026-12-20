// Seeded demo evidence shows small drawn illustrations, picked from the step name, never stored as photos.
import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { ILLUSTRATION_KINDS, SAMPLE_PHOTO_KINDS, SAMPLE_PHOTO_SETS, illustrationKind, illustrationSvg, illustrationUrl, isSeedPhoto, samplePhotoFile, samplePhotoUrl, seedPhotoKey, seedPhotoSet, seedSampleUrl, type PhotoSet } from '../src/seed/illustrations';
import { PROCEDURES, SEED_SNAGS, STORY_SEED_INDEX, WORK_ORDERS } from '../src/seed/demodev';
import { buildSeedChain } from '../src/service/service';
import { procedure } from './helpers';

describe('demo illustrations', () => {
  it('each drawing is a small SVG, well under 20 KB', () => {
    expect(ILLUSTRATION_KINDS.length).toBeGreaterThanOrEqual(6);
    for (const k of ILLUSTRATION_KINDS) {
      expect(illustrationSvg(k).startsWith('<svg')).toBe(true);
      expect(illustrationSvg(k).length).toBeLessThan(20_000);
      expect(illustrationSvg(k)).not.toContain('Illustration');
    }
  });

  it('picks a fitting drawing from the step name', () => {
    expect(illustrationKind('Pressure test the repaired line')).toBe('gauge');
    expect(illustrationKind('Apply membrane, two coats, 4 in up the wall')).toBe('membrane');
    expect(illustrationKind('Lay the mortar bed, retile, grout, photograph the finished area')).toBe('tiles');
    expect(illustrationKind('Open up and photograph the leak source')).toBe('pipe');
    expect(illustrationKind('Photograph stain and record moisture reading')).toBe('damp');
    expect(illustrationKind('Install outlet, ground continuity test')).toBe('install');
    expect(illustrationKind(undefined)).toBe('damp');
  });

  it('each leak repair step gets its own drawing', () => {
    const leak = PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!;
    const kinds = leak.steps.map((s) => illustrationKind(s.name));
    expect(kinds).toEqual(['damp', 'opened', 'pipe', 'repair', 'gauge', 'membrane', 'ponding', 'tiles']);
    expect(new Set(kinds).size).toBe(8);
  });

  it('picks sensible drawings for electrical steps and defect texts', () => {
    expect(illustrationKind('Shut off, lock out, verify dead, photograph tag')).toBe('lockout');
    expect(illustrationKind('Cut the wall, run conduit and set the box, photograph before patching')).toBe('conduit');
    expect(illustrationKind('Insulation resistance test')).toBe('tester');
    expect(illustrationKind('Patch the wall')).toBe('plaster');
    expect(illustrationKind('Cover the old box with a blank plate, photograph')).toBe('blank');
    expect(illustrationKind('Mark new position per current drawing revision')).toBe('outlet');
    expect(illustrationKind('Leak at the shower valve inside the wall, wall wet outside the bath')).toBe('pipe');
    expect(illustrationKind('Water seeping at the baseboard outside the shower')).toBe('damp');
    expect(illustrationKind('Hairline crack in the drywall above the entry door')).toBe('crack');
  });

  it('each electrical repair step gets its own kind, so no two steps of an item share a photo', () => {
    const el = PROCEDURES.find((p) => p.procedureId === 'MS-EL-02')!;
    const kinds = el.steps.map((s) => illustrationKind(s.name));
    expect(new Set(kinds).size).toBe(kinds.length);
  });

  it('every seeded step photo is an AI sample from its item set, never a drawing', () => {
    const now = Date.parse('2026-12-10T12:00:00Z');
    SEED_SNAGS.forEach((sn, i) => {
      const def = PROCEDURES.find((p) => p.discipline === sn.discipline);
      if (!def) return;
      const proc = procedure(def.procedureId as 'MS-WP-03' | 'MS-EL-02');
      const wo = WORK_ORDERS.find((w) => w.woId === 'WO-113')!;
      const chain = buildSeedChain(sn, `HL-${i + 1}`, wo, proc, now);
      for (const r of chain.records) {
        const name = proc.steps.find((s) => s.stepId === r.stepId)!.name;
        expect(seedSampleUrl(r.photoKey, name), `HL-${i + 1} step ${r.seq}`).toBeDefined();
      }
    });
  });

  it('every seeded procedure step gets a drawing, as a data URL', () => {
    for (const p of PROCEDURES) for (const s of p.steps) expect(illustrationUrl(s.name)).toMatch(/^data:image\/svg\+xml/);
    expect(isSeedPhoto('seed/HL-3/2')).toBe(true);
    expect(isSeedPhoto('HL-3/abc')).toBe(false);
  });

  it('AI sample photos: each set ships a small JPEG for every kind it lists', () => {
    for (const [set, kinds] of Object.entries(SAMPLE_PHOTO_SETS)) {
      for (const k of kinds) {
        const file = `static/building/public/${samplePhotoFile(k, set as PhotoSet)}`;
        expect(existsSync(file), file).toBe(true);
        // 800 x 600: a busy scene re-encodes no smaller than about 140 KB without visible loss, so the cap is 200 KB.
        expect(statSync(file).size).toBeLessThan(200_000);
      }
    }
    expect(SAMPLE_PHOTO_KINDS).toEqual(SAMPLE_PHOTO_SETS.a);
  });

  it('samplePhotoUrl picks from the named set, and falls back to the drawing when the set has no such kind', () => {
    expect(samplePhotoUrl('Photograph stain and record moisture reading', 'a')).toBe('./seed/damp.jpg');
    expect(samplePhotoUrl('Photograph stain and record moisture reading', 'd')).toBe('./seed/damp-d.jpg');
    expect(samplePhotoUrl('Ponding test', 'e')).toBe('./seed/ponding-e.jpg');
    expect(samplePhotoUrl('Lay the mortar bed, retile, grout, photograph the finished area', 'b')).toBe('./seed/tiles-b.jpg');
    // Set c stops at the pressure test, set d at the membrane: later steps are drawings.
    expect(samplePhotoUrl('Apply membrane, two coats, 4 in up the wall', 'c')).toBeUndefined();
    expect(samplePhotoUrl('Ponding test', 'd')).toBeUndefined();
    expect(samplePhotoUrl('Install outlet, ground continuity test', 'k')).toBe('./seed/install-k.jpg');
    expect(samplePhotoUrl('Hairline crack in the drywall above the entry door', 'a')).toBeUndefined();
    // No set (or an unknown one): drawings only, so an item never borrows another item's photos.
    expect(samplePhotoUrl('Photograph stain and record moisture reading')).toBeUndefined();
    expect(samplePhotoUrl('Photograph stain and record moisture reading', 'z')).toBeUndefined();
  });

  it('a seeded key carries its photo set: seed/<key>/<seq>/<set> and seed/<key>/raised/<set>', () => {
    expect(seedPhotoKey('HL-14', 3, 'b')).toBe('seed/HL-14/3/b');
    expect(seedPhotoKey('HL-3', 'raised', 'd')).toBe('seed/HL-3/raised/d');
    expect(seedPhotoKey('HL-1', 2)).toBe('seed/HL-1/2');
    expect(seedPhotoSet('seed/HL-14/3/b')).toBe('b');
    expect(seedPhotoSet('seed/HL-3/raised/d')).toBe('d');
    expect(seedPhotoSet('seed/HL-1/2')).toBeUndefined();
    expect(seedPhotoSet('seed/HL-1/rca')).toBeUndefined();
    expect(seedPhotoSet('HL-1/abcdef/b')).toBeUndefined();
    expect(isSeedPhoto(seedPhotoKey('HL-14', 3, 'b'))).toBe(true);
  });

  it('the story items keep their sets, and no two seeded items share one', () => {
    const sets = SEED_SNAGS.flatMap((s) => (s.photoSet ? [s.photoSet] : []));
    expect(sets).toHaveLength(13);
    expect(new Set(sets).size).toBe(sets.length);
    expect(SEED_SNAGS[STORY_SEED_INDEX].photoSet).toBe('a');
    expect(SEED_SNAGS.find((s) => s.wow)?.photoSet).toBe('d');
    const comeback = SEED_SNAGS.find((s) => s.comebackOf !== undefined)!;
    expect([SEED_SNAGS[comeback.comebackOf!].photoSet, comeback.photoSet]).toEqual(['b', 'c']);
  });

  it('the seeder writes each step key with the item set; the owner notice carries its raised photo; no set, no suffix', () => {
    const leak = procedure('MS-WP-03');
    const wo = WORK_ORDERS.find((w) => w.woId === 'WO-113')!;
    const now = Date.parse('2026-12-10T12:00:00Z');
    const wow = buildSeedChain(SEED_SNAGS.find((s) => s.wow)!, 'HL-3', wo, leak, now);
    expect(wow.snag.photoKey).toBe('seed/HL-3/raised/d');
    expect(wow.records.map((r) => r.photoKey)).toEqual(['seed/HL-3/1/d', 'seed/HL-3/2/d']);
    const plain = buildSeedChain({ ...SEED_SNAGS[0], photoSet: undefined }, 'HL-1', wo, leak, now);
    expect(plain.snag.photoKey).toBeUndefined();
    expect(plain.records.every((r) => /^seed\/HL-1\/\d$/.test(r.photoKey!))).toBe(true);
  });
});
