// The legal register page: every rule in force and every flag with reasons and names, for counsel or a VP.
import { describe, expect, it } from 'vitest';
import { renderLegalRegister } from '../src/core/legalRegister';
import type { LegalFlag, LegalRule } from '../src/core/legalTypes';

const statute: LegalRule = {
  id: 'tx-53.101-retainage', jurisdiction: 'US-TX', layer: 'state', source: 'Tex. Prop. Code', section: '§53.101(a)',
  url: 'https://statutes.capitol.texas.gov/Docs/PR/htm/PR.53.htm', summary: 'The owner reserves 10% until 30 days after completion.',
  target: { kind: 'setting', key: 'retainagePct' }, force: 'info', binds: 'owner', checked: true, checkedOn: '2026-12-17', note: 'Binds the owner, not a trade work order.',
};
const code: LegalRule = {
  id: 'ipc-312.9', jurisdiction: 'US-TX', layer: 'code', source: 'IPC', section: '§312.9', url: 'https://codes.iccsafe.org/', edition: 'IPC 2021',
  summary: 'Shower liners: hold water at least 15 min.', target: { kind: 'step', match: { procedureId: 'MS-WP-03', stepNo: 7 }, on: 'period' },
  bound: { op: '>=', value: 15, unit: 'min' }, force: 'default', binds: 'contractor', checked: true, checkedOn: '2026-12-17',
};
const unchecked: LegalRule = { id: 'irc-wet', jurisdiction: 'US-TX', layer: 'code', source: 'IRC', summary: 'Wet area rules.', target: { kind: 'step', match: {}, on: 'info' }, force: 'info', binds: 'all', checked: false };
const site: LegalRule = {
  id: 'site-p1-7.2', jurisdiction: 'site', layer: 'private', source: 'Subcontract', summary: 'Retainage at least 10%.',
  page: { pageId: 'p1', title: 'DemoDev subcontract terms', version: 3, clause: '7.2', url: 'https://example.test/p1' },
  target: { kind: 'setting', key: 'retainagePct' }, bound: { op: '>=', value: 10, unit: '%' }, force: 'must', binds: 'builder', checked: true,
};
const flag: LegalFlag = {
  id: 'f1', ruleId: 'site-p1-7.2', cite: 'DemoDev subcontract terms, clause 7.2', scope: { kind: 'wo', woId: 'WO-121' }, key: 'wo:WO-121:retainagePct:site-p1-7.2',
  from: 10, to: 5, line: 'Below the subcontract: at least 10%.', gate: true, reason: 'Trade agreed a lower hold in writing.', by: 'u1', at: '2026-12-15T10:00:00Z',
  ack: { by: 'u2', at: '2026-12-15T11:00:00Z', reason: 'Checked the signed letter on file.' },
};

const html = renderLegalRegister({ property: 'DemoDev Skyline', packLabel: 'Texas, USA', rules: [statute, code, unchecked, site], flags: [flag], names: { u1: 'Jordan Lee', u2: 'Megan Shaw' }, at: '2026-12-17T09:00:00Z' });

describe('legal register page', () => {
  it('has one row per rule with cite and link', () => {
    const rows = html.match(/<tr data-rule=/g) || [];
    expect(rows).toHaveLength(4);
    expect(html).toContain('Tex. Prop. Code §53.101(a)');
    expect(html).toContain('href="https://statutes.capitol.texas.gov/Docs/PR/htm/PR.53.htm"');
    expect(html).toContain('DemoDev subcontract terms, clause 7.2');
    expect(html).toContain('href="https://example.test/p1"');
    expect(html).toContain('IPC 2021');
  });
  it('says Not checked yet for an unchecked rule, and shows notes', () => {
    expect(html).toContain('Not checked yet');
    expect(html).toContain('Binds the owner, not a trade work order.');
    expect(html).toContain('2026-12-17');
  });
  it('lists each flag with both reasons and names', () => {
    for (const s of ['Trade agreed a lower hold in writing.', 'Checked the signed letter on file.', 'Jordan Lee', 'Megan Shaw', 'WO-121']) expect(html).toContain(s);
    expect(html).not.toContain('u1<');
  });
  it('carries the legal label and never quotes a code summary', () => {
    expect(html).toContain('Indicative, not legal advice.');
    expect(html).not.toMatch(/["“]Shower liners/);
    expect(html).not.toMatch(/[–—·]/);
  });
  it('escapes HTML in names and reasons', () => {
    const h = renderLegalRegister({ property: '<x>', packLabel: 'p', rules: [], flags: [{ ...flag, reason: '<script>alert(1)</script> ok' }], names: {}, at: '2026-12-17T09:00:00Z' });
    expect(h).not.toContain('<script>');
    expect(h).not.toContain('<x>');
  });
});
