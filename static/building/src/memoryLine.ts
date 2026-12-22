// The job card's Memory date line, with no React: where each recalled decision sits on the line, its initials and its
// state tone. tests/laneD.test.ts runs it.
import type { ItemMemory } from '../../../src/core/graphMap';

type Mem = ItemMemory['decisions'][number];
export type MemTick = Mem & { x: number; row: number; who: string; tone: 'ok' | 'open' | 'ink' };

const TONE: Record<Mem['kind'], MemTick['tone']> = {
  plan_approved: 'ok', step_witnessed: 'ok', claim_accepted: 'ok', signed: 'ok', legal_ack: 'ok',
  step_witness_rejected: 'open', claim_sent_back: 'open', close_refused: 'open', recheck_comeback: 'open', legal_flag: 'open',
  step_recorded: 'ink', agent_note: 'ink',
};
/** "Morgan Shaw" gives "MS", "Iris" gives "Ir". */
export const initials = (by: string) => {
  const w = by.trim().split(/\s+/).filter((x) => /^[A-Za-z]/.test(x));
  return w.length > 1 ? (w[0][0] + w[1][0]).toUpperCase() : (w[0] ?? '?').slice(0, 2);
};
/** x from 0 to 1 along the first to the last day; decisions on one day stack in rows. */
export function memTicks(ds: Mem[]): { ticks: MemTick[]; from?: string; to?: string } {
  const sorted = [...ds].sort((a, b) => a.at.localeCompare(b.at));
  const from = sorted[0]?.at;
  const to = sorted[sorted.length - 1]?.at;
  const span = from && to ? Date.parse(to) - Date.parse(from) : 0;
  const rows = new Map<string, number>();
  const ticks = sorted.map((d) => {
    const row = rows.get(d.at) ?? 0;
    rows.set(d.at, row + 1);
    return { ...d, x: span ? (Date.parse(d.at) - Date.parse(from!)) / span : 0.5, row, who: initials(d.by), tone: TONE[d.kind] };
  });
  return { ticks, from, to };
}
