// A site walk's answers as Rovo passes them (walk-answers). Every input comes from the model, so each is checked here.
// They are kept as suggestions next to the item; the frozen raw words never change, and QA applies them at triage.
import { DISCIPLINES, type Discipline } from './types';

export type WalkQa = { q: string; a: string };
export type Walk = { spot: string; extent: string; wetOrHazard: string; urgent: boolean; trade?: Discipline; sameAs?: string; photoRead: string; qa: WalkQa[] };
/** Stored at meta `walk:<issueKey>`. */
export type WalkSaved = Walk & { by: string; at: string };

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const KEY = /^[A-Z][A-Z0-9]+-\d+$/;

/** "Q: ..." then "A: ..." lines, 1 to 4 pairs. */
function parseQa(v: unknown): WalkQa[] | undefined {
  const lines = text(v).split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length || lines.length % 2) return undefined;
  const out: WalkQa[] = [];
  for (let i = 0; i < lines.length; i += 2) {
    const q = /^Q:\s*(.+)$/i.exec(lines[i])?.[1]?.trim();
    const a = /^A:\s*(.+)$/i.exec(lines[i + 1])?.[1]?.trim();
    if (!q || !a || q.length > 200 || a.length > 200) return undefined;
    out.push({ q, a });
  }
  return out.length <= 4 ? out : undefined;
}

export function checkWalk(p: Record<string, unknown>): Walk | { error: string } {
  const spot = text(p.spot);
  const extent = text(p.extent);
  const wet = text(p.wetOrHazard);
  const photoRead = text(p.photoRead);
  if (spot.length < 2 || spot.length > 200) return { error: 'spot: say where in the room, 2 to 200 characters.' };
  if (!extent || extent.length > 200) return { error: 'extent: say how big, up to 200 characters.' };
  if (!/^(yes|no)\b/i.test(wet) || wet.length > 200) return { error: 'wetOrHazard: start with yes or no, up to 200 characters.' };
  if (photoRead.length < 5 || photoRead.length > 500) return { error: 'photoRead: your read of the photo, 5 to 500 characters.' };
  // House style on the walk card (live retest 15 Dec HL-52: "no \u2014 damp to the touch"): a comma, never a dash.
  const dashed = Object.entries({ spot, extent, wetOrHazard: wet, photoRead }).find(([, v]) => /[\u2012-\u2015]|\s-\s/.test(v));
  if (dashed) return { error: `${dashed[0]}: use a comma, never a dash.` };
  const trade = text(p.trade).toLowerCase();
  if (trade && !DISCIPLINES.includes(trade as Discipline)) return { error: `trade: one of ${DISCIPLINES.join(', ')}, or blank.` };
  // "none" means blank (live retest 15 Dec HL-52: the card showed "Same as: none").
  const sameAs = /^none$/i.test(text(p.sameAs)) ? '' : text(p.sameAs).toUpperCase();
  if (sameAs && !KEY.test(sameAs)) return { error: 'sameAs: an issue key, or blank.' };
  const qa = parseQa(p.qa);
  if (!qa) return { error: 'qa: 1 to 4 questions, each as "Q: <question>" then "A: <answer>" on the next line, 200 characters each.' };
  // The person's own yes, never the model's guess (live eval 14 Dec: "Same as" filled in with no question asked).
  const same = new RegExp(`Is this the same as ${sameAs}\\?`, 'i');
  if (sameAs && !qa.some((x) => same.test(x.q) && /^yes\b/i.test(x.a))) return { error: `sameAs: ask "Is this the same as ${sameAs}?" and set it only when the answer is yes, with that question and answer in qa.` };
  return { spot, extent, wetOrHazard: wet, urgent: /^yes\b/i.test(wet), photoRead, qa, ...(trade ? { trade: trade as Discipline } : {}), ...(sameAs ? { sameAs } : {}) };
}
