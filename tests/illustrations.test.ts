// Seeded demo evidence shows small drawn illustrations, picked from the step name, never stored as photos.
import { describe, expect, it } from 'vitest';
import { ILLUSTRATION_KINDS, illustrationKind, illustrationSvg, illustrationUrl, isSeedPhoto } from '../src/seed/illustrations';
import { PROCEDURES } from '../src/seed/demodev';

describe('demo illustrations', () => {
  it('each drawing is a small SVG, well under 20 KB', () => {
    expect(ILLUSTRATION_KINDS.length).toBeGreaterThanOrEqual(6);
    for (const k of ILLUSTRATION_KINDS) {
      expect(illustrationSvg(k).startsWith('<svg')).toBe(true);
      expect(illustrationSvg(k).length).toBeLessThan(20_000);
    }
  });

  it('picks a fitting drawing from the step name', () => {
    expect(illustrationKind('Pressure test the repaired line')).toBe('gauge');
    expect(illustrationKind('Apply membrane, two coats, 4 in up the wall')).toBe('membrane');
    expect(illustrationKind('Screed, re-tile, grout, photograph the finished area')).toBe('tiles');
    expect(illustrationKind('Open up and photograph the leak source')).toBe('pipe');
    expect(illustrationKind('Photograph stain and record moisture reading')).toBe('damp');
    expect(illustrationKind('Fit outlet, ground continuity test')).toBe('tester');
    expect(illustrationKind(undefined)).toBe('damp');
  });

  it('every seeded procedure step gets a drawing, as a data URL', () => {
    for (const p of PROCEDURES) for (const s of p.steps) expect(illustrationUrl(s.name)).toMatch(/^data:image\/svg\+xml/);
    expect(isSeedPhoto('seed/HL-3/2')).toBe(true);
    expect(isSeedPhoto('HL-3/abc')).toBe(false);
  });
});
