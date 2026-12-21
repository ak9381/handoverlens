// The four PunchWalk gaps (design-research/PUNCHWALK-GAP-20DEC.md): play this moment, the re-walk line on the tower,
// the "marked fixed, still visible" flag, and the photo read's outline.
import { describe, expect, it } from 'vitest';
import { reasonFrame } from '../src/core/inspection';
import { markedFixedStillVisible, type PhotoCompare } from '../src/core/compare';
import { lookRegion } from '../src/core/look';
import { rewalkLine } from '../static/building/src/sheetMath';
import type { SnagState } from '../src/core/types';

describe('play this moment', () => {
  it('jumps to the frame a reason names, only when it is in the video', () => {
    expect(reasonFrame({ frame: 6, text: 'The gauge cannot be read.' }, 6)).toBe(6);
    expect(reasonFrame({ frame: 7, text: 'Out of range.' }, 6)).toBeUndefined();
    expect(reasonFrame({ quote: 'laps at both corners', text: 'No frame named.' }, 6)).toBeUndefined();
  });
});

describe('re-walk line', () => {
  const snag = (state: SnagState, waitingOn = '', triage?: string) => ({ issueKey: 'HL-1', state, bucket: 'open' as const, discipline: 'plumbing', source: 'qa', waitingOn, ...(triage ? { triage } : {}) });
  it('counts proven, still to fix and need a look, leaving out turned-down reports', () => {
    const units = [
      { unitId: 'A-1-101', floor: 1, flat: '101', snags: [snag('closed'), snag('signed'), snag('raised', 'QA: triage the owner report'), snag('no_defect', '', 'rejected')] },
      { unitId: 'A-1-102', floor: 1, flat: '102', snags: [snag('in_progress', 'QA: check the video of step 5'), snag('chain_complete', 'QA: sign off'), snag('in_progress', 'contractor: record step 2'), { ...snag('in_progress', 'contractor: record step 3'), rail: ['done', 'wait', 'next'] }] },
    ];
    expect(rewalkLine(units)).toBe('2 proven, 2 still to fix, 3 need a look.');
    expect(rewalkLine([{ ...units[1], snags: [units[1].snags[0]] }])).toBe('0 proven, 0 still to fix, 1 needs a look.');
    expect(rewalkLine([])).toBe('');
  });
});

describe('marked fixed, still visible', () => {
  const c = (verdict: PhotoCompare['verdict'], status: PhotoCompare['status'] = 'ready'): PhotoCompare => ({ status, verdict, model: 'gemma', at: '2026-12-20T00:00:00Z', before: 'a', after: 'b', trigger: 'final_step' });
  it('flags only a done-looking item the AI still sees the defect on', () => {
    expect(markedFixedStillVisible('chain_complete', c('still_there'))).toBe(true);
    expect(markedFixedStillVisible('closed', c('still_there'))).toBe(true);
    expect(markedFixedStillVisible('in_progress', c('still_there'))).toBe(false);
    expect(markedFixedStillVisible('closed', c('looks_fixed'))).toBe(false);
    expect(markedFixedStillVisible('closed', c('still_there', 'pending'))).toBe(false);
    expect(markedFixedStillVisible('closed', undefined)).toBe(false);
  });
});

describe('photo read outline', () => {
  it('is drawn only for a ready read whose box sits on the photo', () => {
    const region = { x: 0.2, y: 0.1, w: 0.3, h: 0.4 };
    expect(lookRegion({ status: 'ready', region })).toEqual(region);
    expect(lookRegion({ status: 'pending', region })).toBeUndefined();
    expect(lookRegion({ status: 'ready' })).toBeUndefined();
    expect(lookRegion({ status: 'ready', region: { x: 0.8, y: 0.1, w: 0.3, h: 0.2 } })).toBeUndefined();
    expect(lookRegion({ status: 'ready', region: { x: 0.1, y: 0.1, w: 0, h: 0.2 } })).toBeUndefined();
    expect(lookRegion({ status: 'ready', region: { x: Number.NaN, y: 0, w: 0.1, h: 0.1 } })).toBeUndefined();
    expect(lookRegion(undefined)).toBeUndefined();
  });
});
