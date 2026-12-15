// Before and after check (/look with mode "compare"): the Worker's side with no network and no secrets (unit tested
// from the root tests/). The raise photo and the latest repair photo, each cut around the pointed spot, go to Gemma 4
// (Mistral Small 3.1 if Gemma fails) with the defect words. The answer is a suggestion: QA or the owner decides, and
// the gate and sign-off rules never read it.
import { MAX_CROP_CHARS, plain } from './look';

export const VERDICTS = ['looks_fixed', 'still_there', 'cannot_tell'] as const;
export type Verdict = (typeof VERDICTS)[number];
export type Spot = { x: number; y: number };
export type CompareInput = { before: string; after: string; beforeSpot?: Spot; afterSpot?: Spot; words: string; room: string };
export type CompareOut = { verdict: Verdict; sentence: string; confidence: number };
/** Under this the answer is reported as cannot_tell, whatever the model said. */
export const MIN_CONFIDENCE = 0.4;

const JPEG = 'data:image/jpeg;base64,';
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const spotOf = (v: unknown): Spot | undefined => {
  const p = v as { x?: unknown; y?: unknown } | undefined;
  return p && typeof p.x === 'number' && typeof p.y === 'number' && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? { x: p.x, y: p.y } : undefined;
};

/** The checked input, or why not. Both photos are needed; the spots are optional. */
export function checkCompareInput(b: unknown): CompareInput | string {
  const r = (b ?? {}) as Record<string, unknown>;
  const before = typeof r.before === 'string' ? r.before : '';
  const after = typeof r.after === 'string' ? r.after : '';
  if (!before || !after) return 'Send the before photo and the after photo.';
  for (const img of [before, after]) if (!img.startsWith(JPEG) || img.length > MAX_CROP_CHARS) return 'Images must be JPEG data URLs under the size limit.';
  const beforeSpot = spotOf(r.beforeSpot);
  const afterSpot = spotOf(r.afterSpot);
  return { before, after, ...(beforeSpot ? { beforeSpot } : {}), ...(afterSpot ? { afterSpot } : {}), words: str(r.words, 2000), room: str(r.room, 80) };
}

/** Where to cut each photo: its own spot; a photo without one is cut at its center when the other has a spot. */
export function cropSpots(i: Pick<CompareInput, 'beforeSpot' | 'afterSpot'>): { before?: Spot; after?: Spot } {
  if (!i.beforeSpot && !i.afterSpot) return {};
  const mid = { x: 0.5, y: 0.5 };
  return { before: i.beforeSpot ?? mid, after: i.afterSpot ?? mid };
}

export const COMPARE_SYSTEM = [
  'You help a construction QA person in the United States check a repair from two phone photos of the same spot.',
  'The first image is the defect when it was reported. The second image is the same spot after the repair.',
  'Say whether the defect the person described is still visible in the second image. Judge only what you can see.',
  'looks_fixed: the defect is no longer visible. still_there: the defect, or part of it, is still visible. cannot_tell: the photos do not show the same spot, the second photo is too dark, blurred or far, or you are unsure.',
  'Never state a size or a measurement, and never guess a cause you cannot see. A repair can look fine and still fail later: say only what is visible.',
  'Use plain US English in one short sentence, with commas and periods only; no dashes, hyphens between words, bullets or middle dots.',
  'Reply with JSON only: {"verdict": "looks_fixed" or "still_there" or "cannot_tell", "sentence": one short sentence, "confidence": a number from 0 to 1}.',
].join('\n');

/** Workers AI chat messages: the before crop, then the after crop. */
export function compareMessages(i: Pick<CompareInput, 'before' | 'after' | 'words' | 'room'>) {
  const text = [`Room: ${i.room || 'not given'}.`, `The defect as reported: "${i.words || 'not given'}".`, 'Image 1 is before the repair. Image 2 is after it.'].join('\n');
  return [
    { role: 'system', content: COMPARE_SYSTEM },
    { role: 'user', content: [{ type: 'text', text }, { type: 'image_url', image_url: { url: i.before } }, { type: 'image_url', image_url: { url: i.after } }] },
  ];
}

export function compareModelInput(model: string, i: CompareInput) {
  return { messages: compareMessages(i), max_tokens: 160, temperature: 0.1, ...(model.includes('gemma') ? { chat_template_kwargs: { enable_thinking: false } } : {}) };
}

const SIZE = /\b\d+(?:[.,]\d+)?\s?(?:mm|cm|m|in|inch|inches|ft|feet|foot|percent|%|"|')(?![a-z])/i;

/** The model's JSON, checked and cleaned; undefined when it is not usable (then the fallback model runs). */
export function readCompare(text: string): CompareOut | undefined {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return undefined;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]);
  } catch {
    return undefined;
  }
  const v = String(j.verdict ?? '').toLowerCase().trim().replace(/[\s-]+/g, '_');
  if (!(VERDICTS as readonly string[]).includes(v)) return undefined;
  // One short sentence: the first one only, and a measurement the model made up drops the sentence for a plain one.
  let sentence = plain(str(j.sentence, 300)).split(/(?<=[.!?])\s/)[0] ?? '';
  if (sentence.length < 5 || SIZE.test(sentence)) sentence = '';
  const c = Number(j.confidence);
  const confidence = Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.5;
  const verdict = (confidence < MIN_CONFIDENCE ? 'cannot_tell' : v) as Verdict;
  if (verdict !== v || !sentence) sentence = FALLBACK[verdict];
  return { verdict, sentence: sentence.slice(0, 200), confidence };
}

const FALLBACK: Record<Verdict, string> = {
  looks_fixed: 'The defect is no longer visible in the after photo.',
  still_there: 'The defect still shows in the after photo.',
  cannot_tell: 'The two photos do not show enough to tell.',
};
