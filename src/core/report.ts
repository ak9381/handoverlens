// Confluence handover record page (storage format), doc 06.
import { reconWords } from './materialsFlow';
import type { FixPlan, PayerDraft, Procedure, Rca, Snag, StageRecord, WorkOrder } from './types';
import { latestRecords } from './gate';
import { formatLimit } from './limit';
import { rulesFor, type RulesPack } from './rules';
import { personOf } from './sod';
import { tradeName } from './scope';
import { esc, expand, lozenge } from './html';
import { fixerQuoteWords } from './fixerNetwork';


const table = (rows: [string, unknown][]) =>
  `<table><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;

/** "Dec 9, 2026, 2:14 PM" in the site's time zone: people read the record, not machines. */
const when = (iso: string | undefined, rules: RulesPack) =>
  iso ? new Date(iso).toLocaleString(rules.locale, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: rules.timeZone }) : '';

/** "Dec 9, 2026": the proven headline's date, the same words the panel uses. */
const day = (iso: string, rules: RulesPack) => new Date(iso).toLocaleDateString(rules.locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: rules.timeZone });

/**
 * "Unit 1204, HL-3": unit is what a person reads (unitWords); the stored id is only the fallback. Pages written
 * before 14 Dec 2026 used " · " between the two; callers pass that as `sep` to find those pages.
 */
export function reportTitle(snag: Snag, unit?: string, sep = ', '): string {
  return `${unit ?? snag.unitId}${sep}${snag.issueKey}`;
}

export function buildHandoverReport(input: {
  snag: Snag;
  rca?: Rca;
  plan?: FixPlan;
  procedure?: Procedure;
  records: StageRecord[];
  payer?: PayerDraft;
  workorder?: WorkOrder;
  name: (actor?: string) => string;
  rules?: RulesPack;
  /** Demo-mode duty checks a single person overrode while playing two roles. */
  demoOverrides?: number;
  /** An outside fixer's price on this item, as the fixer quoted it: a lozenge beside who pays, never added to it. */
  fixerQuote?: { fixer: string; amount: number; picked: boolean; from?: true };
  /** What a person reads for the unit ("Unit 1204"); the stored id stays in the Unit row. */
  unitLabel?: string;
  /**
   * Before and after: the two photos (their Jira attachment URLs on the item), side by side, and the AI check's line
   * when there is one. urls absent: the photos were not attached, so only the line shows.
   */
  beforeAfter?: { urls?: { before: string; after: string }; line?: string };
  /** A phone capture's photo read: what the model saw, and each follow-up question with the person's answer. */
  photoRead?: { seen: string; answers: { q: string; a: string }[] };
  /** The item on the tower in Jira (the caller's deps.towerUrl with flat= and snag=): the page links back to it. */
  towerUrl?: string;
}): string {
  const { snag, rca, plan, procedure, payer, workorder, name } = input;
  const rules = input.rules ?? rulesFor();
  const unit = input.unitLabel ?? snag.unitId;
  const latest = latestRecords(input.records);
  const steps = new Map((procedure?.steps || []).map((s) => [s.stepId, s]));
  const stageRows = (plan?.stages || [])
    .filter((s) => !s.removed)
    .sort((a, b) => a.seq - b.seq)
    .map((st) => {
      const step = steps.get(st.stepId);
      const r = latest.get(st.seq);
      const flags = [step?.beforeClosing ? 'Before closing' : '', step?.witness ? 'Video check' : ''].filter(Boolean).join(', ');
      const reading = r?.reading !== undefined ? `${r.reading} ${step?.limit?.unit ?? ''} (limit ${formatLimit(step?.limit ?? null)})` : '';
      return `<tr><td>${st.seq}</td><td>${esc(st.stepId)}</td><td>${esc(step?.name)}</td><td>${esc(step?.kind)}</td><td>${esc(flags)}</td><td>${esc(
        r ? `${name(r.recordedBy)}, ${when(r.recordedAt, rules)}` : 'not recorded',
      )}</td><td>${esc(r?.photoSha ? r.photoSha.slice(0, 8) : '')}</td><td>${esc(reading)}</td><td>${esc(r?.witnessBy ? `${name(r.witnessBy)}, ${when(r.witnessAt, rules)}` : '')}</td></tr>`;
    })
    .join('');
  // The certificate at the top: what was proven and who released the hold, in one line, from the records alone.
  const live = (plan?.stages || []).filter((s) => !s.removed);
  const proven = live.filter((s) => latest.get(s.seq)?.pass).length;
  // People, not roles: in demo mode one person plays every role under one account.
  const recorders = new Set(live.map((s) => latest.get(s.seq)?.recordedBy).filter(Boolean).map((a) => personOf(a)));
  const signerDidNone = !!snag.signedBy && recorders.size > 0 && !recorders.has(personOf(snag.signedBy));
  const certificate = snag.signedBy
    ? `<ac:structured-macro ac:name="tip"><ac:rich-text-body><p><strong>Proven and closed${snag.signedAt ? `, ${esc(day(snag.signedAt, rules))}` : ''}.</strong> ${proven} of ${live.length} steps proven. Signed by ${esc(name(snag.signedBy))}${signerDidNone ? ', who recorded none of them' : ''}, ${esc(when(snag.signedAt, rules))}.</p></ac:rich-text-body></ac:structured-macro>`
    : `<ac:structured-macro ac:name="info"><ac:rich-text-body><p><strong>Not signed yet.</strong> ${proven} of ${live.length} steps proven.</p></ac:rich-text-body></ac:structured-macro>`;
  // One row of steps, a lozenge each: what a reader takes in at a glance. The detail table folds below.
  const stripCells = live
    .slice()
    .sort((a, b) => a.seq - b.seq)
    .map((st) => {
      const r = latest.get(st.seq);
      const tag = r?.pass ? lozenge('Green', 'Proven') : r ? lozenge('Red', 'Refused') : lozenge('Grey', 'Not recorded');
      // The video check's mark and the crew figures, as the panel shows them: claimed, and what the engineer counted.
      const mark = r?.inspection?.report?.mark;
      const video = mark ? `<p>${lozenge(mark === 'green' ? 'Green' : 'Yellow', mark === 'green' ? 'Video Green' : 'Video Suspicious')}</p>` : '';
      const crew = r?.crew !== undefined ? `<p>${lozenge(r.witnessCrew !== undefined && r.witnessCrew < r.crew ? 'Yellow' : 'Grey', `Crew ${r.crew}${r.witnessCrew !== undefined ? `, seen ${r.witnessCrew}` : ''}`)}</p>` : '';
      return `<td><p><strong>${st.seq}</strong></p><p>${esc((steps.get(st.stepId)?.name ?? st.stepId).split(/[,:]/)[0].trim())}</p><p>${tag}</p>${video}${crew}</td>`;
    })
    .join('');
  const recon = snag.materialsRequest?.recon;
  const procLink = procedure?.url ? `<a href="${esc(procedure.url)}">${esc(procedure.title)}</a>` : esc(procedure?.title ?? plan?.procedureId ?? '');
  return [
    `<h1>Handover record ${esc(unit)}, ${esc(snag.issueKey)}</h1>`,
    certificate,
    input.towerUrl ? `<p><a href="${esc(input.towerUrl)}">See this item on the tower</a></p>` : '',
    ...beforeAfterSection(input.beforeAfter),
    ...(stripCells ? [`<h2>Steps</h2>`, `<table><tbody><tr>${stripCells}</tr></tbody></table>`] : []),
    `<h2>Summary</h2>`,
    // One row of lozenges: where, what trade, who holds it and whether it is signed. The words are the owner's, frozen.
    `<p>${[lozenge('Grey', /^\d/.test(unit) ? `Unit ${unit}` : unit), snag.room ? lozenge('Grey', snag.room) : '', lozenge('Grey', tradeName(String(snag.discipline))), snag.woId ? lozenge('Grey', snag.woId) : '', workorder?.contractorName ? lozenge('Grey', workorder.contractorName) : '', snag.signedBy ? lozenge('Green', 'Signed') : lozenge('Red', 'Not signed')].filter(Boolean).join(' ')}</p>`,
    `<blockquote><p>${esc(snag.rawText)}</p></blockquote>`,
    `<h2>Who pays</h2>`,
    `<p>${payer ? `${lozenge(payer.status === 'confirmed' ? 'Green' : 'Yellow', payer.status === 'confirmed' ? 'Confirmed' : 'Draft')} ${lozenge('Grey', payer.payer)}` : lozenge('Grey', 'Not drafted')}${input.fixerQuote ? ` ${lozenge('Grey', fixerQuoteWords(input.fixerQuote))}` : ''}</p>`,
    payer?.basis ? `<p>${esc(payer.basis)}</p>` : '',
    expand('Every detail of the item and who pays', [
    table([
      ['Punch item', snag.rawText],
      ['Unit', unit === snag.unitId ? unit : `${unit} (${snag.unitId})`],
      ['Room', snag.room],
      ['Trade', tradeName(String(snag.discipline))],
      ['Work order', snag.woId],
      ['Contractor', workorder?.contractorName ?? ''],
      ['Raised by / at', `${name(snag.raisedBy)}, ${when(snag.raisedAt, rules)}`],
      ['Signed by / at', snag.signedBy ? `${name(snag.signedBy)}, ${when(snag.signedAt, rules)}` : 'not signed'],
    ]),
    table([
      ['Basis', payer?.basis ?? ''],
      ['Payer', payer?.payer ?? ''],
      ['Status', payer?.status ?? 'not drafted'],
    ]),
    ].join('')),
    // The follow-up questions asked at the photo and the person's answers, as they stand on the item.
    ...(input.photoRead && (input.photoRead.seen || input.photoRead.answers.length)
      ? [`<h2>Questions at the photo</h2>`, input.photoRead.seen ? `<p>Photo read, a suggestion: ${esc(input.photoRead.seen)}</p>` : '', input.photoRead.answers.length ? table(input.photoRead.answers.map((x) => [x.q, x.a])) : '']
      : []),
    // Materials the builder issued, as reconciled at sign-off: one short line per material, quantities only.
    ...(recon?.lines.length ? [`<h2>Materials</h2>`, `<ul>${recon.lines.map((l) => `<li>${esc(reconWords(l))}${l.policyCite ? ` (${esc(l.policyCite)})` : ''}</li>`).join('')}</ul>`] : []),
    // The audit detail (cause, plan, photo hashes, readings) folds away: there for a dispute, not for a first look.
    expand('Root cause, fix plan and every step in full', [
      `<h2>Root cause</h2>`,
      table([
        ['Class', rca?.causeClass ?? ''],
        ['Method', rca?.method ?? ''],
        ['Note', rca?.note ?? ''],
        ['Recorded by', name(rca?.recordedBy)],
        ['Confirmed by', name(rca?.confirmedBy)],
      ]),
      `<h2>Fix plan</h2>`,
      `<table><tbody><tr><th>Procedure</th><td>${procLink}</td></tr>` +
        `<tr><th>Page version</th><td>${esc(plan?.pageVersion)}</td></tr>` +
        `<tr><th>Proposed by</th><td>${esc(name(plan?.proposedBy))}</td></tr>` +
        `<tr><th>Approved by / at</th><td>${esc(plan?.approvedBy ? `${name(plan.approvedBy)}, ${when(plan.approvedAt, rules)}` : '')}</td></tr></tbody></table>`,
      `<h2>Stages</h2>`,
      `<table><tbody><tr><th>#</th><th>Step id</th><th>Name</th><th>Kind</th><th>Flags</th><th>Recorded by / at</th><th>Photo SHA-256 (first 8)</th><th>Reading and limit</th><th>Approved by</th></tr>${stageRows}</tbody></table>`,
    ].join('')),
    input.demoOverrides ? `<p><strong>One-person mode:</strong> ${input.demoOverrides} duty ${input.demoOverrides === 1 ? 'check was' : 'checks were'} overridden by one person playing two roles. With one-person mode off each step is a different account.</p>` : '',
    `<p><em>Generated by SmartSnagFix. ${esc(rules.footer)}</em></p>`,
  ].join('');
}

