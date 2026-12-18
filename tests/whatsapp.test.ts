// WhatsApp: the Worker calls one signed webtrigger. Same record path and gate as the portal; it can only record steps.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { WhatsAppDesk } from '../src/service/whatsapp';
import { FakeConfluence, FakeJira, MemoryStore } from '../src/service/memory';
import { PropertySetup } from '../src/service/propertySetup';
import { doorCode } from '../src/core/proof';
import { normalisePhone } from '../src/core/phone';
// The Worker's own signer and client: the contract is tested with the exact code that will call us. Loaded at run
// time so the root typecheck does not compile the Worker (it has its own tsconfig and Workers types).
// any: replies are checked by the assertions below, as the Worker itself reads them.
type WorkerClient = { openSteps(phone: string): Promise<any>; recordStep(req: Record<string, unknown>): Promise<any> };
const WORKER = '../whatsapp-worker/src/holdpoint';
const worker = import(WORKER) as Promise<{
  signRequest(secret: string, body: string, nowMs: number): Promise<Record<string, string>>;
  holdpointClient(url: string, secret: string, f: typeof fetch, now: () => number): WorkerClient;
}>;
const signRequest = async (secret: string, body: string, nowMs: number) => (await worker).signRequest(secret, body, nowMs);

const ADMIN = { accountId: 'akash' };
const CREW = '15555550100'; // fictional (555-01xx), the demo AquaSeal crew
const T0 = Date.parse('2026-12-06T06:00:00.000Z');

function makeDesk() {
  let t = T0;
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const confluence = new FakeConfluence();
  let n = 0;
  const desk = new WhatsAppDesk({ store, jira, confluence, now: () => new Date((t += 1000)).toISOString(), rand: () => String(++n), webhookUrl: async () => 'https://example.invalid/x1/hl-whatsapp' });
  jira.validator = (k) => desk.validateClose(k);
  return { desk, store, jira, now: () => t };
}

async function ready() {
  const ctx = makeDesk();
  await ctx.desk.seedDemo(ADMIN, {});
  const g = await ctx.desk.whatsappGenerateSecret(ADMIN);
  if (!g.ok) throw new Error(JSON.stringify(g));
  return { ...ctx, secret: g.data.secret };
}

const lower = (h: Record<string, string>) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), [v]]));

async function hook(ctx: { desk: WhatsAppDesk; now: () => number; secret: string }, payload: unknown, opts: { secret?: string; skewS?: number; tamper?: (b: string) => string } = {}) {
  const body = JSON.stringify(payload);
  const headers = await signRequest(opts.secret ?? ctx.secret, body, ctx.now() - (opts.skewS ?? 0) * 1000);
  const res = await ctx.desk.whatsappWebhook({ method: 'POST', body: opts.tamper ? opts.tamper(body) : body, headers: lower(headers) }, ctx.now());
  return { status: res.statusCode, body: JSON.parse(res.body ?? 'null'), raw: res };
}

/** A small fake JPEG (no EXIF: WhatsApp strips it). */
function jpegBytes(seed: string) {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`wa-${seed}`)]);
}
const photo = (seed: string, mime = 'image/jpeg', bytes = jpegBytes(seed)) => ({ base64: bytes.toString('base64'), mime, sha256: createHash('sha256').update(bytes).digest('hex') });

async function door(ctx: { store: MemoryStore }, issueKey: string) {
  const sn = (await ctx.store.getSnag(issueKey))!;
  return doorCode((await ctx.store.getMeta<string>('doorSecret'))!, (await ctx.store.getSettings()).projectKey ?? '', sn.unitId);
}

let msgN = 0;
async function step(ctx: Awaited<ReturnType<typeof ready>>, issueKey: string, seq: number, extra: Record<string, unknown> = {}) {
  return hook(ctx, {
    op: 'recordStep', phone: CREW, issueKey, seq, photo: photo(`${issueKey}-${seq}-${++msgN}`),
    sentAt: new Date(ctx.now() - 60_000).toISOString(), doorCode: await door(ctx, issueKey), waMessageId: `wamid.T${msgN}`, ...extra,
  });
}

