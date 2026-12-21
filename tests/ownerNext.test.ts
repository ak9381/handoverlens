// What happens next after an owner's report: fixed rules only (safety table, rules pack, warranty, procedure steps).
import { describe, expect, it } from 'vitest';
import { askFixer, ownerNext, packForZip, rightsOf, RIGHTS_NOTE } from '../src/core/ownerNext';
import { RULES } from '../src/core/rules';
import { PROCEDURES } from '../src/seed/demodev';
import { STARTER_PROCEDURES } from '../src/seed/starter';

const WP = PROCEDURES.find((p) => p.procedureId === 'MS-WP-03')!.steps;
const EL = PROCEDURES.find((p) => p.procedureId === 'MS-EL-02')!.steps;

describe('askFixer', () => {
  it('the leak repair: moisture photo, source, pressure test held 15 min, membrane 4 in up, ponding test', () => {
    const a = askFixer(WP);
    expect(a.map((s) => s.stepNo)).toEqual([1, 3, 5, 6, 7]);
    expect(a.map((s) => s.words)).toContain('Pressure test at 100 psi, held 15 min');
    expect(a.map((s) => s.words)).toContain('Apply membrane, two coats, 4 in up the wall');
    expect(a.find((s) => s.stepNo === 5)).toMatchObject({ icon: 'ruler', critical: true });
    expect(a.find((s) => s.stepNo === 1)).toMatchObject({ icon: 'camera', critical: false, proof: 'Photo of the stain with a moisture meter reading in the frame' });
    expect(a.find((s) => s.stepNo === 6)?.icon).toBe('wrench');
  });
  it('leaves out plain work steps that stay visible, and caps the rail', () => {
    expect(askFixer(EL).map((s) => s.stepNo)).toEqual([1, 2, 3, 4, 6]);
    expect(askFixer(WP, 2)).toHaveLength(2);
    expect(askFixer([])).toEqual([]);
  });
  it('every starter procedure gives at least one step to ask for, each with its proof words', () => {
    for (const p of STARTER_PROCEDURES) {
      const a = askFixer(p.steps);
      expect(a.length, p.procedureId).toBeGreaterThan(0);
      for (const s of a) expect(s.proof.length).toBeGreaterThan(0);
    }
  });
});

describe('rightsOf', () => {
  it('Texas: inspect by day 35, offer by day 60, 25 days to answer, 60 days to finish after acceptance; each cited', () => {
    const r = rightsOf(RULES['US-TX']);
    expect(r.state).toBe('Texas, USA');
    expect(r.due).toEqual({ at: 60, words: 'Repair offer due' });
    expect(rightsOf(RULES['US-TX'], undefined, 45).due.at).toBe(45);
    expect(r.days.map((d) => [d.at, d.from])).toEqual([[35, 'claim'], [60, 'claim'], [25, 'offer'], [60, 'acceptance']]);
    for (const d of r.days) expect(d.cite).toMatch(/§27\.004/);
    expect(r.years).toEqual([{ at: 10, short: 'Limit to sue', words: 'Limit to sue', cite: RULES['US-TX'].coverLabel, from: 'handover' }]);
    expect(r.days.map((d) => d.short)).toEqual(['Inspect', 'Offer', 'You answer', 'Repairs done']);
    expect(rightsOf(RULES['US-CA']).days.map((d) => d.short)).toEqual(['Reply', 'Inspect', 'Offer', 'Repairs done']);
    expect(r.footer).toMatch(/^Information only, not legal advice/);
    expect(RIGHTS_NOTE).toBe('Information only, not legal advice.');
  });
  it("the builder's warranty joins the years, shortest first, with its end date", () => {
    const r = rightsOf(RULES['US-CA'], { kind: 'systems', years: 2, ends: '2028-09-22T00:00:00.000Z' });
    expect(r.years.map((y) => [y.at, y.words])).toEqual([[2, 'Systems warranty from your builder'], [10, 'Limit to sue']]);
    expect(r.years[0].ends).toBe('2028-09-22T00:00:00.000Z');
    expect(r.days[0]).toMatchObject({ at: 14, cite: 'Cal. Civ. Code §913' });
  });
});

describe('packForZip', () => {
  it('Texas and California ZIPs have a pack; others and bad ZIPs do not', () => {
    expect(packForZip('78701')?.id).toBe('US-TX');
    expect(packForZip('94103')?.id).toBe('US-CA');
    expect(packForZip('10001')).toBeUndefined();
    expect(packForZip('abc')).toBeUndefined();
  });
});

describe('ownerNext', () => {
  const proc = { title: 'MS-WP-03 Bathroom waterproofing repair', url: 'https://x/wiki/1', steps: WP.map((s) => ({ ...s, stepId: `MS-WP-03#${s.stepNo}` })) };
  it('a dangerous leak inside the warranty: the water line, the builder sends its contractor, the steps to ask for', () => {
    const n = ownerNext({ ref: 'HL-40', link: 'https://site/browse/HL-40', hazard: 'water', trade: 'plumbing', pack: RULES['US-TX'], cover: { kind: 'systems', years: 2, ends: '2028-09-22T00:00:00.000Z', inside: true }, assigned: 'AquaSeal Contractors', procedure: proc });
    expect(n.safety).toBe('Make it safe first. Turn off the water at the main valve.');
    expect(n.covered).toBe(true);
    expect(n.assigned).toBe('AquaSeal Contractors');
    expect(n.procedure?.steps.map((s) => s.stepNo)).toEqual([1, 3, 5, 6, 7]);
    expect(n.rights?.years[0].words).toBe('Systems warranty from your builder');
    expect(n.link).toBe('https://site/browse/HL-40');
  });
  it('no danger, after the warranty, no procedure, no pack: an empty safety line and nothing made up', () => {
    const n = ownerNext({ ref: 'HL-41', hazard: 'none', trade: 'architectural', cover: { kind: 'workmanship', years: 1, inside: false } });
    expect(n).toEqual({ ref: 'HL-41', hazard: 'none', safety: '', trade: 'architectural', covered: false });
  });
  it('no handover date: covered is unknown', () => {
    expect(ownerNext({ ref: 'HL-42', hazard: 'none', trade: 'plumbing', cover: { kind: 'systems', years: 2, inside: null } }).covered).toBeNull();
  });
});

import { rightsOf as rightsOfSame } from '../src/core/ownerNext';
import { describe as d2, it as i2, expect as e2 } from 'vitest';
d2('rights marks on the same year', () => {
  i2('a warranty and the limit to sue at the same year become one mark with both cited', () => {
    const pack = { label: 'Texas', dueDays: 30, dueLabel: 'Fix due', clocks: [], coverYears: 10, coverLabel: 'Tex. Civ. Prac. & Rem. Code 16.009', footer: '' } as never;
    const r = rightsOfSame(pack, { kind: 'structural', years: 10 });
    e2(r.years.filter((y) => y.at === 10)).toHaveLength(1);
    e2(r.years[0].cite).toContain('16.009');
  });
});
