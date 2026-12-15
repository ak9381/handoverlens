// A step's limit, material allowance and quantity: read, written and checked. No page parsing here, so the screens
// that show a reading do not load the HTML parser (src/core/procedure.ts parses the pages).
import type { Limit, Step } from './types';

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
