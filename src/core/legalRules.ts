// The shipped legal rules (spec docs/superpowers/specs/2026-12-17-legal-agent-design.md, "Seeded rules"). Pure data.
// checked: true only where the text at url was read on checkedOn. Unchecked rows carry no section and no bound, so they
// never flag or gate. Code text is never quoted: section, one line in our words, link. Indicative, not legal advice.
import type { Jurisdiction, LegalRule, StepMatch } from './legalTypes';
import { RULES, TX_RETAINAGE, type RulesPackId } from './rules';

const TX_PROP = 'Tex. Prop. Code';
const IPC_URL = 'https://up.codes/viewer/texas/ipc-2021/chapter/3/general-regulations';
const IPC_EDITION = 'IPC 2021 text read; Texas names the 2018 edition';

const info = (match: StepMatch) => ({ kind: 'step' as const, match, on: 'info' as const });

/** "Tex. Prop. Code §27.004(a)" as source and section. */
function split(cite: string): { source: string; section?: string } {
  const i = cite.indexOf('§');
  return i < 0 ? { source: cite } : { source: cite.slice(0, i).trim(), section: cite.slice(i) };
}

/** The pack's claim clocks and due days as rules, read from RULES so no number is typed twice. */
function clockRules(id: RulesPackId, prefix: string, checkedOn: string, dueSection: string): LegalRule[] {
  const pack = RULES[id];
  const clocks: LegalRule[] = pack.clocks.map((c, i) => ({
    id: `${prefix}-clock-${i + 1}`,
    jurisdiction: id as Jurisdiction,
    layer: 'state',
    ...split(c.source),
    url: c.url,
    summary: c.afterOffer ? `${c.label}: the owner gets at least ${c.days} days.` : `${c.label}: within ${c.days} days.`,
    target: { kind: 'setting', key: `clock:${c.label}` },
    // The owner's own time to answer can be given longer, never shorter; the builder's clocks can be shorter.
    bound: { op: c.afterOffer ? '>=' : '<=', value: c.days, unit: 'days' },
    force: 'must',
    binds: 'builder',
    checked: true,
    checkedOn,
  }));
  const last = pack.clocks.find((c) => c.url && c.atDay === pack.dueDays)!;
  return [
    ...clocks,
    {
      id: `${prefix}-due`,
      jurisdiction: id as Jurisdiction,
      layer: 'state',
      source: split(last.source).source,
      section: dueSection,
      url: last.url,
      summary: `The written repair offer is due within ${pack.dueDays} days of the claim.`,
      target: { kind: 'setting', key: 'dueDays' },
      bound: { op: '<=', value: pack.dueDays, unit: 'days' },
      force: 'must',
      binds: 'builder',
      checked: true,
      checkedOn,
    },
  ];
}

