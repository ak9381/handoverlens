// Room boxes a person drags and resizes on a plan image: they stay inside the drawing and keep a tappable size.
import { describe, expect, it } from 'vitest';
import { moveBox, newBox, resizeBox } from '../static/building/src/roomBoxMath';

describe('room box math', () => {
  it('a dragged box stays inside the drawing', () => {
    expect(moveBox({ room: 'Bath', x: 0.7, y: 0.1, w: 0.2, h: 0.2 }, 0.5, -0.5)).toEqual({ room: 'Bath', x: 0.8, y: 0, w: 0.2, h: 0.2 });
  });
  it('a resized box keeps a tappable size and stays inside', () => {
    expect(resizeBox({ room: 'Bath', x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, -0.5, 0.9)).toEqual({ room: 'Bath', x: 0.5, y: 0.5, w: 0.04, h: 0.5 });
  });
  it('a new box takes the first free spot', () => {
    expect(newBox('Study', [])).toEqual({ room: 'Study', x: 0.05, y: 0.05, w: 0.2, h: 0.2 });
    expect(newBox('Study', [{ room: 'Living', x: 0.05, y: 0.05, w: 0.2, h: 0.2 }]).x).toBe(0.3);
  });
  it('a new box on a full drawing goes in the middle', () => {
    expect(newBox('Study', [{ room: 'All', x: 0, y: 0, w: 1, h: 1 }])).toEqual({ room: 'Study', x: 0.4, y: 0.4, w: 0.2, h: 0.2 });
  });
  it('a small nudge does not drift by float rounding', () => {
    expect(moveBox({ room: 'Bath', x: 0.1, y: 0.2, w: 0.2, h: 0.2 }, 0.01, 0.01)).toEqual({ room: 'Bath', x: 0.11, y: 0.21, w: 0.2, h: 0.2 });
  });
});
