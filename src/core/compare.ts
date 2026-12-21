// Before and after: the item's photos in order as phases (raise, each step, re-checks), and the stored AI check of
// the raise photo against the latest repair photo (handoverlens.compare). Pure, no Forge. The AI check is a
// suggestion: QA or the owner decides, and nothing in the gate, sign-off or who-pays rules reads it.
import type { AuditEntry, Snag, StageRecord } from './types';

/** Issue property the panel writes (as the user who opened it); the panel, the owner view and Rovo read it. */
export const COMPARE_PROPERTY = 'handoverlens.compare';
export type CompareVerdict = 'looks_fixed' | 'still_there' | 'cannot_tell';
export type Spot = { x: number; y: number };

export type PhotoCompare = {
  status: 'pending' | 'ready' | 'error';
  verdict?: CompareVerdict;
  sentence?: string;
  confidence?: number;
  model: string;
  at: string;
  /** The two photos it compared: the raise photo and the latest repair photo. */
  before: string;
  after: string;
  /** What started it: a re-check photo, the final step, or QA's "Check with AI". */
  trigger: 'recheck' | 'final_step' | 'qa';
  /** The demo's stored sample: no model ran. */
  sample?: true;
  /** Where the defect sits on each photo (0..1), when known; the slider lines the two up by it. */
  spots?: { before?: Spot; after?: Spot };
  error?: string;
};

/** The Worker's answer for one compare. */
export type CompareReply = { verdict: CompareVerdict; sentence: string; confidence: number; model: string; ms?: number };

export type Phase = {
  /** Stable within one item: raised, step-3, quick, recheck-<at>. */
  id: string;
  kind: 'raised' | 'step' | 'quick' | 'recheck';
  /** Short words for the stop: "Raised", "Step 3: Find the leak", "No photo for step 4". */
  label: string;
  photoKey?: string;
  at?: string;
  /** The step's name or the defect words: picks the demo's sample photo for a seeded key. */
  hint?: string;
  stepNo?: number;
  spot?: Spot;
};

type PhaseInput = {
  snag: Pick<Snag, 'photoKey' | 'raisedAt' | 'rawText' | 'source' | 'pinX' | 'pinY' | 'pinOnPlan' | 'lane'>;
  stages: { seq: number; step?: { name?: string }; record?: Pick<StageRecord, 'photoKey' | 'recordedAt'> }[];
  quickRecord?: Pick<StageRecord, 'photoKey' | 'recordedAt'>;
  audit: Pick<AuditEntry, 'action' | 'at' | 'detail'>[];
};

/**
 * Where the defect is on the raise photo: only a phone capture stores the fingertip there (pinX and pinY are then
 * fractions of the photo). A pin on the plan or in a room is not a spot on the photo.
 */
export function raiseSpot(s: Pick<PhaseInput['snag'], 'source' | 'pinOnPlan' | 'pinX' | 'pinY'>): Spot | undefined {
  // A phone capture's point is on its photo; an owner's is only when they pointed on the photo (pinOnPlan false).
  const onPhoto = (s.source === 'field' && !s.pinOnPlan) || (s.source === 'tenant' && s.pinOnPlan === false);
  if (!onPhoto || typeof s.pinX !== 'number' || typeof s.pinY !== 'number') return undefined;
  return { x: s.pinX, y: s.pinY };
}

/** The item's photos in order: the raise photo, each planned step (a step with no photo is an empty stop), re-checks. */
export function phasesOf(i: PhaseInput): Phase[] {
  const out: Phase[] = [{ id: 'raised', kind: 'raised', label: 'Raised', photoKey: i.snag.photoKey, at: i.snag.raisedAt, hint: i.snag.rawText, ...(raiseSpot(i.snag) ? { spot: raiseSpot(i.snag) } : {}) }];
  if (i.snag.lane === 'quick') {
    if (i.quickRecord) out.push({ id: 'quick', kind: 'quick', label: i.quickRecord.photoKey ? 'After photo' : 'No after photo', photoKey: i.quickRecord.photoKey, at: i.quickRecord.recordedAt, hint: i.snag.rawText });
  } else {
    for (const s of [...i.stages].sort((a, b) => a.seq - b.seq)) {
      const key = s.record?.photoKey;
      out.push({ id: `step-${s.seq}`, kind: 'step', stepNo: s.seq, label: key ? `Step ${s.seq}${s.step?.name ? `: ${s.step.name}` : ''}` : `No photo for step ${s.seq}`, photoKey: key, at: s.record?.recordedAt, hint: s.step?.name });
    }
  }
  const rechecks = i.audit.filter((a) => (a.action === 'recheck_passed' || a.action === 'recheck_not_fixed') && typeof (a.detail as { photoKey?: unknown })?.photoKey === 'string');
  for (const a of [...rechecks].sort((x, y) => x.at.localeCompare(y.at))) {
    const d = a.detail as { photoKey: string; point?: Spot };
    out.push({ id: `recheck-${a.at}`, kind: 'recheck', label: a.action === 'recheck_passed' ? 'Re-check: still fixed' : 'Re-check: not fixed', photoKey: d.photoKey, at: a.at, hint: i.snag.rawText, ...(d.point ? { spot: d.point } : {}) });
  }
  return out;
}

