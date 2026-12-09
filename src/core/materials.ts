// Materials for this repair. The approved plan's steps carry a material allowance each (Step.material, from the
// company's own procedure). This adds them up into a request a person may send to purchasing.
// Quantities only: no prices, no suppliers, no lead times. An allowance is an upper limit, never a quote.
// Pure, no Forge imports. Nothing here sends anything.
import type { Step } from './types';

/** One material on the draft: the allowance added up across the approved steps that use it. */
export type MaterialLine = {
  name: string;
  unit: string;
  /** The most the procedure allows, added up across steps. A request can ask for less, never more. */
  max: number;
  /** The procedure steps the allowance comes from. */
  steps: number[];
  procedureId: string;
  url: string;
  /** One per step, as the agent cites it: [page title, step n](url). */
  citations: string[];
  /** The work order's BOQ item that points at this procedure, e.g. "WP-02". */
  boqCode?: string;
};

/** What a person asked purchasing for: a quantity above 0, up to the line's allowance. */
export type MaterialItem = { name: string; unit: string; qty: number };

/**
 * The request kept on the punch item once a person sent it. issueKey is the Jira work item raised for purchasing
 * (not the punch item's own key). One per punch item.
 */
export type MaterialsRequest = {
  issueKey: string;
  items: MaterialItem[];
  at: string;
  by: string;
  /** Where it went: a request in the property's service project (JSM), else a Jira work item. */
  via?: 'jsm' | 'jira';
  // Phase 2 (src/core/materialsFlow.ts): approval against the company's limits, extra requests, what the store issued
  // and the crew confirmed, what came back, and the reconciliation written at sign-off.
  approval?: import('./materialsFlow').Approval;
  extras?: import('./materialsFlow').ExtraRequest[];
  slips?: import('./materialsFlow').IssueSlip[];
  returns?: import('./materialsFlow').ReturnSlip[];
  recon?: import('./materialsFlow').Recon;
};

export type MaterialsBy = 'builder' | 'contractor';
/** Who supplies the materials on a work order. Absent means the contractor does. */
export const suppliedBy = (wo: { materialsBy?: MaterialsBy } | undefined): MaterialsBy => (wo?.materialsBy === 'builder' ? 'builder' : 'contractor');

export const MATERIALS_LABEL = 'materials-request';
export const LIMITS_NOTE = 'Upper limits from your procedure, not a quote.';
export const CONTRACTOR_NOTE = `The contractor supplies these. ${LIMITS_NOTE}`;

const round2 = (n: number) => Number(n.toFixed(2));
const keyOf = (name: string, unit: string) => `${name.trim().toLowerCase()}|${unit.trim().toLowerCase()}`;
export const qtyWords = (qty: number, unit: string) => `${round2(qty)} ${unit}`;

type ProcedureRef = { procedureId: string; title: string; url: string };
type BoqRef = { code: string; procedureId?: string };

/**
 * The draft lines for a set of steps (the approved plan's steps, removed ones already left out). The same material
 * in the same unit adds up; a different unit stays its own line, because nothing here converts units.
 */
export function materialLines(steps: Step[], proc: ProcedureRef, boq: BoqRef[] = []): MaterialLine[] {
  const boqCode = boq.find((b) => !!b.procedureId && b.procedureId === proc.procedureId)?.code;
  const lines = new Map<string, MaterialLine>();
  for (const st of [...steps].sort((a, b) => a.stepNo - b.stepNo)) {
    const m = st.material;
    if (!m || !m.name?.trim() || !(m.max > 0)) continue;
    const key = keyOf(m.name, m.unit);
    const line = lines.get(key) ?? { name: m.name.trim(), unit: m.unit.trim(), max: 0, steps: [], procedureId: proc.procedureId, url: proc.url, citations: [], ...(boqCode ? { boqCode } : {}) };
    line.max = round2(line.max + m.max);
    line.steps.push(st.stepNo);
    line.citations.push(`[${proc.title}, step ${st.stepNo}](${proc.url})`);
    lines.set(key, line);
  }
  return [...lines.values()];
}

