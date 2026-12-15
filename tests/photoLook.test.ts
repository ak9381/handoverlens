// Photo read, the Forge side: the capture trigger starts round 1 once a picture lands (the phone's crop first), the
// comment trigger runs rounds 2 and 3 on "SmartSnagFix answer:", handoverlens.look holds every state, and no failure
// ever blocks or breaks the capture. The Worker side is tests/lookWorker.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeJira, MemoryStore } from '../src/service/memory';
import { PhotoLookDesk } from '../src/service/photoLook';
import { answerOf, canAnswer, LOOK_PROPERTY, lookDiscipline, lookLine, lookSettled, shouldStartLook, type LookReply, type PhotoLook } from '../src/core/look';
import type { LookCall } from '../src/service/ports';
import { ADMIN, freshSite, site } from './evals/harness';
import { jpeg } from './helpers';

const reply = (over: Partial<LookReply> = {}): LookReply => ({ seen: 'A brown stain on the ceiling.', trade: 'mold-water', hazard: false, question: 'Is it wet now?', confidence: 0.7, model: '@cf/google/gemma-4-26b-a4b-it', ...over });
type Looker = { calls: LookCall[]; next: (LookReply | { error: string; status?: number } | Error)[]; look(i: LookCall): Promise<LookReply | { error: string; status?: number }> };
const looker = (...next: Looker['next']): Looker => ({
  calls: [],
  next,
  async look(i) {
    this.calls.push(i);
    const r = this.next.shift() ?? reply();
    if (r instanceof Error) throw r;
    return r;
  },
});

let t = Date.parse('2026-12-15T10:00:00.000Z');
const now = () => new Date((t += 1000)).toISOString();
function setup(l: Looker, cap: Partial<{ crop: boolean; frame: boolean; labels: string[]; recheckOf: string }> = { frame: true }) {
  const jira = new FakeJira('HL');
  jira.issues.set('HL-61', { summary: 'stain', description: 'stain by the window', status: 'To Do' });
  jira.captures.set('HL-61', {
    labels: cap.labels ?? ['handoverlens-capture'],
    capture: { unitId: 'u1', room: 'Bedroom 2', text: 'stain by the window', pointX: 0.4, pointY: 0.3, ...(cap.recheckOf ? { recheckOf: cap.recheckOf } : {}) },
    ...(cap.frame ? { photoDataUrl: jpeg('frame') } : {}),
    ...(cap.crop ? { cropDataUrl: jpeg('crop') } : {}),
  });
  const desk = new PhotoLookDesk({ jira, looker: l, now, log: () => undefined });
  const prop = () => jira.properties.get(`HL-61/${LOOK_PROPERTY}`) as PhotoLook | undefined;
  const answer = async (text: string, id = String(jira.peopleComments.size + 1)) => {
    jira.peopleComments.set(id, { issueKey: 'HL-61', text, author: 'eng-1' });
    return desk.onComment('HL-61', id);
  };
  return { jira, desk, prop, answer };
}

describe('photo read rules', () => {
  it('answers start with the prefix; the triage discipline puts water first', () => {
    expect(answerOf('SmartSnagFix answer: yes, dripping')).toBe('yes, dripping');
    expect(answerOf('smartsnagfix ANSWER:  no')).toBe('no');
    expect(answerOf('SmartSnagFix answer:   ')).toBeUndefined();
    expect(answerOf('Looks wet to me')).toBeUndefined();
    expect(lookDiscipline('mold-water')).toBe('plumbing');
    expect(lookDiscipline('drywall-painter')).toBe('architectural');
    expect(lookDiscipline('electrician')).toBe('electrical');
    expect(lookDiscipline('wizard')).toBeUndefined();
  });

  it('starts once, again after a lost pending, and retries an error once', () => {
    const base: PhotoLook = { round: 1, seen: '', trade: '', hazard: false, question: null, answers: [], status: 'pending', model: '', at: '2026-12-15T10:00:00.000Z', tries: 1 };
    const at = Date.parse(base.at);
    expect(shouldStartLook(undefined, at)).toBe(true);
    expect(shouldStartLook(base, at + 30_000)).toBe(false);
    expect(shouldStartLook(base, at + 91_000)).toBe(true);
    expect(shouldStartLook({ ...base, status: 'error' }, at)).toBe(true);
    expect(shouldStartLook({ ...base, status: 'error', tries: 2 }, at)).toBe(false);
    expect(shouldStartLook({ ...base, status: 'ready' }, at)).toBe(false);
    expect(shouldStartLook({ ...base, status: 'error', round: 2 }, at)).toBe(false);
    expect(canAnswer({ ...base, status: 'ready', question: 'Wet?' })).toBe(true);
    expect(canAnswer({ ...base, status: 'ready', question: 'Wet?', round: 3 })).toBe(false);
    expect(lookSettled({ ...base, status: 'ready', question: null })).toBe(true);
    expect(lookLine('HL-61', { ...base, status: 'ready', seen: 'A stain.', trade: 'mold-water', question: 'Wet now?' })).toBe('HL-61: A stain. Mold and water damage. Wet now?');
    expect(lookLine('HL-61', base)).toBe('HL-61: Reading the photo');
  });
});

