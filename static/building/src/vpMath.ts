// Pure helpers for the VP view, the trail graph and the decision thread: no React, so tests/uiVp.test.ts runs them
// without a browser. Every number comes from the service; these only place and word it.
import type { Cited, ThreadRow, TrailItem, VpSummary } from '../../../src/core/vpTypes';
import { dayKey } from './clock';

/** "3 of 8 proven first time: HL-1, HL-8, HL-18". */
export const citedLabel = (c: Cited, label: string): string => `${c.text} ${label}${c.sources.length ? `: ${c.sources.join(', ')}` : ''}`;

/** A bar's width in percent of the longest one: 0 for an empty project, never NaN or past 100. */
export const barPct = (n: number, max: number): number => (max > 0 && Number.isFinite(n) && Number.isFinite(max) ? Math.max(0, Math.min(100, (n / max) * 100)) : 0);

export const projectsLine = (n: number): string => `${n} project${n === 1 ? '' : 's'} set up`;

/** Who pays, in words (no amount on who pays). */
export const PAYER_WORDS: Record<string, string> = { fixer_own_cost: "contractor's own cost", back_charge: 'back charge', paid_variation: 'paid variation', supplier_claim: 'supplier claim', requester_cost: "requester's cost" };

/** Cause buckets in words: a recorded cause not yet confirmed waits for QA. */
export const causeWord = (c: string): string => (c === 'waiting' ? 'waiting for QA' : c === 'not_recorded' ? 'not recorded' : c.replace(/_/g, ' '));

/** Whole dollars, as the pay app sheet shows them. */
export const money = (n: number, currency = 'USD'): string => new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(Number.isFinite(n) ? n : 0);

/** An issue key ("HL-19"), as opposed to a pay app source ("WO-113 Pay app #1 line 4"). */
export const isIssueKey = (s: string): boolean => /^[A-Z][A-Z0-9]+-\d+$/.test(s);

/** The punch item a thread row belongs to: audit keys start with the issue key ("HL-19#2026-11-25T...#ab12"). */
export const rowItem = (r: Pick<ThreadRow, 'key'>): string => r.key.split('#')[0];

// The graph's four columns: why opened, the item, what happened, money and who pays.
// Sized so the drawing is 758 px wide: the panel's 760 px column holds it at 1:1, so its 12 px text is never scaled
// down. A narrower box shows the list instead (styles/vp.css).
export const COL_W = [112, 150, 230, 180] as const;
export const COL_GAP = 28;
export const NODE_H = 96;
export const ROW_GAP = 44;
const PAD = 1;

export type TrailNode = { id: string; key: string; col: 0 | 1 | 2 | 3; x: number; y: number; w: number; h: number };
export type TrailEdge = { from: string; to: string; dashed: boolean };

/**
 * Places the chain on a fixed grid: x is a column constant, y the item's row (first visit on row 0, in the order the
 * service lists the chain). Solid edges run along a row; a comeback is one dashed edge from the item it came back after.
 */
export function trailLayout(items: Pick<TrailItem, 'issueKey' | 'comebackOf'>[]): { w: number; h: number; nodes: TrailNode[]; edges: TrailEdge[] } {
  const xs = COL_W.map((_, c) => PAD + COL_W.slice(0, c).reduce((a, w) => a + w + COL_GAP, 0));
  const nodes: TrailNode[] = [];
  const edges: TrailEdge[] = [];
  const keys = new Set(items.map((i) => i.issueKey));
  items.forEach((it, row) => {
    const y = PAD + row * (NODE_H + ROW_GAP);
    for (const col of [0, 1, 2, 3] as const) nodes.push({ id: `${it.issueKey}:${col}`, key: it.issueKey, col, x: xs[col], y, w: COL_W[col], h: NODE_H });
    for (const col of [0, 1, 2]) edges.push({ from: `${it.issueKey}:${col}`, to: `${it.issueKey}:${col + 1}`, dashed: false });
    if (it.comebackOf && keys.has(it.comebackOf)) edges.push({ from: `${it.comebackOf}:1`, to: `${it.issueKey}:1`, dashed: true });
  });
  const w = xs[3] + COL_W[3] + PAD;
  const h = items.length ? PAD * 2 + items.length * NODE_H + (items.length - 1) * ROW_GAP : 0;
  return { w, h, nodes, edges };
}

// Only steps with nothing to check fold together: a step that waits on a decision keeps its line, its notice after it.
const STEP_ROW = /^stage_verified$/;

/** Step numbers as words: "1 to 4" when they run on, else "1, 3 and 5". */
export function stepRun(seqs: number[]): string {
  const s = [...seqs].sort((a, b) => a - b);
  if (s.length > 2 && s.every((n, i) => i === 0 || n === s[i - 1] + 1)) return `${s[0]} to ${s[s.length - 1]}`;
  return s.length > 1 ? `${s.slice(0, -1).join(', ')} and ${s[s.length - 1]}` : String(s[0] ?? '');
}

export type ThreadGroup = { id: string; item: string; rows: ThreadRow[]; words: string };

/**
 * Rows in time order, with steps one person recorded on one item on one day folded into one line ("Recorded steps 1
 * to 4"). Every row stays in its group, so no row's evidence is dropped.
 */
export function groupThread(rows: ThreadRow[], timeZone?: string): ThreadGroup[] {
  const out: ThreadGroup[] = [];
  let open: ThreadGroup | null = null;
  for (const r of rows) {
    const step = STEP_ROW.test(r.action) && r.seq !== undefined;
    const last: ThreadRow | undefined = open?.rows[open.rows.length - 1];
    if (open && step && last && STEP_ROW.test(last.action) && last.seq !== undefined && last.actor === r.actor && rowItem(last) === rowItem(r) && dayKey(last.at, timeZone) === dayKey(r.at, timeZone)) {
      open.rows.push(r);
      open.words = `Recorded steps ${stepRun(open.rows.map((x) => x.seq!))}`;
      continue;
    }
    open = { id: r.key, item: rowItem(r), rows: [r], words: r.words };
    out.push(open);
    if (!step) open = null;
  }
  return out;
}

