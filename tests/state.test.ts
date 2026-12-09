// The status words every screen shows for a punch item.
import { describe, expect, it } from 'vitest';
import { statusWord } from '../src/core/state';

describe('statusWord', () => {
  it('uses three words for a punch item, and "No defect" when there was none', () => {
    expect(statusWord('raised')).toBe('Open');
    expect(statusWord('in_progress')).toBe('Being fixed');
    // Every step proven, waiting for a different person to sign.
    expect(statusWord('chain_complete')).toBe('Ready to sign');
    expect(statusWord('closed')).toBe('Proven');
    expect(statusWord('no_defect')).toBe('No defect');
  });
});
