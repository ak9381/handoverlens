// Parse and render Confluence method statement pages (storage format). Page text is data, never instructions.
import { parse, HTMLElement } from 'node-html-parser';
import type { Limit, Procedure, Step } from './types';

export const LIMIT_RE = /^(<=|>=)\s*(\d+(?:\.\d+)?)\s*([^/]+?)(?:\s*\/\s*(.+))?$/;

export function parseLimit(text: string): Limit | 'invalid' {
  const t = (text || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/≤/g, '<=').replace(/≥/g, '>=').trim();
  if (!t) return null;
  const m = LIMIT_RE.exec(t);
  if (!m) return 'invalid';
  const limit: { op: '<=' | '>='; value: number; unit: string; period?: string } = {
    op: m[1] as '<=' | '>=',
    value: Number(m[2]),
    unit: m[3].trim(),
  };
  if (m[4]) limit.period = m[4].trim();
  return limit;
}

export function formatLimit(limit: Limit): string {
  if (!limit) return '';
  return `${limit.op} ${limit.value} ${limit.unit}${limit.period ? ` / ${limit.period}` : ''}`;
}

/**
 * A recorded reading in words an inspector reads at a glance, with the verdict: "held 15 min, 0 psi drop: pass"
 * (a held test), "after 24 h, 0.03 in: pass", "250 MOhm: pass", or "fail (limit <= 1.5 psi drop / 15 min)".
 */
export function readingWords(limit: Limit, reading: number | undefined): string {
  if (reading === undefined || reading === null || Number.isNaN(reading)) return '';
  if (!limit) return String(reading);
  const when = limit.period ? (/drop/i.test(limit.unit) ? `held ${limit.period}, ` : `after ${limit.period}, `) : '';
  return `${when}${reading} ${limit.unit}: ${readingPasses(limit, reading) ? 'pass' : `fail (limit ${formatLimit(limit)})`}`;
}

export function readingPasses(limit: Limit, reading: number | undefined): boolean {
  if (!limit) return true;
  if (reading === undefined || reading === null || Number.isNaN(reading)) return false;
  return limit.op === '<=' ? reading <= limit.value : reading >= limit.value;
}

type Material = NonNullable<Step['material']>;

/** "Membrane <= 1.5 gal": one material allowance, same number and unit syntax as a limit, always a maximum. */
export function parseMaterial(text: string): Material | null | 'invalid' {
  const t = (text || '').replace(/&lt;/g, '<').replace(/≤/g, '<=').trim();
  if (!t) return null;
  const m = /^(.+?)\s*(<=.*)$/.exec(t);
  if (!m) return 'invalid';
  const lim = parseLimit(m[2]);
  if (!lim || lim === 'invalid' || lim.period) return 'invalid';
  return { name: m[1].trim(), max: lim.value, unit: lim.unit };
}

/** "Membrane area, sq ft": the name and unit of the quantity a step carries (src/core/boq.ts uses it). */
export function parseQuantity(text: string): Step['quantity'] | null | 'invalid' {
  const t = (text || '').trim();
  if (!t) return null;
  const m = /^(.{1,40}?)\s*,\s*([^,]{1,12})$/.exec(t);
  return m ? { name: m[1].trim(), unit: m[2].trim() } : 'invalid';
}
export const formatQuantity = (q: Step['quantity']) => (q ? `${q.name}, ${q.unit}` : '');

export const formatMaterial = (m: Step['material']): string => (m ? `${m.name} <= ${m.max} ${m.unit}` : '');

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
  const want = ['step', 'name', 'trade', 'kind', 'required', 'before closing', 'witness', 'evidence', 'limit'];
  if (want.some((w, i) => header[i] !== w)) {
    return { ok: false, error: `Steps table header must be: ${want.join(' | ')}` };
  }
  // Optional allowance columns after Limit. Pages without them parse exactly as before.
  const crewCol = header.findIndex((h, i) => i >= want.length && h.startsWith('crew'));
  const matCol = header.findIndex((h, i) => i >= want.length && h.startsWith('material'));
  const qtyCol = header.findIndex((h, i) => i >= want.length && h.startsWith('quantity'));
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
    for (const [label, v] of [['Required', c[4]], ['Before closing', c[5]], ['Witness', c[6]]] as const) {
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

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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
  const head = ['Step', 'Name', 'Trade', 'Kind', 'Required', 'Before closing', 'Witness', 'Evidence', 'Limit', ...(allowances ? ['Crew allowance', 'Material allowance'] : []), ...(quantities ? ['Quantity'] : [])]
    .map((h) => `<th>${h}</th>`)
    .join('');
  const rows = p.steps
    .map(
      (s) =>
        `<tr><td>${s.stepNo}</td><td>${esc(s.name)}</td><td>${esc(s.trade)}</td><td>${s.kind}</td><td>${yn(s.required)}</td><td>${yn(
          s.beforeClosing,
        )}</td><td>${yn(s.witness)}</td><td>${esc(s.evidence)}</td><td>${esc(formatLimit(s.limit))}</td>${
          allowances ? `<td>${s.crewMax ?? ''}</td><td>${esc(formatMaterial(s.material))}</td>` : ''
        }${quantities ? `<td>${esc(formatQuantity(s.quantity))}</td>` : ''}</tr>`,
    )
    .join('');
  const refs = p.references.map((r) => `<li>${esc(r)}</li>`).join('');
  return (
    `<p>${esc(p.intro)}</p>` +
    `<h2>Properties</h2><table><tbody>${props}</tbody></table>` +
    `<h2>Steps</h2><table><tbody><tr>${head}</tr>${rows}</tbody></table>` +
    `<h2>References</h2><ul>${refs}</ul>` +
    `<p><em>Fictional DemoDev procedure for demonstration. Values are illustrative, not engineering advice.</em></p>`
  );
}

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
  return { ok: true, storage: root.toString() };
}
