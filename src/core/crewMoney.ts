// What a crew's steps are worth on the open pay app, and why held money waits: read only from the money map, which only
// re-reads the sheet the bill rules produced (src/core/moneyMap.ts). No amount is worked out here. Pure, no Forge imports.
import { money } from './bill';
import type { MoneyMap, MoneyPiece } from './moneyMap';
import { addWorkingDays, shortDay, type LedgerStatus } from './ledger';
import { PROOF_ASK } from './rules';

/** One held piece as the crew sees it. lump: a lump sum paid once the whole item is proven, not this step alone. */
export type CrewPiece = Pick<MoneyPiece, 'reason' | 'amount' | 'seq' | 'opens' | 'evidence' | 'day' | 'askedOn' | 'askDue' | 'askLate'> & { lump?: boolean };
/** label: the pay application the pieces are on ("Pay app #1"). pieces: held only, the biggest first. */
export type JobMoney = { label: string; currency: string; held: number; pieces: CrewPiece[] };
/** By punch item key. */
export type CrewMoney = { jobs: Record<string, JobMoney> };

const round2 = (n: number) => Number(n.toFixed(2));

/** The map's held pieces by punch item. Proven money is already paid on the sheet, so it is not here. */
export function jobsMoney(map: MoneyMap, label: string, currency = 'USD'): Record<string, JobMoney> {
  const jobs: Record<string, JobMoney> = {};
  for (const p of map.units.flatMap((u) => u.pieces)) {
    if (p.reason === 'proven' || !p.issueKey || !(p.amount > 0)) continue;
    const j = (jobs[p.issueKey] ??= { label, currency, held: 0, pieces: [] });
    j.held = round2(j.held + p.amount);
    j.pieces.push({
      reason: p.reason,
      amount: p.amount,
      ...(p.seq ? { seq: p.seq } : {}),
      ...(p.opens ? { opens: p.opens } : {}),
      ...(p.evidence ? { evidence: p.evidence } : {}),
      ...(p.day ? { day: p.day } : {}),
      ...(p.askedOn ? { askedOn: p.askedOn } : {}),
      ...(p.askDue ? { askDue: p.askDue, ...(p.askLate ? { askLate: true } : {}) } : {}),
      ...(p.stepsDone !== undefined ? { lump: true } : {}),
    });
  }
  for (const j of Object.values(jobs)) j.pieces.sort((a, b) => b.amount - a.amount);
  return jobs;
}

/** Why one piece waits, in the crew's words: "$650 waits for the step 6 photo". */
export function heldSentence(p: CrewPiece, currency = 'USD'): string {
  const m = money(p.amount, currency);
  switch (p.reason) {
    case 'proof_missing': return p.seq ? `${m} waits for the step ${p.seq} photo${p.askDue ? `, ${p.askLate ? 'late, was due' : 'due'} ${shortDay(p.askDue)}` : ''}` : `${m} waits for proof of the work`;
    case 'not_seen': return p.evidence === 'waiting' ? `${m} waits for the site engineer to check your crew photos` : `${m} waits for photos of the crew not seen`;
    case 'over_allowance': return `${m} is over the step's allowance`;
    case 'came_back': return `${m} waits for ${p.opens ?? 'the comeback'} to be proven`;
    default: return `${m} is held`;
  }
}

/** The job's one line: its biggest piece, and what else is held. */
export function jobLine(j: JobMoney): string {
  const { currency } = j;
  const [first, ...rest] = j.pieces;
  if (!first) return '';
  const more = round2(rest.reduce((n, p) => n + p.amount, 0));
  return `${heldSentence(first, currency)}${more > 0 ? `, and ${money(more, currency)} more` : ''}.`;
}

