// Local defect rules as cited data, not constants. Information only, never legal advice.
// Every number here has a source line. Sources checked 7 and 8 Dec 2026 (statute mirrors; see each url).
// The claim clocks run from the day the builder receives an owner's warranty claim. Items found before handover
// are not claims: they are due by the unit's handover date (or BEFORE_HANDOVER_DAYS after they are raised).

/** The packs a user can pick: US only (the product is US-only on screen). */
export type RulesPackId = 'US-TX' | 'US-CA';

/** days: the clock's own length, as the statute says it. atDay: its deadline counted from the claim (when it has one). */
/** afterAcceptance: this clock runs from the day the owner accepts the builder's offer (the repair deadline). */
export type RuleClock = { label: string; days: number; source: string; url?: string; atDay?: number; afterAcceptance?: boolean; afterOffer?: boolean };

/** Default due date for a before-handover item when the unit has no handover date yet. Our default, not law. */
export const BEFORE_HANDOVER_DAYS = 30;
/** Default service target for a warranty claim with no formal notice yet: the builder's own promise, not law. */
export const SERVICE_TARGET_DAYS = 30;

/**
 * Notice to cure before a back-charge (src/core/ledger.ts): the working days a contractor has, after written notice, to
 * start correcting its work before the builder may correct it and charge the cost. AIA A201 family practice: the A401
 * subcontract gives 5 working days after written notice (CCD Magazine, Spring 2019, and courts expect strict compliance,
 * Duane Morris via Mondaq, Dec 2025). Our default, not law: configurable, set it to the number in your own subcontract.
 */
export type CureRule = { workingDays: number; source: string; configurable: true };
export const CURE_NOTICE: CureRule = {
  workingDays: 5,
  source: 'AIA A201 practice (A401 subcontract: 5 working days after written notice to start correcting). A default you can change to match your subcontract.',
  configurable: true,
};

/**
 * Asking a contractor for a missing step photo on a pay application (src/service/billing.ts askForProof): the photo is
 * due this many working days after the ask, and the ask turns red once that day has passed. Our default, not law, and
 * no money moves with it: change it to match how your site works.
 */
export type ProofAskRule = { workingDays: number; source: string; configurable: true };
export const PROOF_ASK: ProofAskRule = {
  workingDays: 2,
  source: 'SmartSnagFix default: the step photo is due 2 working days after the billing engineer or QA asks for it.',
  configurable: true,
};

export type RulesPack = {
  /** 'custom': read from an approved Local rules page in Confluence. 'IN-RERA': kept data only, never offered. */
  id: RulesPackId | 'IN-RERA' | 'custom';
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
  /** Notice to cure before a back-charge. Absent (a custom or older pack): CURE_NOTICE. */
  cure?: CureRule;
};

