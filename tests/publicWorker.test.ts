// Public mode on the Worker: the photo look (limits, size cap, rounds, zero retention, safety rules), the fixer list
// (nearest first, the fallback links) and the directory push (Forge token, published fields only). Fake KV and AI.
import { describe, expect, it, vi } from 'vitest';
import { checkLook, fixersNear, hazardOf, jpegSize, MAX_IMAGE_CHARS, SAFETY } from '../remote-agent/src/public';
import { readVision, replyText, runVision, visionMessages } from '../remote-agent/src/vision';
import { checkSnapshot, demoDirectory, publishedFixers, splitContact, type PublishedFixer } from '../src/core/publicDirectory';

vi.mock('../remote-agent/node_modules/jose', () => ({
  createRemoteJWKSet: () => ({}),
  jwtVerify: async (token: string) => {
    if (token !== 'good') throw new Error('bad token');
    return { payload: { app: { installationId: 'install-1' }, context: { cloudId: 'cloud-1' } } };
  },
}));

/** A JPEG's start and frame header only: enough for the size check (the fake model never decodes it). */
function jpeg(w: number, h: number, pad = 0): string {
  const b = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0), 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 3, ...new Array(9).fill(0), ...new Array(pad).fill(0)];
  return `data:image/jpeg;base64,${Buffer.from(b).toString('base64')}`;
}

class FakeKV {
  m = new Map<string, string>();
  puts: { k: string; v: string }[] = [];
  async get(k: string, type?: 'json') {
    const v = this.m.get(k);
    return v === undefined ? null : type === 'json' ? JSON.parse(v) : v;
  }
  async put(k: string, v: string) {
    this.puts.push({ k, v });
    this.m.set(k, v);
  }
  async list({ prefix }: { prefix: string }) {
    return { keys: [...this.m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) };
  }
}

const MODEL_JSON = JSON.stringify({ seen: 'A brown water stain on the ceiling near the light.', trade: 'plumber', hazard: 'water', question: 'Is it still dripping?', choices: ['Yes', 'No'] });
const fakeAi = (reply: unknown = { response: MODEL_JSON }) => {
  const calls: { model: string; input: unknown }[] = [];
  return { calls, run: async (model: string, input: unknown) => { calls.push({ model, input }); if (reply instanceof Error) throw reply; return reply; } };
};

type WorkerMod = { default: { fetch(req: Request, env: Record<string, unknown>): Promise<Response> } };
const WORKER = '../remote-agent/src/worker';
const worker = async () => ((await import(/* @vite-ignore */ WORKER)) as WorkerMod).default;
const env = (extra: Record<string, unknown> = {}) => ({ FORGE_APP_ID: 'app', STATE: new FakeKV(), AI: fakeAi(), PUBLIC_DEMO_FIXERS: 'on', ...extra });
const look = (body: unknown, ip = '203.0.113.7') => new Request('https://w.example/public/look', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: JSON.stringify(body) });
const ROUND1 = { image: jpeg(640, 480), words: 'stain on the ceiling under the bathroom', zip: '78701', round: 1 };

