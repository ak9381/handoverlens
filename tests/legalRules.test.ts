import { describe, expect, it } from 'vitest';
import { LEGAL_LIBRARY } from '../src/core/legalRules';
import { RULES } from '../src/core/rules';

describe('LEGAL_LIBRARY', () => {
  it('every checked rule has a url and a date', () => {
    for (const r of LEGAL_LIBRARY.filter((x) => x.checked)) {
      expect(r.url, r.id).toMatch(/^https:\/\//);
      expect(r.checkedOn, r.id).toMatch(/^2026-12-\d\d$/);
    }
  });

  it('code summaries are one short line', () => {
    for (const r of LEGAL_LIBRARY.filter((x) => x.layer === 'code')) expect(r.summary.length, r.id).toBeLessThan(160);
  });

  it('unchecked rules show no section and no bound', () => {
    const un = LEGAL_LIBRARY.filter((x) => !x.checked);
    expect(un.length).toBeGreaterThan(0);
    for (const r of un) {
      expect(r.section, r.id).toBeUndefined();
      expect(r.bound, r.id).toBeUndefined();
    }
  });

  it('ids are unique', () => {
    const ids = LEGAL_LIBRARY.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('IPC rules are Texas only', () => {
    for (const r of LEGAL_LIBRARY.filter((x) => x.source === 'IPC')) expect(r.jurisdiction).toBe('US-TX');
    const ipc = LEGAL_LIBRARY.filter((x) => x.source === 'IPC' && x.checked);
    expect(ipc.map((r) => r.id).sort()).toEqual(['tx-ipc-312.5', 'tx-ipc-312.9']);
    for (const r of ipc) expect(r).toMatchObject({ force: 'default', edition: 'IPC 2021 text read; Texas names the 2018 edition' });
    expect(ipc.find((r) => r.id === 'tx-ipc-312.9')!.summary.startsWith('Shower liners:')).toBe(true);
  });

  it('no dashes or middle dots in any text', () => {
    expect(JSON.stringify(LEGAL_LIBRARY)).not.toMatch(/[\u2013\u2014\u00b7]/);
  });

  it('the seeded forces match the spec table', () => {
    const by = (id: string) => LEGAL_LIBRARY.find((r) => r.id === id)!;
    expect(by('tx-53.101-retainage')).toMatchObject({ force: 'info', binds: 'owner' });
    expect(by('tx-16.009-cover')).toMatchObject({ force: 'default', bound: { op: '>=', value: 10 } });
    expect(by('tx-16.009-cover').note).toMatch(/6 years/);
    expect(by('ca-8811-retention')).toMatchObject({ force: 'must', binds: 'all', contractsFrom: '2026-01-01', exemptMaxStories: 4 });
    expect(by('ca-8811-retention').note).toMatch(/bond/);
    expect(by('ca-8812-release')).toMatchObject({ force: 'must', bound: { op: '<=', value: 45 } });
    expect(by('us-1926.417-tag')).toMatchObject({ force: 'must', binds: 'contractor', jurisdiction: 'US' });
  });

  it('clock rules are built from the packs, not retyped', () => {
    for (const id of ['US-TX', 'US-CA'] as const) {
      for (const c of RULES[id].clocks) {
        const r = LEGAL_LIBRARY.find((x) => x.target.kind === 'setting' && x.target.key === `clock:${c.label}` && x.jurisdiction === id)!;
        expect(r, c.label).toBeDefined();
        expect(r.bound!.value).toBe(c.days);
        expect(r.url).toBe(c.url);
        expect(r.force).toBe('must');
      }
      const due = LEGAL_LIBRARY.find((x) => x.target.kind === 'setting' && x.target.key === 'dueDays' && x.jurisdiction === id)!;
      expect(due.bound).toMatchObject({ op: '<=', value: RULES[id].dueDays });
    }
  });
});
