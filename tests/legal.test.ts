import { describe, expect, it } from 'vitest';
import { LEGAL_LIBRARY } from '../src/core/legalRules';
import { ackProblem, checkHours, checkSetting, checkStep, citeOf, gateOf, jurisdictionOf, legalRules, openHolds, reasonOf } from '../src/core/legal';
import type { LegalFlag, LegalRule, LegalState, PinnedRules } from '../src/core/legalTypes';
import { RULES, INDIA_RERA } from '../src/core/rules';
import { PROCEDURES } from '../src/seed/demodev';
import type { Step } from '../src/core/types';

const tx = legalRules(RULES['US-TX'], []);
const ca = legalRules(RULES['US-CA'], []);

const step = (procedureId: string, stepNo: number, patch: Partial<Step> = {}): Step => {
  const s = PROCEDURES.find((p) => p.procedureId === procedureId)!.steps.find((x) => x.stepNo === stepNo)!;
  return { ...s, stepId: `${procedureId}#${stepNo}`, ...patch };
};

const page = { pageId: '901', title: 'DemoDev subcontract terms', version: 3, clause: '9.1', url: 'https://example.atlassian.net/wiki/x/901' };
const pinned = (patch: Partial<LegalRule>): LegalRule => ({
  id: 'site-901-9.1', jurisdiction: 'site', layer: 'private', source: 'DemoDev subcontract terms', page, summary: 'Cure notice of at least 5 working days.',
  target: { kind: 'setting', key: 'cureDays' }, bound: { op: '>=', value: 5, unit: 'working days' }, force: 'must', binds: 'contractor', checked: true, ...patch,
});
const pin = (rules: LegalRule[]): PinnedRules => ({ pageId: '901', url: page.url, title: page.title, version: 3, kind: 'subcontract', rules, by: 'u9', at: '2026-12-17T10:00:00Z' });