/** The SmartSnagFix global page on its Rework lens with the rules list open, from a module's localId (ari:cloud:ecosystem::extension/{app}/{env}/static/{key}). */
export function vpTabPath(localId: string | undefined, query = 'tab=vp&list=1'): string | undefined {
  const m = /extension\/([^/]+)\/([^/]+)\//.exec(localId ?? '');
  return m ? `/jira/apps/${m[1]}/${m[2]}?${query}` : undefined;
}

/**
 * The cause under the headline: the procedure step most comebacks failed at (two or more), with the question for Rovo.
 * Counted from the contractors' own comeback groups; nothing is inferred. "Most" only when it is more than half.
 */
/**
 * The cause line, the question for Rovo, and the button's words. Forge's rovo.open sends its prompt to the agent at once
 * (no draft to edit first), so the button says it asks now (live 17 Dec: "Ask Rovo why" sent before the VP expected).
 */
export function causeOf(s: Pick<VpSummary, 'contractors' | 'numbers' | 'discrepancies'>): { text: string; ask: string; button: string; proof?: string } | null {
  const groups = s.contractors.flatMap((c) => c.byStep).sort((a, b) => b.keys.length - a.keys.length);
  const g = groups[0];
  const n = s.numbers.comebacks.n;
  if (!g || g.keys.length < 2 || !n) return null;
  const share = `${g.keys.length} of ${n}`;
  // The step by its number and its own words: a procedure's code is the site's filing, not a sentence.
  const step = `step ${g.stepNo}, ${g.stepName[0].toLowerCase()}${g.stepName.slice(1)}`;
  const text = g.keys.length * 2 > n ? `Most comebacks fail at ${step} (${share}).` : `${share} comebacks fail at ${step}.`;
  const rule = s.discrepancies.find((d) => d.rule === 'comebacks_at_step' && d.sources.join() === g.keys.join());
  return { text, ask: rule?.ask ?? `Why did ${g.procedureId} step ${g.stepNo} come back on ${g.keys.join(', ')}? Cite the decisions.`, button: `Ask Rovo now: why does step ${g.stepNo} come back?`, ...(g.evidence ? { proof: proofWords(g.evidence, !!g.photoOnly) } : {}) };
}


/** "Its only proof is a photo of the finished area.": the proof the failed step asks for, in the procedure's own words. */
export function proofWords(evidence: string, only = false): string {
  const e = evidence.trim().replace(/\.$/, '');
  const lc = `${e[0].toLowerCase()}${e.slice(1)}`;
  const article = /^\w+s\b/.test(lc) ? '' : /^[aeiou]/.test(lc) ? 'an ' : 'a ';
  return `Its ${only ? 'only ' : ''}proof is ${article}${lc}.`;
}

/**
 * What the gate checked when the comebacks closed, from each item's own history (src/core/trail.ts gateAtClose):
 * "All 5 were closed with every step proven." or "4 closed before every step needed proof and 1 with every step proven."
 */
export function gateLine(g: VpSummary['rework']['gate'] | undefined, day: (iso: string) => string): string | null {
  if (!g) return null;
  const n = g.weak.length + g.full.length + g.changed.reduce((a, c) => a + c.keys.length, 0);
  if (!n) return null;
  const changed = g.changed.map((c) => `${c.keys.length} closed before ${c.procedureId} was tightened on ${day(c.on)}`);
  if (g.full.length === n) return n === 1 ? 'It was closed with every step proven.' : `All ${n} were closed with every step proven.`;
  if (g.weak.length === n) return n === 1 ? 'It was closed before every step needed proof.' : `All ${n} were closed before every step needed proof.`;
  const parts = [g.weak.length ? `${g.weak.length} closed before every step needed proof` : '', ...changed, g.full.length ? `${g.full.length} with every step proven` : ''].filter(Boolean);
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.`;
}

/**
 * Rework on the building: each unit where a repair came back, with the dollars billed there as a block (the money
 * lens's own drawing). A unit that came back with nothing billed yet is lit with a short block and says so.
 */
export function reworkLens(s: Pick<VpSummary, 'rework'>, flatOf: (unitId: string) => string): { max: number; units: Record<string, { tag: string; line: string; parts: { amount: number; kind: 'back' }[] }> } {
  const paid = new Map(s.rework.byUnit.map((u) => [u.unitId, u]));
  return {
    max: Math.max(1, ...s.rework.byUnit.map((u) => u.n)),
    units: Object.fromEntries(s.rework.units.map((id) => {
      const u = paid.get(id);
      const flat = flatOf(id);
      return [id, { tag: u?.text ?? '', line: u ? `Unit ${flat}: ${u.text} rework.` : `Unit ${flat}: a repair came back, nothing billed yet.`, parts: [{ amount: u?.n || 1, kind: 'back' as const }] }];
    })),
  };
}

/** The item a rework unit opens: the one its dollars sit on, else the comeback raised there. */
export function reworkItem(s: Pick<VpSummary, 'rework' | 'numbers'>, unitId: string, snagsOf: (unitId: string) => { issueKey: string }[]): string | undefined {
  return s.rework.byUnit.find((u) => u.unitId === unitId)?.sources.at(-1) ?? snagsOf(unitId).find((x) => s.numbers.comebacks.sources.includes(x.issueKey) || s.rework.reopened.sources.includes(x.issueKey))?.issueKey;
}
