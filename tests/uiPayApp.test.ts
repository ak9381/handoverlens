import { describe, expect, it } from 'vitest';
import { billWords, payApp, payAppWords } from '../static/building/src/words';
import { PICK_RULES, pickable } from '../static/building/src/rulesPick';

describe('US words on the Bills tab', () => {
  it('a stored bill id reads as a pay application number', () => {
    expect(payApp('RA-1')).toBe('Pay app #1');
    expect(payApp('ra-12')).toBe('Pay app #12');
    expect(payApp('RA3')).toBe('Pay app #3');
    expect(payApp('June bill')).toBe('June bill');
  });

  it('bill ids inside a server sentence read the same way', () => {
    expect(payAppWords('40 sq ft already counted on RA-2')).toBe('40 sq ft already counted on Pay app #2');
    expect(payAppWords('Previous (RA-1, RA-2)')).toBe('Previous (Pay app #1, Pay app #2)');
    expect(payAppWords('No bill here')).toBe('No bill here');
  });

  it('a server sentence on the Bills tab says retainage and labor', () => {
    expect(billWords('Previous certified $0 · Retention 5% $21 · Labour day on RA-1')).toBe('Previous certified $0 · Retainage 5% $21 · Labor day on Pay app #1');
    expect(billWords('labour held, retention kept')).toBe('labor held, retainage kept');
  });
});

describe('the rules picker is US only', () => {
  it('offers only US packs and falls back to Texas', () => {
    expect(PICK_RULES.length).toBeGreaterThan(0);
    expect(PICK_RULES.every((r) => r.id.startsWith('US-'))).toBe(true);
    expect(PICK_RULES.some((r) => /India|RERA/.test(r.label))).toBe(false);
    expect(pickable('US-CA')).toBe('US-CA');
    expect(pickable('IN-RERA')).toBe('US-TX');
    expect(pickable(undefined)).toBe('US-TX');
  });
});