/**
 * Server side check of what the panel sent. Nothing sent: the full allowance. Otherwise every item must name a line
 * on the draft (name and unit), once, with a number from 0 to that line's allowance. 0 drops the line.
 */
export function checkItems(lines: MaterialLine[], raw: unknown): { ok: true; items: MaterialItem[] } | { ok: false; message: string } {
  if (raw === undefined) return { ok: true, items: lines.map((l) => ({ name: l.name, unit: l.unit, qty: l.max })) };
  if (!Array.isArray(raw) || raw.length > lines.length) return { ok: false, message: 'Send the materials as a list with one entry per line on the draft.' };
  const asked = new Map<string, number>();
  for (const it of raw as ({ name?: unknown; unit?: unknown; qty?: unknown } | null)[]) {
    const name = String(it?.name ?? '').slice(0, 80);
    const key = keyOf(name, String(it?.unit ?? '').slice(0, 20));
    const line = lines.find((l) => keyOf(l.name, l.unit) === key);
    if (!line) return { ok: false, message: `${name.trim() || 'That material'} is not on this repair's materials. Only the procedure's materials can be requested.` };
    if (asked.has(key)) return { ok: false, message: `${line.name} is listed twice.` };
    const q = it?.qty;
    const qty = typeof q === 'number' ? q : typeof q === 'string' && q.trim() ? Number(q) : Number.NaN;
    if (!Number.isFinite(qty) || qty < 0) return { ok: false, message: `Enter the ${line.name} quantity in ${line.unit} (0 or more).` };
    if (qty > line.max) return { ok: false, message: `${line.name}: at most ${qtyWords(line.max, line.unit)}, the procedure's allowance.` };
    asked.set(key, round2(qty));
  }
  const items = lines.map((l) => ({ name: l.name, unit: l.unit, qty: asked.get(keyOf(l.name, l.unit)) ?? 0 })).filter((i) => i.qty > 0);
  if (items.length === 0) return { ok: false, message: 'Nothing to request: every quantity is 0.' };
  return { ok: true, items };
}

/** "Materials for HL-10: Membrane 1.5 gal, Thinset 1 bag" */
export function requestSummary(punchKey: string, items: MaterialItem[]): string {
  const s = `Materials for ${punchKey}: ${items.map((i) => `${i.name} ${qtyWords(i.qty, i.unit)}`).join(', ')}`;
  return s.length > 240 ? `${s.slice(0, 237)}...` : s;
}

/** The Jira work item's description: plain lines, one per material, each with its citation. */
export function requestDescription(p: { punchKey: string; place: string; items: MaterialItem[]; lines: MaterialLine[]; askedBy: string; workOrder?: string; /** Extra plain lines: who approves, the policy cited. */ more?: string[] }): string {
  const rows = p.items.map((i) => {
    const line = p.lines.find((l) => keyOf(l.name, l.unit) === keyOf(i.name, i.unit));
    const limit = line && line.max !== i.qty ? ` (allowance ${qtyWords(line.max, line.unit)})` : '';
    return `${i.name}: ${qtyWords(i.qty, i.unit)}${limit}${line ? ` ${line.citations.join(' ')}` : ''}${line?.boqCode ? ` SOV ${line.boqCode}` : ''}`;
  });
  return [
    `Materials request for punch item ${p.punchKey}. A request to purchasing, not an order.`,
    `Where: ${p.place}`,
    ...(p.workOrder ? [`Work order: ${p.workOrder}. The builder supplies the materials.`] : []),
    '',
    ...rows,
    '',
    LIMITS_NOTE,
    ...(p.more ?? []),
    `Asked by: ${p.askedBy}`,
    `Punch item: ${p.punchKey}`,
  ].join('\n');
}
