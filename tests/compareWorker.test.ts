// The AI before and after check, the Worker side: input checks, where each photo is cut, the prompt, the model's JSON
// (one short sentence, cannot_tell when unsure, no measurements), and /look with mode compare end to end with a fake
// Workers AI, a fake Images binding and a fake KV (token check stubbed): Gemma, the Mistral fallback, the daily cap.
import { describe, expect, it, vi } from 'vitest';
import { checkCompareInput, COMPARE_SYSTEM, compareMessages, compareModelInput, cropSpots, MIN_CONFIDENCE, readCompare } from '../remote-agent/src/compare';
import { LOOK_MODELS } from '../remote-agent/src/look';

vi.mock('../remote-agent/node_modules/jose', () => ({
  createRemoteJWKSet: () => ({}),
  jwtVerify: async (token: string) => {
    if (token !== 'good') throw new Error('bad token');
    return { payload: { app: { installationId: 'install-1' }, context: { cloudId: 'cloud-1' } } };
  },
}));

const jpeg = 'data:image/jpeg;base64,/9j/4AAQ';
const jpeg2 = 'data:image/jpeg;base64,/9j/4BBB';

describe('compare input, prompt and output', () => {
  it('needs both photos as JPEG data URLs; spots are kept only inside the frame', () => {
    expect(checkCompareInput({ before: jpeg })).toBe('Send the before photo and the after photo.');
    expect(checkCompareInput({ before: jpeg, after: 'data:image/png;base64,xx' })).toMatch(/JPEG/);
    expect(checkCompareInput({ before: jpeg, after: jpeg + 'A'.repeat(400_001) })).toMatch(/size/);
    expect(checkCompareInput({ before: jpeg, after: jpeg2, words: ' stain ', beforeSpot: { x: 0.3, y: 0.6 }, afterSpot: { x: 2, y: 0 } })).toEqual({ before: jpeg, after: jpeg2, beforeSpot: { x: 0.3, y: 0.6 }, words: 'stain', room: '' });
  });

  it('cuts each photo at its own spot; one without a spot is cut at its center; no spots, no cut', () => {
    expect(cropSpots({})).toEqual({});
    expect(cropSpots({ beforeSpot: { x: 0.2, y: 0.8 } })).toEqual({ before: { x: 0.2, y: 0.8 }, after: { x: 0.5, y: 0.5 } });
    expect(cropSpots({ beforeSpot: { x: 0.2, y: 0.8 }, afterSpot: { x: 0.6, y: 0.4 } })).toEqual({ before: { x: 0.2, y: 0.8 }, after: { x: 0.6, y: 0.4 } });
  });

  it('the prompt sends before then after with the defect words, asks for one sentence and allows cannot_tell', () => {
    const m = compareMessages({ before: jpeg, after: jpeg2, words: 'Stain on the wall', room: 'Bath' });
    const user = m[1].content as { type: string; text?: string; image_url?: { url: string } }[];
    expect(user[0].text).toContain('"Stain on the wall"');
    expect(user.slice(1).map((x) => x.image_url?.url)).toEqual([jpeg, jpeg2]);
    expect(COMPARE_SYSTEM).toMatch(/cannot_tell/);
    expect(COMPARE_SYSTEM).toMatch(/one short sentence/);
    expect(COMPARE_SYSTEM).toMatch(/Never state a size or a measurement/);
    expect(compareModelInput(LOOK_MODELS[0], { before: jpeg, after: jpeg2, words: '', room: '' })).toMatchObject({ chat_template_kwargs: { enable_thinking: false } });
    expect(compareModelInput(LOOK_MODELS[1], { before: jpeg, after: jpeg2, words: '', room: '' })).not.toHaveProperty('chat_template_kwargs');
  });

  it('reads the verdict, keeps the first sentence only, plain words, and refuses anything off the schema', () => {
    expect(readCompare('{"verdict":"looks_fixed","sentence":"The stain is gone. The paint is new.","confidence":0.8}')).toEqual({ verdict: 'looks_fixed', sentence: 'The stain is gone.', confidence: 0.8 });
    expect(readCompare('Sure! {"verdict":"Still There","sentence":"The crack — still visible.","confidence":0.9}')).toEqual({ verdict: 'still_there', sentence: 'The crack, still visible.', confidence: 0.9 });
    expect(readCompare('{"verdict":"maybe","sentence":"x","confidence":1}')).toBeUndefined();
    expect(readCompare('no json')).toBeUndefined();
    expect(readCompare('{"verdict":')).toBeUndefined();
  });

  it('a low confidence is reported as cannot_tell, and a made up measurement drops the sentence for a plain one', () => {
    const low = readCompare(`{"verdict":"looks_fixed","sentence":"Fixed.","confidence":${MIN_CONFIDENCE - 0.1}}`)!;
    expect(low.verdict).toBe('cannot_tell');
    expect(low.sentence).toBe('The two photos do not show enough to tell.');
    expect(readCompare('{"verdict":"still_there","sentence":"A 3 in crack remains.","confidence":0.7}')!.sentence).toBe('The defect still shows in the after photo.');
  });
});

