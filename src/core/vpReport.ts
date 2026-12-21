// The weekly VP page in Confluence storage format: the numbers as a row of status lozenges, a lozenge row per
// contractor, item keys that open the item on the tower, and the tables folded in expands. No images, every value
// escaped. Pure, no Forge imports.
import type { Discrepancy, VpNumbers, VpSummary } from './vpTypes';
import { esc, expand, lozenge } from './html';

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
  ['open', 'Punch items left'],
  ['overdue', 'Late'],
  ['provenThisWeek', 'Proven this week'],
  ['provenFirstTime', 'Proven first time'],
  ['comebacks', 'Came back'],
  ['held', 'Held across all pay apps'],
  ['backCharges', "At the contractor's cost"],
];

/** "$4,340, not yet certified" while any line behind it is not certified. */
export const heldText = (h: VpNumbers['held']) => `${h.text}${h.recommended ? ', not yet certified' : ''}`;

/** The discrepancy rules as people read them, in the rules' order. */
export const RULE_LABELS: Record<Discrepancy['rule'], string> = {
  comebacks_at_step: 'Came back at one step',
  held_grew: 'Held money grew',
  first_time_dropped: 'Proven first time dropped',
  crew_above_headcount: 'Crew above the crew count',
  waiting_review: 'Waiting on a review',
};
export const NOTHING_OUT = 'Nothing out of line by the rules this week.';

/** A punch item key (HL-19); work orders (WO-113) and pay app lines stay words. */
const ITEM_KEY = /^(?!WO-)[A-Z][A-Z0-9]+-\d+$/;

type Tone = 'Green' | 'Yellow' | 'Red' | 'Grey';
/** Hue only for state: open and came back are red, held is ochre, proven is green, nothing is grey. */
const NUMBER_TONE: Record<keyof VpNumbers, Tone> = { open: 'Red', overdue: 'Red', provenThisWeek: 'Green', provenFirstTime: 'Green', comebacks: 'Red', held: 'Yellow', backCharges: 'Red' };
const toned = (tone: Tone, n: number, title: string) => lozenge(n ? tone : 'Grey', title);

/**
 * tower: the SmartSnagFix tower page at a query (deps.towerUrl, made synchronous by the caller). With it, every item key
 * opens that item on the tower and the page links to the Rework lens; without it, keys stay words.
 */
export function vpReportPage(s: VpSummary, meta: { projectName: string; writtenBy: string; tower?: (query: string) => string }): string {
  const key = (k: string) => (meta.tower && ITEM_KEY.test(k) ? `<a href="${esc(meta.tower(`snag=${encodeURIComponent(k)}`))}">${esc(k)}</a>` : esc(k));
  const keys = (list: string[]) => (list.length ? list.map(key).join(', ') : 'none');
  // The numbers as one row of lozenges; which items stand behind each one folds into an expand.
  const strip = NUMBER_LABELS.map(([k, label]) => toned(NUMBER_TONE[k], s.numbers[k].n, `${label} ${k === 'held' ? heldText(s.numbers.held) : s.numbers[k].text}`)).join(' ');
  const behind = NUMBER_LABELS.map(([k, label]) => `<tr><td>${esc(label)}</td><td>${keys(s.numbers[k].sources)}</td></tr>`).join('');
  // One lozenge row per contractor: items, proven first time, came back, held. The table folds under it.
  const crew = s.contractors
    .map((r) => `<p><strong>${esc(`${r.contractor}, ${r.trade}`)}</strong> ${[toned('Red', r.items.n, `Items ${r.items.text}`), toned('Green', r.provenFirstTime.n, `Proven first time ${r.provenFirstTime.text}`), toned('Red', r.comebacks.n, `Came back ${r.comebacks.text}`), toned('Yellow', r.held.n, `Held ${heldText(r.held)}`)].join(' ')}</p>`)
    .join('');
  const rows = s.contractors
    .map((r) => `<tr><td>${esc(`${r.contractor}, ${r.trade}`)}</td><td>${esc(r.woIds.join(', '))}</td><td>${keys(r.items.sources)}</td><td>${keys(r.closed.sources)}</td><td>${keys(r.comebacks.sources)}</td><td>${r.byStep.map((g) => `${esc(`${g.procedureId} step ${g.stepNo}`)}: ${keys(g.keys)}`).join('; ') || 'none'}</td><td>${esc(heldText(r.held))}</td></tr>`)
    .join('');
  return [
    `<p><strong>${esc(meta.projectName)}</strong>, week of ${esc(s.week.from)} to ${esc(s.week.to)}, written by ${esc(meta.writtenBy)} on ${esc(s.asOf.slice(0, 10))}</p>`,
    meta.tower ? `<p><a href="${esc(meta.tower('tab=vp'))}">See the rework on the tower</a></p>` : '',
    '<h2>Numbers</h2>',
    `<p>${strip}</p>`,
    expand('Items behind each number', `<table><tbody><tr><th>Number</th><th>Items</th></tr>${behind}</tbody></table>`),
    `<p>${toned('Red', s.rework.reopened.n, `Came back ${s.rework.reopened.text}`)} ${s.rework.byTrade.map((t) => toned('Red', t.n, `${t.trade} ${t.text}`)).join(' ')}${s.rework.reopened.sources.length ? ` ${keys(s.rework.reopened.sources)}` : ''}. ${esc(s.rework.byTrade.length ? s.rework.basis : `No rework dollars on record. ${s.rework.basis}`)}</p>`,
    '<h2>Out of line, found by rules</h2>',
    s.discrepancies.length ? s.discrepancies.map((d) => `<p>${lozenge('Red', RULE_LABELS[d.rule])} ${esc(d.text)}: ${keys(d.sources)}</p>`).join('') : `<p>${lozenge('Green', 'Nothing out of line')} ${NOTHING_OUT}</p>`,
    '<h2>By contractor</h2>',
    crew,
    expand('Every contractor in a table', `<table><tbody><tr><th>Contractor</th><th>Work orders</th><th>Items</th><th>Proven</th><th>Came back</th><th>Came back by failed step</th><th>Held across all pay apps</th></tr>${rows}</tbody></table>`),
    `<p>${esc(s.note)}</p>`,
  ].join('');
}
