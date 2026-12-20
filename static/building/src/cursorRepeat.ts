// The agent cursor's repeat rule, with no imports so the tests run it as it ships (static/building/src/AgentCursor.ts).

/** The same move again within this long plays once (explain-block, then open-screen for the same item). */
export const REPEAT_MS = 6000;

/** A guard that answers true for a move that should play, false for a repeat of the last one inside REPEAT_MS. */
export function repeatGuard() {
  let last = { q: '', at: 0 };
  return (q: string, now: number) => {
    if (q === last.q && now - last.at < REPEAT_MS) return false;
    last = { q, at: now };
    return true;
  };
}