describe('webtrigger signature', () => {
  it('accepts a body signed with the shared secret, and refuses a wrong secret, a changed body, bad headers or a skewed clock', async () => {
    const ctx = await ready();
    expect((await hook(ctx, { op: 'openSteps', phone: CREW })).status).toBe(200);
    expect((await hook(ctx, { op: 'openSteps', phone: CREW }, { secret: 'not-the-secret' })).status).toBe(401);
    expect((await hook(ctx, { op: 'openSteps', phone: CREW }, { tamper: (b) => b.replace(CREW, '15555550101') })).status).toBe(401);
    expect((await hook(ctx, { op: 'openSteps', phone: CREW }, { skewS: 301 })).status).toBe(401);
    expect((await hook(ctx, { op: 'openSteps', phone: CREW }, { skewS: -301 })).status).toBe(401);
    expect((await hook(ctx, { op: 'openSteps', phone: CREW }, { skewS: 299 })).status).toBe(200);
    const body = JSON.stringify({ op: 'openSteps', phone: CREW });
    const ts = String(Math.floor(ctx.now() / 1000));
    for (const headers of [{}, { 'x-holdpoint-timestamp': [ts] }, { 'x-holdpoint-timestamp': [ts], 'x-holdpoint-signature': ['sha256=xyz'] }]) {
      expect((await ctx.desk.whatsappWebhook({ method: 'POST', body, headers }, ctx.now())).statusCode).toBe(401);
    }
    // Responses are JSON with Forge's header shape.
    const ok = await hook(ctx, { op: 'openSteps', phone: CREW });
    expect(ok.raw.headers).toEqual({ 'Content-Type': ['application/json'] });
  });

  it('refuses everything until an admin has generated the secret', async () => {
    const ctx = makeDesk();
    await ctx.desk.seedDemo(ADMIN, {});
    const r = await hook({ ...ctx, secret: 'guess' }, { op: 'openSteps', phone: CREW });
    expect(r.status).toBe(401);
  });

  it('bad JSON, an unknown op or wrong field types are 400; nothing is recorded', async () => {
    const ctx = await ready();
    const before = (await ctx.store.listRecords('HL-3')).length;
    for (const op of ['signAndClose', 'witnessStage', 'reviewClaim', 'approvePlan', 'done', 'skip']) {
      expect((await hook(ctx, { op, phone: CREW, issueKey: 'HL-3', seq: 3 })).status).toBe(400);
    }
    expect((await hook(ctx, { op: 'openSteps', phone: 15555550100 })).status).toBe(400);
    expect((await hook(ctx, { op: 'recordStep', phone: CREW, issueKey: 'HL-3', seq: 'three', sentAt: 'x', waMessageId: 'w' })).status).toBe(400);
    const body = '{not json';
    const headers = lower(await signRequest(ctx.secret, body, ctx.now()));
    expect((await ctx.desk.whatsappWebhook({ method: 'POST', body, headers }, ctx.now())).statusCode).toBe(400);
    expect((await ctx.store.listRecords('HL-3')).length).toBe(before);
  });
});

