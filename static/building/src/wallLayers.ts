// Which layer of the shower wall each waterproofing step builds, and each layer's state for a step at hand. Pure: the
// SVG drawing (WallSection.tsx) and the 3D layers in Watch the repair (Replay3D.tsx) both read it.
import type { ReplayEvent } from '../../../src/core/replay';

export type Layer = 'pipe' | 'board' | 'coat1' | 'coat2' | 'bed' | 'tile';
export type LayerState = 'proven' | 'current' | 'later';

/** The layer each step's photo shows, by procedure. A step that shows none is left out. */
const WALLS: Record<string, Record<number, Layer>> = {
  'MS-WP-03': { 1: 'tile', 2: 'board', 3: 'pipe', 4: 'pipe', 5: 'pipe', 6: 'coat2', 7: 'coat2', 8: 'tile' },
};
/** Layers no step photographs alone: they move with the layer they are laid with. */
const WITH: Partial<Record<Layer, Layer>> = { coat1: 'coat2', bed: 'tile' };
/** From the stud bay out into the shower. */
export const LAYERS: Layer[] = ['pipe', 'board', 'coat1', 'coat2', 'bed', 'tile'];
export const LAYER_NAME: Record<Layer, string> = { pipe: 'pipe', board: 'backer board', coat1: 'membrane coat 1', coat2: 'membrane coat 2', bed: 'mortar bed', tile: 'tile' };

export const hasWall = (procedureId: string) => procedureId in WALLS;
/** The procedure's steps that have a layer, in order. */
export const wallSteps = (procedureId: string): number[] => Object.keys(WALLS[procedureId] ?? {}).map(Number).sort((a, b) => a - b);
export const layerOf = (procedureId: string, step: number): Layer | null => WALLS[procedureId]?.[step] ?? null;

/**
 * Each layer's state: current when the step at hand builds it, proven once the last step that builds it is proven
 * (the tile is back only after step 8, not after step 1 photographed the old one), else still to come.
 */
export function layerStates(procedureId: string, current: number, proven: number[]): Record<Layer, LayerState> {
  const map = WALLS[procedureId] ?? {};
  const steps = (l: Layer) => Object.entries(map).filter(([, v]) => v === (WITH[l] ?? l)).map(([k]) => Number(k));
  const now = map[current];
  const out = {} as Record<Layer, LayerState>;
  for (const l of LAYERS) {
    const own = steps(l);
    // The mortar bed goes in with the new tile at step 8, not when step 1 photographs the old tile.
    const isNow = !!now && (WITH[l] ?? l) === now && !(l === 'bed' && current !== Math.max(...own));
    out[l] = isNow ? 'current' : own.length && proven.includes(Math.max(...own)) ? 'proven' : 'later';
  }
  return out;
}

/**
 * The wall at one moment of Watch the repair, from the item's own events up to `i`: a step is in place once its photo
 * is recorded and, for a step a site engineer checks on video, once that check is in too (or the item is signed). The
 * step at hand is the event's own step, else the one after the last in place. `photos` holds each placed step's event.
 */
export function replayWall(events: ReplayEvent[], i: number, issueKey: string): { current: number; proven: number[]; photos: Record<number, ReplayEvent> } {
  const own = events.filter((e) => e.issueKey === issueKey);
  const upto = events.slice(0, i + 1).filter((e) => e.issueKey === issueKey);
  const checked = new Set(own.filter((e) => e.kind === 'witnessed' && e.stepNo).map((e) => e.stepNo));
  const signed = upto.some((e) => e.kind === 'signed');
  const photos: Record<number, ReplayEvent> = {};
  for (const e of upto) if (e.kind === 'step_recorded' && e.stepNo && e.photoKey) photos[e.stepNo] = e;
  const proven = Object.keys(photos).map(Number).filter((n) => signed || !checked.has(n) || upto.some((e) => e.kind === 'witnessed' && e.stepNo === n)).sort((a, b) => a - b);
  const ev = events[i];
  const current = ev?.issueKey === issueKey && ev.kind === 'step_recorded' && ev.stepNo && !proven.includes(ev.stepNo) ? ev.stepNo : (proven.length ? Math.max(...proven) : 0) + 1;
  for (const n of Object.keys(photos).map(Number)) if (!proven.includes(n)) delete photos[n];
  return { current, proven, photos };
}

/** One sentence for a screen reader: what is in place, what this step builds, what is still to come. */
export function wallWords(st: Record<Layer, LayerState>): string {
  const named = (s: LayerState) => LAYERS.filter((l) => st[l] === s).map((l) => LAYER_NAME[l]);
  return [named('proven').length ? `In place: ${named('proven').join(', ')}.` : '', named('current').length ? `This step: ${named('current').join(', ')}.` : '', named('later').length ? `Still to come: ${named('later').join(', ')}.` : ''].filter(Boolean).join(' ');
}