describe('checkSetting', () => {
  it('Texas retainage below 10% is information only', () => {
    const fs = checkSetting('retainagePct', 0, tx, {});
    const f = fs.filter((x) => x.rule.id === 'tx-53.101-retainage');
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ status: 'info', gate: false, cite: 'Tex. Prop. Code §53.101(a)' });
    expect(fs.some((x) => x.status === 'deviates')).toBe(false);
  });

  it('California §8811 caps retention at 5% with its exemptions', () => {
    const f = checkSetting('retainagePct', 10, ca, { stories: 13 }).find((x) => x.rule.id === 'ca-8811-retention')!;
    expect(f).toMatchObject({ status: 'deviates', gate: true, cite: 'Cal. Civ. Code §8811' });
    expect(f.options.some((o) => o.includes('5% or less'))).toBe(true);
    const at = (ctx: { stories?: number; contractDate?: string }) => checkSetting('retainagePct', 10, ca, ctx).find((x) => x.rule.id === 'ca-8811-retention')!;
    expect(at({ stories: 4 })).toMatchObject({ status: 'info', gate: false });
    expect(at({ stories: 13, contractDate: '2025-11-01' })).toMatchObject({ status: 'info', gate: false });
    expect(at({ stories: 13, contractDate: '2026-03-01' })).toMatchObject({ status: 'deviates', gate: true });
    expect(checkSetting('retainagePct', 5, ca, { stories: 13 }).find((x) => x.rule.id === 'ca-8811-retention')!.status).toBe('meets');
  });

  it('restore option names the earlier value when the caller gives it', () => {
    const f = checkSetting('retainagePct', 10, ca, { stories: 13, from: 5 }).find((x) => x.gate)!;
    expect(f.options).toContain('Restore 5%.');
    expect(f.options).toContain('Keep it with a written reason. A second person must acknowledge.');
  });

  it('Texas repair offer due date', () => {
    const late = checkSetting('dueDays', 90, tx, {});
    expect(late).toHaveLength(1);
    expect(late[0]).toMatchObject({ status: 'deviates', gate: true, cite: 'Tex. Prop. Code §27.004(b)' });
    expect(checkSetting('dueDays', 30, tx, {})[0].status).toBe('exceeds');
  });

  it('Texas clocks come from the pack, the owner answer can only grow', () => {
    const offer = RULES['US-TX'].clocks.find((c) => c.afterOffer)!;
    expect(checkSetting(`clock:${offer.label}`, 20, tx, {})[0]).toMatchObject({ status: 'deviates', gate: true });
    const inspect = RULES['US-TX'].clocks[0];
    expect(checkSetting(`clock:${inspect.label}`, 40, tx, {})[0]).toMatchObject({ status: 'deviates', cite: 'Tex. Prop. Code §27.004(a)' });
    expect(checkSetting(`clock:${inspect.label}`, 35, tx, {})[0].status).toBe('meets');
  });

  it('cover years under 10 in Texas is a default deviation with the 6-year note', () => {
    const f = checkSetting('coverYears', 8, tx, {})[0];
    expect(f).toMatchObject({ status: 'deviates', gate: false });
    expect(f.rule.note).toMatch(/6 years|six years/);
    expect(f.options).toContain('Keep it with a written reason.');
    expect(checkSetting('coverYears', 10, tx, {})[0].status).toBe('meets');
  });

  it('cure days have no shipped rule, a pinned clause gates', () => {
    expect(checkSetting('cureDays', 2, tx, {})).toEqual([]);
    const rules = legalRules(RULES['US-TX'], [pin([pinned({})])]);
    const fs = checkSetting('cureDays', 2, rules, {});
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ status: 'deviates', gate: true, cite: 'DemoDev subcontract terms, clause 9.1' });
  });

  it('a pinned retainage clause gates beside the §53.101 info', () => {
    const rules = legalRules(RULES['US-TX'], [pin([pinned({ id: 'site-901-4.2', target: { kind: 'setting', key: 'retainagePct' }, bound: { op: '>=', value: 10, unit: '%' }, page: { ...page, clause: '4.2' } })])]);
    const fs = checkSetting('retainagePct', 0, rules, {});
    const dev = fs.filter((x) => x.status === 'deviates');
    expect(dev).toHaveLength(1);
    expect(dev[0]).toMatchObject({ gate: true, cite: 'DemoDev subcontract terms, clause 4.2' });
    expect(fs.some((x) => x.rule.id === 'tx-53.101-retainage' && x.status === 'info')).toBe(true);
    expect(gateOf(fs)).toBe(dev[0]);
  });

  it('units that do not convert are not compared', () => {
    const rules = [pinned({ bound: { op: '>=', value: 1, unit: 'weeks' } })];
    expect(checkSetting('cureDays', 2, rules, {})[0]).toMatchObject({ status: 'cannot_compare', gate: false });
  });

  it('an unchecked rule with a bound never deviates', () => {
    const r = pinned({ checked: false, section: undefined });
    const f = checkSetting('cureDays', 0, [r], {})[0];
    expect(f).toMatchObject({ status: 'not_checked', gate: false });
    for (const rule of LEGAL_LIBRARY.filter((x) => !x.checked)) {
      if (rule.target.kind === 'setting') expect(checkSetting(rule.target.key, -999, [rule], {})[0].status).toBe('not_checked');
    }
  });
});