describe('who is on the phone', () => {
  it('an unknown phone gets UNKNOWN_PHONE and nothing is stored', async () => {
    const ctx = await ready();
    expect((await hook(ctx, { op: 'openSteps', phone: '15555550199' })).body).toEqual({ ok: false, code: 'UNKNOWN_PHONE' });
    const r = await hook(ctx, { op: 'recordStep', phone: '15555550199', issueKey: 'HL-3', seq: 3, photo: photo('u'), sentAt: new Date(ctx.now()).toISOString(), waMessageId: 'wamid.U' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ ok: false, code: 'UNKNOWN_PHONE' });
    expect((await ctx.store.listRecords('HL-3')).some((x) => x.seq === 3)).toBe(false);
  });

  it('openSteps lists only items on that crew member\'s work orders, with the next step the gate would accept', async () => {
    const ctx = await ready();
    const r = await hook(ctx, { op: 'openSteps', phone: CREW });
    expect(r.body.ok).toBe(true);
    expect(r.body.crewName).toBeTruthy();
    const keys: string[] = r.body.items.map((i: { issueKey: string }) => i.issueKey);
    expect(keys).toContain('HL-3');
    expect(keys.length).toBeLessThanOrEqual(10);
    const aqua = new Set(['WO-113', 'WO-114']);
    for (const k of keys) expect(aqua.has((await ctx.store.getSnag(k))!.woId)).toBe(true);
    const hl3 = r.body.items.find((i: { issueKey: string }) => i.issueKey === 'HL-3');
    expect(hl3).toMatchObject({ unit: 'Unit 1204', room: 'Master bath', left: 6, total: 8, step: { seq: 3, name: 'Open up and photograph the leak source', doorCode: true, witness: false } });
    // Another company's crew sees only their own work.
    const volt = (await ctx.store.listWorkOrders()).find((w) => w.woId === 'WO-122')!;
    await ctx.store.putWorkOrders([{ ...volt, crew: [{ name: 'Volt crew', phone: '15555550142' }] }]);
    const v = await hook(ctx, { op: 'openSteps', phone: '15555550142' });
    expect(v.body.ok).toBe(true);
    for (const i of v.body.items) expect((await ctx.store.getSnag(i.issueKey))!.woId).toBe('WO-122');
    expect(v.body.items.some((i: { issueKey: string }) => i.issueKey === 'HL-3')).toBe(false);
  });

  it('owners are never involved: no owner data or phone numbers go out, and an owner\'s number is unknown', async () => {
    const ctx = await ready();
    const unit = (await ctx.store.getUnit('A-12-1204'))!;
    await ctx.store.putUnits([{ ...unit, ownerEmail: 'owner@example.test' }]);
    const comments = ctx.jira.comments.length;
    const r = await hook(ctx, { op: 'openSteps', phone: CREW });
    const text = JSON.stringify(r.body);
    expect(text).not.toContain('owner@example.test');
    expect(text).not.toContain(CREW);
    expect((await step(ctx, 'HL-3', 3)).body.ok).toBe(true);
    expect(ctx.jira.comments.length).toBe(comments);
    expect((await hook(ctx, { op: 'openSteps', phone: '15555550177' })).body.code).toBe('UNKNOWN_PHONE');
  });
});

