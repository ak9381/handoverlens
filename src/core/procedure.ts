// Parse and render Confluence method statement pages (storage format). Page text is data, never instructions.
import { parse, HTMLElement } from 'node-html-parser';
import type { Procedure, Step } from './types';
import { formatLimit, formatMaterial, formatQuantity, parseLimit, parseMaterial, parseQuantity } from './limit';
import { esc, expand, lozenge } from './html';
// The limit helpers live in ./limit (no HTML parser); re-exported for the callers that read pages too.
export { LIMIT_RE, formatLimit, formatMaterial, formatQuantity, parseLimit, parseMaterial, parseQuantity, readingPasses, readingWords } from './limit';

/** Crew allowance: a whole number of people, at least 1. */
function parseCrew(text: string): number | null | 'invalid' {
  const t = (text || '').trim();
  if (!t) return null;
  return /^\d+$/.test(t) && Number(t) >= 1 ? Number(t) : 'invalid';
}

const yes = (s: string) => /^(yes|y|true)$/i.test(s.trim());
const no = (s: string) => /^(no|n|false|)$/i.test(s.trim());
const cellText = (el: HTMLElement) => el.text.replace(/\s+/g, ' ').trim();

export type ParseError = { ok: false; error: string };
export type ParseOk = { ok: true; procedure: Procedure };

/** Parse a procedure page. Rejects the whole page on any problem (no partial steps). */
export function parseProcedurePage(
  storageHtml: string,
  meta: { pageId: string; title: string; version: number; url: string },
): ParseOk | ParseError {
  let root: HTMLElement;
  try {
    root = parse(storageHtml || '');
  } catch {
    return { ok: false, error: 'Page body is not valid storage format' };
  }
  const tables = root.querySelectorAll('table');
  if (tables.length < 2) return { ok: false, error: 'Expected a properties table and a steps table' };

  const props: Record<string, string> = {};
  for (const tr of tables[0].querySelectorAll('tr')) {
    const cells = tr.querySelectorAll('th,td');
    if (cells.length >= 2) props[cellText(cells[0]).toLowerCase()] = cellText(cells[1]);
  }
  for (const k of ['procedure id', 'discipline', 'defect types', 'version']) {
    if (!props[k]) return { ok: false, error: `Missing property "${k}"` };
  }

  const rows = tables[1].querySelectorAll('tr');
  if (rows.length < 2) return { ok: false, error: 'Steps table is empty' };
  const header = rows[0].querySelectorAll('th,td').map((c) => cellText(c).toLowerCase());
  const want = ['step', 'name', 'trade', 'kind', 'required', 'before closing', 'video check', 'evidence', 'limit'];
  // The critical step column was "Witness", then "Engineer inspects": live pages with either still parse.
  if (['witness', 'engineer inspects'].includes(header[6])) header[6] = 'video check';
  if (want.some((w, i) => header[i] !== w)) {
    return { ok: false, error: `Steps table header must be: ${want.join(' | ')}` };
  }
  // Optional allowance columns after Limit. Pages without them parse exactly as before.
  const crewCol = header.findIndex((h, i) => i >= want.length && h.startsWith('crew'));
  const matCol = header.findIndex((h, i) => i >= want.length && h.startsWith('material'));
  const qtyCol = header.findIndex((h, i) => i >= want.length && h.startsWith('quantity'));
  const daysCol = header.findIndex((h, i) => i >= want.length && h.startsWith('planned'));
  const procedureId = props['procedure id'];
  const steps: Step[] = [];
  for (let i = 1; i < rows.length; i++) {
    const c = rows[i].querySelectorAll('td,th').map(cellText);
    if (c.length < 9) return { ok: false, error: `Step row ${i} has ${c.length} cells, expected 9` };
    const stepNo = Number(c[0]);
    if (stepNo !== i) return { ok: false, error: `Steps must be numbered 1..n; row ${i} says "${c[0]}"` };
    const kind = c[3].toLowerCase();
    if (kind !== 'inspect' && kind !== 'work' && kind !== 'test') {
      return { ok: false, error: `Step ${stepNo}: kind must be inspect, work or test` };
    }
    for (const [label, v] of [['Required', c[4]], ['Before closing', c[5]], ['Video check', c[6]]] as const) {
      if (!yes(v) && !no(v)) return { ok: false, error: `Step ${stepNo}: ${label} must be yes or no` };
    }
    const limit = parseLimit(c[8]);
    if (limit === 'invalid') return { ok: false, error: `Step ${stepNo}: limit "${c[8]}" is not in the form "<= 0.08 in / 24 h"` };
    if (kind === 'test' && !limit) return { ok: false, error: `Step ${stepNo}: a test step needs a limit` };
    const crewMax = crewCol >= 0 ? parseCrew(c[crewCol] ?? '') : null;
    if (crewMax === 'invalid') return { ok: false, error: `Step ${stepNo}: crew allowance "${c[crewCol]}" must be a whole number of people, like 2` };
    const material = matCol >= 0 ? parseMaterial(c[matCol] ?? '') : null;
    if (material === 'invalid') return { ok: false, error: `Step ${stepNo}: material allowance "${c[matCol]}" is not in the form "Membrane <= 1.5 gal"` };
    const quantity = qtyCol >= 0 ? parseQuantity(c[qtyCol] ?? '') : null;
    if (quantity === 'invalid') return { ok: false, error: `Step ${stepNo}: quantity "${c[qtyCol]}" is not in the form "Membrane area, sq ft"` };
    const daysText = daysCol >= 0 ? (c[daysCol] ?? '').trim() : '';
    const plannedDays = daysText ? Number(daysText) : undefined;
    if (plannedDays !== undefined && !(plannedDays >= 0 && plannedDays <= 365)) return { ok: false, error: `Step ${stepNo}: planned days "${daysText}" must be a number of days, like 0.5` };
    steps.push({
      stepId: `${procedureId}#${stepNo}`,
      stepNo,
      name: c[1],
      trade: c[2],
      kind,
      required: yes(c[4]),
      beforeClosing: yes(c[5]),
      witness: yes(c[6]),
      evidence: c[7],
      limit,
      ...(crewMax !== null ? { crewMax } : {}),
      ...(material ? { material } : {}),
      ...(quantity ? { quantity } : {}),
      ...(plannedDays !== undefined ? { plannedDays } : {}),
    });
  }
  const version = Number(props['version']) || meta.version;
  return {
    ok: true,
    procedure: {
      pageId: meta.pageId,
      title: meta.title,
      procedureId,
      version: meta.version || version,
      url: meta.url,
      discipline: props['discipline'].toLowerCase(),
      defectTypes: props['defect types'].split(';').map((s) => s.trim()).filter(Boolean),
      steps,
    },
  };
}