const CHECKED: LegalRule[] = [
  // 1. Owner's reserve on the original contract: shown beside a trade's retainage, never flagged.
  {
    id: 'tx-53.101-retainage', jurisdiction: 'US-TX', layer: 'state', source: TX_PROP, section: '§53.101(a)', url: TX_RETAINAGE.url,
    summary: `The owner reserves ${TX_RETAINAGE.pct}% of the original contract during the work. A trade's retainage is set by its subcontract.`,
    target: { kind: 'setting', key: 'retainagePct' }, bound: { op: '>=', value: TX_RETAINAGE.pct!, unit: '%' },
    force: 'info', binds: 'owner', checked: true, checkedOn: '2026-12-17',
  },
  {
    id: 'tx-53.101-release', jurisdiction: 'US-TX', layer: 'state', source: TX_PROP, section: '§53.101(a)', url: TX_RETAINAGE.url,
    summary: `The owner keeps its reserve until ${TX_RETAINAGE.daysAfterCompletion} days after the work is complete.`,
    target: { kind: 'setting', key: 'retainageReleaseDays' }, bound: { op: '>=', value: TX_RETAINAGE.daysAfterCompletion!, unit: 'days' },
    force: 'info', binds: 'owner', checked: true, checkedOn: '2026-12-17',
  },
  // 2. Texas claim clocks, from the pack.
  ...clockRules('US-TX', 'tx-27.004', '2026-12-09', '§27.004(b)'),
  // 3. Prompt pay: shown beside the release days, since Texas sets no retainage release clock for private work.
  {
    id: 'tx-28.002-pay', jurisdiction: 'US-TX', layer: 'state', source: TX_PROP, section: '§28.002(a), (b)', url: 'https://texas.public.law/statutes/tex._prop._code_section_28.002',
    summary: 'The owner pays a request within 35 days. The contractor pays its trades within 7 days of being paid.',
    target: { kind: 'setting', key: 'retainageReleaseDays' }, force: 'info', binds: 'builder', checked: true, checkedOn: '2026-12-17',
  },
  // 4. Limit to sue.
  {
    id: 'tx-16.009-cover', jurisdiction: 'US-TX', layer: 'state', source: 'Tex. Civ. Prac. & Rem. Code', section: '§16.009', url: "https://texas.public.law/statutes/tex._civ._practice_and_remedies_code_section_16.009",
    summary: 'An owner may sue within 10 years of substantial completion.',
    target: { kind: 'setting', key: 'coverYears' }, bound: { op: '>=', value: 10, unit: 'years' },
    force: 'default', binds: 'builder', checked: true, checkedOn: '2026-12-17',
    note: 'It is 6 years when the contractor gave the written warranty in (a-3) and the home is a detached one or two family dwelling or a townhouse of three stories or fewer ((a-4)(2)).',
  },
  // 5 to 7. Editions the state names: shown on a step whose name cites that code.
  {
    id: 'tx-214.212-irc', jurisdiction: 'US-TX', layer: 'state', source: "Tex. Local Gov't Code", section: '§214.212', url: "https://texas.public.law/statutes/tex._local_gov't_code_section_214.212",
    summary: 'Residential code edition: the IRC as of 1 May 2012 is the municipal code. Cities may amend it.',
    target: info({ words: '\\b(IRC|residential code)\\b' }), force: 'info', binds: 'all', checked: true, checkedOn: '2026-12-17',
  },
  {
    id: 'tx-214.214-nec', jurisdiction: 'US-TX', layer: 'state', source: "Tex. Local Gov't Code", section: '§214.214', url: "https://texas.public.law/statutes/tex._local_gov't_code_section_214.214",
    summary: 'Electrical code edition: the NEC as of 1 May 2001 is the municipal code, a current NEC for commercial work begun from 2006. Cities may amend it.',
    target: info({ words: '\\b(NEC|electrical code)\\b' }), force: 'info', binds: 'all', checked: true, checkedOn: '2026-12-17',
  },
  {
    id: 'tx-367.2-plumbing', jurisdiction: 'US-TX', layer: 'state', source: '22 Tex. Admin. Code', section: '§367.2', url: 'https://www.law.cornell.edu/regulations/texas/22-Tex-Admin-Code-SS-367-2',
    summary: 'Plumbing code edition: the state plumbing board adopts the 2018 UPC and the 2018 IPC.',
    target: info({ words: '\\b(IPC|UPC|plumbing code)\\b' }), force: 'info', binds: 'all', checked: true, checkedOn: '2026-12-17',
  },
  // 8, 9. Plumbing tests, read from the 2021 text: defaults in Texas only.
  {
    id: 'tx-ipc-312.5', jurisdiction: 'US-TX', layer: 'code', source: 'IPC', section: '§312.5', url: IPC_URL, edition: IPC_EDITION,
    summary: 'Water supply test: at working pressure or more (air at 50 psi or more for non-plastic pipe), held at least 15 min.',
    target: { kind: 'step', match: { procedureId: 'MS-WP-03', stepNo: 5 }, on: 'period' }, bound: { op: '>=', value: 15, unit: 'min' },
    force: 'default', binds: 'contractor', checked: true, checkedOn: '2026-12-17',
  },
  {
    id: 'tx-ipc-312.9', jurisdiction: 'US-TX', layer: 'code', source: 'IPC', section: '§312.9', url: IPC_URL, edition: IPC_EDITION,
    summary: 'Shower liners: water at least 2 in deep at the threshold, held at least 15 min.',
    target: { kind: 'step', match: { procedureId: 'MS-WP-03', stepNo: 7 }, on: 'period' }, bound: { op: '>=', value: 15, unit: 'min' },
    force: 'default', binds: 'contractor', checked: true, checkedOn: '2026-12-17',
    note: 'It covers shower liners, not balcony drains or ceiling stains.',
  },
  // 10, 11. OSHA construction rules.
  {
    id: 'us-1926.417-tag', jurisdiction: 'US', layer: 'federal', source: '29 CFR', section: '1926.417', url: 'https://www.osha.gov/laws-regs/regulations/standardnumber/1926/1926.417',
    summary: 'Lockout: a de-energized circuit is made inoperative and tagged.',
    target: { kind: 'step', match: { procedureId: 'MS-EL-02', stepNo: 1 }, on: 'evidence' }, evidence: 'tag',
    force: 'must', binds: 'contractor', checked: true, checkedOn: '2026-12-17',
  },
  ...[{ procedureId: 'MS-WP-03', stepNo: 2 }, { procedureId: 'MS-EL-02', stepNo: 3 }].map(
    (match): LegalRule => ({
      id: `us-1926.1153-${match.procedureId}-${match.stepNo}`, jurisdiction: 'US', layer: 'federal', source: '29 CFR', section: '1926.1153(c)(1), Table 1',
      url: 'https://www.osha.gov/laws-regs/regulations/standardnumber/1926/1926.1153',
      summary: 'Silica: a handheld saw on tile or masonry uses a water feed. Indoors a respirator applies.',
      target: info(match), force: 'info', binds: 'contractor', checked: true, checkedOn: '2026-12-17',
    }),
  ),
  // 12 to 14. California retention.
  {
    id: 'ca-8811-retention', jurisdiction: 'US-CA', layer: 'state', source: 'Cal. Civ. Code', section: '§8811', url: 'https://california.public.law/codes/civil_code_section_8811',
    summary: 'Retention on private work is at most 5% of each payment and of the contract price. A subcontract is held no higher than the prime.',
    target: { kind: 'setting', key: 'retainagePct' }, bound: { op: '<=', value: 5, unit: '%' },
    force: 'must', binds: 'all', checked: true, checkedOn: '2026-12-17', contractsFrom: '2026-01-01', exemptMaxStories: 4,
    note: 'Contracts from 1 Jan 2026. Not residential projects of four stories or fewer that are not mixed use. Under (b)(2) the cap does not apply where a noticed performance and payment bond was required and the subcontractor did not furnish it.',
  },
  {
    id: 'ca-8812-release', jurisdiction: 'US-CA', layer: 'state', source: 'Cal. Civ. Code', section: '§8812', url: 'https://california.public.law/codes/civil_code_section_8812',
    summary: 'The owner pays retention within 45 days of completion. It may withhold up to 150% of a disputed amount.',
    target: { kind: 'setting', key: 'retainageReleaseDays' }, bound: { op: '<=', value: 45, unit: 'days' },
    force: 'must', binds: 'owner', checked: true, checkedOn: '2026-12-17',
  },
  {
    id: 'ca-8814-pass', jurisdiction: 'US-CA', layer: 'state', source: 'Cal. Civ. Code', section: '§8814', url: 'https://california.public.law/codes/civil_code_section_8814',
    summary: 'The direct contractor pays each trade its share within 10 days of receiving retention.',
    target: { kind: 'setting', key: 'retainageReleaseDays' }, force: 'info', binds: 'builder', checked: true, checkedOn: '2026-12-17',
  },
  // 15. California claim clocks, from the pack.
  ...clockRules('US-CA', 'ca-sb800', '2026-12-08', '§913, §916, §917'),
  // 16 to 18. Edition and HOA lines.
  {
    id: 'ca-title24', jurisdiction: 'US-CA', layer: 'state', source: 'California Title 24', url: 'https://www.dgs.ca.gov/BSC/Codes',
    summary: 'California building codes: the 2025 edition, in effect from 1 Jan 2026.',
    target: info({ words: '\\b(Title 24|California code)\\b' }), force: 'info', binds: 'all', checked: true, checkedOn: '2026-12-17',
  },
  {
    id: 'ca-4765-hoa', jurisdiction: 'US-CA', layer: 'state', source: 'Cal. Civ. Code', section: '§4765', url: 'https://california.public.law/codes/civil_code_section_4765',
    summary: 'An HOA decides on a physical change in good faith and in writing, with reasons if it refuses.',
    target: info({ words: '\\bHOA\\b' }), force: 'info', binds: 'all', checked: true, checkedOn: '2026-12-17',
  },
  {
    id: 'tx-202.004-hoa', jurisdiction: 'US-TX', layer: 'state', source: TX_PROP, section: '§202.004', url: 'https://texas.public.law/statutes/tex._prop._code_section_202.004',
    summary: 'A court may award up to $200 a day for breaking a restrictive covenant.',
    target: info({ words: '\\bHOA\\b' }), force: 'info', binds: 'all', checked: true, checkedOn: '2026-12-17',
  },
];

