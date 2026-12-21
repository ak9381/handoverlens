import { describe, expect, it } from 'vitest';
import { entryProblem, milesBetween, proofLine, rankNearby, splitHandedBack, zipPoint, type DirectoryEntry } from '../src/core/nearby';
import type { Scorecard } from '../src/core/scorecard';

const card = (contractor: string, discipline: string, closed: number, comebackOf: string[] = []): Scorecard => ({
  contractor, trade: discipline, discipline, woIds: [], assigned: closed, closed,
  comebacks: comebackOf.map((of, i) => ({ issueKey: `HL-${900 + i}`, of, unitId: 'A-01-0101' })),
  comebackRate: '', claimsOver: 0, claimsAccepted: 0, claimsSentBack: 0, claimsWaiting: 0, currency: 'USD', line: '', detail: '',
});

const dir: DirectoryEntry[] = [
  { name: 'AquaSeal Contractors', trades: ['plumbing'], baseZip: '78741', radiusMiles: 25 },
  { name: 'Bluebonnet Pipeworks', trades: ['plumbing'], baseZip: '78704', radiusMiles: 15 },
  { name: 'Far Away Plumbing', trades: ['plumbing'], baseZip: '78613', radiusMiles: 5 },
  { name: 'Cedar Spark Electric', trades: ['electrical'], baseZip: '78702', radiusMiles: 20 },
];

describe('nearby contractors', () => {
  it('measures straight-line miles between ZIP centres', () => {
    const m = milesBetween(zipPoint('78701')!, zipPoint('78741')!);
    expect(m).toBeGreaterThan(2);
    expect(m).toBeLessThan(4);
    expect(milesBetween(zipPoint('78701')!, zipPoint('78701')!)).toBe(0);
  });

  it('knows every US ZIP code area from the Census ZCTA file, to 3 decimals', () => {
    expect(zipPoint('10001')).toEqual({ lat: 40.751, lng: -73.997 });
    expect(zipPoint('99501')).toEqual({ lat: 61.22, lng: -149.858 });
    expect(zipPoint('00601')).toEqual({ lat: 18.181, lng: -66.75 });
    expect(zipPoint('96799')).toEqual({ lat: -14.325, lng: -170.752 });
    expect(zipPoint('99929')).toEqual({ lat: 56.221, lng: -131.924 });
    expect(zipPoint('78701')).toEqual({ lat: 30.271, lng: -97.743 });
    expect(zipPoint(' 78741-1234 ')).toEqual({ lat: 30.23, lng: -97.714 });
    expect(Math.round(milesBetween(zipPoint('10001')!, zipPoint('99501')!))).toBeGreaterThan(3300);
  });

  it('gives no distance for a ZIP it does not know, never a guess', () => {
    for (const z of ['00000', '78999', '99999', '7870', 'abcde', '']) expect(zipPoint(z)).toBeUndefined();
    const r = rankNearby({ homeZip: '00000', trade: 'plumbing', directory: dir, workOrderNames: ['AquaSeal Contractors'], cards: [] });
    expect(r.map((x) => x.name)).toEqual(['AquaSeal Contractors']);
    expect(r[0].miles).toBeUndefined();
  });

  it('keeps only the trade, and only contractors whose area covers the home', () => {
    const r = rankNearby({ homeZip: '78701', trade: 'plumbing', directory: dir, workOrderNames: [], cards: [] });
    expect(r.map((x) => x.name)).toEqual(['Bluebonnet Pipeworks', 'AquaSeal Contractors']);
  });

  it('ranks proven first time ahead of distance, and no closed work last', () => {
    const cards = [card('AquaSeal Contractors', 'plumbing', 4, ['HL-13']), card('Bluebonnet Pipeworks', 'plumbing', 3)];
    const r = rankNearby({ homeZip: '78701', trade: 'plumbing', directory: [...dir, { name: 'New Crew Plumbing', trades: ['plumbing'], baseZip: '78701', radiusMiles: 10 }], workOrderNames: ['AquaSeal Contractors'], cards });
    expect(r.map((x) => x.name)).toEqual(['Bluebonnet Pipeworks', 'AquaSeal Contractors', 'New Crew Plumbing']);
    expect(r[1]).toMatchObject({ onWorkOrder: true, closed: 4, provenFirstTime: 3, proofLine: '3 of 4 proven first time' });
    expect(r[2].proofLine).toBe('No proven work here yet');
    expect(r[2].proofShare).toBeUndefined();
  });

  it('flags a contractor who handed this punch item back and sorts it last; split takes it out of the ranking', () => {
    const cards = [card('AquaSeal Contractors', 'plumbing', 3, ['HL-13']), card('Bluebonnet Pipeworks', 'plumbing', 1, ['HL-7'])];
    const r = rankNearby({ homeZip: '78701', trade: 'plumbing', directory: dir, workOrderNames: ['AquaSeal Contractors'], cards, handedBack: ['AquaSeal Contractors'] });
    expect(r.map((x) => x.name)).toEqual(['Bluebonnet Pipeworks', 'AquaSeal Contractors']);
    expect(r[1]).toMatchObject({ handedBack: true, onWorkOrder: true, proofLine: '2 of 3 proven first time' });
    expect(r[0].handedBack).toBeUndefined();
    const s = splitHandedBack(r);
    expect(s.nearby.map((x) => x.name)).toEqual(['Bluebonnet Pipeworks']);
    expect(s.handedBack.map((x) => x.name)).toEqual(['AquaSeal Contractors']);
  });

  it('counts several comebacks on one item once', () => {
    const r = rankNearby({ homeZip: '78701', trade: 'plumbing', directory: dir, workOrderNames: [], cards: [card('AquaSeal Contractors', 'plumbing', 2, ['HL-1', 'HL-1'])] });
    expect(r[0].provenFirstTime).toBe(1);
  });

  it('says counts under five closed and a share from five', () => {
    expect(proofLine(2, 2)).toBe('2 of 2 proven first time');
    expect(proofLine(9, 10)).toBe('90% proven first time');
    expect(proofLine(0, 0)).toBe('No proven work here yet');
  });

  it('checks typed-in directory entries', () => {
    expect(entryProblem({ name: 'X', trades: ['plumbing'], baseZip: '78701', radiusMiles: 10 })).toBeNull();
    expect(entryProblem({ name: 'X', trades: [], baseZip: '78701', radiusMiles: 10 })).toMatch(/trade/);
    expect(entryProblem({ name: 'X', trades: ['plumbing'], baseZip: '787', radiusMiles: 10 })).toMatch(/ZIP/);
    expect(entryProblem({ name: 'X', trades: ['plumbing'], baseZip: '78701', radiusMiles: 0 })).toMatch(/1 to 100/);
  });
});
