import { describe, expect, it } from 'vitest';
import { isHazard } from '../src/core/hazard';

describe('isHazard', () => {
  it('marks sparks, burning, gas and smoke', () => {
    expect(isHazard('Sparks and a burning smell from the outlet by the sink, breaker keeps tripping')).toBe(true);
    expect(isHazard('Smell of gas in the kitchen')).toBe(true);
    expect(isHazard('Smoke from the fan')).toBe(true);
    expect(isHazard('Scorched cover plate')).toBe(true);
  });
  it('marks water near power', () => {
    expect(isHazard('Water dripping from the light in the hall')).toBe(true);
    expect(isHazard('The outlet is wet after the shower')).toBe(true);
  });
  it('leaves ordinary defects alone', () => {
    expect(isHazard('Water seeps out under the shower screen')).toBe(false);
    expect(isHazard('Loose switch plate in the bedroom')).toBe(false);
    expect(isHazard('Paint chipped on the door frame')).toBe(false);
    expect(isHazard('Smoke alarm missing in bedroom 2')).toBe(false);
    expect(isHazard('Water stain on the ceiling panel')).toBe(false);
  });
});
