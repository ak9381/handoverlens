// The photo read, shared by every route that calls the vision model (the public /public/look route and the
// Forge-authenticated /look route import this). Google's open Gemma 4 on Workers AI, Mistral Small 3.1 if it errors.
// Both are Apache 2.0, and Cloudflare states zero data retention for Gemma 4. No network but env.AI; unit tested.
import { FIXER_TRADES } from '../../src/core/fixer';

export const VISION_MODEL = '@cf/google/gemma-4-26b-a4b-it';
export const FALLBACK_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct';
export const HAZARDS = ['none', 'electric', 'water', 'gas', 'fire', 'structure'] as const;
export type Hazard = (typeof HAZARDS)[number];

/** What the model says, checked: the trade is one of ours, the hazard one of HAZARDS, the words short. */
export type VisionRead = { seen: string; trade: string; hazard: Hazard; question?: string; choices?: string[] };
export type VisionInput = { image?: string; words: string; context?: string; answers?: { q: string; a: string }[]; askQuestion: boolean };
/** The Workers AI binding, narrowed to the one call we make (so tests can pass a fake). */
export type AiRunner = { run(model: string, input: unknown, options?: unknown): Promise<unknown> };

const SYSTEM = [
  'You look at one photo of a problem in a home, with the words of the person who took it.',
  'Describe only what is visible at the marked spot, in one plain sentence under 25 words. If unsure, say so.',
  `Pick the trade that fixes it, one of: ${FIXER_TRADES.join(', ')}.`,
  `Pick the hazard, one of: ${HAZARDS.join(', ')}. fire covers fire, smoke and sparks.`,
  'Ask exactly one short question the photo cannot answer, with two or three short tap answers, unless told not to.',
  'Reply with JSON only: {"seen": string, "trade": string, "hazard": string, "question": string, "choices": [string]}.',
].join(' ');

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function visionMessages(p: VisionInput) {
  const said = [
    p.context ? `Context: ${clip(p.context, 200)}` : '',
    `The person says: ${clip(p.words, 500) || '(nothing)'}`,
    ...(p.answers ?? []).map((x, i) => `Question ${i + 1}: ${clip(x.q, 200)} Answer: ${clip(x.a, 200)}`),
    p.askQuestion ? '' : 'Do not ask a question this time: set question to "" and choices to [].',
  ].filter(Boolean).join('\n');
  const user = p.image ? [{ type: 'text', text: said }, { type: 'image_url', image_url: { url: p.image } }] : said;
  return [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }];
}

/** The model's text, whichever shape Workers AI answers in (native `response` or chat `choices`). */
export function replyText(r: unknown): string {
  const o = (r ?? {}) as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
  if (typeof o.response === 'string') return o.response;
  if (o.response && typeof o.response === 'object') return JSON.stringify(o.response);
  const c = o.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : '';
}

/** The first JSON object in the text, checked and cleaned; undefined when there is none worth showing. */
export function readVision(text: string, askQuestion: boolean): VisionRead | undefined {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return undefined;
  let j: Record<string, unknown>;
  try { j = JSON.parse(m[0]) as Record<string, unknown>; } catch { return undefined; }
  const seen = clip(j.seen, 240);
  if (!seen) return undefined;
  const t = clip(j.trade, 40).toLowerCase();
  const trade = FIXER_TRADES.includes(t) ? t : 'general-contractor';
  const h = clip(j.hazard, 20).toLowerCase() as Hazard;
  const hazard = HAZARDS.includes(h) ? h : 'none';
  const question = askQuestion ? clip(j.question, 200) : '';
  const choices = question && Array.isArray(j.choices) ? j.choices.map((c) => clip(c, 40)).filter(Boolean).slice(0, 3) : [];
  return { seen, trade, hazard, ...(question ? { question, choices: choices.length ? choices : ['Yes', 'No', 'Not sure'] } : {}) };
}

/** One read: Gemma 4 with thinking off and 300 tokens at most, then the fallback model; undefined if both fail. */
export async function runVision(ai: AiRunner, p: VisionInput): Promise<VisionRead | undefined> {
  const input = { messages: visionMessages(p), max_tokens: 300, temperature: 0.2, chat_template_kwargs: { enable_thinking: false } };
  for (const model of [VISION_MODEL, FALLBACK_MODEL]) {
    const r = await ai.run(model, model === VISION_MODEL ? input : { ...input, chat_template_kwargs: undefined }).catch(() => undefined);
    const read = r === undefined ? undefined : readVision(replyText(r), p.askQuestion);
    if (read) return read;
  }
  return undefined;
}
