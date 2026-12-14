// Photo read (/look): the Worker's side with no network and no secrets (unit tested from the root tests/).
// Google's open Gemma 4 (Apache 2.0) on Workers AI reads the spot the engineer pointed at; Mistral Small 3.1 (Apache 2.0)
// answers when Gemma errors. The answer is a suggestion: a person confirms the trade at triage.

export const LOOK_MODELS = ['@cf/google/gemma-4-26b-a4b-it', '@cf/mistralai/mistral-small-3.1-24b-instruct'] as const;
/** The fixer trades in src/core/fixer.ts (tests/look.test.ts keeps the two lists equal). */
export const LOOK_TRADES = ['roofer', 'plumber', 'electrician', 'hvac', 'general-contractor', 'drywall-painter', 'mold-water', 'structural-engineer'] as const;
export const MAX_ROUNDS = 3;
export const MAX_CROP_CHARS = 400_000;
export const MAX_FRAME_CHARS = 300_000;
/** The crop side the model gets, and the small copy of the whole frame. */
export const CROP_PX = 768;
export const FRAME_PX = 512;
export const MAX_TOKENS = 300;

export type LookQA = { q: string; a: string };
export type LookInput = {
  crop?: string;
  frame?: string;
  /** Where the engineer pointed, 0..1 across and down the frame. */
  pin?: { x: number; y: number };
  words: string;
  room: string;
  /** Round 2 and later: the earlier reading and the questions answered. Text only, no image. */
  seen?: string;
  history?: LookQA[];
};
export type LookOut = { seen: string; trade: (typeof LOOK_TRADES)[number]; hazard: boolean; question: string | null; confidence: number };

const JPEG = 'data:image/jpeg;base64,';
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** The checked input, or why not. The Forge side checked it already; this is the second lock. */
export function checkLookInput(b: unknown): LookInput | string {
  const r = (b ?? {}) as Record<string, unknown>;
  const words = str(r.words, 2000);
  const room = str(r.room, 80);
  const crop = typeof r.crop === 'string' ? r.crop : undefined;
  const frame = typeof r.frame === 'string' ? r.frame : undefined;
  for (const [img, max] of [[crop, MAX_CROP_CHARS], [frame, MAX_FRAME_CHARS]] as const) {
    if (img !== undefined && (!img.startsWith(JPEG) || img.length > max)) return 'Images must be JPEG data URLs under the size limit.';
  }
  const history = Array.isArray(r.history) ? r.history : [];
  if (history.length > MAX_ROUNDS - 1) return `At most ${MAX_ROUNDS} rounds.`;
  const qa = history.map((h) => ({ q: str((h as LookQA)?.q, 300), a: str((h as LookQA)?.a, 600) }));
  if (qa.some((h) => !h.q || !h.a)) return 'Each earlier answer needs its question and answer.';
  const seen = str(r.seen, 400);
  // Round 1 needs a picture; later rounds are text only and carry the first reading instead.
  if (!crop && !frame && !(qa.length && seen)) return 'Send a crop or a frame.';
  const p = r.pin as { x?: unknown; y?: unknown } | undefined;
  const pin = p && typeof p.x === 'number' && typeof p.y === 'number' && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? { x: p.x, y: p.y } : undefined;
  return { ...(crop ? { crop } : {}), ...(frame ? { frame } : {}), ...(pin ? { pin } : {}), words, room, ...(qa.length ? { history: qa, seen } : {}) };
}

/** The square around the pin, half the short side (at least 256 px), kept inside the frame. Trim values cut each side. */
export function cropBox(w: number, h: number, pin: { x: number; y: number }) {
  const side = Math.min(w, h, Math.max(256, Math.round(Math.min(w, h) / 2)));
  const left = Math.min(Math.max(0, Math.round(pin.x * w - side / 2)), w - side);
  const top = Math.min(Math.max(0, Math.round(pin.y * h - side / 2)), h - side);
  return { left, top, right: w - left - side, bottom: h - top - side, side };
}

export const SYSTEM = [
  'You help a person in the United States (a construction engineer or a homeowner) log a punch list item from a phone photo.',
  'Describe only what is visible at the spot the person pointed at. If you are unsure, say so.',
  'Never state a size, length, width, depth, area, count of millimeters or inches, or any other measurement. Never guess a cause you cannot see.',
  `Pick the trade that fixes it from this list only: ${LOOK_TRADES.join(', ')}. Water stains, brown rings on a ceiling, damp, blistering or flaking low on a wall, and mold are mold-water (the water comes first); peeling paint or damaged drywall with no sign of water is drywall-painter; tile, glass, doors and trim are general-contractor; cracks in masonry or concrete are structural-engineer.`,
  'hazard is true only for a danger now: exposed live wires, water near electrics, water leaking now, loose glass, a falling ceiling.',
  'Ask exactly one short question the photo cannot answer and that decides the fix (for example whether it is wet now, still spreading, or live). Only after the person has answered may question be null, when nothing is left to ask.',
  'Use plain US English. Write sentences with commas and periods only; no dashes, hyphens between words, bullets or middle dots.',
  'Reply with JSON only: {"seen": one sentence, "trade": one trade from the list, "hazard": true or false, "question": one question or null, "confidence": a number from 0 to 1}.',
].join('\n');

