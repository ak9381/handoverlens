// The agent cursor (static/building/src/AgentCursor.ts): one answer that moves the screen twice to the same place
// (explain-block, then open-screen for the same item) plays the move once. No DOM here: a move that cannot play
// still changes the screen, which is what is counted.
import { describe, expect, it } from 'vitest';
import { drive, REPEAT_MS } from '../static/building/src/AgentCursor';

describe('agent cursor', () => {
  it('the same move within 6 s plays once; a different move, or the same one later, plays again', async () => {
    let applied = 0;
    const apply = () => void applied++;
    const q = new URLSearchParams('flat=A-12-1204&snag=HL-3');
    const t = 1_000_000;
    await drive('janus', q, apply, t);
    await drive('janus', new URLSearchParams('flat=A-12-1204&snag=HL-3'), apply, t + 2000);
    expect(applied).toBe(1);
    await drive('janus', new URLSearchParams('tab=vp'), apply, t + 3000);
    expect(applied).toBe(2);
    await drive('janus', new URLSearchParams('tab=vp'), apply, t + 3000 + REPEAT_MS);
    expect(applied).toBe(3);
  });
});
