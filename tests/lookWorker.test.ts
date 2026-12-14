// Photo read, the Worker side: input checks, the crop box, the model's JSON (no invented measures, no dashes),
// and the /look route end to end with a fake Workers AI, a fake Images binding and a fake KV (token check stubbed).
import { describe, expect, it, vi } from 'vitest';
import { checkLookInput, cropBox, dropInventedMeasures, LOOK_MODELS, LOOK_TRADES, lookMessages, modelInput, readLook, replyText } from '../remote-agent/src/look';
import { FIXER_TRADES } from '../src/core/fixer';
import { lookAnswer, wantsPhoto } from '../remote-agent/src/auditor';

vi.mock('../remote-agent/node_modules/jose', () => ({
  createRemoteJWKSet: () => ({}),
  jwtVerify: async (token: string) => {
    if (token !== 'good') throw new Error('bad token');
    return { payload: { app: { installationId: 'install-1' }, context: { cloudId: 'cloud-1' } } };
  },
}));

const jpeg = 'data:image/jpeg;base64,/9j/4AAQ';

describe('look input and output', () => {
  it('the Worker trade list is the fixer trade list', () => {
    expect([...LOOK_TRADES].sort()).toEqual([...FIXER_TRADES].sort());
  });

  it('checks the input: JPEG data URLs only, a picture in round 1, text only later, at most 3 rounds', () => {
    expect(checkLookInput({ words: 'leak', room: 'Bath' })).toBe('Send a crop or a frame.');
    expect(checkLookInput({ frame: 'data:image/png;base64,xx', words: 'x' })).toMatch(/JPEG/);
    expect(checkLookInput({ frame: jpeg + 'A'.repeat(300_001) })).toMatch(/size/);
    expect(checkLookInput({ crop: jpeg, words: 'x', pin: { x: 2, y: 0.5 } })).toEqual({ crop: jpeg, words: 'x', room: '' });
    expect(checkLookInput({ frame: jpeg, words: 'x', pin: { x: 0.2, y: 0.9 } })).toMatchObject({ pin: { x: 0.2, y: 0.9 } });
    const qa = { q: 'Wet now?', a: 'Yes' };
    expect(checkLookInput({ words: 'x', seen: 'A stain.', history: [qa] })).toMatchObject({ history: [qa], seen: 'A stain.' });
    expect(checkLookInput({ words: 'x', seen: 'A stain.', history: [qa, qa, qa] })).toMatch(/3 rounds/);
    expect(checkLookInput({ words: 'x', seen: 'A stain.', history: [{ q: 'Wet?' }] })).toMatch(/question and answer/);
  });

  it('the crop is a square around the pin, inside the frame, never under 256 px unless the frame is', () => {
    expect(cropBox(1024, 768, { x: 0.5, y: 0.5 })).toEqual({ left: 320, top: 192, right: 320, bottom: 192, side: 384 });
    expect(cropBox(1024, 768, { x: 0, y: 1 })).toEqual({ left: 0, top: 384, right: 640, bottom: 0, side: 384 });
    expect(cropBox(400, 300, { x: 1, y: 0 })).toEqual({ left: 144, top: 0, right: 0, bottom: 44, side: 256 });
    expect(cropBox(200, 150, { x: 0.5, y: 0.5 }).side).toBe(150);
  });

  it('messages put the crop first, then the frame; later rounds carry text only', () => {
    const m = lookMessages({ crop: jpeg, frame: jpeg, pin: { x: 0.25, y: 0.75 }, words: 'water here', room: 'Bath' });
    const parts = m[1].content as { type: string; text?: string }[];
    expect(parts.map((p) => p.type)).toEqual(['text', 'image_url', 'image_url']);
    expect(parts[0].text).toContain('25 percent across and 75 percent down');
    const r2 = lookMessages({ words: 'water here', room: 'Bath', seen: 'A stain.', history: [{ q: 'Wet now?', a: 'Yes' }] });
    expect(typeof r2[1].content).toBe('string');
    expect(r2[1].content).toContain('The engineer answered: "Yes"');
    expect(modelInput(LOOK_MODELS[0], { words: '', room: '', crop: jpeg })).toMatchObject({ max_tokens: 300, chat_template_kwargs: { enable_thinking: false } });
    expect(modelInput(LOOK_MODELS[1], { words: '', room: '', crop: jpeg })).not.toHaveProperty('chat_template_kwargs');
  });

  it('reads the JSON, cuts invented measures, keeps ones the engineer said, and drops dashes', () => {
    const t = '```json\n{"seen":"A crack about 3 mm wide runs up the wall \u2014 near the door.","trade":"Structural Engineer","hazard":false,"question":"Is it growing?","confidence":0.8}\n```';
    expect(readLook(t, 'crack by the door')).toEqual({ seen: 'A crack wide runs up the wall, near the door.', trade: 'structural-engineer', hazard: false, question: 'Is it growing?', confidence: 0.8 });
    expect(readLook('{"seen":"A gap of 5 mm at the tile edge.","trade":"general-contractor","hazard":false,"question":null,"confidence":2}', 'gap of 5 mm at the tile')).toMatchObject({ seen: 'A gap of 5 mm at the tile edge.', question: null, confidence: 1 });
    expect(dropInventedMeasures('Water spread over 2 square feet of ceiling.', 'wet ceiling')).toBe('Water spread over of ceiling.');
    expect(readLook('{"seen":"Wires.","trade":"wizard","hazard":true}', '')).toBeUndefined();
    expect(readLook('not json', '')).toBeUndefined();
    expect(replyText({ choices: [{ message: { content: '{"a":1}' } }] })).toBe('{"a":1}');
    expect(replyText({ response: { seen: 'x' } })).toBe('{"seen":"x"}');
  });
});