describe('the look request', () => {
  it('reads the size from the JPEG header', () => {
    expect(jpegSize(Buffer.from(jpeg(768, 512).split(',')[1], 'base64'))).toEqual({ w: 768, h: 512 });
    expect(jpegSize(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBeUndefined();
  });
  it('caps the photo at 768 px each side and 200,000 characters, and wants a JPEG', () => {
    expect(checkLook(ROUND1).ok).toBe(true);
    expect(checkLook({ ...ROUND1, image: jpeg(769, 400) })).toMatchObject({ ok: false, status: 413 });
    expect(checkLook({ ...ROUND1, image: jpeg(400, 1024) })).toMatchObject({ ok: false, status: 413 });
    expect(checkLook({ ...ROUND1, image: jpeg(400, 400, MAX_IMAGE_CHARS) })).toMatchObject({ ok: false, status: 413 });
    expect(checkLook({ ...ROUND1, image: 'data:image/png;base64,iVBORw0KGgo=' })).toMatchObject({ ok: false, status: 400 });
    expect(checkLook({ ...ROUND1, image: 'data:image/jpeg;base64,iVBORw0KGgo=' })).toMatchObject({ ok: false, problem: 'The photo is not a JPEG.' });
  });
  it('rounds 2 and 3 are text only with one answer per round; no round 4', () => {
    expect(checkLook({ words: 'x', zip: '78701', round: 2, answers: [{ q: 'Dripping?', a: 'Yes' }] }).ok).toBe(true);
    expect(checkLook({ ...ROUND1, round: 2, answers: [{ q: 'q', a: 'a' }] })).toMatchObject({ ok: false, problem: 'Only the first round carries the photo.' });
    expect(checkLook({ words: 'x', zip: '78701', round: 3, answers: [{ q: 'q', a: 'a' }] }).ok).toBe(false);
    expect(checkLook({ words: 'x', zip: '78701', round: 4, answers: [] }).ok).toBe(false);
  });
  it('wants a 5 digit ZIP', () => {
    expect(checkLook({ ...ROUND1, zip: '7870' }).ok).toBe(false);
    expect(checkLook({ ...ROUND1, zip: 'abcde' }).ok).toBe(false);
  });
});

describe('safety lines are rules, and 911 only for fire and gas', () => {
  it('the table', () => {
    for (const [h, line] of Object.entries(SAFETY)) expect(/911/.test(line)).toBe(h === 'fire' || h === 'gas');
    expect(SAFETY.electric).toBe('Make it safe first. Switch off the breaker for that area and keep away from it.');
    expect(SAFETY.none).toBe('');
  });
  it("the person's words beat the model on fire and gas; a beeping alarm is not a fire", () => {
    expect(hazardOf('there were sparks from the outlet', 'electric')).toBe('fire');
    expect(hazardOf('I can smell gas in the kitchen', 'none')).toBe('gas');
    expect(hazardOf('the smoke alarm keeps beeping', 'none')).toBe('none');
    expect(hazardOf('crack in the wall', 'structure')).toBe('structure');
    expect(hazardOf('the pipe burst', 'none')).toBe('water');
  });
});

describe('the shared model call', () => {
  it('sends the photo as an image part with thinking off and 300 tokens at most', async () => {
    const ai = fakeAi();
    const r = await runVision(ai, { image: ROUND1.image, words: 'stain', askQuestion: true });
    expect(r).toEqual({ seen: 'A brown water stain on the ceiling near the light.', trade: 'plumber', hazard: 'water', question: 'Is it still dripping?', choices: ['Yes', 'No'] });
    const input = ai.calls[0].input as { messages: { content: unknown }[]; max_tokens: number; chat_template_kwargs: unknown };
    expect(ai.calls[0].model).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(input.max_tokens).toBe(300);
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(JSON.stringify(input.messages[1].content)).toContain('"type":"image_url"');
  });
  it('falls back to Mistral Small 3.1 when Gemma errors, and gives up after both', async () => {
    let n = 0;
    const ai = { run: async (model: string) => { n++; if (model.includes('gemma')) throw new Error('busy'); return { choices: [{ message: { content: MODEL_JSON } }] }; } };
    expect((await runVision(ai, { words: 'x', askQuestion: true }))?.trade).toBe('plumber');
    expect(n).toBe(2);
    expect(await runVision(fakeAi(new Error('down')), { words: 'x', askQuestion: true })).toBeUndefined();
  });
  it('cleans what the model says: unknown trade, unknown hazard, no question on the last round', () => {
    const r = readVision('Sure! {"seen":"A crack.","trade":"wizard","hazard":"lava","question":"Q?","choices":[]}', false);
    expect(r).toEqual({ seen: 'A crack.', trade: 'general-contractor', hazard: 'none' });
    expect(readVision('no json here', true)).toBeUndefined();
    expect(replyText({ response: { seen: 'x' } })).toBe('{"seen":"x"}');
    expect(JSON.stringify(visionMessages({ words: 'w', askQuestion: false }))).toContain('Do not ask a question');
  });
});

describe('POST /public/look', () => {
  it('answers the read with the rule safety line and stores nothing the person sent', async () => {
    const w = await worker();
    const e = env();
    const r = await w.fetch(look(ROUND1), e);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ label: 'What we see (a suggestion)', seen: 'A brown water stain on the ceiling near the light.', trade: 'plumber', tradeLabel: 'plumber', hazard: 'water', safety: 'Make it safe first. Turn off the water at the main valve.', round: 1, question: 'Is it still dripping?', choices: ['Yes', 'No'] });
    // Zero retention: only counters are written, and none carries the photo, the words, the ZIP or the IP.
    for (const p of e.STATE.puts) {
      expect(p.k).toMatch(/^pub:(looks|look|round):/);
      expect(`${p.k} ${p.v}`).not.toMatch(/78701|ceiling|base64|203\.0\.113\.7/);
      expect(p.v).toMatch(/^\d+$/);
    }
  });
  it('10 photo looks a day per caller, then 429; another caller still gets one', async () => {
    const w = await worker();
    const e = env();
    for (let k = 0; k < 10; k++) expect((await w.fetch(look(ROUND1), e)).status).toBe(200);
    expect((await w.fetch(look(ROUND1), e)).status).toBe(429);
    expect((await w.fetch(look(ROUND1, '198.51.100.2'), e)).status).toBe(200);
  });
  it('the total cap for everyone together holds too', async () => {
    const w = await worker();
    const e = env({ PUBLIC_LOOKS_TOTAL_PER_DAY: '2' });
    expect((await w.fetch(look(ROUND1, 'a'), e)).status).toBe(200);
    expect((await w.fetch(look(ROUND1, 'b'), e)).status).toBe(200);
    expect((await w.fetch(look(ROUND1, 'c'), e)).status).toBe(429);
  });
  it('follow-up rounds have their own cap, send no image to the model, and the last round asks nothing', async () => {
    const w = await worker();
    const ai = fakeAi();
    const e = env({ AI: ai, PUBLIC_ROUNDS_PER_DAY: '1' });
    const r3 = await w.fetch(look({ words: 'stain', zip: '78701', round: 3, answers: [{ q: 'Dripping?', a: 'Yes' }, { q: 'Below a bathroom?', a: 'Yes' }] }), e);
    const b = (await r3.json()) as { question?: string };
    expect(r3.status).toBe(200);
    expect(b.question).toBeUndefined();
    expect(JSON.stringify(ai.calls[0].input)).not.toContain('image_url');
    expect((await w.fetch(look({ words: 'stain', zip: '78701', round: 2, answers: [{ q: 'q', a: 'a' }] }), e)).status).toBe(429);
  });
  it('refuses an oversized photo before reading it, and says so when the model is down', async () => {
    const w = await worker();
    expect((await w.fetch(look({ ...ROUND1, image: jpeg(1024, 768) }), env())).status).toBe(413);
    expect((await w.fetch(look(ROUND1), env({ AI: fakeAi(new Error('down')) }))).status).toBe(502);
    expect((await w.fetch(look(ROUND1), env({ AI: undefined }))).status).toBe(503);
  });
});

