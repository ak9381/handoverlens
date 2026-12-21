import { describe, expect, it } from 'vitest';
import { screenMove } from '../src/core/screens';

describe('screenMove: what an agent move or a link does to the tower page', () => {
  it('a list tab opens the list (tab=site lands on the procedure changes)', () => {
    expect(screenMove('tab=site')).toEqual({ view: 'list', tab: 'site' });
    expect(screenMove('tab=overview')).toEqual({ view: 'list', tab: 'overview' });
  });
  it('a lens tab, a unit or an item goes back to the tower first', () => {
    expect(screenMove('tab=vp')).toEqual({ view: 'tower', tab: 'vp' });
    expect(screenMove('flat=A-14-1401&snag=HL-30')).toEqual({ view: 'tower' });
  });
  it('a change opens its card over the Rework lens, whatever the tab says', () => {
    expect(screenMove('tab=site&change=MS-WP-03')).toEqual({ view: 'tower', tab: 'vp', change: 'MS-WP-03' });
  });
});
