// The safety rules moved to src/core so the owner's report and the public page read one table.
import { describe, expect, it } from 'vitest';
import { SAFETY, hazardKind, hazardOf } from '../src/core/safety';
import * as pub from '../remote-agent/src/public';

describe('safety rules in core', () => {
  it('the public page reads the same table and functions', () => {
    expect(pub.SAFETY).toBe(SAFETY);
    expect(pub.hazardKind).toBe(hazardKind);
    expect(pub.hazardOf).toBe(hazardOf);
  });
  it("the owner's answer and the trade give the kind; the words can raise it to fire", () => {
    expect(hazardKind(true, 'plumber', 'water under the sink')).toBe('water');
    expect(hazardKind(true, 'electrician', 'outlet is warm')).toBe('electric');
    expect(hazardKind(false, 'plumber', 'small drip under the sink')).toBe('none');
    expect(hazardKind(false, 'plumber', 'Sparks and a burning smell from the outlet')).toBe('fire');
  });
  it('one rule set: hazard.ts and gate.ts read the same rules as the safety line', async () => {
    const s = await import('../src/core/safety');
    expect((await import('../src/core/hazard')).isHazard).toBe(s.isHazard);
    expect((await import('../src/core/gate')).URGENT_SIGNS).toBe(s.URGENT_SIGNS);
  });
  it('water at a light or an outlet is the breaker line, even from a plumbing read', () => {
    expect(hazardOf('Water dripping from the light in the hall', 'none')).toBe('electric');
    expect(hazardKind(true, 'plumber', 'The outlet is wet after the shower')).toBe('electric');
    expect(hazardKind(true, 'plumber', 'Water seeps out under the shower screen')).toBe('water');
  });
  it('no line says call 911 except fire and gas', () => {
    expect(Object.entries(SAFETY).filter(([, l]) => /911/.test(l)).map(([h]) => h).sort()).toEqual(['fire', 'gas']);
  });
});