const pf = (name: string, trades: string[], baseZip: string, radiusMiles = 30): PublishedFixer => ({ name, trades, baseZip, radiusMiles, licence: 'L-100', licenceState: 'TX', phone: '512-555-0199' });

describe('GET /public/fixers', () => {
  it('nearest first, no further than each fixer travels', () => {
    const dir = [pf('Far', ['plumber'], '78613', 40), pf('Near', ['plumber'], '78702'), pf('Roof', ['roofer'], '78701'), pf('Short', ['plumber'], '78758', 2)];
    const rows = fixersNear(dir, 'plumber', '78701');
    expect(rows.map((r) => r.name)).toEqual(['Near', 'Far']);
    expect(rows[0].miles!).toBeLessThan(rows[1].miles!);
    expect(rows[0].licenseUrl).toBe('https://tsbpe.texas.gov/find-a-licenseregistration/');
  });
  it('lists the fictional DemoDev fixers near 78701 with the note and the fallback links', async () => {
    const w = await worker();
    const r = await w.fetch(new Request('https://w.example/public/fixers?trade=plumber&zip=78701'), env());
    const b = (await r.json()) as { fixers: { name: string; fictional?: true; phone?: string }[]; note: string; mapsUrl: string; licenceUrl?: string };
    expect(b.fixers.map((f) => f.name)).toEqual(['Leakwise Plumbing', 'Pipewren Plumbing']);
    expect(b.fixers.every((f) => f.fictional && /^512-555-01\d\d$/.test(f.phone ?? ''))).toBe(true);
    expect(b.note).toBe('Results come from fixers who joined SmartSnagFix. We have not checked them. DemoDev fixers are fictional, for the demo.');
    expect(b.mapsUrl).toContain('google.com/maps/search');
    expect(b.licenceUrl).toBe('https://tsbpe.texas.gov/find-a-licenseregistration/');
  });
  it('none nearby: an empty list, still with the links; bad input is refused', async () => {
    const w = await worker();
    const b = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=plumber&zip=10001'), env())).json()) as { fixers: unknown[]; mapsUrl: string };
    expect(b.fixers).toEqual([]);
    expect(b.mapsUrl).toContain('10001');
    expect((await w.fetch(new Request('https://w.example/public/fixers?trade=wizard&zip=78701'), env())).status).toBe(400);
  });
});

