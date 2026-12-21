// The waiting strip's arithmetic, with no React: tiles grouped by the decision owed, the agent's fix plan asks folded
// into one stacked tile, and age as day ticks. tests/laneD.test.ts runs it.
/** The decision a waiting row asks for, in one word: rows are grouped under it, in this order. */
export const DECISIONS = ['Review', 'Hand-back', 'Video check', 'Check', 'Crew evidence', 'Materials', 'Sign', 'Approve plan', 'Dispute', 'Who pays', 'Certify', 'Fixers', 'Fix plan'] as const;
export type Decision = (typeof DECISIONS)[number];
export function decisionOf(what: string): Decision {
  if (/^(Triage|Review the (owner report|phone capture))/i.test(what)) return 'Review';
  // Lane H F7: the crew's hand-backs, extra materials, a who pays dispute, and the desk tiles that are not one item's.
  if (/^(Pick who fixes it|Arrange access)/i.test(what)) return 'Hand-back';
  if (/^Review crew evidence/i.test(what)) return 'Crew evidence';
  if (/^Approve the extra materials/i.test(what)) return 'Materials';
  if (/^Decide the who pays dispute/i.test(what)) return 'Dispute';
  if (/^Certify the pay app/i.test(what)) return 'Certify';
  if (/^Check the fixers/i.test(what)) return 'Fixers';
  if (/^Check the video/i.test(what)) return 'Video check';
  if (/^Sign/i.test(what)) return 'Sign';
  if (/^Approve the fix plan/i.test(what)) return 'Approve plan';
  if (/who pays/i.test(what)) return 'Who pays';
  if (/fix plan/i.test(what)) return 'Fix plan';
  return 'Check'; // the claim, the crew on a step, the root cause
}

export type WaitGroup<A> = { word: Decision; tiles: A[]; /** Asks folded into one stacked tile (the fix plan asks). */ stacked: boolean };

/** Groups in DECISIONS order, empty ones left out; "Fix plan" asks are one stacked tile, not one each. */
export function waitGroups<A extends { what: string }>(items: A[]): WaitGroup<A>[] {
  return DECISIONS.map((word) => {
    const tiles = items.filter((a) => decisionOf(a.what) === word);
    return { word, tiles, stacked: word === 'Fix plan' && tiles.length > 1 };
  }).filter((g) => g.tiles.length);
}

const DAY = 86_400_000;
/** Whole days waited, one tick per day, at most 14 drawn; over 14 says so. Never negative. */
export function dayTicks(since: string, now: number): { days: number; ticks: number; more: boolean } {
  const days = Math.max(0, Math.floor((now - Date.parse(since)) / DAY));
  if (!Number.isFinite(days)) return { days: 0, ticks: 0, more: false };
  return { days, ticks: Math.min(days, 14), more: days > 14 };
}

/** The units the strip lights on the tower: every unit with a tile. */
export const waitingUnits = (items: { unitId: string }[]) => new Set(items.map((a) => a.unitId));