describe('round 1 (capture trigger)', () => {
  beforeEach(() => void (t = Date.parse('2026-12-15T10:00:00.000Z')));

  it('the frame alone: the Worker gets the frame and the pin, and the property goes pending then ready', async () => {
    const l = looker();
    const { desk, prop, jira } = setup(l);
    const seen: (string | undefined)[] = [];
    const set = jira.setIssueProperty.bind(jira);
    jira.setIssueProperty = async (k, p, v) => { seen.push((v as PhotoLook).status); return set(k, p, v); };
    await desk.onCapture('HL-61');
    expect(seen).toEqual(['pending', 'ready']);
    expect(l.calls[0]).toEqual({ frame: jpeg('frame'), pin: { x: 0.4, y: 0.3 }, words: 'stain by the window', room: 'Bedroom 2' });
    expect(prop()).toMatchObject({ round: 1, status: 'ready', seen: 'A brown stain on the ceiling.', trade: 'mold-water', question: 'Is it wet now?', answers: [], from: 'frame', model: '@cf/google/gemma-4-26b-a4b-it' });
  });

  it("the phone's crop lands first: the read starts on the crop alone and the frame that follows does not start it again", async () => {
    const l = looker();
    const { desk, prop, jira } = setup(l, { crop: true });
    await desk.onCapture('HL-61');
    expect(l.calls[0]).toEqual({ crop: jpeg('crop'), words: 'stain by the window', room: 'Bedroom 2' });
    jira.captures.get('HL-61')!.photoDataUrl = jpeg('frame');
    await desk.onCapture('HL-61');
    expect(l.calls).toHaveLength(1);
    expect(prop()?.from).toBe('crop');
  });

  it('no picture yet, not a capture, or a re-check: nothing is read and nothing is written', async () => {
    for (const cap of [{ frame: false }, { frame: true, labels: [] }, { frame: true, recheckOf: 'HL-3' }]) {
      const l = looker();
      const { desk, prop } = setup(l, cap);
      expect(await desk.onCapture('HL-61')).toBeUndefined();
      expect(l.calls).toHaveLength(0);
      expect(prop()).toBeUndefined();
    }
  });

  it('a failure is retried at once, then saved as error; the next event retries once more, then it stops', async () => {
    const l = looker({ error: 'busy', status: 502 }, { error: 'busy', status: 502 });
    const { desk, prop } = setup(l);
    await desk.onCapture('HL-61');
    expect(l.calls).toHaveLength(2);
    expect(prop()).toMatchObject({ status: 'error', error: 'busy', tries: 1, seen: '' });
    await desk.onCapture('HL-61');
    expect(prop()).toMatchObject({ status: 'ready', tries: 2 });
    l.next.push({ error: 'busy' });
    await desk.onCapture('HL-61');
    expect(l.calls).toHaveLength(3);
  });

  it('a read still running at the trigger deadline is saved as error, never left pending, and the next event retries it (audit #4)', async () => {
    const jira = setup(looker()).jira;
    const hang = { calls: 0, look: () => (hang.calls++, new Promise<LookReply>(() => undefined)) };
    const slow = new PhotoLookDesk({ jira, looker: hang, now, log: () => undefined, deadlineMs: Date.now() + 30 });
    await expect(slow.onCapture('HL-61')).resolves.toMatchObject({ status: 'error', error: 'The photo read took too long.', tries: 1 });
    expect(hang.calls).toBe(1);
    const next = new PhotoLookDesk({ jira, looker: looker(), now, log: () => undefined, deadlineMs: Date.now() + 5000 });
    await expect(next.onCapture('HL-61')).resolves.toMatchObject({ status: 'ready', tries: 2 });
  });

  it('the daily cap (429) is not retried at once; a thrown error and a Jira refusal never throw out of the trigger', async () => {
    const l = looker({ error: 'used up', status: 429 });
    const { desk, prop, jira } = setup(l);
    await desk.onCapture('HL-61');
    expect(l.calls).toHaveLength(1);
    expect(prop()?.status).toBe('error');
    const boom = setup(looker(new Error('network down'), new Error('network down')));
    await expect(boom.desk.onCapture('HL-61')).resolves.toMatchObject({ status: 'error' });
    jira.setIssueProperty = async () => { throw new Error('Jira property write failed (403)'); };
    jira.properties.clear();
    await expect(desk.onCapture('HL-61')).resolves.toBeUndefined();
  });
});