describe('recordStep', () => {
  it('saves the step through the gate, marked as WhatsApp with the message time, and says what is next', async () => {
    const ctx = await ready();
    const sentAt = new Date(ctx.now() - 120_000).toISOString();
    const r = await step(ctx, 'HL-3', 3, { sentAt });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true, message: 'Saved step 3. Next: step 4 Repair the source: joint, drain or pipe.', next: { seq: 4, name: 'Repair the source: joint, drain or pipe' } });
    const rec = (await ctx.store.listRecords('HL-3')).find((x) => x.seq === 3)!;
    expect(rec).toMatchObject({ channel: 'whatsapp', capturedAt: sentAt, recordedBy: expect.stringMatching(/^wa:[0-9a-f]{12}-0100$/), capturedSource: 'whatsapp', doorCheck: 'ok', pass: true });
    expect(rec.receivedAt).toBeTruthy();
    expect(await ctx.store.getPhoto(rec.photoKey!)).toMatch(/^data:image\/jpeg;base64,/);
    // The step after next is a critical test: the reply asks for its video in the app.
    const r4 = await step(ctx, 'HL-3', 4);
    expect(r4.body.message).toBe('Saved step 4. Next: step 5 Pressure test at 100 psi, held 15 min. Record its 30 second video in the SmartSnagFix app.');
    // The chain shows who recorded it.
    const chain = await ctx.desk.getSnagChain(ADMIN, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.stages.find((s) => s.seq === 3)?.record?.channel).toBe('whatsapp');
  });

  it('over the allowance is saved and flagged for an engineer, in the reply', async () => {
    const ctx = await ready();
    const plan = (await ctx.store.getPlan('HL-3'))!;
    const proc = (await ctx.store.getProcedureCache(plan.pageId))!;
    proc.steps[2] = { ...proc.steps[2], crewMax: 2 };
    await ctx.store.putProcedureCache(proc);
    const r = await step(ctx, 'HL-3', 3, { crew: 3 });
    expect(r.body.ok).toBe(true);
    expect(r.body.message).toContain('Saved step 3.');
    expect(r.body.message).toContain('Claimed 3 crew, allowance 2: over the allowance, flagged for an engineer.');
    const rec = (await ctx.store.listRecords('HL-3')).find((x) => x.seq === 3)!;
    expect(rec).toMatchObject({ crew: 3, claimFlag: 'over' });
    // Out of the Worker's ranges: refused, nothing saved.
    const plan2 = (await ctx.store.getProcedureCache(plan.pageId))!;
    plan2.steps[3] = { ...plan2.steps[3], crewMax: 2 };
    await ctx.store.putProcedureCache(plan2);
    const bad = await step(ctx, 'HL-3', 4, { crew: 51 });
    expect(bad.body.ok).toBe(false);
    expect((await ctx.store.listRecords('HL-3')).some((x) => x.seq === 4)).toBe(false);
  });

  it('refuses a photo already used, a wrong door code, a missing photo, and a bad photo', async () => {
    const ctx = await ready();
    const same = photo('dup');
    expect((await step(ctx, 'HL-3', 3, { photo: same })).body.ok).toBe(true);
    const dup = await step(ctx, 'HL-3', 4, { photo: same });
    expect(dup.body.ok).toBe(false);
    expect(dup.body.message).toMatch(/^Refused: This photo was already used on HL-3 step 3\./);
    const wrongDoor = await step(ctx, 'HL-3', 4, { doorCode: '0000' });
    expect(wrongDoor.body).toMatchObject({ ok: false });
    expect(wrongDoor.body.message).toContain("door code doesn't match");
    const noPhoto = await step(ctx, 'HL-3', 4, { photo: undefined });
    expect(noPhoto.body.ok).toBe(false);
    expect(noPhoto.body.message).toContain('photo');
    // The bytes must be what the label says, and match their fingerprint.
    const png = photo('mime', 'image/png');
    expect((await step(ctx, 'HL-3', 4, { photo: png })).body.ok).toBe(false);
    const wrongSha = { ...photo('sha'), sha256: 'a'.repeat(64) };
    expect((await step(ctx, 'HL-3', 4, { photo: wrongSha })).body.ok).toBe(false);
    const text = { ...photo('txt', 'image/jpeg', Buffer.from('hello world')) };
    expect((await step(ctx, 'HL-3', 4, { photo: text })).body.ok).toBe(false);
    expect((await ctx.store.listRecords('HL-3')).some((x) => x.seq === 4)).toBe(false);
  });

  it('a refused record leaves no stored photo; a photo an earlier record uses is kept', async () => {
    const ctx = await ready();
    const before = new Set(ctx.store.photos.keys());
    const wrongDoor = await step(ctx, 'HL-3', 3, { doorCode: '0000' });
    expect(wrongDoor.body.ok).toBe(false);
    const late = await step(ctx, 'HL-3', 3, { sentAt: '2026-11-01T00:00:00.000Z' });
    expect(late.body.ok).toBe(false);
    expect([...ctx.store.photos.keys()].filter((k) => !before.has(k))).toEqual([]);
    const same = photo('kept');
    expect((await step(ctx, 'HL-3', 3, { photo: same })).body.ok).toBe(true);
    const rec = (await ctx.store.listRecords('HL-3')).find((x) => x.seq === 3)!;
    expect((await step(ctx, 'HL-3', 4, { photo: same })).body.ok).toBe(false);
    expect(await ctx.store.getPhoto(rec.photoKey!)).toMatch(/^data:image\/jpeg;base64,/);
  });

  it('the WhatsApp actor is a short hash of the full number: two phones with the same last 4 digits are two people', async () => {
    const ctx = await ready();
    const other = '447700900100'; // fictional, same last 4 as the demo crew
    const wos = await ctx.store.listWorkOrders();
    const wo113 = wos.find((w) => w.woId === 'WO-113')!;
    await ctx.store.putWorkOrders([{ ...wo113, crew: [...(wo113.crew ?? []), { name: 'Second crew', phone: other }] }]);
    expect((await step(ctx, 'HL-3', 3)).body.ok).toBe(true);
    expect((await step(ctx, 'HL-3', 4, { phone: other })).body.ok).toBe(true);
    const recs = await ctx.store.listRecords('HL-3');
    const a = recs.find((x) => x.seq === 3)!.recordedBy;
    const b = recs.find((x) => x.seq === 4)!.recordedBy;
    // A keyed hash (the site's stored secret), so the number can't be worked back from the id; the last 4 are for display.
    expect(a).toMatch(/^wa:[0-9a-f]{12}-0100$/);
    expect(b).toMatch(/^wa:[0-9a-f]{12}-0100$/);
    expect(a).not.toBe(b);
    expect(JSON.stringify(recs)).not.toContain(CREW);
    expect(JSON.stringify(recs)).not.toContain(createHash('sha256').update(CREW).digest('hex').slice(0, 12));
    // The screen still shows only the last 4 digits.
    const chain = await ctx.desk.getSnagChain(ADMIN, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.stages.find((s) => s.seq === 3)?.recordedByName).toBe('WhatsApp crew …0100');
    expect(chain.ok && chain.data.stages.find((s) => s.seq === 4)?.recordedByName).toBe('WhatsApp crew …0100');
  });

  it('takes the WhatsApp time without EXIF, but still refuses one before the item was raised, older than 48 h or in the future', async () => {
    const ctx = await ready();
    for (const sentAt of ['2026-11-01T00:00:00.000Z', new Date(ctx.now() - 49 * 3600_000).toISOString(), new Date(ctx.now() + 3600_000).toISOString(), 'yesterday']) {
      const r = await step(ctx, 'HL-3', 3, { sentAt });
      expect(r.body.ok).toBe(false);
    }
    const before = await step(ctx, 'HL-3', 3, { sentAt: '2026-11-01T00:00:00.000Z' });
    expect(before.body.message).toContain('before this punch item was raised');
    expect((await ctx.store.listRecords('HL-3')).some((x) => x.seq === 3)).toBe(false);
    expect((await step(ctx, 'HL-3', 3)).body.ok).toBe(true);
  });

  it('can only record the next step on its own work order; a test step that needs a reading goes to the portal', async () => {
    const ctx = await ready();
    const skip = await step(ctx, 'HL-3', 4);
    expect(skip.body.ok).toBe(false);
    expect(skip.body.message).toContain('step 3');
    const other = await step(ctx, 'HL-7', 1);
    expect(other.body).toMatchObject({ ok: false });
    expect(other.body.message).toContain('not on your work order');
    await step(ctx, 'HL-3', 3);
    await step(ctx, 'HL-3', 4);
    const test = await step(ctx, 'HL-3', 5);
    expect(test.body.ok).toBe(false);
    expect(test.body.message).toContain('reading');
    expect(test.body.message).not.toMatch(/stage|snag|[–—]/i);
  });

  it('a critical step saved from WhatsApp asks for its video in the app, never "nothing more to record"', async () => {
    const ctx = await ready();
    const plan = (await ctx.store.getPlan('HL-3'))!;
    await ctx.store.putPlan({ ...plan, stages: plan.stages.map((st) => (st.seq === 3 ? { ...st, critical: 'The source is covered once the wall is closed.' } : st)) });
    const r = await step(ctx, 'HL-3', 3);
    expect(r.body.ok).toBe(true);
    expect(r.body.message).toBe('Saved step 3. Record a 30 second video of step 3 in the SmartSnagFix app.');
  });

  it('a WhatsApp recorder is a contractor: a different person approves, and nothing else can be done from WhatsApp', async () => {
    const ctx = await ready();
    await step(ctx, 'HL-3', 3);
    const rec = (await ctx.store.listRecords('HL-3')).find((x) => x.seq === 3)!;
    expect(rec.recordedBy).toMatch(/^wa:[0-9a-f]{12}-0100$/);
    // The gate still refuses to close: the chain is not complete, whatever the channel.
    const g = await ctx.desk.explainBlock(ADMIN, { issueKey: 'HL-3' });
    expect(g.ok && g.data.allowed).toBe(false);
    expect((await ctx.store.getSnag('HL-3'))!.state).toBe('in_progress');
  });

  it('a replay with the same WhatsApp message id returns the stored reply and records nothing new', async () => {
    const ctx = await ready();
    const payload = { op: 'recordStep', phone: CREW, issueKey: 'HL-3', seq: 3, photo: photo('replay'), sentAt: new Date(ctx.now() - 60_000).toISOString(), doorCode: await door(ctx, 'HL-3'), waMessageId: 'wamid.REPLAY' };
    const a = await hook(ctx, payload);
    const b = await hook(ctx, payload);
    expect(a.body.ok).toBe(true);
    expect(b.body).toEqual(a.body);
    expect((await ctx.store.listRecords('HL-3')).filter((x) => x.seq === 3)).toHaveLength(1);
  });
});