describe('POST /public/directory', () => {
  const push = (body: unknown, token = 'good') => new Request('https://w.example/public/directory', { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  it('needs the Forge token, keeps one snapshot per installation, and the list uses it', async () => {
    const w = await worker();
    const e = env({ PUBLIC_DEMO_FIXERS: 'off' });
    expect((await w.fetch(push({ fixers: [pf('Austin Pipe Co', ['plumber'], '78702')] }, 'bad'), e)).status).toBe(401);
    expect(await (await w.fetch(push({ fixers: [pf('Austin Pipe Co', ['plumber'], '78702')] }), e)).json()).toEqual({ ok: true, count: 1 });
    expect([...e.STATE.m.keys()]).toEqual(['pubdir:install-1']);
    const b = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=plumber&zip=78701'), e)).json()) as { fixers: { name: string }[]; note: string };
    expect(b.fixers.map((f) => f.name)).toEqual(['Austin Pipe Co']);
    expect(b.note).toBe('Results come from fixers who joined SmartSnagFix. We have not checked them.');
  });
  it('refuses a snapshot with any field beyond the published ones', async () => {
    const w = await worker();
    expect((await w.fetch(push({ fixers: [{ ...pf('A', ['plumber'], '78702'), accountId: 'abc' }] }), env())).status).toBe(400);
    expect(checkSnapshot({ fixers: [{ ...pf('A', ['plumber'], '78702'), joinRequestKey: 'HLP-1' }] }).ok).toBe(false);
    expect(checkSnapshot({ fixers: [{ ...pf('A', ['plumber'], '78702'), fictional: true }] }).ok).toBe(false);
    expect(checkSnapshot({ fixers: [{ ...pf('A', ['plumber'], '78702'), phone: undefined }] }).ok).toBe(false);
    expect(checkSnapshot({ fixers: demoDirectory().map(({ fictional: _f, ...rest }) => rest) }).ok).toBe(true);
  });
  it('the snapshot shape: published fields only, contact split into phone or email', () => {
    expect(splitContact('512-555-0142')).toEqual({ phone: '512-555-0142' });
    expect(splitContact('jobs@pipe.example')).toEqual({ email: 'jobs@pipe.example' });
    expect(splitContact('call me')).toEqual({});
    const out = publishedFixers([{ id: 'f-1', name: 'A', trades: ['plumber'], baseZip: '78702', radiusMiles: 20, licence: 'L-1', licenceState: 'TX', contact: 'a@b.example', status: 'approved', publish: true, accountId: 'acc', joinRequestKey: 'HLP-1', decidedBy: 'qa', decidedAt: '2026-12-14T10:00:00Z' }]);
    expect(out).toEqual([{ name: 'A', trades: ['plumber'], baseZip: '78702', radiusMiles: 20, licence: 'L-1', licenceState: 'TX', email: 'a@b.example', since: '2026-12' }]);
  });
});
