// The phone app for crews and residents: a comment with an SSF1 line on their own portal request, read by a trigger.
// Same record path as the portal (gates, photo checks, claims); the author comes from Jira, never from the block.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PhoneDesk } from '../src/service/phone';
import { FakeConfluence, FakeJira, MemoryStore } from '../src/service/memory';
import { formatBlock, frameName, parseBlock, photoName, readCard, type PhoneBlock } from '../src/core/phoneBlock';
import { doorCode } from '../src/core/proof';
import { PropertySetup } from '../src/service/propertySetup';

const ADMIN = { accountId: 'akash' };
const CREW = 'crew-aqua-1';

class TestDesk extends PhoneDesk {
  protected pause(): Promise<void> {
    return Promise.resolve();
  }
}

function makeDesk() {
  let t = Date.parse('2026-12-06T06:00:00.000Z');
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const desk = new TestDesk({ store, jira, confluence: new FakeConfluence(), now: () => new Date((t += 1000)).toISOString() });
  jira.validator = (k) => desk.validateClose(k);
  return { desk, store, jira, now: () => t, wait: (ms: number) => void (t += ms) };
}
type Ctx = ReturnType<typeof makeDesk>;

async function crewWorld() {
  const ctx = makeDesk();
  await ctx.desk.seedDemo(ADMIN, {});
  const s = await ctx.store.getSettings();
  await ctx.store.putSettings({ ...s, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' }, portalCompanyMap: { [CREW]: 'AquaSeal Contractors', 'crew-volt-1': 'VoltLine Electric' } });
  ctx.jira.links.set('DCP-1', 'HL-3');
  await ctx.store.putSnag({ ...(await ctx.store.getSnag('HL-3'))!, portalRequestKey: 'DCP-1' });
  return ctx;
}

const jpegBytes = (seed: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(`phone-${seed}`)]);
let idN = 0;
const newId = () => `p${String(++idN).padStart(8, '0')}x`;

async function door(ctx: Ctx, issueKey: string) {
  const sn = (await ctx.store.getSnag(issueKey))!;
  return doorCode((await ctx.store.getMeta<string>('doorSecret'))!, (await ctx.store.getSettings()).projectKey ?? '', sn.unitId);
}

/** What the phone does: attach the photo, then the comment; then the trigger fires with Jira's comment author. */
async function send(ctx: Ctx, author: string, requestKey: string, b: Partial<PhoneBlock> & { kind: PhoneBlock['kind'] }, opts: { photo?: boolean; eventAuthor?: string } = {}) {
  const id = (b as { id?: string }).id ?? newId();
  const withPhoto = opts.photo !== false && b.kind !== 'answer' ? true : opts.photo === true;
  const block = { ...b, id, ...(withPhoto ? { photo: photoName(id) } : {}) } as PhoneBlock;
  const commentId = ctx.jira.phonePost(author, requestKey, formatBlock(block), withPhoto ? { fileName: photoName(id), bytes: jpegBytes(id) } : undefined);
  return { id, out: await ctx.desk.phoneComment({ issueKey: requestKey, commentId, atlassianId: opts.eventAuthor ?? author }) };
}

const taken = (ctx: Ctx) => new Date(ctx.now() - 30_000).toISOString();

/** The phone's video of a critical step: its frames attached, then the SSF1 video line with what he said. */
async function sendVideoFrames(ctx: Ctx, author: string, requestKey: string, step: number, n = 6, said = 'Gauge held at 100 psi for 15 minutes') {
  const id = newId();
  for (let i = 1; i <= n; i++) ctx.jira.attachments.set(String(40_000 + ctx.jira.attachments.size + 1), { issueKey: requestKey, fileName: frameName(id, i), mimeType: 'image/jpeg', base64: Buffer.from(jpegBytes(`${id}-f${i}`)).toString('base64'), author });
  const commentId = ctx.jira.phonePost(author, requestKey, formatBlock({ kind: 'video', id, step, frames: Array.from({ length: n }, (_, i) => frameName(id, i + 1)), said }));
  return ctx.desk.phoneComment({ issueKey: requestKey, commentId, atlassianId: author });
}

/** Another person approves a critical step as the site engineer (demo mode: a second account). */
async function approve(ctx: Ctx, seq: number) {
  const eng = { accountId: 'site-engineer-2' };
  await ctx.desk.setActingRole(eng, { role: 'qa' });
  const r = await ctx.desk.witnessStage(eng, { issueKey: 'HL-3', seq, decision: 'witnessed' });
  if (!r.ok) throw new Error(r.error.message);
}

describe('the SSF1 block', () => {
  it('round-trips a step with every field, and the words said', () => {
    const b: PhoneBlock = { kind: 'step', id: 'abc12345', step: 6, photo: 'ssf-abc12345.jpg', taken: '2026-12-15T10:00:00.000Z', crew: 3, hours: 2.5, materialQty: 1.75, materialUnit: 'gal', qty: 40, reading: 0.5, door: '4821', said: 'three guys two and a half hours' };
    expect(parseBlock(formatBlock(b))).toEqual(b);
  });
  it('reads "picked gallery" on a step line', () => {
    expect(parseBlock('SSF1 step; id abc12345; step 2; photo ssf-abc12345.jpg; picked gallery')).toMatchObject({ step: 2, picked: true });
    expect(parseBlock('SSF1 step; id abc12345; step 2; picked camera')).not.toHaveProperty('picked');
    expect(formatBlock({ kind: 'step', id: 'abc12345', step: 2, picked: true })).toContain('; picked gallery');
  });
  it('reads a line Jira escaped, and refuses a broken one in words', () => {
    expect(parseBlock('x\nSSF1 step; id abc12345; step 2; crew 2\\; extra')).toMatchObject({ step: 2, crew: 2 });
    expect(parseBlock('hello')).toBeUndefined();
    expect(parseBlock('SSF1 step; id bad; step 2')).toMatch(/id/);
    expect(parseBlock('SSF1 step; id abc12345; step 2; photo ssf-other123.jpg')).toMatch(/photo name/);
    expect(parseBlock('SSF1 step; id abc12345; step two')).toMatch(/step number/);
    expect(parseBlock('SSF1 step; id abc12345; step 2; crew lots')).toMatch(/crew/);
    expect(parseBlock('SSF1 answer; id abc12345; fixed maybe')).toMatch(/yes or no/);
    expect(parseBlock('SSF1 wave; id abc12345')).toMatch(/does not read/);
  });
});

describe('crew steps from the phone', () => {
  it('a gallery photo marked "picked gallery" is kept on the stage record and shown in the chain', async () => {
    const ctx = await crewWorld();
    const { out } = await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: await door(ctx, 'HL-3'), picked: true });
    expect(out.done).toBe('recorded');
    expect((await ctx.store.listRecords('HL-3')).find((r) => r.seq === 3)).toMatchObject({ picked: true, channel: 'phone' });
    const chain = await ctx.desk.getSnagChain(ADMIN, { issueKey: 'HL-3' });
    expect(chain.ok && chain.data.stages.find((x) => x.seq === 3)?.record?.picked).toBe(true);
  });
  it('records a step through the portal path, marked as the phone, and replies with the reference', async () => {
    const ctx = await crewWorld();
    const { id, out } = await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: await door(ctx, 'HL-3'), said: 'opened it up, the drain joint' });
    expect(out.done).toBe('recorded');
    expect(out.reply).toBe(`Step 3 saved. (ref ${id.slice(0, 8)})`);
    expect(ctx.jira.comments.at(-1)).toEqual({ key: 'DCP-1', body: out.reply });
    const rec = (await ctx.store.listRecords('HL-3')).find((r) => r.seq === 3)!;
    expect(rec).toMatchObject({ channel: 'phone', capturedSource: 'app', recordedBy: `${CREW}:contractor`, note: 'Said on the phone: opened it up, the drain joint', doorCheck: 'ok' });
    const audit = (await ctx.store.listAudit('HL-3')).find((a) => a.action === 'stage_verified' && (a.detail as { seq?: number }).seq === 3);
    expect(audit?.detail).toMatchObject({ channel: 'phone' });
    const thread = await ctx.desk.getItemThread(ADMIN, { issueKey: 'HL-3' });
    expect(thread.ok && thread.data.rows.some((r) => r.words === 'Recorded step 3 on the phone' && r.evidence.photoKey === rec.photoKey)).toBe(true);
  });

  it('the same id twice records once; a refusal frees the id for a retry', async () => {
    const ctx = await crewWorld();
    const id = newId();
    const first = await send(ctx, CREW, 'DCP-1', { kind: 'step', id, step: 3, taken: taken(ctx), door: await door(ctx, 'HL-3') });
    expect(first.out.done).toBe('recorded');
    const again = await send(ctx, CREW, 'DCP-1', { kind: 'step', id, step: 3, taken: taken(ctx), door: await door(ctx, 'HL-3') });
    expect(again.out).toEqual({ done: 'repeat' });
    expect((await ctx.store.listRecords('HL-3')).filter((r) => r.seq === 3)).toHaveLength(1);
    const id2 = newId();
    const wrong = await send(ctx, CREW, 'DCP-1', { kind: 'step', id: id2, step: 4, taken: taken(ctx), door: '0000' });
    expect(wrong.out.done).toBe('refused');
    expect(wrong.out.reply).toMatch(/^Step 4 not saved: that door code/);
    const retry = await send(ctx, CREW, 'DCP-1', { kind: 'step', id: id2, step: 4, taken: taken(ctx), door: await door(ctx, 'HL-3') });
    expect(retry.out.done).toBe('recorded');
  });

  it('refuses another company crew, a staff account posing as crew, an unmapped account and a forged event', async () => {
    const ctx = await crewWorld();
    const d = await door(ctx, 'HL-3');
    const volt = await send(ctx, 'crew-volt-1', 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: d });
    expect(volt.out.reply).toMatch(/another company's work order/);
    // A QA account mapped to the company by mistake still has a staff role: it cannot record as a crew.
    const s = await ctx.store.getSettings();
    await ctx.store.putSettings({ ...s, roleMap: { ...(s.roleMap ?? {}), 'qa-dana': 'qa' }, portalCompanyMap: { ...s.portalCompanyMap, 'qa-dana': 'AquaSeal Contractors' } });
    const qa = await send(ctx, 'qa-dana', 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: d });
    expect(qa.out.reply).toMatch(/site team role/);
    // Demo mode lets anyone into the portal screen as the company; the phone path never does.
    expect((await ctx.store.getSettings()).demoMode).toBe(true);
    const stranger = await send(ctx, 'someone', 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: d });
    expect(stranger.out.reply).toMatch(/not on a contractor crew/);
    // The event names one person, the comment another: nothing happens.
    const forged = await send(ctx, 'someone', 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: d }, { eventAuthor: CREW });
    expect(forged.out).toEqual({ done: 'ignored' });
    expect((await ctx.store.listRecords('HL-3')).some((r) => r.seq === 3)).toBe(false);
  });

  it('refuses a step with no photo, a photo someone else attached, and a reused photo', async () => {
    const ctx = await crewWorld();
    const d = await door(ctx, 'HL-3');
    const none = await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: d }, { photo: false });
    expect(none.out.reply).toMatch(/^Step 3 not saved: take a photo of this step/);
    // The block names a photo another account attached under that name.
    const id = newId();
    ctx.jira.phonePost('someone', 'DCP-1', 'photo only', { fileName: photoName(id), bytes: jpegBytes('other') });
    const cid = ctx.jira.phonePost(CREW, 'DCP-1', formatBlock({ kind: 'step', id, step: 3, photo: photoName(id), taken: taken(ctx), door: d }));
    const theirs = await ctx.desk.phoneComment({ issueKey: 'DCP-1', commentId: cid, atlassianId: CREW });
    expect(theirs.reply).toMatch(/the photo did not arrive/);
    const ok3 = await send(ctx, CREW, 'DCP-1', { kind: 'step', id: 'reuse0001', step: 3, taken: taken(ctx), door: d });
    expect(ok3.out.done).toBe('recorded');
    // The same bytes again for step 4 (a new id, the same picture).
    const id4 = newId();
    const c4 = ctx.jira.phonePost(CREW, 'DCP-1', formatBlock({ kind: 'step', id: id4, step: 4, photo: photoName(id4), taken: taken(ctx), door: d }), { fileName: photoName(id4), bytes: jpegBytes('reuse0001') });
    const reused = await ctx.desk.phoneComment({ issueKey: 'DCP-1', commentId: c4, atlassianId: CREW });
    expect(reused.reply).toMatch(/already used on HL-3 step 3/);
  });

  it('feeds the same claims and the bill: crew and material over the allowance wait for an engineer, marked as the phone', async () => {
    const ctx = await crewWorld();
    const d = await door(ctx, 'HL-3');
    for (const step of [3, 4]) expect((await send(ctx, CREW, 'DCP-1', { kind: 'step', step, taken: taken(ctx), door: d })).out.done).toBe('recorded');
    const five = await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 5, taken: taken(ctx), door: d, reading: 0.5 });
    expect(five.out.reply).toMatch(/^Step 5 saved\. Record a 30 second video and say what you did\./);
    expect((await sendVideoFrames(ctx, CREW, 'DCP-1', 5)).done).toBe('recorded');
    await approve(ctx, 5);
    ctx.wait(20 * 60_000);
    const six = await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 6, taken: taken(ctx), door: d, crew: 3, hours: 3, materialQty: 2, materialUnit: 'gal', qty: 40, said: 'three guys three hours two gallons forty square feet' });
    expect(six.out.reply).toMatch(/Step 6 saved\..*over the allowance, an engineer will check it\./);
    const rec = (await ctx.store.listRecords('HL-3')).find((r) => r.seq === 6)!;
    expect(rec).toMatchObject({ crew: 3, materialQty: 2, materialUnit: 'gal', qty: 40, hours: 3, claimFlag: 'over', channel: 'phone' });
    await ctx.desk.setActingRole(ADMIN, { role: 'approver' });
    const bill = await ctx.desk.billStatement(ADMIN, {});
    const row = bill.ok ? bill.data.statements.flatMap((s) => s.rows).find((r) => r.issueKey === 'HL-3' && r.seq === 6) : undefined;
    expect(row).toMatchObject({ channel: 'phone', photoKey: rec.photoKey, crewClaimed: 3, crewAllowed: 2, materialClaimed: 2, materialAllowed: 1.5, status: 'waiting' });
  });

  it('refuses a material in another unit than the step counts', async () => {
    const ctx = await crewWorld();
    const d = await door(ctx, 'HL-3');
    for (const step of [3, 4]) await send(ctx, CREW, 'DCP-1', { kind: 'step', step, taken: taken(ctx), door: d });
    await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 5, taken: taken(ctx), door: d, reading: 0.5 });
    ctx.wait(20 * 60_000);
    const six = await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 6, taken: taken(ctx), door: d, crew: 2, materialQty: 2, materialUnit: 'l', qty: 40 });
    expect(six.out.reply).toMatch(/sent in l; this step counts gal/);
  });

  it('keeps the job card in the request description, for the phone to read', async () => {
    const ctx = await crewWorld();
    await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 3, taken: taken(ctx), door: await door(ctx, 'HL-3') });
    const card = readCard(ctx.jira.descriptions.get('DCP-1') ?? '');
    expect(card?.job).toMatchObject({ item: 'HL-3', unit: 'Unit 1204', room: 'Master bath', next: '4', total: '8', door: 'yes', lane: 'proven', open: 'yes' });
    expect(card?.steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'next', 'locked', 'locked', 'locked', 'locked']);
    const six = card!.steps[5];
    expect(six).toMatchObject({ step: '6', kind: 'work', crew: '2', material: 'Membrane, 1.5, gal', qty: 'Membrane area, sq ft' });
    expect(card!.steps[4]).toMatchObject({ reading: 'psi drop, max, 1.5', witness: 'yes' });
    // Nothing changed: the description is not written again.
    const before = ctx.jira.descriptions.get('DCP-1');
    ctx.jira.descriptions.clear();
    await ctx.desk.getSnagChain(ADMIN, { issueKey: 'HL-3' });
    expect(ctx.jira.descriptions.size).toBe(0);
    // The portal shows one sentence; the card is passed apart so the portal folds it away.
    expect(before?.split('\n\n')[0]).toBe('AquaSeal Contractors: prove each step of HL-3, Unit 1204, Master bath, with a photo below. Critical steps need a short video.');
    const set = vi.spyOn(ctx.jira, 'setDescription');
    // A request written before the short sentence: opening it in the portal writes it again.
    await ctx.store.putMeta('jobCard:DCP-1', 'old card');
    expect((await ctx.desk.portalView({ accountId: CREW }, { requestKey: 'DCP-1' })).ok).toBe(true);
    expect(set).toHaveBeenCalledWith('DCP-1', expect.not.stringContaining('SSF1'), expect.stringMatching(/^Phone job card/));
  });

  it('ignores ordinary comments, the app replies and other projects', async () => {
    const ctx = await crewWorld();
    const plain = ctx.jira.phonePost(CREW, 'DCP-1', 'We will be there at 9.');
    expect(await ctx.desk.phoneComment({ issueKey: 'DCP-1', commentId: plain, atlassianId: CREW })).toEqual({ done: 'ignored' });
    expect(await ctx.desk.phoneComment({ issueKey: 'HL-3', commentId: plain, atlassianId: CREW })).toEqual({ done: 'ignored' });
    expect(await ctx.desk.phoneComment({ issueKey: 'DCP-1', commentId: '../1', atlassianId: CREW })).toEqual({ done: 'ignored' });
  });
});