// ---------- the route ----------
class FakeKV {
  m = new Map<string, string>();
  async get(k: string, type?: 'json') {
    const v = this.m.get(k);
    return v ? (type === 'json' ? JSON.parse(v) : v) : null;
  }
  async put(k: string, v: string) {
    this.m.set(k, v);
  }
}
const good = '{"verdict":"still_there","sentence":"The stain still shows at the spot.","confidence":0.8}';
type Run = (model: string, input: unknown) => Promise<unknown>;
const ai = (run: Run) => ({ calls: [] as string[], async run(model: string, input: unknown) { this.calls.push(model); return run(model, input); } });
const images = () => {
  const trims: unknown[] = [];
  const chain = { transform(o: unknown) { trims.push(o); return chain; }, async output() { return { response: () => new Response(new Uint8Array([0xff, 0xd8, 0xff])) }; } };
  return { trims, async info() { return { width: 1000, height: 800 }; }, input: () => chain };
};
const env = (extra: Record<string, unknown> = {}) => ({ FORGE_APP_ID: 'app', STATE: new FakeKV(), DAILY_LOOKS_CAP: '2', AI: ai(async () => ({ response: good })), ...extra });
const post = (body: unknown, token = 'good') => new Request('https://w.example/look', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'compare', ...(body as object) }) });
const WORKER = '../remote-agent/src/worker';
const worker = async () => ((await import(/* @vite-ignore */ WORKER)) as { default: { fetch(r: Request, e: Record<string, unknown>): Promise<Response> } }).default;

describe('/look with mode compare', () => {
  it('refuses a call without a Forge token, and one photo only', async () => {
    const w = await worker();
    expect((await w.fetch(post({ before: jpeg, after: jpeg2 }, 'bad'), env())).status).toBe(401);
    expect((await w.fetch(post({ before: jpeg }), env())).status).toBe(400);
  });

  it('cuts both photos around the spots with Images and answers with Gemma', async () => {
    const w = await worker();
    const img = images();
    const e = env({ IMAGES: img });
    const r = await w.fetch(post({ before: jpeg, after: jpeg2, beforeSpot: { x: 0.5, y: 0.5 }, words: 'stain', room: 'Bath' }), e);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ verdict: 'still_there', sentence: 'The stain still shows at the spot.', model: LOOK_MODELS[0] });
    // Both photos are cut (the after one at its center), the same 500 px square around each spot.
    expect(img.trims.filter((t) => (t as { trim?: unknown }).trim)).toHaveLength(2);
    expect((e.AI as { calls: string[] }).calls).toEqual([LOOK_MODELS[0]]);
  });

  it('falls back to Mistral when Gemma answers off the schema, and says so when both fail', async () => {
    const w = await worker();
    const e = env({ AI: ai(async (m) => (m === LOOK_MODELS[0] ? { response: 'They look similar.' } : { response: good })) });
    expect(((await (await w.fetch(post({ before: jpeg, after: jpeg2 }), e)).json()) as { model: string }).model).toBe(LOOK_MODELS[1]);
    const dead = env({ AI: ai(async () => { throw new Error('3040 capacity'); }) });
    const r = await w.fetch(post({ before: jpeg, after: jpeg2 }), dead);
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ error: 'The photos could not be compared just now.' });
  });

  it('counts against the photo read daily cap: 429 past it', async () => {
    const w = await worker();
    const e = env();
    for (let n = 0; n < 2; n++) expect((await w.fetch(post({ before: jpeg, after: jpeg2 }), e)).status).toBe(200);
    expect((await w.fetch(post({ before: jpeg, after: jpeg2 }), e)).status).toBe(429);
  });
});