/** What recording this step does to the open pay app. Only a missing photo is released by a photo. */
export function stepLine(j: JobMoney | undefined, seq: number): string {
  const { label, currency } = j ?? { label: '', currency: 'USD' };
  const mine = (j?.pieces ?? []).filter((p) => p.reason === 'proof_missing' && p.seq === seq);
  if (!mine.length) return 'No money on this step.';
  const own = round2(mine.filter((p) => !p.lump).reduce((n, p) => n + p.amount, 0));
  const lump = round2(mine.filter((p) => p.lump).reduce((n, p) => n + p.amount, 0));
  return [
    own > 0 ? `This photo releases ${money(own, currency)} of ${label}.` : '',
    lump > 0 ? `${money(lump, currency)} of ${label} waits for this photo and the sign-off.` : '',
  ].filter(Boolean).join(' ');
}

/** The ask the contractor reads (a portal or Jira comment). No money moves with it. */
export function proofAskText(p: { company: string; issueKey: string; place: string; seq: number; amount: number; label: string; currency?: string }): string {
  return `${p.company}: ${money(p.amount, p.currency)} of ${p.label} waits for the step ${p.seq} photo on ${p.issueKey}, ${p.place}. Record step ${p.seq} with its photo in SmartSnagFix. The site team checks it before any money moves.`;
}

/** The day a photo asked for on `day` is due: PROOF_ASK working days later (src/core/rules.ts). */
export const askDueDay = (day: string, workingDays = PROOF_ASK.workingDays): string => addWorkingDays(day, workingDays);

/** The ask in one line for the billing engineer: "Lee Park asked AquaSeal Dec 16. Due Dec 18." Late says so first. */
export function askLine(p: { askedOn: string; askDue?: string; askLate?: boolean; askedBy?: string }, company: string): string {
  const who = p.askedBy ? `${p.askedBy} asked` : 'Asked';
  const due = p.askDue ? ` ${p.askLate ? 'Late: was due' : 'Due'} ${shortDay(p.askDue)}.` : '';
  return `${who} ${company} ${shortDay(p.askedOn)}.${due}`;
}

/** The back-charge on the crew's own job, in one line: "Notice to cure Nov 10. Cure by Nov 17. The charge is issued." */
export function chargeNotice(r: { noticeDay?: string; noticeHow?: 'assigned' | 'notice'; cureBy?: string; status: LedgerStatus }): string {
  const status: Partial<Record<LedgerStatus, string>> = { cure_open: 'The cure date has passed.', cured: 'Cured, nothing to charge.', charge_drafted: 'A charge is drafted.', charge_issued: 'The charge is issued.' };
  return [
    r.noticeDay ? `${r.noticeHow === 'assigned' ? 'Told' : 'Notice to cure'} ${shortDay(r.noticeDay)}.` : 'No notice to cure yet.',
    r.cureBy && r.status !== 'cured' ? `Cure by ${shortDay(r.cureBy)}.` : '',
    status[r.status] ?? '',
  ].filter(Boolean).join(' ');
}

/**
 * After Certify, what frees each held dollar, one line per held piece: who owes what, and the day it is due when the
 * contractor was asked (the PROOF_ASK due day): "$650: HL-19 step 6 photo, AquaSeal, due Dec 18." Read only.
 */
export function owedLine(p: MoneyPiece, company: string, currency?: string): string {
  const m = money(p.amount, currency);
  const due = p.askDue ? `, ${p.askLate ? 'late, was due' : 'due'} ${shortDay(p.askDue)}` : p.reason === 'proof_missing' ? ', not asked yet' : '';
  const item = p.issueKey ? `${p.issueKey} ` : '';
  switch (p.reason) {
    case 'proof_missing':
      return `${m}: ${item}${p.seq ? `step ${p.seq} photo` : 'proof'}, ${company}${due}.`;
    case 'not_seen':
      return p.evidence === 'waiting' ? `${m}: crew evidence${p.day ? ` for ${shortDay(p.day)}` : ''}, the site engineer reviews it.` : `${m}: crew evidence${p.day ? ` for ${shortDay(p.day)}` : ''}, ${company}.`;
    case 'over_allowance':
      return `${m}: ${item}${p.seq ? `step ${p.seq} ` : ''}over the allowance, an engineer accepts it or sends it back.`;
    case 'came_back':
      return `${m}: ${p.opens ?? 'the comeback'} proven, ${company}.`;
    default:
      return `${m}: line ${p.lineNo}, the reason is on Lines.`;
  }
}