/** Not read yet: listed as "Not checked yet", no section, no bound. They never flag or gate. */
const unchecked = (id: string, jurisdiction: Jurisdiction, layer: LegalRule['layer'], source: string, summary: string, target: LegalRule['target']): LegalRule => ({
  id, jurisdiction, layer, source, summary, target, force: 'info', binds: 'all', checked: false,
});

const UNCHECKED: LegalRule[] = [
  unchecked('us-electrical-code', 'US', 'code', 'Electrical code as adopted', 'Electrical code as adopted: not checked yet.', info({ procedureId: 'MS-EL-02', words: 'conduit|insulation resistance|patch the wall|outlet|blank plate' })),
  unchecked('tx-electrical-licensing', 'US-TX', 'state', 'Texas electrical licensing rules', 'NEC edition in the Texas licensing rules: not checked yet.', info({ words: '\\b(NEC|electrical code)\\b' })),
  unchecked('tx-ipc-2018', 'US-TX', 'code', 'IPC', 'IPC 2018 section numbers for the pressure and shower tests: not checked yet.', info({ words: '\\b(pressure|ponding|flood) test\\b' })),
  unchecked('ca-plumbing-code', 'US-CA', 'code', 'California Plumbing Code', 'California Plumbing Code test sections: not checked yet.', info({ words: '\\b(pressure|ponding|flood) test\\b' })),
  unchecked('ca-electrical-code', 'US-CA', 'code', 'California Electrical Code', 'California Electrical Code sections: not checked yet.', info({ words: '\\b(NEC|electrical code)\\b' })),
  unchecked('ca-sb800-limits', 'US-CA', 'state', 'Cal. Civ. Code (SB 800 limits to sue)', 'Limits to sue beyond the pack line: not checked yet.', { kind: 'setting', key: 'coverYears' }),
  unchecked('tx-irc-wet-areas', 'US-TX', 'code', 'IRC', 'Residential code for wet areas: not checked yet.', info({ words: '\\bmembrane\\b' })),
  unchecked('tx-hoa-procedures', 'US-TX', 'state', 'Texas Property Code (HOA procedures)', 'Texas HOA procedures: not checked yet.', info({ words: '\\bHOA\\b' })),
];

export const LEGAL_LIBRARY: LegalRule[] = [...CHECKED, ...UNCHECKED];
