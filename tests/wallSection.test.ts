import { describe, expect, it } from 'vitest';
import { hasWall, layerOf, layerStates, replayWall } from '../static/building/src/wallLayers';
import type { ReplayEvent } from '../src/core/replay';
import { PROCEDURES } from '../src/seed/demodev';

describe('the wall in Watch the repair', () => {
  const ev = (kind: ReplayEvent['kind'], stepNo?: number, photo = true, issueKey = 'HL-19'): ReplayEvent => ({ at: '2026-12-10T10:00:00Z', issueKey, kind, label: '', state: 'fixing', ...(stepNo ? { stepNo } : {}), ...(photo && kind === 'step_recorded' ? { photoKey: `seed/p${stepNo}` } : {}) });
  // HL-14 then its comeback HL-19: the first visit's steps never count for the comeback.
  const events = [ev('step_recorded', 1, true, 'HL-14'), ev('came_back'), ev('step_recorded', 1), ev('step_recorded', 2), ev('step_recorded', 5), ev('witnessed', 5), ev('step_recorded', 6)];

  it('places a recorded step at once, and a video-checked step only once its check plays', () => {
    expect(replayWall(events, 2, 'HL-19')).toMatchObject({ current: 2, proven: [1] });
    expect(replayWall(events, 3, 'HL-19')).toMatchObject({ current: 3, proven: [1, 2] });
    expect(replayWall(events, 4, 'HL-19')).toMatchObject({ current: 5, proven: [1, 2] });
    const w = replayWall(events, 5, 'HL-19');
    expect(w).toMatchObject({ current: 6, proven: [1, 2, 5] });
    expect(Object.keys(w.photos)).toEqual(['1', '2', '5']);
  });

  it('starts empty before any step plays', () => {
    expect(replayWall(events, 1, 'HL-19')).toMatchObject({ current: 1, proven: [] });
  });
});

describe('the shower wall in section (MS-WP-03)', () => {
  it('maps each of the eight steps to the layer its photo shows', () => {
    const wp = PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!;
    expect(wp.steps.map((s) => layerOf('MS-WP-03', s.stepNo))).toEqual(['tile', 'board', 'pipe', 'pipe', 'pipe', 'coat2', 'coat2', 'tile']);
    expect(layerOf('MS-WP-03', 9)).toBeNull();
  });

  it('draws nothing for any other procedure', () => {
    expect(layerOf('MS-EL-02', 1)).toBeNull();
    expect(hasWall('MS-EL-02')).toBe(false);
    expect(hasWall('MS-WP-03')).toBe(true);
  });

  it('inks a layer once its last step is proven, marks the current one, and leaves the rest to come', () => {
    // HL-3 at step 3: steps 1 and 2 proven.
    expect(layerStates('MS-WP-03', 3, [1, 2])).toEqual({ pipe: 'current', board: 'proven', coat1: 'later', coat2: 'later', bed: 'later', tile: 'later' });
    // Step 7 next: the membrane is current, both coats together.
    expect(layerStates('MS-WP-03', 7, [1, 2, 3, 4, 5, 6])).toMatchObject({ pipe: 'proven', coat1: 'current', coat2: 'current', bed: 'later', tile: 'later' });
    // Every step proven: the whole wall is back.
    expect(Object.values(layerStates('MS-WP-03', 0, [1, 2, 3, 4, 5, 6, 7, 8])).every((s) => s === 'proven')).toBe(true);
  });
});
