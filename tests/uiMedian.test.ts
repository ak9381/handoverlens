import { describe, expect, it } from 'vitest';
import { median } from '../static/building/src/webgl';

describe('FpsWatch median', () => {
  it('a fast device with idle gaps between on-demand bursts reads as fast', () => {
    expect(median([0.016, 0.016, 0.3, 0.017, 0.016, 0.2, 0.016, 0.017])).toBeLessThan(0.07);
  });
  it('a slow device reads as slow, odd and even counts', () => {
    expect(median([0.1, 0.12, 0.09])).toBe(0.1);
    expect(median([0.08, 0.1, 0.12, 0.09])).toBeCloseTo(0.095);
    expect(median([])).toBe(0);
  });
});