describe('checkStep', () => {
  it('IPC §312.9 on the ponding test', () => {
    const f = checkStep(step('MS-WP-03', 7), 'MS-WP-03', tx).find((x) => x.rule.id === 'tx-ipc-312.9')!;
    expect(f).toMatchObject({ status: 'exceeds', gate: false, line: 'Meets IPC §312.9 (shower liners): hold at least 15 min. This step holds 24 h.' });
    const short = step('MS-WP-03', 7, { limit: { op: '<=', value: 0.08, unit: 'in', period: '10 min' } });
    expect(checkStep(short, 'MS-WP-03', tx).find((x) => x.rule.id === 'tx-ipc-312.9')).toMatchObject({
      status: 'deviates', gate: false, line: 'Below IPC §312.9 (shower liners): hold at least 15 min. This step holds 10 min.',
    });
    const cycles = step('MS-WP-03', 7, { limit: { op: '<=', value: 0.08, unit: 'in', period: '3 cycles' } });
    const c = checkStep(cycles, 'MS-WP-03', tx).find((x) => x.rule.id === 'tx-ipc-312.9')!;
    expect(c).toMatchObject({ status: 'cannot_compare', gate: false });
    expect(c.line).toContain('Check this one by hand.');
  });

  it('the IPC rules are Texas only', () => {
    for (const n of [5, 7]) expect(checkStep(step('MS-WP-03', n), 'MS-WP-03', ca).some((x) => x.rule.source === 'IPC')).toBe(false);
  });

  it('IPC §312.5 on the pressure test, OSHA tag on lockout', () => {
    expect(checkStep(step('MS-WP-03', 5), 'MS-WP-03', tx).find((x) => x.rule.id === 'tx-ipc-312.5')!.status).toBe('meets');
    const ok = checkStep(step('MS-EL-02', 1), 'MS-EL-02', tx).find((x) => x.cite === '29 CFR 1926.417')!;
    expect(ok.status).toBe('meets');
    const bad = checkStep(step('MS-EL-02', 1, { evidence: 'Photo of the breaker' }), 'MS-EL-02', tx).find((x) => x.cite === '29 CFR 1926.417')!;
    expect(bad).toMatchObject({ status: 'deviates', gate: true });
    expect(gateOf(checkStep(step('MS-EL-02', 1, { evidence: 'Photo of the breaker' }), 'MS-EL-02', tx))).toEqual(bad);
  });

  it('electrical code steps read not checked', () => {
    const fs = checkStep(step('MS-EL-02', 4), 'MS-EL-02', tx);
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ status: 'not_checked', gate: false });
    expect(fs[0].rule.section).toBeUndefined();
  });

  it('a step in words the list does not know has no finding', () => {
    expect(checkStep(step('MS-WP-03', 8), 'MS-WP-03', tx)).toEqual([]);
    expect(checkStep(step('MS-WP-03', 8, { name: 'Something new entirely' }), 'MS-XX-01', tx)).toEqual([]);
  });

  it('a contractor sees only rules that bind it or everyone', () => {
    const owner = pinned({ id: 'o', binds: 'owner', target: { kind: 'step', match: {}, on: 'info' }, bound: undefined, force: 'info' });
    const builder = { ...owner, id: 'b', binds: 'builder' as const };
    const all = { ...owner, id: 'a', binds: 'all' as const };
    const ids = checkStep(step('MS-WP-03', 8), 'MS-WP-03', [owner, builder, all], 'contractor').map((f) => f.rule.id);
    expect(ids).toEqual(['a']);
    expect(checkStep(step('MS-WP-03', 8), 'MS-WP-03', [owner, builder, all]).map((f) => f.rule.id)).toEqual(['o', 'b', 'a']);
  });

  it('a value rule in other units is not compared', () => {
    const r = pinned({ target: { kind: 'step', match: { procedureId: 'MS-WP-03', stepNo: 5 }, on: 'value' }, bound: { op: '<=', value: 10, unit: 'kPa drop' } });
    expect(checkStep(step('MS-WP-03', 5), 'MS-WP-03', [r])[0].status).toBe('cannot_compare');
    const same = { ...r, bound: { op: '<=' as const, value: 1, unit: 'psi drop' } };
    expect(checkStep(step('MS-WP-03', 5), 'MS-WP-03', [same])[0]).toMatchObject({ status: 'deviates', gate: true });
  });
});

describe('checkHours', () => {
  const hoa = pinned({ id: 'site-902-2', target: { kind: 'step', match: {}, on: 'hours' }, bound: undefined, hours: { from: '08:00', to: '18:00', days: [1, 2, 3, 4, 5] }, force: 'default', page: { ...page, title: 'DemoDev Skyline HOA rules', clause: '2' } });
  const s = step('MS-WP-03', 2);
  it('records outside work hours deviate, never gate', () => {
    // 15 Dec 2026 is a Tuesday; Chicago is UTC-6 in December.
    const late = checkHours([hoa], s, 'MS-WP-03', '2026-12-16T01:10:00Z', 'America/Chicago')!; // Tuesday 19:10
    expect(late).toMatchObject({ status: 'deviates', gate: false });
    expect(checkHours([hoa], s, 'MS-WP-03', '2026-12-15T15:00:00Z', 'America/Chicago')).toBeUndefined(); // Tuesday 09:00
    expect(checkHours([hoa], s, 'MS-WP-03', '2026-12-19T16:00:00Z', 'America/Chicago')).toMatchObject({ status: 'deviates', gate: false }); // Saturday 10:00
  });
  it('an unchecked hours rule says nothing', () => {
    expect(checkHours([{ ...hoa, checked: false }], s, 'MS-WP-03', '2026-12-19T16:00:00Z', 'America/Chicago')).toBeUndefined();
  });
});

