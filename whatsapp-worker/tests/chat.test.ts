import { describe, expect, it } from 'vitest';
import { command, handleMessage, MAX_FORWARD_BYTES, parseNumber, plain, TEXT, type ChatState } from '../src/chat';
import { deps, fakeHoldpoint, fakeMedia, image, JPEG, membrane, other, PHONE, ponding, socket, text } from './helpers';

const state = async (d: ReturnType<typeof deps>) => JSON.parse(d.mem.map.get(`chat:${PHONE}`) ?? 'null') as ChatState | null;
const all = (r: string[]) => r.join('\n');

describe('parseNumber', () => {
  it.each([
    ['2', 2],
    ['2 guys', 2],
    ['1.4 gal', 1.4],
    ['1,4', 1.4],
    ['about 1.4', 1.4],
    ['.5', 0.5],
    ['1,000', 1000],
    ['two', 2],
    ['Three of us', 3],
  ])('%s -> %s', (t, v) => expect(parseNumber(t)).toBe(v));
  it.each(['', 'lots', '2 or 3', '-2', '1,2,3', 'one or two'])('%s -> undefined', (t) => expect(parseNumber(t)).toBeUndefined());
});

describe('command and house style', () => {
  it('reads commands leniently', () => {
    expect(command(' Hi ')).toBe('list');
    expect(command('LIST')).toBe('list');
    expect(command('next')).toBe('next');
    expect(command('other')).toBe('skip');
    expect(command('done.')).toBe('done');
    expect(command('help!')).toBe('help');
    expect(command('2')).toBeUndefined();
  });
  it('never sends em or en dashes or the word snag', () => {
    expect(plain('Apply membrane \u2014 two coats \u2013 cure')).toBe('Apply membrane, two coats, cure');
    expect(plain('This snag has 2 snags')).toBe('This punch item has 2 punch items');
  });
});

