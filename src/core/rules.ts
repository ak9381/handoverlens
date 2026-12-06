// Local defect rules as cited data, not constants. Information only, never legal advice.
// Every number here has a source line. Sources checked 7 Dec 2026 (docs/planning/US-RULES.md in the planning branch).

export type RulesPackId = 'US-CA' | 'IN-RERA';

export type RuleClock = { label: string; days: number; source: string; url?: string };

export type RulesPack = {
  /** 'custom': read from an approved Local rules page in Confluence. */
  id: RulesPackId | 'custom';
  label: string;
  /** Days from the report to the date the punch item is "due" in this app. */
  dueDays: number;
  /** How the due date is worded, e.g. "Repair offer due" or "Fix due". */
  dueLabel: string;
  /** Years of cover from handover (closing or possession). */
  coverYears: number;
  coverLabel: string;
  /** The word for handover in this market. */
  handoverWord: string;
  clocks: RuleClock[];
  footer: string;
  locale: string;
  timeZone: string;
};

export const RULES: Record<RulesPackId, RulesPack> = {
  'US-CA': {
    id: 'US-CA',
    label: 'California, USA',
    // 14 days to acknowledge (§913) + 14 days to inspect after that (§916) + 30 days to offer a repair after the
    // inspection (§917): the latest date for the written repair offer if each step takes its full time.
    dueDays: 58,
    dueLabel: 'Repair offer due',
    coverYears: 1,
    coverLabel: 'a typical builder warranty on workmanship (1 year, FTC)',
    handoverWord: 'closing',
    clocks: [
      { label: 'Acknowledge the claim in writing', days: 14, source: 'Cal. Civ. Code §913', url: 'https://california.public.law/codes/civil_code_section_913' },
      { label: 'Inspect, after acknowledging', days: 14, source: 'Cal. Civ. Code §916', url: 'https://california.public.law/codes/civil_code_section_916' },
      { label: 'Written repair offer, after the inspection', days: 30, source: 'Cal. Civ. Code §917', url: 'https://california.public.law/codes/civil_code_section_917' },
    ],
    footer:
      'Information only, not legal advice. California SB 800: the builder acknowledges a homeowner claim within 14 days (Civ. Code §913), inspects within 14 days of acknowledging (§916) and makes a written repair offer within 30 days of the inspection (§917). Builder warranties commonly cover workmanship for 1 year (FTC).',
    locale: 'en-US',
    timeZone: 'America/Los_Angeles',
  },
  'IN-RERA': {
    id: 'IN-RERA',
    label: 'India (RERA)',
    dueDays: 30,
    dueLabel: 'Fix due',
    coverYears: 5,
    coverLabel: 'RERA s.14(3) defect liability (5 years from possession)',
    handoverWord: 'possession',
    clocks: [{ label: 'Fix a reported structural or workmanship defect', days: 30, source: 'Real Estate (Regulation and Development) Act 2016, s.14(3)' }],
    footer:
      'Information only, not legal advice. RERA s.14(3): structural and workmanship defects reported within five years of possession are to be fixed within 30 days.',
    locale: 'en-IN',
    timeZone: 'Asia/Kolkata',
  },
};

export const DEFAULT_PACK: RulesPackId = 'US-CA';

export function rulesFor(id?: string): RulesPack {
  return RULES[(id as RulesPackId) in RULES ? (id as RulesPackId) : DEFAULT_PACK];
}
