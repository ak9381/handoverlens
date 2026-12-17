// "Say materials and labor": the spoken words parser, on the same cases the phone's SelfCheck runs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonUnit, parseSpoken, spokenNumber, type SpokenStep } from '../src/core/spoken';

type Case = { said: string; step: SpokenStep; expect: { crew?: number; hours?: number; materialQty?: number; qty?: number } };
const cases = JSON.parse(readFileSync(join(__dirname, '../android/app/src/debug/assets/spoken-cases.json'), 'utf8')) as Case[];

describe('spoken materials and labor', () => {
  it('has many spoken variants to share with the phone', () => expect(cases.length).toBeGreaterThanOrEqual(40));
  for (const c of cases) {
    it(`"${c.said}"`, () => {
      const r = parseSpoken(c.said, c.step);
      expect({ crew: r.crew, hours: r.hours, materialQty: r.materialQty, qty: r.qty }).toEqual({ crew: c.expect.crew, hours: c.expect.hours, materialQty: c.expect.materialQty, qty: c.expect.qty });
    });
  }

  it('flags each line against its allowance, in the step own unit', () => {
    const step: SpokenStep = { crewMax: 2, material: { name: 'Membrane', max: 1.5, unit: 'gal' } };
    const r = parseSpoken('three guys and two gallons', step);
    expect(r.lines).toEqual([
      { kind: 'crew', value: 3, max: 2, over: true },
      { kind: 'material', name: 'Membrane', value: 2, unit: 'gal', max: 1.5, over: true },
    ]);
    expect(parseSpoken('two guys, one gallon', step).lines.every((l) => !('over' in l) || !l.over)).toBe(true);
  });

  it('says where a converted amount came from, and keeps a unit not on the step apart', () => {
    const r = parseSpoken('two liters and three rolls', { material: { name: 'Membrane', max: 1.5, unit: 'gal' } });
    expect(r.lines).toEqual([
      { kind: 'material', name: 'Membrane', value: 0.53, unit: 'gal', max: 1.5, over: false, from: '2 l' },
      { kind: 'other', value: 3, unit: 'roll' },
    ]);
    expect(r.materialQty).toBe(0.53);
  });

  it('reads a step unit the way a procedure writes it', () => {
    expect(canonUnit('Gallons')).toBe('gal');
    expect(canonUnit('sq. ft')).toBe('sq ft');
    expect(canonUnit('Rolls')).toBe('roll');
    expect(canonUnit('bag')).toBe('bag');
  });
});

describe('a spoken gauge reading (the portal reading field)', () => {
  it('reads the first number said, in words or digits', () => {
    expect(spokenNumber('forty five')).toBe(45);
    expect(spokenNumber('two point five psi')).toBe(2.5);
    expect(spokenNumber('it reads 30')).toBe(30);
    expect(spokenNumber('a hundred and twenty')).toBe(100);
    expect(spokenNumber('a reading of twelve')).toBe(12);
    expect(spokenNumber('one and a half')).toBe(1.5);
  });
  it('says nothing when no number was said', () => {
    expect(spokenNumber('')).toBeUndefined();
    expect(spokenNumber('the gauge is fine')).toBeUndefined();
  });
});
