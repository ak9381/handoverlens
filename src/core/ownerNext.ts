// "What happens next" after a homeowner reports a problem: the safety line, the state's rules as a line of days and
// years, who comes to fix it, and the procedure steps to ask the fixer to show. Every part comes from a fixed table:
// the safety rules (safety.ts), the rules pack (rules.ts), the warranty (rera.ts coverFor) and the procedure library.
// No model writes any of it. Pure, no Forge imports; the app's report and the public phone page both use it.
import { stateOfZip } from './fixer';
import { RULES, type RulesPack } from './rules';
import { SAFETY, type Hazard } from './safety';
import type { Step } from './types';

export type AskStep = {
  stepNo: number;
  /** The procedure's own step name. */
  words: string;
  /** What to see as proof, in the procedure's words (behind a tap). */
  proof: string;
  icon: 'camera' | 'ruler' | 'wrench';
  /** The procedure marks it critical: a video check, approved by an engineer. */
  critical: boolean;
};

/**
 * The steps a homeowner asks the fixer to show, so nobody is charged for a step nobody did: every check and test, every
 * step done before the work is covered up, every critical step. In the procedure's order, at most `max`.
 */
export function askFixer(steps: Pick<Step, 'stepNo' | 'name' | 'kind' | 'beforeClosing' | 'witness' | 'evidence'>[], max = 5): AskStep[] {
  return steps
    .filter((s) => s.kind !== 'work' || s.beforeClosing || s.witness)
    .slice(0, max)
    .map((s) => ({ stepNo: s.stepNo, words: s.name, proof: s.evidence, icon: s.kind === 'inspect' ? 'camera' : s.kind === 'test' ? 'ruler' : 'wrench', critical: s.witness }));
}

export type RightMark = {
  /** Day or year count on the line. */
  at: number;
  /** One or two words under the mark on the line; the full words open on a tap. */
  short: string;
  words: string;
  cite: string;
  url?: string;
  /** Where the count starts: the owner's written claim, the builder's offer, the owner's acceptance, or handover. */
  from: 'claim' | 'offer' | 'acceptance' | 'handover';
  /** A date the cover runs to, when the handover date is known. */
  ends?: string;
};
/** due: the days from the report to this app's due date (the pack's dueDays, tenantView.fixDays), with its words. */
export type Rights = { state: string; due: { at: number; words: string }; days: RightMark[]; years: RightMark[]; footer: string };
export type RulesFacts = Pick<RulesPack, 'label' | 'dueDays' | 'dueLabel' | 'coverYears' | 'coverLabel' | 'clocks' | 'footer'>;

const KIND_WORD: Record<string, string> = { workmanship: 'Workmanship', systems: 'Systems', structural: 'Structure' };

/** The few words under a day mark, from the rules pack's own label: what happens by that day. */
export function shortOf(label: string): string {
  if (/acknowledge/i.test(label)) return 'Reply';
  if (/answer/i.test(label)) return 'You answer';
  if (/offer/i.test(label)) return 'Offer';
  if (/inspect/i.test(label)) return 'Inspect';
  if (/finish|repair/i.test(label)) return 'Repairs done';
  return label.split(/[ ,(]/)[0];
}
export const RIGHTS_NOTE = 'Information only, not legal advice.';

/**
 * The state's rules as two lines: days from the claim (and after the offer or acceptance), and years of cover. The
 * builder's own warranty joins the years when it is known. Every mark carries the rules pack's citation. fixDays is
 * the site's own due date count (tenantView.fixDays), the pack's by default.
 */
export function rightsOf(pack: RulesFacts, cover?: { kind: string; years: number; ends?: string }, fixDays = pack.dueDays): Rights {
  const days: RightMark[] = pack.clocks.map((c) => ({ at: c.atDay ?? c.days, short: shortOf(c.label), words: c.label, cite: c.source, ...(c.url ? { url: c.url } : {}), from: c.afterAcceptance ? 'acceptance' : c.afterOffer ? 'offer' : 'claim' }));
  const years: RightMark[] = [
    ...(cover ? [{ at: cover.years, short: `${KIND_WORD[cover.kind] ?? cover.kind} warranty`, words: `${KIND_WORD[cover.kind] ?? cover.kind} warranty from your builder`, cite: "Your builder's warranty", from: 'handover' as const, ...(cover.ends ? { ends: cover.ends } : {}) }] : []),
    { at: pack.coverYears, short: 'Limit to sue', words: 'Limit to sue', cite: pack.coverLabel, from: 'handover' },
  ];
  return { state: pack.label, due: { at: fixDays, words: pack.dueLabel }, days: sameMark(days), years: sameMark(years).sort((a, b) => a.at - b.at), footer: pack.footer };
}

/** Two rules that land on the same mark (a 10-year warranty and a 10-year limit to sue) become one mark, both cited. */
function sameMark(marks: RightMark[]): RightMark[] {
  const out: RightMark[] = [];
  for (const m of marks) {
    const hit = out.find((o) => o.at === m.at && o.from === m.from);
    if (!hit) out.push({ ...m });
    else Object.assign(hit, { short: `${hit.short}, ${m.short.toLowerCase()}`, words: `${hit.words}. ${m.words}`, cite: `${hit.cite}. ${m.cite}` });
  }
  return out;
}

/** The rules pack for a ZIP's state; only the states with a checked pack (Texas, California). */
export function packForZip(zip: string): RulesPack | undefined {
  const st = stateOfZip(zip);
  return st === 'TX' ? RULES['US-TX'] : st === 'CA' ? RULES['US-CA'] : undefined;
}

export type OwnerNext = {
  ref: string;
  /** For staff: the Jira work item the report created. */
  link?: string;
  hazard: Hazard;
  /** From SAFETY; empty when there is no danger now. */
  safety: string;
  trade: string;
  rights?: Rights;
  /** true: inside the builder's warranty for this kind of work; false: reported after it ended; null: no handover date. */
  covered: boolean | null;
  /** The work order contractor for this unit and trade: the builder sends them while the warranty covers it. */
  assigned?: string;
  procedure?: { title: string; url: string; steps: AskStep[] };
};

export function ownerNext(i: { ref: string; link?: string; hazard: Hazard; trade: string; pack?: RulesPack; cover?: { kind: string; years: number; ends?: string; inside: boolean | null }; assigned?: string; procedure?: { title: string; url: string; steps: Step[] } }): OwnerNext {
  return {
    ref: i.ref,
    ...(i.link ? { link: i.link } : {}),
    hazard: i.hazard,
    safety: SAFETY[i.hazard],
    trade: i.trade,
    ...(i.pack ? { rights: rightsOf(i.pack, i.cover) } : {}),
    covered: i.cover?.inside ?? null,
    ...(i.assigned ? { assigned: i.assigned } : {}),
    ...(i.procedure ? { procedure: { title: i.procedure.title, url: i.procedure.url, steps: askFixer(i.procedure.steps) } } : {}),
  };
}
