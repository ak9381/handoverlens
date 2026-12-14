import { describe, expect, it } from 'vitest';
import type { Cited, Trail } from '../src/core/vpTypes';

describe('vpTypes', () => {
  it('compiles a type-only import', () => {
    const held: Cited = { n: 0, text: '$0', sources: [] };
    const trail: Trail = { focus: 'A', items: [], held, currency: 'USD' };
    expect(trail.items).toEqual([]);
  });
});
