// The agent cursor (static/building/src/AgentCursor.ts): one answer that moves the screen twice to the same place
// (explain-block, then open-screen for the same item) plays the move once.
import { describe, expect, it } from 'vitest';
import { repeatGuard, REPEAT_MS } from '../static/building/src/cursorRepeat';

describe('agent cursor', () => {
  it('the same move within 6 s plays once; a different move, or the same one later, plays again', () => {
    const fresh = repeatGuard();
    const t = 1_000_000;
    expect(fresh('flat=A-12-1204&snag=HL-3', t)).toBe(true);
    expect(fresh('flat=A-12-1204&snag=HL-3', t + 2000)).toBe(false);
    expect(fresh('tab=vp', t + 3000)).toBe(true);
    expect(fresh('tab=vp', t + 3000 + REPEAT_MS)).toBe(true);
  });
});