export const RULES: Record<RulesPackId, RulesPack> = {
  'US-TX': {
    id: 'US-TX',
    label: 'Texas, USA',
    // Checked against the statute text on 9 Dec 2026 (texas.public.law mirror of Prop. Code §27.004): (a) the owner's
    // notice goes at least 60 days before suit, and the builder may inspect "During the 35-day period after the date the
    // contractor receives the notice", up to three inspections; (b) the written settlement offer comes "Not later than the
    // 60th day after the date the contractor receives the notice"; the owner answers by the 25th day after receiving the
    // offer, and no answer counts as a rejection ((b)(1), (i)); accepted repairs are done "not later than the 60th day after"
    // the builder receives the written acceptance. The 35-day inspection runs inside the 60 days, so the two are not added.
    dueDays: 60,
    dueLabel: 'Repair offer due',
    coverYears: 10,
    coverLabel: 'the 10-year limit to sue from substantial completion (Civ. Prac. & Rem. Code §16.009)',
    handoverWord: 'closing',
    clocks: [
      { label: 'Inspect the claimed defect (up to three inspections)', days: 35, atDay: 35, source: 'Tex. Prop. Code §27.004(a)', url: 'https://texas.public.law/statutes/tex._prop._code_section_27.004' },
      { label: 'Written settlement offer (it may offer repairs)', days: 60, atDay: 60, source: 'Tex. Prop. Code §27.004(b)', url: 'https://texas.public.law/statutes/tex._prop._code_section_27.004' },
      { label: 'Owner answers the offer in writing (no answer by day 25 counts as a rejection)', days: 25, afterOffer: true, source: 'Tex. Prop. Code §27.004(b)(1), (i)', url: 'https://texas.public.law/statutes/tex._prop._code_section_27.004' },
      { label: 'Finish repairs after the builder receives the written acceptance', days: 60, afterAcceptance: true, source: 'Tex. Prop. Code §27.004(b)', url: 'https://texas.public.law/statutes/tex._prop._code_section_27.004' },
    ],
    footer:
      'Information only, not legal advice. Texas Residential Construction Liability Act (Prop. Code §27.004): after receiving an owner\'s written claim, the builder may inspect within 35 days (up to three inspections) and may make a written settlement offer within 60 days; the owner answers the offer within 25 days; accepted repairs are finished within 60 days after the builder receives the written acceptance. The owner gives this notice at least 60 days before suing. Limit to sue: 10 years from substantial completion (Civ. Prac. & Rem. Code §16.009). Dates count from the day the claim is received.',
    locale: 'en-US',
    timeZone: 'America/Chicago',
    cure: CURE_NOTICE,
  },
  'US-CA': {
    id: 'US-CA',
    label: 'California, USA',
    // 14 days to acknowledge (§913) + 14 days to inspect after that (§916) + 30 days to offer a repair after the
    // inspection (§917): the latest date for the written repair offer if each step takes its full time.
    dueDays: 58,
    dueLabel: 'Repair offer due',
    coverYears: 10,
    coverLabel: 'the 10-year limit to sue (Civ. Code §941); fit and finish 1 year (§900), some items 1 to 5 years (§896)',
    handoverWord: 'closing',
    clocks: [
      { label: 'Acknowledge the claim in writing', days: 14, atDay: 14, source: 'Cal. Civ. Code §913', url: 'https://california.public.law/codes/civil_code_section_913' },
      { label: 'Inspect, after acknowledging', days: 14, atDay: 28, source: 'Cal. Civ. Code §916', url: 'https://california.public.law/codes/civil_code_section_916' },
      { label: 'Written repair offer, after the inspection', days: 30, atDay: 58, source: 'Cal. Civ. Code §917', url: 'https://california.public.law/codes/civil_code_section_917' },
      { label: 'Finish repairs after the owner accepts (every effort)', days: 120, afterAcceptance: true, source: 'Cal. Civ. Code §921', url: 'https://california.public.law/codes/civil_code_section_921' },
    ],
    footer:
      'Information only, not legal advice. California SB 800: the builder acknowledges an owner\'s claim within 14 days (Civ. Code §913), inspects within 14 days of acknowledging (§916) and makes a written repair offer within 30 days of the inspection (§917); repairs start within 14 days of acceptance, with every effort to finish within 120 days (§921). A builder may use its own process instead, chosen in the sales contract (§914). Limit to sue: 10 years (§941), shorter for some items (§896).',
    locale: 'en-US',
    timeZone: 'America/Los_Angeles',
    cure: CURE_NOTICE,
  },
};

/**
 * India (RERA s.14(3)), kept as cited data for a later India build but never offered: it is not in RULES, so no
 * picker, setup step, saved setting or Local rules draft can reach it. Only tests read it.
 */
export const INDIA_RERA: RulesPack = {
  id: 'IN-RERA',
  label: 'India (RERA)',
  dueDays: 30,
  dueLabel: 'Fix due',
  coverYears: 5,
  coverLabel: 'RERA s.14(3) defect liability (5 years from possession)',
  handoverWord: 'possession',
  clocks: [{ label: 'Fix a reported structural or workmanship defect', days: 30, atDay: 30, source: 'Real Estate (Regulation and Development) Act 2016, s.14(3)' }],
  footer:
    'Information only, not legal advice. RERA s.14(3): structural and workmanship defects reported within five years of possession are to be fixed within 30 days.',
  locale: 'en-IN',
  timeZone: 'Asia/Kolkata',
};

export const DEFAULT_PACK: RulesPackId = 'US-TX';

export function rulesFor(id?: string): RulesPack {
  return RULES[(id as RulesPackId) in RULES ? (id as RulesPackId) : DEFAULT_PACK];
}