describe('conversation', () => {
  it('happy path: hi, photo, crew, material, door code, saved, next step', async () => {
    const d = deps();
    const r1 = await handleMessage(text('hi'), d);
    expect(all(r1)).toContain('Hi Sample Crew A. Your open punch items:');
    expect(all(r1)).toContain('1. HL-19, Unit 1302 Kitchen, step 6 Apply membrane (3 of 8 left)');
    expect(all(r1)).toContain('HL-19, Unit 1302 Kitchen\nStep 6: Apply membrane. Two coats, full cure between.\nSend a photo.');
    expect((await state(d))?.stage).toBe('awaiting_photo');

    const photo = image();
    expect(await handleMessage(photo, d)).toEqual(['Crew on this step? (allowance 2)']);
    expect(await handleMessage(text('2 guys'), d)).toEqual(['Membrane used in gal? (allowance 1.5)']);
    expect(await handleMessage(text('1,4'), d)).toEqual(['Door code for unit 1302?']);
    const r5 = await handleMessage(text('4471'), d);
    expect(r5[0]).toBe('Saved step 6. Next: step 7 Ponding test. Record its 30 second video in the SmartSnagFix app.');
    expect(r5[1]).toBe('Send a photo for step 7 when ready.');

    expect(d.hp.records).toHaveLength(1);
    const rec = d.hp.records[0]!;
    expect(rec).toMatchObject({ phone: PHONE, issueKey: 'HL-19', seq: 6, crew: 2, materialQty: 1.4, doorCode: '4471', waMessageId: photo.id, sentAt: '2026-12-08T14:14:00.000Z' });
    expect(rec.photo.mime).toBe('image/jpeg');
    expect(rec.photo.base64).toBe(btoa(String.fromCharCode(...JPEG)));
    expect(rec.photo.sha256).toMatch(/^[0-9a-f]{64}$/);
    const s = await state(d);
    expect(s?.stage).toBe('awaiting_photo');
    expect(s?.items[s.current]?.step.seq).toBe(7);
    expect(d.mem.ttls.get(`chat:${PHONE}`)).toBe(86_400);
  });

  it('a step with no questions is saved straight from the photo', async () => {
    const d = deps(fakeHoldpoint([ponding()]));
    await handleMessage(text('hello'), d);
    const r = await handleMessage(image(), d);
    expect(r[0]).toBe('Saved step 7.');
    expect(d.hp.records[0]).not.toHaveProperty('crew');
    expect(await state(d)).toBeNull();
  });

  it('over the allowance: the flag text comes from SmartSnagFix, not from here', async () => {
    const d = deps();
    await handleMessage(text('hi'), d);
    await handleMessage(image(), d);
    await handleMessage(text('5'), d);
    await handleMessage(text('1.5'), d);
    const r = await handleMessage(text('4471'), d);
    expect(r[0]).toContain('Crew 5 is over the allowance of 2, flagged for an engineer.');
    expect(d.hp.records[0]!.crew).toBe(5);
  });

  it('a refusal from the gate is passed on and the step starts over', async () => {
    const hp = fakeHoldpoint();
    hp.api.recordStep = async () => ({ ok: false, message: 'Refused: this photo was already used on step 5.' });
    const d = deps(hp);
    await handleMessage(text('hi'), d);
    await handleMessage(image(), d);
    await handleMessage(text('2'), d);
    await handleMessage(text('1'), d);
    expect(await handleMessage(text('4471'), d)).toEqual(['Refused: this photo was already used on step 5.']);
    expect((await state(d))?.stage).toBe('awaiting_photo');
  });

  it('unknown phone: polite refusal, nothing stored', async () => {
    const d = deps();
    expect(await handleMessage(text('hi', '447700900123'), d)).toEqual([TEXT.unknownPhone]);
    expect(d.mem.map.has('chat:447700900123')).toBe(false);
    expect(d.hp.records).toHaveLength(0);
  });

  it('"done" never closes anything', async () => {
    const d = deps();
    await handleMessage(text('hi'), d);
    expect(await handleMessage(text('done'), d)).toEqual(['Done needs every step. 3 of 8 left on HL-19.']);
    expect(d.hp.records).toHaveLength(0);
    expect((await state(d))?.stage).toBe('awaiting_photo');
  });

  it('garbage numbers: one re-ask with the allowance, then the step starts over', async () => {
    const d = deps();
    await handleMessage(text('hi'), d);
    await handleMessage(image(), d);
    expect(await handleMessage(text('a few'), d)).toEqual(['Please send the crew count as a number, like 2. Allowance 2.']);
    expect(await handleMessage(text('2.5'), d)).toEqual(['I could not read that. Step 6 is not saved. Send the photo again when ready, or reply help.']);
    expect((await state(d))?.stage).toBe('awaiting_photo');
    expect((await state(d))?.photo).toBeUndefined();
  });

  it('out of range material re-asks with the allowance, then accepts a good answer', async () => {
    const d = deps();
    await handleMessage(text('hi'), d);
    await handleMessage(image(), d);
    await handleMessage(text('2'), d);
    expect(await handleMessage(text('999999'), d)).toEqual(['Please send the membrane used in gal as a number, like 1.5. Allowance 1.5.']);
    expect(await handleMessage(text('1.4 gal'), d)).toEqual(['Door code for unit 1302?']);
  });

  it('a replayed waMessageId gets no reply and records nothing twice', async () => {
    const d = deps(fakeHoldpoint([ponding()]));
    await handleMessage(text('hi'), d);
    const photo = image();
    expect(await handleMessage(photo, d)).toHaveLength(1);
    expect(await handleMessage(photo, d)).toEqual([]);
    expect(d.hp.records).toHaveLength(1);
  });

  it('a new photo while answering crew asks to restart the step', async () => {
    const d = deps();
    await handleMessage(text('hi'), d);
    await handleMessage(image('111'), d);
    expect(await handleMessage(image('222'), d)).toEqual(['Use this new photo for step 6? yes/no']);
    expect(await handleMessage(text('no'), d)).toEqual(['Crew on this step? (allowance 2)']);
    expect((await state(d))?.photo?.mediaId).toBe('111');
    await handleMessage(text('2'), d);
    expect(await handleMessage(image('333'), d)).toEqual(['Use this new photo for step 6? yes/no']);
    expect(await handleMessage(text('maybe'), d)).toEqual(['Reply yes or no. Use this new photo for step 6?']);
    expect(await handleMessage(text('yes'), d)).toEqual(['Crew on this step? (allowance 2)']);
    const s = await state(d);
    expect(s?.photo?.mediaId).toBe('333');
    expect(s?.crew).toBeUndefined();
  });

  it('a photo as the first message is kept and confirmed', async () => {
    const d = deps(fakeHoldpoint([ponding()]));
    const r = await handleMessage(image('555'), d);
    expect(all(r)).toContain('Use this photo for step 7? yes/no');
    const saved = await handleMessage(text('yes'), d);
    expect(saved[0]).toBe('Saved step 7.');
    expect(d.m.calls).toEqual(['555']);
  });

  it('next, skip and picking by number', async () => {
    const d = deps();
    await handleMessage(text('hi'), d);
    expect(all(await handleMessage(text('next'), d))).toContain('HL-23, Unit 1305 Bedroom\nStep 2: Chase wall.');
    const skip = all(await handleMessage(text('skip'), d));
    expect(skip).toContain('Reply a number from 1 to 2.');
    expect(await handleMessage(text('7'), d)).toEqual(['Pick the punch item first: reply a number from 1 to 2.']);
    expect(all(await handleMessage(text('1'), d))).toContain('Step 6: Apply membrane.');
    expect(all(await handleMessage(text('2'), d))).toContain('Step 2: Chase wall.');
  });

  it('after the last step of an item, the next punch item is offered', async () => {
    const d = deps(fakeHoldpoint([ponding(), socket()]));
    await handleMessage(text('hi'), d);
    const r = await handleMessage(image(), d);
    expect(r[0]).toBe('Saved step 7.');
    expect(r[1]).toContain('Next punch item:\nHL-23, Unit 1305 Bedroom');
  });

  it('help, unsupported types, files and stray text', async () => {
    const d = deps();
    expect(all(await handleMessage(text('help'), d))).toContain('done: what is left');
    expect(await handleMessage(other('audio'), d)).toEqual([TEXT.unsupported]);
    expect(await handleMessage(other('document'), d)).toEqual([TEXT.document]);
    await handleMessage(text('hi'), d);
    expect(await handleMessage(text('what now'), d)).toEqual(['Send a photo of step 6 on HL-19. Or reply help.']);
  });

  it('SmartSnagFix down at submit: clear reply, and the message stays unseen so a redelivery is processed', async () => {
    const hp = fakeHoldpoint([ponding()]);
    const record = hp.api.recordStep;
    hp.api.recordStep = async () => {
      throw new Error('holdpoint 502');
    };
    const d = deps(hp);
    await handleMessage(text('hi'), d);
    const photo = image();
    expect(await handleMessage(photo, d)).toEqual([TEXT.notReachable]);
    expect(TEXT.notReachable).toMatch(/^Something went wrong, send/);
    expect(d.mem.map.has(`seen:${photo.id}`)).toBe(false);
    // SmartSnagFix is back; the same message comes again and is recorded once, then marked seen.
    hp.api.recordStep = record;
    expect(await handleMessage(photo, d)).toHaveLength(1);
    expect(d.hp.records).toHaveLength(1);
    expect(d.mem.map.has(`seen:${photo.id}`)).toBe(true);
    expect(await handleMessage(photo, d)).toEqual([]);
  });

  it('a message whose handling throws is not marked seen', async () => {
    const d = deps();
    d.store.get = async (k) => {
      if (k.startsWith('chat:')) throw new Error('kv down');
      return d.mem.map.get(k) ?? null;
    };
    const m = text('hi');
    await expect(handleMessage(m, d)).rejects.toThrow('kv down');
    expect(d.mem.map.has(`seen:${m.id}`)).toBe(false);
  });

  it('a photo too big for Forge is refused before sending', async () => {
    const d = deps(fakeHoldpoint([ponding()]), fakeMedia({ bytes: new Uint8Array(MAX_FORWARD_BYTES + 1), mime: 'image/jpeg' }));
    await handleMessage(text('hi'), d);
    expect(await handleMessage(image(), d)).toEqual([TEXT.mediaSize]);
    expect(d.hp.records).toHaveLength(0);
  });

  it('a photo whose download does not match Meta\'s sha256 is not forwarded', async () => {
    const d = deps(fakeHoldpoint([ponding()]));
    await handleMessage(text('hi'), d);
    const photo = { ...image(), sha256b64: 'AAAA' } as ReturnType<typeof image>;
    expect(await handleMessage(photo, d)).toEqual([TEXT.mediaFetch]);
    expect(d.hp.records).toHaveLength(0);
  });

  it('every reply is free of dashes and the word snag', async () => {
    const hp = fakeHoldpoint([{ ...membrane(), step: { ...membrane().step, instruction: 'Two coats \u2014 cure between' } }]);
    const d = deps(hp);
    const r = all(await handleMessage(text('hi'), d));
    expect(r).not.toMatch(/[\u2013\u2014]/);
    expect(r).not.toMatch(/snag/i);
  });
});