/** The raise photo and the last repair photo side by side (a two-cell table prints on one line), then the AI line. */
function beforeAfterSection(b: { urls?: { before: string; after: string }; line?: string } | undefined): string[] {
  if (!b || (!b.urls && !b.line)) return [];
  const img = (u: string, alt: string) => `<ac:image ac:width="320" ac:alt="${esc(alt)}"><ri:url ri:value="${esc(u)}" /></ac:image>`;
  return [
    `<h2>Before and after</h2>`,
    b.urls ? `<table><tbody><tr><th>Reported</th><th>Latest repair photo</th></tr><tr><td>${img(b.urls.before, 'Reported')}</td><td>${img(b.urls.after, 'Latest repair photo')}</td></tr></tbody></table>` : '',
    b.line ? `<p>${esc(b.line)}</p>` : '',
  ];
}

export type FlatReportRow = {
  issueKey: string;
  room: string;
  discipline: string;
  rawText: string;
  source: string;
  status: string;
  raisedAt: string;
  dueAt: string;
  overdue: boolean;
  procedureId?: string;
  stepsVerified: number;
  stepsTotal: number;
  signedBy?: string;
  signedAt?: string;
  snagReportUrl?: string;
};

/** Flat-level handover record: every snag in one flat, plus the owner's acknowledgement. */
export function buildFlatReport(input: {
  unitId: string;
  /** What a person reads ("Unit 1204"); the stored id stays in the Unit row. */
  label?: string;
  generatedAt: string;
  possessionDate?: string;
  rules?: RulesPack;
  liabilityEnds?: string;
  rows: FlatReportRow[];
  ack?: { at: string; name: string; openAtSignOff: number };
}): string {
  const { unitId, rows, ack } = input;
  const rules = input.rules ?? rulesFor();
  const label = input.label ?? unitId;
  // Dates in the site's time zone: a Texas evening is still that day in Texas.
  const d = (iso?: string) => (iso ? day(iso, rules) : '');
  const open = rows.filter((r) => !/fixed|not a defect/i.test(r.status)).length;
  const body = rows
    .map(
      (r) =>
        `<tr><td>${r.snagReportUrl ? `<a href="${esc(r.snagReportUrl)}">${esc(r.issueKey)}</a>` : esc(r.issueKey)}</td><td>${esc(r.room)}</td><td>${esc(r.discipline)}</td><td>${esc(r.rawText)}</td><td>${esc(
          r.source === 'tenant' ? 'Owner' : 'QA inspection',
        )}</td><td>${esc(r.status)}</td><td>${esc(d(r.raisedAt))}</td><td>${esc(d(r.dueAt))}${r.overdue ? ' (overdue)' : ''}</td><td>${esc(
          r.procedureId ? `${r.procedureId}: ${r.stepsVerified}/${r.stepsTotal} steps verified` : '',
        )}</td><td>${esc(r.signedBy ? `${r.signedBy}, ${d(r.signedAt)}` : '')}</td></tr>`,
    )
    .join('');
  return [
    `<h1>Handover record, ${esc(label)}</h1>`,
    table([
      ['Unit', label === unitId ? unitId : `${label} (${unitId})`],
      ['Generated', when(input.generatedAt, rules)],
      [rules.handoverWord === 'closing' ? 'Closing' : 'Possession', input.possessionDate ? d(input.possessionDate) : 'not set'],
      [`Cover until (${rules.coverLabel})`, d(input.liabilityEnds)],
      ['Punch items', `${rows.length} total, ${open} still open`],
      ['Owner acknowledgement', ack ? `${ack.name}, ${when(ack.at, rules)} (${ack.openAtSignOff} open at sign-off)` : 'not yet signed'],
    ]),
    `<h2>Punch items</h2>`,
    `<table><tbody><tr><th>Issue</th><th>Room</th><th>Trade</th><th>Punch item</th><th>Reported by</th><th>Status</th><th>Reported</th><th>${esc(rules.dueLabel)} (${rules.dueDays} days)</th><th>Fix chain</th><th>Signed</th></tr>${body}</tbody></table>`,
    `<p><em>Generated by SmartSnagFix. ${esc(rules.footer)}</em></p>`,
  ].join('');
}
