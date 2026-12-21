// Public mode on the Worker: the photo look (limits, size cap, rounds, zero retention, safety rules), the fixer list
// (nearest first, the fallback links) and the directory push (Forge token, published fields only). Fake KV and AI.
import { describe, expect, it, vi } from 'vitest';
import { checkLook, fixersNear, hazardKind, hazardOf, jpegSize, MAX_IMAGE_CHARS, SAFETY } from '../remote-agent/src/public';
import { checkBuilder, checkSnapshot, demoDirectory, publishedFixers, splitContact, type PublishedFixer } from '../src/core/publicDirectory';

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

// The shared /look schema (look.ts): hazard is "a danger now", true or false.
const MODEL_JSON = JSON.stringify({ seen: 'A brown water stain on the ceiling near the light.', trade: 'plumber', hazard: true, question: 'Is it still dripping?', confidence: 0.8 });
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
    expect(checkLook({ words: 'x', zip: '78701', round: 2, seen: 'A stain.', answers: [{ q: 'Dripping?', a: 'Yes' }] }).ok).toBe(true);
    expect(checkLook({ words: 'x', zip: '78701', round: 2, answers: [{ q: 'Dripping?', a: 'Yes' }] })).toMatchObject({ ok: false, problem: 'Send the first reading (seen) with the answers.' });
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
  it('public looks run the same models as /look: Gemma 4 first with the photo, thinking off', async () => {
    const w = await worker();
    const ai = fakeAi();
    await w.fetch(look({ ...ROUND1, pin: { x: 0.5, y: 0.3 } }), env({ AI: ai }));
    const input = ai.calls[0].input as { messages: { content: unknown }[]; max_tokens: number; chat_template_kwargs: unknown };
    expect(ai.calls[0].model).toBe('@cf/google/gemma-4-26b-a4b-it');
    expect(input.max_tokens).toBe(300);
    expect(input.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(JSON.stringify(input.messages[1].content)).toContain('"type":"image_url"');
    expect(JSON.stringify(input.messages[1].content)).toContain('50 percent across');
  });
  it('the danger-now flag and the trade give the kind; the words can only raise it to fire or gas', () => {
    expect(hazardKind(true, 'electrician', 'outlet is warm')).toBe('electric');
    expect(hazardKind(true, 'mold-water', 'stain')).toBe('water');
    expect(hazardKind(true, 'general-contractor', 'glass')).toBe('structure');
    expect(hazardKind(false, 'plumber', 'small stain')).toBe('none');
    expect(hazardKind(false, 'electrician', 'I saw sparks')).toBe('fire');
  });
});

