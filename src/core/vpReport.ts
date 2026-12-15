// The weekly VP page in Confluence storage format: the numbers with their items, the contractor table, the note and
// the rates note. Text only (no images), every value escaped. Pure, no Forge imports.
import type { Cited, Discrepancy, VpNumbers, VpSummary } from './vpTypes';

const esc = (t: unknown) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const items = (c: Cited) => esc(c.sources.join(', ') || 'none');

/**
 * "SmartSnagFix weekly report, week of Dec 14, 2026" from the week's first site day (YYYY-MM-DD). Pages written before
 * 14 Dec 2026 used " · "; callers pass that as `sep` to find them.
 */
export function vpReportTitle(weekFrom: string, sep = ', '): string {
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${weekFrom}T12:00:00Z`));
  return `SmartSnagFix weekly report${sep}week of ${day}`;
}

/** The strip's labels, in the strip's order. */
export const NUMBER_LABELS: [keyof VpNumbers, string][] = [
  ['open', 'Open punch items'],
  ['overdue', 'Overdue'],
  ['provenThisWeek', 'Proven this week'],
  ['provenFirstTime', 'Proven first time'],
  ['comebacks', 'Comebacks'],
  ['held', 'Held on pay apps'],
  ['backCharges', "At the contractor's cost"],
];

/** "$4,340, not yet certified" while any line behind it is not certified. */
export const heldText = (h: VpNumbers['held']) => `${h.text}${h.recommended ? ', not yet certified' : ''}`;

/** The discrepancy rules as people read them, in the rules' order. */
export const RULE_LABELS: Record<Discrepancy['rule'], string> = {
  comebacks_at_step: 'Comebacks at one step',
  held_grew: 'Held money grew',
  first_time_dropped: 'Proven first time dropped',
  crew_above_headcount: 'Crew above headcount',
  waiting_review: 'Waiting on a reviewer',
};
export const NOTHING_OUT = 'Nothing out of line by the rules this week.';

export function vpReportPage(s: VpSummary, meta: { projectName: string; writtenBy: string; ratesNote?: string }): string {
  const numbers = NUMBER_LABELS.map(([k, label]) => {
    const c = s.numbers[k];
    return `<tr><td>${esc(label)}</td><td>${esc(k === 'held' ? heldText(s.numbers.held) : c.text)}</td><td>${items(c)}</td></tr>`;
  }).join('');
  const rows = s.contractors
    .map((r) => `<tr><td>${esc(`${r.contractor}, ${r.trade}`)}</td><td>${esc(r.woIds.join(', '))}</td><td>${esc(r.items.text)}</td><td>${esc(r.closed.text)}</td><td>${esc(r.provenFirstTime.text)}</td><td>${esc(r.comebacks.text)}</td><td>${esc(r.byStep.map((g) => `${g.procedureId} step ${g.stepNo}: ${g.keys.join(', ')}`).join('; ') || 'none')}</td><td>${esc(heldText(r.held))}</td></tr>`)
    .join('');
  return [
    `<p><strong>${esc(meta.projectName)}</strong>, week of ${esc(s.week.from)} to ${esc(s.week.to)}, written by ${esc(meta.writtenBy)} on ${esc(s.asOf.slice(0, 10))}</p>`,
    '<h2>Numbers</h2>',
    `<table><tbody><tr><th>Number</th><th>Value</th><th>Items</th></tr>${numbers}</tbody></table>`,
    `<p>Reopen rate: ${esc(s.rework.reopened.text)} closed items came back${s.rework.reopened.sources.length ? ` (${esc(s.rework.reopened.sources.join(', '))})` : ''}. Rework: ${esc(s.rework.byTrade.length ? s.rework.byTrade.map((t) => `${t.text} ${t.trade}`).join(', ') : 'no rework dollars on record')}. ${esc(s.rework.basis)}</p>`,
    '<h2>Out of line, found by rules</h2>',
    s.discrepancies.length
      ? `<table><tbody><tr><th>Rule</th><th>What the rule found</th><th>Items</th></tr>${s.discrepancies.map((d) => `<tr><td>${esc(RULE_LABELS[d.rule])}</td><td>${esc(d.text)}</td><td>${esc(d.sources.join(', '))}</td></tr>`).join('')}</tbody></table>`
      : `<p>${NOTHING_OUT}</p>`,
    '<h2>By contractor</h2>',
    `<table><tbody><tr><th>Contractor</th><th>Work orders</th><th>Items</th><th>Closed</th><th>Proven first time</th><th>Comebacks</th><th>Comebacks by failed step</th><th>Held on pay apps</th></tr>${rows}</tbody></table>`,
    `<p>${esc(s.note)}</p>`,
    meta.ratesNote ? `<p><em>${esc(meta.ratesNote)}</em></p>` : '',
  ].join('');
}