describe('the Auditor reads the stored photo read back', () => {
  it('"read the photo on HL-61" is a photo question; a close question that names the after photo is not', () => {
    expect(wantsPhoto('Read the photo on HL-61')).toBe(true);
    expect(wantsPhoto('what does the picture show on HL-61?')).toBe(true);
    expect(wantsPhoto('photo read for HL-61')).toBe(true);
    expect(wantsPhoto("Why can't HL-61 close? The after photo is there.")).toBe(false);
  });
  it('answers in fixed words from the property, says it never saw the image, and handles none, pending and error', () => {
    const a = lookAnswer('HL-61', { round: 2, seen: 'Exposed wires in an open box.', trade: 'electrician', hazard: true, question: null, answers: [{ q: 'Is the power on?', a: 'yes' }], status: 'ready' });
    expect(a).toContain('- Seen: Exposed wires in an open box.');
    expect(a).toContain('this needs a licensed electrician.');
    expect(a).toContain('Make it safe first');
    expect(a).toContain('- Asked: Is the power on? Answered: yes');
    expect(a).toMatch(/I did not see the image\. A suggestion/);
    expect(lookAnswer('HL-61', undefined)).toMatch(/^HL-61 has no photo read\./);
    expect(lookAnswer('HL-61', { status: 'pending', seen: '' })).toMatch(/being read now/);
    expect(lookAnswer('HL-61', { status: 'error', seen: '' })).toMatch(/could not be read/);
    expect(a).not.toMatch(/[\u2013\u2014\u00b7]/);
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
const good = '{"seen":"Exposed wires in an open box.","trade":"electrician","hazard":true,"question":"Is the power on?","confidence":0.9}';
type Run = (model: string, input: unknown) => Promise<unknown>;
const ai = (run: Run) => ({ calls: [] as string[], async run(model: string, input: unknown) { this.calls.push(model); return run(model, input); } });
const images = () => {
  const trims: unknown[] = [];
  const chain = { transform(o: unknown) { trims.push(o); return chain; }, async output() { return { response: () => new Response(new Uint8Array([0xff, 0xd8, 0xff])) }; } };
  return { trims, async info() { return { width: 1000, height: 800 }; }, input: () => chain };
};
const env = (extra: Record<string, unknown> = {}) => ({ FORGE_APP_ID: 'app', STATE: new FakeKV(), DAILY_LOOKS_CAP: '2', AI: ai(async () => ({ response: good })), ...extra });
const post = (body: unknown, token = 'good') => new Request('https://w.example/look', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
// Imported by path at run time: the root typecheck has no Workers types (as tests/roomScanWorker.test.ts).
const WORKER = '../remote-agent/src/worker';
const worker = async () => ((await import(/* @vite-ignore */ WORKER)) as { default: { fetch(r: Request, e: Record<string, unknown>): Promise<Response> } }).default;

describe('/look route', () => {
  it('refuses a call without a Forge token, and a GET', async () => {
    const w = await worker();
    expect((await w.fetch(post({ frame: jpeg }, 'bad'), env())).status).toBe(401);
    expect((await w.fetch(new Request('https://w.example/look'), env())).status).toBe(404);
  });

  it('cuts the crop around the pin with Images and answers with Gemma', async () => {
    const w = await worker();
    const img = images();
    const e = env({ IMAGES: img });
    const r = await w.fetch(post({ frame: jpeg, pin: { x: 0.5, y: 0.5 }, words: 'sparks', room: 'Kitchen' }), e);
    const b = (await r.json()) as Record<string, unknown>;
    expect(r.status).toBe(200);
    expect(b).toMatchObject({ seen: 'Exposed wires in an open box.', trade: 'electrician', hazard: true, question: 'Is the power on?', model: LOOK_MODELS[0] });
    expect(img.trims).toContainEqual({ trim: { left: 300, top: 200, right: 300, bottom: 200 } });
    expect((e.AI as { calls: string[] }).calls).toEqual([LOOK_MODELS[0]]);
  });

  it('falls back to Mistral when Gemma errors or answers off the schema, and says so when both fail', async () => {
    const w = await worker();
    const e = env({ AI: ai(async (m) => (m === LOOK_MODELS[0] ? { response: 'I think it is wires' } : { response: good })) });
    const b = (await (await w.fetch(post({ crop: jpeg, words: 'x' }), e)).json()) as Record<string, unknown>;
    expect(b.model).toBe(LOOK_MODELS[1]);
    const dead = env({ AI: ai(async () => { throw new Error('3040 capacity'); }) });
    const r = await w.fetch(post({ crop: jpeg, words: 'x' }), dead);
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ error: 'The photo could not be read just now.' });
  });

  it('a hung Gemma call hands over to Mistral inside the budget', async () => {
    const w = await worker();
    const e = env({ LOOK_BUDGET_MS: '4000', AI: ai(async (m) => (m === LOOK_MODELS[0] ? new Promise(() => {}) : { response: good })) });
    const b = (await (await w.fetch(post({ crop: jpeg, words: 'x' }), e)).json()) as Record<string, unknown>;
    expect(b.model).toBe(LOOK_MODELS[1]);
    expect(Number(b.ms)).toBeLessThan(4000);
  });

  it('a broken Images binding keeps the frame as is; round 2 sends no image', async () => {
    const w = await worker();
    let seenInput: { messages: { content: unknown }[] } | undefined;
    const e = env({ IMAGES: { info: async () => { throw new Error('9422'); } }, AI: ai(async (_m, i) => { seenInput = i as typeof seenInput; return { response: good }; }) });
    expect((await w.fetch(post({ frame: jpeg, pin: { x: 0.1, y: 0.1 }, words: 'x' }), e)).status).toBe(200);
    expect(JSON.stringify(seenInput)).toContain(jpeg);
    await w.fetch(post({ words: 'x', seen: 'Wires.', history: [{ q: 'Power on?', a: 'Yes' }] }), e);
    expect(typeof seenInput!.messages[1].content).toBe('string');
  });

  it('caps each site per day and answers 429 past it; bad input is 400', async () => {
    const w = await worker();
    const e = env();
    for (let n = 0; n < 2; n++) expect((await w.fetch(post({ crop: jpeg, words: 'x' }), e)).status).toBe(200);
    expect((await w.fetch(post({ crop: jpeg, words: 'x' }), e)).status).toBe(429);
    expect((await w.fetch(post({ words: 'x' }), env())).status).toBe(400);
  });
});