describe('POST /public/look', () => {
  it('answers the read with the rule safety line and stores nothing the person sent', async () => {
    const w = await worker();
    const e = env();
    const r = await w.fetch(look(ROUND1), e);
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.json()).toEqual({ label: 'What we see (a suggestion)', seen: 'A brown water stain on the ceiling near the light.', trade: 'plumber', tradeLabel: 'plumber', hazard: 'water', safety: 'Make it safe first. Turn off the water at the main valve.', round: 1, question: 'Is it still dripping?', choices: ['Yes', 'No', 'Not sure'] });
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
  it('one caller over its own limit never uses up the total for everyone', async () => {
    const w = await worker();
    const e = env({ PUBLIC_LOOKS_TOTAL_PER_DAY: '25', PUBLIC_ROUNDS_PER_DAY: '20' });
    const round2 = { words: 'stain', zip: '78701', round: 2, seen: 'A stain.', answers: [{ q: 'q', a: 'a' }] };
    for (let k = 0; k < 60; k++) await w.fetch(look(round2, 'flood'), e);
    expect((await w.fetch(look(ROUND1, 'judge'), e)).status).toBe(200);
  });
  it('follow-up rounds count against the total cap for everyone together too (audit #7)', async () => {
    const w = await worker();
    const e = env({ PUBLIC_LOOKS_TOTAL_PER_DAY: '2' });
    const round2 = { words: 'stain', zip: '78701', round: 2, seen: 'A stain.', answers: [{ q: 'q', a: 'a' }] };
    expect((await w.fetch(look(ROUND1, 'a'), e)).status).toBe(200);
    expect((await w.fetch(look(round2, 'b'), e)).status).toBe(200);
    // A new caller (another IP) with a text-only round 2: the day's total is used up.
    expect((await w.fetch(look(round2, 'c'), e)).status).toBe(429);
  });
  it('follow-up rounds have their own cap, send no image to the model, and the last round asks nothing', async () => {
    const w = await worker();
    const ai = fakeAi();
    const e = env({ AI: ai, PUBLIC_ROUNDS_PER_DAY: '1' });
    const r3 = await w.fetch(look({ words: 'stain', zip: '78701', round: 3, seen: 'A stain.', answers: [{ q: 'Dripping?', a: 'Yes' }, { q: 'Below a bathroom?', a: 'Yes' }] }), e);
    const b = (await r3.json()) as { question?: string };
    expect(r3.status).toBe(200);
    expect(b.question).toBeUndefined();
    expect(JSON.stringify(ai.calls[0].input)).not.toContain('image_url');
    expect((await w.fetch(look({ words: 'stain', zip: '78701', round: 2, seen: 'A stain.', answers: [{ q: 'q', a: 'a' }] }), e)).status).toBe(429);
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
    expect(b.fixers.map((f) => f.name)).toEqual(['Leakwise Plumbing', 'Bluebonnet Pipeworks', 'Pipewren Plumbing', 'Pecan Street Drain Co']);
    expect(b.fixers.every((f) => f.fictional && /^512-555-01\d\d$/.test(f.phone ?? ''))).toBe(true);
    expect(b.note).toBe('Results come from fixers who joined SmartSnagFix. We have not checked them.');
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
  it("after the fixers: the state's rules with citations and the steps to ask for, from rules and the library", async () => {
    const w = await worker();
    type B = { rights?: { state: string; days: { at: number; cite: string }[]; years: { at: number }[] }; rightsNote: string; ask?: { title: string; steps: { stepNo: number; words: string }[] } };
    const tx = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=plumber&zip=78701'), env())).json()) as B;
    expect(tx.rights?.state).toBe('Texas, USA');
    expect(tx.rights?.days.map((d) => d.at)).toEqual([35, 60, 25, 60]);
    expect(tx.rights?.days[0].cite).toBe('Tex. Prop. Code §27.004(a)');
    expect(tx.rightsNote).toBe('Information only, not legal advice.');
    expect(tx.ask?.title).toBe('SP-WP-01 Wet-area leak repair');
    expect(tx.ask?.steps.map((s) => s.words)).toContain('Pressure test the repaired line');
    // New York has no checked rules pack: no rights, still the steps. Drywall has no starter procedure.
    const ny = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=electrician&zip=10001'), env())).json()) as B;
    expect(ny.rights).toBeUndefined();
    expect(ny.ask?.steps[0].words).toBe('Shut off, lock out, verify dead');
    const dw = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=drywall-painter&zip=94103'), env())).json()) as B;
    expect(dw.rights?.state).toBe('California, USA');
    expect(dw.ask).toBeUndefined();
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
  it("the builder's portal rides with the push: report and join links for homes near its ZIP (lane E6)", async () => {
    const w = await worker();
    const e = env({ PUBLIC_DEMO_FIXERS: 'off' });
    const builder = { name: 'DemoDev', zip: '78701', reportUrl: 'https://site.atlassian.net/servicedesk/customer/portal/14/create/321', joinUrl: 'https://site.atlassian.net/servicedesk/customer/portal/14/create/330' };
    expect((await w.fetch(push({ fixers: [], builder }), e)).status).toBe(200);
    type B = { fixers: unknown[]; builders?: { name: string; reportUrl: string; joinUrl?: string }[] };
    const near = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=plumber&zip=78702'), e)).json()) as B;
    expect(near.builders).toEqual([{ name: 'DemoDev', reportUrl: builder.reportUrl, joinUrl: builder.joinUrl }]);
    const far = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=plumber&zip=10001'), e)).json()) as B;
    expect(far.builders ?? []).toEqual([]);
    // Only links into the builder's own Atlassian portal are kept.
    expect(checkBuilder({ ...builder, reportUrl: 'https://evil.example/x' }).ok).toBe(false);
    expect(checkBuilder({ ...builder, joinUrl: 'javascript:alert(1)' }).ok).toBe(false);
    expect(checkBuilder({ ...builder, extra: 1 }).ok).toBe(false);
    expect(checkBuilder(builder).ok).toBe(true);
    // A push without a builder clears the old one.
    await w.fetch(push({ fixers: [] }), e);
    const gone = (await (await w.fetch(new Request('https://w.example/public/fixers?trade=plumber&zip=78702'), e)).json()) as B;
    expect(gone.builders ?? []).toEqual([]);
  });
  it('the snapshot shape: published fields only, contact split into phone or email', () => {
    expect(splitContact('512-555-0142')).toEqual({ phone: '512-555-0142' });
    expect(splitContact('jobs@pipe.example')).toEqual({ email: 'jobs@pipe.example' });
    expect(splitContact('call me')).toEqual({});
    const out = publishedFixers([{ id: 'f-1', name: 'A', trades: ['plumber'], baseZip: '78702', radiusMiles: 20, licence: 'L-1', licenceState: 'TX', contact: 'a@b.example', status: 'approved', publish: true, accountId: 'acc', joinRequestKey: 'HLP-1', decidedBy: 'qa', decidedAt: '2026-12-14T10:00:00Z' }]);
    expect(out).toEqual([{ name: 'A', trades: ['plumber'], baseZip: '78702', radiusMiles: 20, licence: 'L-1', licenceState: 'TX', email: 'a@b.example', since: '2026-12' }]);
  });
});