/** Workers AI chat messages: the crop first (the spot), then the small whole frame for context. */
export function lookMessages(i: LookInput) {
  const where = i.pin ? ` The person pointed at ${Math.round(i.pin.x * 100)} percent across and ${Math.round(i.pin.y * 100)} percent down the whole frame.` : '';
  const lines = [
    `Room: ${i.room || 'not given'}.`,
    `The person said: "${i.words || 'nothing'}".`,
    i.crop ? `The first image is a close crop around the spot.${i.frame ? ' The second image is the whole frame.' : ''}${where}` : i.frame ? `The image is the whole frame.${where}` : '',
    ...(i.history?.length ? [`Your earlier reading: "${i.seen}".`, ...i.history.map((h) => `You asked: "${h.q}" The person answered: "${h.a}"`), 'Update the reading with the answers. Ask a new question only if one is still needed.'] : []),
  ].filter(Boolean);
  const images = [i.crop, i.frame].filter((x): x is string => !!x).map((url) => ({ type: 'image_url', image_url: { url } }));
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: images.length ? [{ type: 'text', text: lines.join('\n') }, ...images] : lines.join('\n') },
  ];
}

const MEASURE = /\b(?:about |around |roughly |approximately |nearly )?\d+(?:[.,]\d+)?\s?(?:mm|cm|m|in|inch|inches|ft|feet|foot|yd|yards?|sq ?ft|square (?:feet|foot|meters?)|millimeters?|centimeters?|meters?|percent|%|"|')(?![a-z])/gi;
/** No dashes or middle dots in our text; hyphens between words become spaces too. */
export const plain = (s: string) => s.replace(/\s*[\u2010-\u2015\u00b7\u2022]\s*/g, ', ').replace(/(\w)-(\w)/g, '$1 $2').replace(/\s*,\s*,/g, ',').replace(/\s{2,}/g, ' ').trim();

/** A measurement in the reading that the engineer did not say is invented: it is cut out. */
export function dropInventedMeasures(seen: string, words: string): string {
  return seen
    .replace(MEASURE, (m) => (words.toLowerCase().includes(m.replace(/^(about|around|roughly|approximately|nearly) /i, '').toLowerCase()) ? m : ''))
    .replace(/\s+([,.])/g, '$1')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** The model's reply text, from either response shape Workers AI uses. */
export function replyText(r: unknown): string {
  const x = (r ?? {}) as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
  const t = x.response ?? x.choices?.[0]?.message?.content;
  return typeof t === 'string' ? t : t && typeof t === 'object' ? JSON.stringify(t) : '';
}

/** The model's JSON, checked and cleaned; undefined when it is not usable (then the fallback model runs). */
export function readLook(text: string, words: string): LookOut | undefined {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return undefined;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]);
  } catch {
    return undefined;
  }
  const trade = String(j.trade ?? '').toLowerCase().trim().replace(/\s+/g, '-');
  if (!(LOOK_TRADES as readonly string[]).includes(trade)) return undefined;
  const seen = plain(dropInventedMeasures(str(j.seen, 400), words));
  if (seen.length < 5) return undefined;
  const q = str(j.question, 300);
  const question = q && q.toLowerCase() !== 'null' ? plain(dropInventedMeasures(q, words)) : null;
  const c = Number(j.confidence);
  return { seen, trade: trade as LookOut['trade'], hazard: j.hazard === true || j.hazard === 'true', question, confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.5 };
}

/** The model's input: reasoning off, short answer. Mistral takes no chat template switch. */
export function modelInput(model: string, i: LookInput) {
  return { messages: lookMessages(i), max_tokens: MAX_TOKENS, temperature: 0.2, ...(model.includes('gemma') ? { chat_template_kwargs: { enable_thinking: false } } : {}) };
}

/** Today's looks against the daily cap (the same shape as room scans). */
export type LookCount = { day: string; n: number };
export const underLookCap = (c: LookCount | undefined, today: string, cap: number) => cap > 0 && (!c || c.day !== today || c.n < cap);
export const addLook = (c: LookCount | undefined, today: string): LookCount => ({ day: today, n: c && c.day === today ? c.n + 1 : 1 });