describe('rounds 2 and 3 (comment trigger)', () => {
  it('an answer runs the next round with text only, keeps every answer, and round 3 never asks again', async () => {
    const l = looker(reply(), reply({ question: 'Is it spreading?' }), reply({ question: 'Anything else?', hazard: true }));
    const { desk, prop, answer } = setup(l);
    await desk.onCapture('HL-61');
    await answer('SmartSnagFix answer: yes, damp');
    expect(l.calls[1]).toEqual({ words: 'stain by the window', room: 'Bedroom 2', seen: 'A brown stain on the ceiling.', history: [{ q: 'Is it wet now?', a: 'yes, damp' }] });
    expect(prop()).toMatchObject({ round: 2, status: 'ready', question: 'Is it spreading?' });
    await answer('SmartSnagFix answer: a little');
    expect(prop()).toMatchObject({ round: 3, status: 'ready', question: null, hazard: true, answers: [{ q: 'Is it wet now?', a: 'yes, damp' }, { q: 'Is it spreading?', a: 'a little' }] });
    expect(lookSettled(prop())).toBe(true);
    await answer('SmartSnagFix answer: more');
    expect(l.calls).toHaveLength(3);
  });

  it('a plain comment, an unknown comment, or no open question does nothing', async () => {
    const l = looker(reply({ question: null }));
    const { desk, prop, answer } = setup(l);
    expect(await answer('SmartSnagFix answer: early')).toBeUndefined();
    await desk.onCapture('HL-61');
    expect(await answer('SmartSnagFix answer: yes')).toBeUndefined();
    expect(await desk.onComment('HL-61', 'nope')).toBeUndefined();
    expect(l.calls).toHaveLength(1);
    expect(prop()?.round).toBe(1);
  });

  it('a failed round keeps the earlier reading on screen, with status error and the answer kept', async () => {
    const l = looker(reply(), { error: 'busy', status: 502 }, { error: 'busy', status: 502 });
    const { desk, prop, answer } = setup(l);
    await desk.onCapture('HL-61');
    await answer('SmartSnagFix answer: dry');
    expect(prop()).toMatchObject({ round: 2, status: 'error', seen: 'A brown stain on the ceiling.', answers: [{ q: 'Is it wet now?', a: 'dry' }] });
  });
});

// The trigger itself (src/index.ts), with the Forge adapters swapped for the in-memory ones.
const fake = vi.hoisted(() => ({ next: [] as unknown[], calls: [] as unknown[] }));
vi.mock('../src/forge/photoLooker', () => ({
  ForgePhotoLooker: class {
    async look(i: unknown) {
      fake.calls.push(i);
      return fake.next.shift() ?? { seen: 'Exposed wires in an open box.', trade: 'electrician', hazard: true, question: 'Is the power on?', confidence: 0.9, model: 'gemma' };
    }
  },
}));