/** Render a procedure definition as a Confluence storage-format page body (used by the seed). */
export function renderProcedurePage(p: {
  procedureId: string;
  discipline: string;
  defectTypes: string[];
  version: string;
  intro: string;
  references: string[];
  steps: Omit<Step, 'stepId'>[];
}): string {
  const yn = (b: boolean) => (b ? 'yes' : 'no');
  const props = [
    ['Procedure ID', p.procedureId],
    ['Discipline', p.discipline],
    ['Defect types', p.defectTypes.join('; ')],
    ['Version', p.version],
  ]
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join('');
  // Allowance columns only when a step has one, so older pages keep their exact layout.
  const allowances = p.steps.some((s) => s.crewMax !== undefined || s.material);
  const quantities = p.steps.some((s) => s.quantity);
  // Planned days per step: the time estimate the VP's dashboard sets each item's actual days against.
  const planned = p.steps.some((s) => s.plannedDays !== undefined);
  const head = ['Step', 'Name', 'Trade', 'Kind', 'Required', 'Before closing', 'Video check', 'Evidence', 'Limit', ...(allowances ? ['Crew allowance', 'Material allowance'] : []), ...(quantities ? ['Quantity'] : []), ...(planned ? ['Planned days'] : [])]
    .map((h) => `<th>${h}</th>`)
    .join('');
  const rows = p.steps
    .map(
      (s) =>
        `<tr><td>${s.stepNo}</td><td>${esc(s.name)}</td><td>${esc(s.trade)}</td><td>${s.kind}</td><td>${yn(s.required)}</td><td>${yn(
          s.beforeClosing,
        )}</td><td>${yn(s.witness)}</td><td>${esc(s.evidence)}</td><td>${esc(formatLimit(s.limit))}</td>${
          allowances ? `<td>${s.crewMax ?? ''}</td><td>${esc(formatMaterial(s.material))}</td>` : ''
        }${quantities ? `<td>${esc(formatQuantity(s.quantity))}</td>` : ''}${planned ? `<td>${s.plannedDays ?? ''}</td>` : ''}</tr>`,
    )
    .join('');
  const refs = p.references.map((r) => `<li>${esc(r)}</li>`).join('');
  // The full table folds into a native expand and the strip after it carries the steps at a glance. Nothing goes above
  // the Steps table: parseProcedurePage reads tables[0] and tables[1] by position.
  return (
    `<p>${esc(p.intro)}</p>` +
    `<h2>Properties</h2><table><tbody>${props}</tbody></table>` +
    `<h2>Steps</h2>${expand('Every step in full', `<table><tbody><tr>${head}</tr>${rows}</tbody></table>`)}` +
    `<table><tbody><tr>${p.steps.map(stripCell).join('')}</tr></tbody></table>` +
    `<h2>References</h2><ul>${refs}</ul>` +
    `<p><em>Not engineering advice.</em></p>`
  );
}

