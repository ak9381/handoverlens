// The Rework lens drawn on the building (the sheet's tower and the rework tower): its own file, out of the entry chunk.
import type { VpSummary } from '../../../src/core/vpTypes';

/**
 * Rework on the building: each unit where a repair came back, with the dollars billed there as a block (the money
 * lens's own drawing). A unit that came back with nothing billed yet is lit with a short block and says so.
 */
export function reworkLens(s: Pick<VpSummary, 'rework'>, flatOf: (unitId: string) => string): { max: number; units: Record<string, { tag: string; line: string; parts: { amount: number; kind: 'back' }[] }> } {
  const paid = new Map(s.rework.byUnit.map((u) => [u.unitId, u]));
  return {
    max: Math.max(1, ...s.rework.byUnit.map((u) => u.n)),
    units: Object.fromEntries(s.rework.units.map((id) => {
      const u = paid.get(id);
      const flat = flatOf(id);
      return [id, { tag: u?.text ?? '', line: u ? `Unit ${flat}: ${u.text} rework.` : `Unit ${flat}: a repair came back, nothing billed yet.`, parts: [{ amount: u?.n || 1, kind: 'back' as const }] }];
    })),
  };
}

/** The item a rework unit opens: the one its dollars sit on, else the comeback raised there. */
export function reworkItem(s: Pick<VpSummary, 'rework' | 'numbers'>, unitId: string, snagsOf: (unitId: string) => { issueKey: string }[]): string | undefined {
  return s.rework.byUnit.find((u) => u.unitId === unitId)?.sources.at(-1) ?? snagsOf(unitId).find((x) => s.numbers.comebacks.sources.includes(x.issueKey) || s.rework.reopened.sources.includes(x.issueKey))?.issueKey;
}