/** Raise against final: the first and the last phase with a photo, or undefined when there are not two. */
export function raiseAndFinal(phases: Phase[]): { before: Phase; after: Phase } | undefined {
  const shot = phases.filter((p) => p.photoKey);
  const before = shot[0];
  const after = shot.at(-1);
  return before && after && before !== after && before.kind === 'raised' ? { before, after } : undefined;
}

/** Whether the stored check is about this pair of photos (a newer repair photo makes it out of date). */
export const compareIsFor = (c: PhotoCompare | undefined, before: string, after: string): c is PhotoCompare => !!c && c.before === before && c.after === after;

const WORDS: Record<CompareVerdict, string> = { looks_fixed: 'Looks fixed', still_there: 'Still there', cannot_tell: 'Cannot tell' };
export const verdictWords = (v: CompareVerdict | undefined) => (v ? WORDS[v] : '');

/**
 * The item says the repair is done (ready to sign, signed or closed) but the AI check still sees the defect. A flag for
 * the person deciding only: it never blocks the gate or changes the item.
 */
export const markedFixedStillVisible = (state: string, c: PhotoCompare | undefined): boolean =>
  c?.status === 'ready' && c.verdict === 'still_there' && ['chain_complete', 'signed', 'closed'].includes(state);

/** The check in one line, for Rovo and the Auditor: always labelled a suggestion, and the person decides. */
export function compareLine(issueKey: string, c: PhotoCompare): string {
  if (c.status === 'pending') return `${issueKey}: the AI before and after check is running.`;
  if (c.status === 'error' || !c.verdict) return `${issueKey}: the AI before and after check could not run. The site engineer compares the photos.`;
  const who = c.sample ? 'Photo check (no model ran)' : 'Photo check';
  const tell = c.verdict === 'cannot_tell' ? 'The AI cannot tell from these photos.' : `${verdictWords(c.verdict)}.`;
  return `${who} on ${issueKey}, raise photo against the latest repair photo: ${tell} ${c.sentence ?? ''} A person decides; the Done check and sign-off do not change.`.replace(/\s{2,}/g, ' ').trim();
}

/** Zoom used to line two photos up by their spots: room to move each spot without a bare edge. */
export const ALIGN_ZOOM = 1.6;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/**
 * Where both spots land, per axis: as near the middle as the zoom lets both photos reach without a bare edge. A photo
 * can put its spot p anywhere in [p * Z + 1 - Z, p * Z]; the shared point is in both ranges (or halfway between them).
 */
export function alignTarget(a: number, b: number, z = ALIGN_ZOOM): number {
  const lo = Math.max(a * z + 1 - z, b * z + 1 - z);
  const hi = Math.min(a * z, b * z);
  return lo <= hi ? clamp(0.5, lo, hi) : (lo + hi) / 2;
}
/**
 * How one photo sits in the frame. Lined up (to): scaled by ALIGN_ZOOM and moved so its spot lands on the shared point,
 * as near as its edges allow. Otherwise as it is. ring: where the spot then shows, 0..1 of the frame.
 */
export function placement(spot: Spot | undefined, to?: Spot): { scale: number; tx: number; ty: number; ring?: Spot } {
  if (!to || !spot) return { scale: 1, tx: 0, ty: 0, ...(spot ? { ring: spot } : {}) };
  const tx = clamp(to.x - spot.x * ALIGN_ZOOM, 1 - ALIGN_ZOOM, 0);
  const ty = clamp(to.y - spot.y * ALIGN_ZOOM, 1 - ALIGN_ZOOM, 0);
  return { scale: ALIGN_ZOOM, tx, ty, ring: { x: spot.x * ALIGN_ZOOM + tx, y: spot.y * ALIGN_ZOOM + ty } };
}