describe('captureCreated', () => {
  it('a phone capture is saved first, then read; a comment answers it; the panel and the triage prefill show it', async () => {
    const app = await import('../src/index');
    await freshSite();
    const unit = (await site.store.listUnits())[0];
    const [key] = await site.jira.createIssues('HL', 'Task', [{ summary: 'wires', description: 'wires out of the wall' }]);
    site.jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { unitId: unit.unitId, room: unit.rooms[0], trade: '', text: 'wires out of the wall', pointX: 0.5, pointY: 0.5 }, photoDataUrl: jpeg('wires') });
    fake.calls.length = 0;
    await app.captureCreated({ issue: { key }, atlassianId: ADMIN });
    expect(await site.store.getSnag(key)).toMatchObject({ triage: 'pending', source: 'field' });
    expect(fake.calls).toHaveLength(1);
    expect(await site.jira.getIssueProperty(key, LOOK_PROPERTY)).toMatchObject({ status: 'ready', trade: 'electrician', hazard: true });
    // The photo lands as an update: already read, so not again.
    await app.captureCreated({ issue: { key }, atlassianId: ADMIN });
    expect(fake.calls).toHaveLength(1);
    // The phone's answer comment: round 2.
    site.jira.peopleComments.set('501', { issueKey: key, text: 'SmartSnagFix answer: yes, the light switch works', author: ADMIN });
    fake.next.push({ seen: 'Exposed live wires in an open box.', trade: 'electrician', hazard: true, question: null, confidence: 0.9, model: 'gemma' });
    await app.captureCreated({ issue: { key }, comment: { id: 501 }, atlassianId: ADMIN });
    expect(await site.jira.getIssueProperty(key, LOOK_PROPERTY)).toMatchObject({ round: 2, status: 'ready', question: null, answers: [{ q: 'Is the power on?', a: 'yes, the light switch works' }] });
    // The panel shows it to the site team (and so the triage card's prefill: electrical, urgent).
    const chain = await new (await import('../src/service/service')).HandoverService({ store: site.store, jira: site.jira, confluence: site.confluence }).getSnagChain({ accountId: ADMIN }, { issueKey: key });
    expect(chain.ok && chain.data.look).toMatchObject({ seen: 'Exposed live wires in an open box.', trade: 'electrician' });
  });

  it('PHOTO_LOOK=off reads nothing; the capture is still saved', async () => {
    const app = await import('../src/index');
    await freshSite();
    const unit = (await site.store.listUnits())[0];
    const [key] = await site.jira.createIssues('HL', 'Task', [{ summary: 'x', description: 'crack in tile' }]);
    site.jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { unitId: unit.unitId, room: unit.rooms[0], trade: '', text: 'crack in tile' }, photoDataUrl: jpeg('t') });
    fake.calls.length = 0;
    process.env.PHOTO_LOOK = 'off';
    try {
      await app.captureCreated({ issue: { key }, atlassianId: ADMIN });
    } finally {
      delete process.env.PHOTO_LOOK;
    }
    expect(await site.store.getSnag(key)).toBeTruthy();
    expect(fake.calls).toHaveLength(0);
    expect(await site.jira.getIssueProperty(key, LOOK_PROPERTY)).toBeUndefined();
  });
});

describe('two trigger runs at once (live 15 Dec: HL-62 asked "the ceiling", stored "the area")', () => {
  beforeEach(() => void (t = Date.parse('2026-12-15T10:00:00.000Z')));

  it('one round 1 read: the question the phone shows is the one paired with its answer', async () => {
    const l = looker(reply({ question: 'Is the ceiling currently wet to the touch?' }), reply({ question: 'Is the area currently wet to the touch?' }), reply({ question: 'Is the water actively dripping from the ceiling?' }));
    const { jira } = setup(l, { crop: true });
    const store = new MemoryStore();
    const desk = new PhotoLookDesk({ jira, looker: l, now, log: () => undefined, claim: (k, v) => store.claimMeta(k, v) });
    await Promise.all([desk.onCapture('HL-61'), desk.onCapture('HL-61')]);
    expect(l.calls).toHaveLength(1);
    const shown = (jira.properties.get(`HL-61/${LOOK_PROPERTY}`) as PhotoLook).question;
    expect(shown).toBe('Is the ceiling currently wet to the touch?');
    jira.peopleComments.set('c1', { issueKey: 'HL-61', text: 'SmartSnagFix answer: Yes, it is wet to the touch.', author: 'eng-1' });
    // The comment trigger can run twice for one comment too: one round 2.
    await Promise.all([desk.onComment('HL-61', 'c1'), desk.onComment('HL-61', 'c1')]);
    expect(l.calls).toHaveLength(2);
    expect(jira.properties.get(`HL-61/${LOOK_PROPERTY}`)).toMatchObject({ round: 2, answers: [{ q: shown, a: 'Yes, it is wet to the touch.' }], question: 'Is the area currently wet to the touch?' });
  });
});
