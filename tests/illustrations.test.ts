// Seeded demo evidence shows small drawn illustrations, picked from the step name, never stored as photos.
import { describe, expect, it } from 'vitest';
import { existsSync, statSync } from 'node:fs';
import { ILLUSTRATION_KINDS, SAMPLE_PHOTO_KINDS, illustrationKind, illustrationSvg, illustrationUrl, isSeedPhoto, samplePhotoUrl } from '../src/seed/illustrations';
import { PROCEDURES } from '../src/seed/demodev';

describe('demo illustrations', () => {
  it('each drawing is a small SVG, well under 20 KB', () => {
    expect(ILLUSTRATION_KINDS.length).toBeGreaterThanOrEqual(6);
    for (const k of ILLUSTRATION_KINDS) {
      expect(illustrationSvg(k).startsWith('<svg')).toBe(true);
      expect(illustrationSvg(k).length).toBeLessThan(20_000);
      expect(illustrationSvg(k)).toContain('Illustration');
    }
  });

  it('picks a fitting drawing from the step name', () => {
    expect(illustrationKind('Pressure test the repaired line')).toBe('gauge');
    expect(illustrationKind('Apply membrane, two coats, 4 in up the wall')).toBe('membrane');
    expect(illustrationKind('Lay the mortar bed, retile, grout, photograph the finished area')).toBe('tiles');
    expect(illustrationKind('Open up and photograph the leak source')).toBe('pipe');
    expect(illustrationKind('Photograph stain and record moisture reading')).toBe('damp');
    expect(illustrationKind('Install outlet, ground continuity test')).toBe('tester');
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
    expect(illustrationKind('Cover the old box with a blank plate, photograph')).toBe('outlet');
    expect(illustrationKind('Mark new position per current drawing revision')).toBe('outlet');
    expect(illustrationKind('Leak at the shower valve inside the wall, wall wet outside the bath')).toBe('pipe');
    expect(illustrationKind('Water seeping at the baseboard outside the shower')).toBe('damp');
    expect(illustrationKind('Hairline crack in the drywall above the entry door')).toBe('crack');
  });

  it('every seeded procedure step gets a drawing, as a data URL', () => {
    for (const p of PROCEDURES) for (const s of p.steps) expect(illustrationUrl(s.name)).toMatch(/^data:image\/svg\+xml/);
    expect(isSeedPhoto('seed/HL-3/2')).toBe(true);
    expect(isSeedPhoto('HL-3/abc')).toBe(false);
  });

  it('AI sample photos: each listed kind ships a small JPEG, and the rest fall back to drawings', () => {
    for (const k of SAMPLE_PHOTO_KINDS) {
      const file = `static/building/public/seed/${k}.jpg`;
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeLessThan(120_000);
    }
    expect(samplePhotoUrl('Photograph stain and record moisture reading')).toBe('./seed/damp.jpg');
    expect(samplePhotoUrl('Hairline crack in plaster above the entrance door')).toBe(
      SAMPLE_PHOTO_KINDS.includes('crack') ? './seed/crack.jpg' : undefined,
    );
  });
});