describe('residents on the phone', () => {
  async function ownerWorld() {
    const ctx = makeDesk();
    const ps = new PropertySetup({ store: ctx.store, jira: ctx.jira, confluence: new FakeConfluence() });
    await ps.createProperty(ADMIN, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Kitchen', 'Bath'] }, handoverDate: '2026-10-01' });
    await ps.saveContractor(ADMIN, { company: 'Lone Star', trades: ['plumbing', 'architectural'], area: { kind: 'all' }, emails: [] });
    await ps.saveOwners(ADMIN, { owners: [{ unitId: 'A-02-201', email: 'pat@example.test' }] });
    await ctx.store.putSettings({ ...(await ctx.store.getSettings()), projectKey: 'HL', demoMode: true, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' } });
    ctx.jira.ownerRequests.set('DCP-20', { requestTypeId: '321', reporterAccountId: 'owner-1', reporterEmail: 'pat@example.test', summary: 'Scuffed paint in the bath', description: 'Reported on the phone.' });
    const made = await ctx.desk.ingestOwnerReport('DCP-20');
    if (!made.ok || !made.data.issueKey) throw new Error(JSON.stringify(made));
    return { ...ctx, item: made.data.issueKey };
  }

  it('the report photo that arrives after the report lands on the punch item; only the reporter can add it', async () => {
    const w = await ownerWorld();
    expect((await w.store.getSnag(w.item))?.photoKey).toBeUndefined();
    const other = await send(w, 'owner-2', 'DCP-20', { kind: 'photo' });
    expect(other.out.reply).toMatch(/only the person who reported it/);
    const mine = await send(w, 'owner-1', 'DCP-20', { kind: 'photo' });
    expect(mine.out).toEqual({ done: 'recorded' });
    const sn = await w.store.getSnag(w.item);
    expect(sn?.photoKey?.startsWith(`${w.item}/`)).toBe(true);
    const audit = (await w.store.listAudit(w.item)).find((a) => a.action === 'photo_added');
    expect(audit).toMatchObject({ actor: 'tenant:A-02-201', detail: { channel: 'phone' } });
  });

  it('"Is it fixed?" No from the phone opens the comeback with the new photo; not before it is fixed', async () => {
    const w = await ownerWorld();
    const early = await send(w, 'owner-1', 'DCP-20', { kind: 'answer', fixed: false }, { photo: true });
    expect(early.out.reply).toMatch(/not marked fixed yet/);
    await w.store.putSnag({ ...(await w.store.getSnag(w.item))!, state: 'closed', triage: 'accepted' });
    const stranger = await send(w, 'owner-2', 'DCP-20', { kind: 'answer', fixed: false }, { photo: true });
    expect(stranger.out.reply).toMatch(/only the person who reported it/);
    const no = await send(w, 'owner-1', 'DCP-20', { kind: 'answer', fixed: false, said: 'The paint is still scuffed by the door' }, { photo: true });
    expect(no.out.done).toBe('recorded');
    const back = (await w.store.listSnags()).find((s) => s.comebackOf === w.item);
    expect(back?.photoKey?.startsWith(`${back.issueKey}/`)).toBe(true);
    expect(w.jira.comments.filter((c) => c.key === 'DCP-20').at(-1)?.body).toMatch(/We reopened it as/);
  });

  it('"Is it fixed?" Yes is noted once', async () => {
    const w = await ownerWorld();
    await w.store.putSnag({ ...(await w.store.getSnag(w.item))!, state: 'closed', triage: 'accepted' });
    const yes = await send(w, 'owner-1', 'DCP-20', { kind: 'answer', fixed: true });
    expect(yes.out.reply).toMatch(/^Thank you, it is noted that it is fixed\./);
    expect((await w.store.getSnag(w.item))?.ownerConfirmedAt).toBeTruthy();
    const twice = await send(w, 'owner-1', 'DCP-20', { kind: 'answer', fixed: true });
    expect(twice.out.reply).toMatch(/already said it is fixed/);
  });
});

describe('the job card the phone reads', () => {
  // The Android SelfCheck reads this same file (debug assets), so the card format is pinned on both sides.
  it('matches the sample the phone is checked against', async () => {
    const ctx = await crewWorld();
    const d = await door(ctx, 'HL-3');
    for (const step of [3, 4]) await send(ctx, CREW, 'DCP-1', { kind: 'step', step, taken: taken(ctx), door: d });
    await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 5, taken: taken(ctx), door: d, reading: 0.5 });
    const text = (ctx.jira.descriptions.get('DCP-1') ?? '').replace(/; due \d{4}-\d{2}-\d{2}/, '; due 2026-12-18');
    const file = join(__dirname, '../android/app/src/debug/assets/job-card-sample.txt');
    if (process.env.UPDATE_CARD) writeFileSync(file, `${text}\n`);
    expect(readFileSync(file, 'utf8')).toBe(`${text}\n`);
    // Step 5 is critical: the card asks the phone for its video, and step 6 waits for the site engineer.
    expect(readCard(text)?.job.next).toBe('0');
    expect(readCard(text)?.steps[4].video).toBe('yes');
  });
});

describe('a critical step\'s video from the phone', () => {
  it('the frames and his words go through the same path: stored, checked, the site engineer told; the card says sent', async () => {
    const ctx = await crewWorld();
    const d = await door(ctx, 'HL-3');
    for (const step of [3, 4]) await send(ctx, CREW, 'DCP-1', { kind: 'step', step, taken: taken(ctx), door: d });
    await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 5, taken: taken(ctx), door: d, reading: 0.5 });
    // Step 6 is locked while step 5 waits for its check.
    const six = await send(ctx, CREW, 'DCP-1', { kind: 'step', step: 6, taken: taken(ctx), door: d, crew: 2, materialQty: 1 });
    expect(six.out.reply).toMatch(/locked/);
    const v = await sendVideoFrames(ctx, CREW, 'DCP-1', 5);
    expect(v).toMatchObject({ done: 'recorded', reply: expect.stringMatching(/^Video of step 5 sent\. Wait for the site engineer to check step 5\./) });
    const rec = (await ctx.store.listRecords('HL-3')).find((r) => r.seq === 5 && !r.superseded)!;
    expect(rec.inspection).toMatchObject({ transcript: 'Gauge held at 100 psi for 15 minutes', report: { status: 'error' } });
    expect(rec.inspection?.frames).toHaveLength(6);
    expect(readCard(ctx.jira.descriptions.get('DCP-1') ?? '')?.steps[4].video).toBe('sent');
    // A second video for the same step is refused in words.
    expect((await sendVideoFrames(ctx, CREW, 'DCP-1', 5)).reply).toMatch(/already sent/);
    // Frames from another crew member, or none, are refused.
    expect((await sendVideoFrames(ctx, 'crew-volt-1', 'DCP-1', 5)).done).toBe('refused');
  });
  it('round-trips the video line and refuses a broken one', () => {
    const b: PhoneBlock = { kind: 'video', id: 'abc12345', step: 5, frames: [1, 2, 3, 4, 5, 6].map((i) => frameName('abc12345', i)), said: 'held at 100 psi' };
    expect(parseBlock(formatBlock(b))).toEqual(b);
    expect(parseBlock('SSF1 video; id abc12345; step 5; frames 0')).toMatch(/no frames/);
    expect(parseBlock('SSF1 video; id abc12345; step 5; frames 7')).toMatch(/no frames/);
  });
});