describe('contract with the Worker', () => {
  it('the Worker client, signing exactly as it does in production, reaches the Forge side and records a step', async () => {
    const ctx = await ready();
    const fakeFetch = (async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      const res = await ctx.desk.whatsappWebhook({ method: 'POST', body: init.body, headers: lower(init.headers) }, ctx.now());
      return new Response(res.body, { status: res.statusCode, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const { holdpointClient } = await worker;
    const client = holdpointClient('https://example.invalid/x1/hl-whatsapp', ctx.secret, fakeFetch, () => ctx.now());
    const open = await client.openSteps(CREW);
    expect(open.ok).toBe(true);
    const item = open.ok ? open.items.find((i: { issueKey: string }) => i.issueKey === 'HL-3') : undefined;
    const saved = await client.recordStep({ phone: CREW, issueKey: 'HL-3', seq: item!.step.seq, photo: photo('client'), sentAt: new Date(ctx.now() - 30_000).toISOString(), doorCode: await door(ctx, 'HL-3'), waMessageId: 'wamid.CLIENT' });
    expect(saved).toMatchObject({ ok: true, next: { seq: 4 } });
    // A wrong secret is a transport error for the Worker ("SmartSnagFix is not reachable").
    const bad = holdpointClient('https://example.invalid/x1/hl-whatsapp', 'wrong', fakeFetch, () => ctx.now());
    await expect(bad.openSteps(CREW)).rejects.toThrow(/401/);
  });
});

describe('Connect WhatsApp (admin)', () => {
  it('only an admin generates the secret; it is shown once, never in settings or status', async () => {
    const ctx = makeDesk();
    await ctx.desk.seedDemo(ADMIN, {});
    ctx.jira.admins = new Set(['akash']);
    expect((await ctx.desk.whatsappGenerateSecret({ accountId: 'someone' })).ok).toBe(false);
    expect((await ctx.desk.whatsappSetup({ accountId: 'someone' })).ok).toBe(false);
    const before = await ctx.desk.whatsappSetup(ADMIN);
    expect(before.ok && before.data).toMatchObject({ connected: false, url: 'https://example.invalid/x1/hl-whatsapp' });
    const g = await ctx.desk.whatsappGenerateSecret(ADMIN);
    expect(g.ok && g.data.secret).toMatch(/^[0-9a-f]{64}$/);
    const secret = g.ok ? g.data.secret : '';
    const status = await ctx.desk.whatsappSetup(ADMIN);
    expect(status.ok && status.data.connected).toBe(true);
    expect(JSON.stringify(status)).not.toContain(secret);
    expect(JSON.stringify(await ctx.desk.getSetup(ADMIN))).not.toContain(secret);
    expect(JSON.stringify(await ctx.store.getSettings())).not.toContain(secret);
  });
});

describe('crew phones on the work order', () => {
  it('normalises to E.164 digits and refuses what is not a phone', () => {
    expect(normalisePhone('+1 (555) 555-0100')).toBe('15555550100');
    expect(normalisePhone('001 555 555 0100')).toBe('15555550100');
    expect(normalisePhone('555')).toBeUndefined();
    expect(normalisePhone('call me')).toBeUndefined();
  });

  it('Settings saves crew phones on every trade of the contractor; only admins read them back; plan and chain views never carry them', async () => {
    const ctx = makeDesk();
    await ctx.desk.seedDemo(ADMIN, {});
    const ps = new PropertySetup({ store: ctx.store, jira: ctx.jira, confluence: new FakeConfluence() });
    const bad = await ps.saveContractor(ADMIN, { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' }, emails: [], crew: [{ name: 'Lead', phone: 'nope' }] });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    // A bare national number could be anyone's in another country: the country code is required (+ or 00).
    const national = await ps.saveContractor(ADMIN, { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' }, emails: [], crew: [{ name: 'Lead', phone: '555 555 0123' }] });
    expect(!national.ok && national.error).toMatchObject({ code: 'VALIDATION', message: 'Add the country code, e.g. +1 555 555 0100' });
    const bareDigits = await ps.saveContractor(ADMIN, { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' }, emails: [], crew: [{ name: 'Lead', phone: '15555550123' }] });
    expect(!bareDigits.ok && bareDigits.error.message).toBe('Add the country code, e.g. +1 555 555 0100');
    const zeros = await ps.saveContractor(ADMIN, { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' }, emails: [], crew: [{ name: 'Lead', phone: '00 1 555 555 0123' }] });
    expect(zeros.ok).toBe(true);
    const r = await ps.saveContractor(ADMIN, { company: 'Acme', trades: ['plumbing', 'electrical'], area: { kind: 'all' }, emails: [], crew: [{ name: 'Lead', phone: '+1 (555) 555-0123' }] }, 'Acme');
    expect(r.ok).toBe(true);
    const wos = (await ctx.store.listWorkOrders()).filter((w) => w.contractorName === 'Acme');
    expect(wos.map((w) => w.crew)).toEqual([[{ name: 'Lead', phone: '15555550123' }], [{ name: 'Lead', phone: '15555550123' }]]);
    ctx.jira.admins = new Set(['akash']);
    const asAdmin = await ps.summary(ADMIN);
    expect(asAdmin.ok && asAdmin.data.contractors.find((c) => c.company === 'Acme')?.crew).toEqual([{ name: 'Lead', phone: '15555550123' }]);
    const asOther = await ps.summary({ accountId: 'someone' });
    expect(JSON.stringify(asOther)).not.toContain('15555550123');
    const plan = await ctx.desk.getPlanView(ADMIN, {});
    expect(JSON.stringify(plan)).not.toContain(CREW);
    const chain = await ctx.desk.getSnagChain(ADMIN, { issueKey: 'HL-3' });
    expect(JSON.stringify(chain)).not.toContain(CREW);
  });
});