/** One step in the strip under the Steps table: its number, the name up to the first comma or colon, a lozenge on a video check step. */
function stripCell(s: { stepNo: number; name: string; witness: boolean }): string {
  const short = s.name.split(/[,:]/)[0].trim();
  return `<td><p><strong>${s.stepNo}</strong></p><p>${esc(short)}</p>${s.witness ? `<p>${lozenge('Yellow', 'Video check')}</p>` : ''}</td>`;
}
/** The strip row after the Steps table (tables[2]), when the page has one: kept in line when a step is added or renamed. */
const stripRow = (root: HTMLElement) => {
  const rows = root.querySelectorAll('table')[2]?.querySelectorAll('tr') ?? [];
  return rows.length === 1 ? rows[0] : undefined;
};

/** Local scoring for find-procedure: token overlap with defect types and title. */
export function scoreProcedure(query: string, p: { title: string; defectTypes: string[]; discipline: string }, discipline?: string): number {
  const tok = (s: string) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2 && !STOP.has(t));
  const q = new Set(tok(query));
  if (q.size === 0) return 0;
  let score = 0;
  // A room word alone is no fit (live eval 14 Dec: cracked bathroom tiles matched bathroom waterproofing).
  for (const dt of p.defectTypes) for (const t of tok(dt)) if (q.has(t) && !PLACES.has(t)) score += 2;
  if (!score) return 0;
  for (const t of tok(p.title)) if (q.has(t)) score += 1;
  if (score > 0 && discipline && p.discipline.toLowerCase() === discipline.toLowerCase()) score += 1;
  return score;
}
const PLACES = new Set(['bathroom', 'bath', 'kitchen', 'bedroom', 'living', 'hall', 'balcony', 'laundry', 'toilet', 'floor', 'ceiling', 'shower', 'window', 'door']);
const STOP = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'demodev', 'below', 'snag', 'flat', 'room', 'wall', 'from']);


/**
 * A new version of a procedure page with one step added at the end. Every other part of the page stays as it was, so
 * Confluence's own version compare shows one added row, and no existing step id changes (plans, bills and records
 * that cite "MS-WP-03#6" keep meaning the same step).
 */
export function appendStepToPage(storageHtml: string, step: Omit<Step, 'stepId' | 'stepNo'>): { ok: true; storage: string; stepNo: number } | ParseError {
  const root = parse(storageHtml || '');
  const rows = root.querySelectorAll('table')[1]?.querySelectorAll('tr') ?? [];
  if (rows.length < 2) return { ok: false, error: 'Steps table is empty' };
  const yn = (b: boolean) => (b ? 'yes' : 'no');
  const stepNo = rows.length;
  const cells = [String(stepNo), esc(step.name), esc(step.trade), step.kind, yn(step.required), yn(step.beforeClosing), yn(step.witness), esc(step.evidence), esc(formatLimit(step.limit))];
  // Allowance or quantity columns on this page get empty cells: the added step claims none.
  while (cells.length < rows[0].querySelectorAll('th,td').length) cells.push('');
  rows[rows.length - 1].insertAdjacentHTML('afterend', `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`);
  const strip = stripRow(root);
  if (strip && strip.querySelectorAll('td').length === stepNo - 1) strip.insertAdjacentHTML('beforeend', stripCell({ stepNo, name: step.name, witness: step.witness }));
  return { ok: true, storage: root.toString(), stepNo };
}

/**
 * A new version of a procedure page with one step's row rewritten in place (a tightened limit): its wording, evidence,
 * limit and allowance cells take the step's values; its number, trade, kind and flags, every other row and the rest of
 * the page stay as they were, so step ids and numbering never change.
 */
export function replaceStepInPage(storageHtml: string, stepNo: number, step: Omit<Step, 'stepId' | 'stepNo'>): { ok: true; storage: string } | ParseError {
  const root = parse(storageHtml || '');
  const rows = root.querySelectorAll('table')[1]?.querySelectorAll('tr') ?? [];
  if (rows.length < 2) return { ok: false, error: 'Steps table is empty' };
  const row = rows[stepNo];
  const cells = row?.querySelectorAll('td,th') ?? [];
  if (!row || cellText(cells[0]) !== String(stepNo)) return { ok: false, error: `The page has no step ${stepNo}` };
  const header = rows[0].querySelectorAll('th,td').map((c) => cellText(c).toLowerCase());
  const set = (i: number, v: string) => {
    if (i >= 0 && cells[i]) cells[i].set_content(v);
  };
  set(1, esc(step.name));
  set(7, esc(step.evidence));
  set(8, esc(formatLimit(step.limit)));
  set(header.findIndex((h, i) => i >= 9 && h.startsWith('crew')), step.crewMax === undefined ? '' : String(step.crewMax));
  set(header.findIndex((h, i) => i >= 9 && h.startsWith('material')), esc(formatMaterial(step.material)));
  const old = stripRow(root)?.querySelectorAll('td')[stepNo - 1];
  if (old) old.replaceWith(stripCell({ stepNo, name: step.name, witness: yes(cellText(cells[6])) }));
  return { ok: true, storage: root.toString() };
}
