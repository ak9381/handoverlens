// The portal's words and numbers (static/building/src/portalMath.ts): pure, no browser.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { citeShort, closeRefusal, moreSummary, nudgeReading, readingStep, recordedLine } from '../static/building/src/portalMath';

describe('after Record', () => {
  it('names the person the server says was told, else the role', () => {
    expect(recordedLine('witness_pending', undefined, 'Aaron Price')).toBe('Aaron Price was told to check it.');
    expect(recordedLine('witness_pending')).toBe('The site engineer was told to check it.');
    expect(recordedLine('verified', 'crew 3 of 2')).toBe('The engineer was told to check your claim.');
    expect(recordedLine('headcount_pending', 'crew 3 of 2')).toBe('Someone on site confirms the crew next.');
    expect(recordedLine('verified')).toBe('It counts as proven.');
  });
});

describe('refused close', () => {
  const v = { issueKey: 'HL-3', done: 2, total: 8, planApproved: true, next: { seq: 3, citation: 'DemoDev MS-WP-03 Bathroom waterproofing repair, step 3', evidence: 'Photo of the source: joint, drain or pipe' } };
  it('counts the steps with no proof and cites the first one', () => {
    expect(closeRefusal(v)).toEqual({ missing: 6, sentence: "Can't close HL-3 yet. 6 steps have no proof.", cite: 'MS-WP-03, step 3', needs: 'needs a photo of the source: joint, drain or pipe' });
  });
  it('one step left reads singular; none left, no plan, or a quick fix say nothing', () => {
    expect(closeRefusal({ ...v, done: 7 })?.sentence).toBe("Can't close HL-3 yet. 1 step has no proof.");
    expect(closeRefusal({ ...v, done: 8 })).toBeNull();
    expect(closeRefusal({ ...v, planApproved: false })).toBeNull();
    expect(closeRefusal({ ...v, total: 1, done: 0 })).toBeNull();
  });
  it('without a citation it names the step number and asks for a photo', () => {
    expect(closeRefusal({ ...v, next: { seq: 3 } })).toMatchObject({ cite: 'Step 3', needs: 'needs a photo' });
  });
});

describe('folded extras and the reading stepper', () => {
  it('the fold line names only what the step asks for', () => {
    expect(moreSummary({ door: true, crew: '2', crewMax: 2, material: 'Membrane' })).toBe('Door code, crew 2, membrane');
    expect(moreSummary({ door: false, crew: '', crewMax: 3 })).toBe('Crew not set');
    expect(moreSummary({ door: true })).toBe('Door code');
  });
  it('the stepper moves tenths on a small limit, never below zero, with no float noise', () => {
    expect(readingStep({ value: 1.5 })).toBe(0.1);
    expect(readingStep({ value: 250 })).toBe(1);
    expect(readingStep(null)).toBe(1);
    expect(nudgeReading('0.2', 0.1)).toBe('0.3');
    expect(nudgeReading('', 0.1)).toBe('0.1');
    expect(nudgeReading('0.05', -0.1)).toBe('0');
    expect(nudgeReading('abc', 1)).toBe('1');
  });
  it('the chip keeps the code and step', () => {
    expect(citeShort('DemoDev MS-EL-02 Point relocation, step 4')).toBe('MS-EL-02, step 4');
    expect(citeShort('Free text')).toBe('Free text');
  });
});

describe('J3 styles stay inside the bans', () => {
  for (const f of ['phone.css', 'home.css', 'vp.css']) {
    it(`${f}: no pure white, no drop shadow, no em or en dash`, () => {
      const css = readFileSync(`static/building/src/styles/${f}`, 'utf8');
      expect(css).not.toMatch(/#fff\b|#ffffff\b|(?<![-\w])white\b(?!-)/i);
      // Inset rules and caps only: a shadow that casts outward is a drop shadow.
      for (const m of css.matchAll(/box-shadow:\s*([^;]+);/g)) expect(m[1]).toMatch(/^(inset|none)/);
      expect(css).not.toMatch(/[\u2013\u2014]/);
    });
  }
});
