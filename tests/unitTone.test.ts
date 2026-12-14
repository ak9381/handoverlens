import { describe, expect, it } from 'vitest';
import { MANY_OPEN, unitLine, unitTone, waitsOn, type ToneItem } from '../src/core/unitTone';

const item = (state: ToneItem['state'], more: Partial<ToneItem> = {}): ToneItem => ({ state, ...more });

describe('the dashboard tower colors each unit by one rule', () => {
  it('white: no items', () => {
    expect(unitTone([])).toEqual({ tone: 'clear', open: 0, fixing: 0, proven: 0 });
  });
  it('green: at least one item and every item proven, no defect or a duplicate', () => {
    expect(unitTone([item('closed'), item('signed'), item('no_defect')]).tone).toBe('fixed');
    expect(unitTone([item('raised', { duplicate: true }), item('closed')]).tone).toBe('fixed');
  });
  it('yellow: some open and some proven, 1 or 2 open, or only being fixed', () => {
    expect(unitTone([item('raised'), item('closed')]).tone).toBe('some');
    expect(unitTone([item('raised'), item('rca_recorded')]).tone).toBe('some');
    expect(unitTone([item('in_progress'), item('chain_complete')])).toEqual({ tone: 'some', open: 0, fixing: 2, proven: 0 });
  });
  it(`red: ${MANY_OPEN} or more open, or any urgent or hazard item open`, () => {
    expect(unitTone([item('raised'), item('raised'), item('rca_confirmed')]).tone).toBe('many');
    expect(unitTone([item('raised', { urgent: true }), item('closed')]).tone).toBe('many');
    expect(unitTone([item('raised', { rawText: 'Sparks at the kitchen outlet' })]).tone).toBe('many');
    // An urgent item already being fixed is not open: it no longer turns the unit red.
    expect(unitTone([item('in_progress', { urgent: true })]).tone).toBe('some');
  });
  it('a comeback counts as open until it is proven again', () => {
    expect(unitTone([item('in_progress', { comeback: true })]).open).toBe(1);
    expect(unitTone([item('in_progress', { comeback: true }), item('plan_approved', { comeback: true }), item('raised')]).tone).toBe('many');
    expect(unitTone([item('closed', { comeback: true })]).tone).toBe('fixed');
  });
  it('the hover line leaves zero counts out', () => {
    expect(unitLine('1204', { open: 2, fixing: 0, proven: 3 }, 1)).toBe('Unit 1204: 2 open, 3 proven, 1 waiting on you');
    expect(unitLine('1204', { open: 0, fixing: 1, proven: 0 })).toBe('Unit 1204: 1 being fixed');
    expect(unitLine('0301', { open: 0, fixing: 0, proven: 0 })).toBe('Unit 0301: no punch items');
    expect(unitLine('Lobby', { open: 1, fixing: 0, proven: 0 })).toBe('Lobby: 1 open');
  });
  it('an item waits on you when its waiting line names your role', () => {
    expect(waitsOn('QA: confirm cause', 'qa')).toBe(true);
    expect(waitsOn('witness: sign', 'witness')).toBe(true);
    expect(waitsOn('contractor: record the steps', 'qa')).toBe(false);
    expect(waitsOn('QA: confirm cause', null)).toBe(false);
  });
});