describe('holds and acknowledgment', () => {
  const flag: LegalFlag = {
    id: 'f1', ruleId: 'r', cite: 'c', scope: { kind: 'procedure', procedureId: 'MS-WP-03', stepNo: 7, version: 5 }, key: 'proc:MS-WP-03#7:r',
    to: '10 min', line: 'l', gate: true, by: 'u1', at: '2026-12-17T10:00:00Z',
  };
  const state: LegalState = { pins: [], flags: [flag] };
  const at = (version: number) => openHolds(state, { kind: 'procedure', procedureId: 'MS-WP-03', stepNo: 7, version });

  it('items on an older procedure version are not held', () => {
    expect(at(4)).toEqual([]);
    expect(at(5)).toEqual([flag]);
    expect(at(6)).toEqual([flag]);
  });

  it('acknowledged, closed or non-gating flags hold nothing', () => {
    const s2 = (f: Partial<LegalFlag>): LegalState => ({ pins: [], flags: [{ ...flag, ...f }] });
    const sc = { kind: 'procedure' as const, procedureId: 'MS-WP-03', stepNo: 7, version: 6 };
    expect(openHolds(s2({ ack: { by: 'u2', at: 'x', reason: 'a long enough reason' } }), sc)).toEqual([]);
    expect(openHolds(s2({ closed: { at: 'x', why: 'restored' } }), sc)).toEqual([]);
    expect(openHolds(s2({ gate: false }), sc)).toEqual([]);
    const wo: LegalFlag = { ...flag, scope: { kind: 'wo', woId: 'WO-121' }, key: 'wo:WO-121:retainagePct:r' };
    expect(openHolds({ pins: [], flags: [wo] }, { kind: 'wo', woId: 'WO-121' })).toEqual([wo]);
    expect(openHolds({ pins: [], flags: [wo] }, { kind: 'wo', woId: 'WO-122' })).toEqual([]);
    expect(openHolds({ pins: [], flags: [wo] }, { kind: 'pack' })).toEqual([]);
  });

  it('the changer and the page author cannot acknowledge', () => {
    expect(typeof ackProblem(flag, 'u1', 'a long enough reason')).toBe('string');
    expect(typeof ackProblem({ ...flag, author: 'u3' }, 'u3', 'a long enough reason')).toBe('string');
    expect(typeof ackProblem(flag, 'u2', 'short')).toBe('string');
    expect(ackProblem(flag, 'u2', '0123456789')).toBeUndefined();
    expect(typeof ackProblem({ ...flag, ack: { by: 'u2', at: 'x', reason: 'a long enough reason' } }, 'u4', 'a long enough reason')).toBe('string');
  });

  it('reasonOf trims and bounds', () => {
    expect(reasonOf('  0123456789  ')).toBe('0123456789');
    expect(reasonOf('012345678')).toBeUndefined();
    expect(reasonOf('x'.repeat(300))).toHaveLength(300);
    expect(reasonOf('x'.repeat(301))).toBeUndefined();
    expect(reasonOf(42)).toBeUndefined();
    expect(reasonOf(undefined)).toBeUndefined();
  });
});

describe('rule sets', () => {
  it('jurisdiction from id or a custom pack with a library label', () => {
    expect(jurisdictionOf(RULES['US-TX'])).toBe('US-TX');
    expect(jurisdictionOf({ ...RULES['US-CA'], id: 'custom' })).toBe('US-CA');
    expect(jurisdictionOf({ ...RULES['US-CA'], id: 'custom', label: 'Somewhere' })).toBeUndefined();
    expect(jurisdictionOf(INDIA_RERA)).toBeUndefined();
  });

  it('a pack gets US rules, its own state and the pins', () => {
    expect(tx.every((r) => r.jurisdiction === 'US' || r.jurisdiction === 'US-TX')).toBe(true);
    expect(ca.every((r) => r.jurisdiction === 'US' || r.jurisdiction === 'US-CA')).toBe(true);
    expect(legalRules(INDIA_RERA, []).every((r) => r.jurisdiction === 'US')).toBe(true);
    const p = pinned({});
    expect(legalRules(RULES['US-TX'], [pin([p])])).toContain(p);
  });

  it('citeOf', () => {
    expect(citeOf(pinned({}))).toBe('DemoDev subcontract terms, clause 9.1');
    expect(citeOf(LEGAL_LIBRARY.find((r) => r.id === 'tx-53.101-retainage')!)).toBe('Tex. Prop. Code §53.101(a)');
  });
});
