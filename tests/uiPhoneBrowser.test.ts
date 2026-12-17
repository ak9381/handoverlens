// The phone browser's own logic: the outbox (kept, sent again, stops when the signal is gone), the crop square around
// the pin (Look.java's rule) and the photo read's polling schedule (as the phone's).
import { describe, expect, it } from 'vitest';
import { backoffMs, sendable, cropBox, dataUrlBytes, flush, keptWords, MAX_TRIES, newSendId, retryable, stoppedLine, waitingLine, type Box, type Pending } from '../static/building/src/phoneMath';
import { lookDelay, lookState } from '../static/building/src/phoneMath';
import type { Result } from '../src/core/types';

const memBox = (items: Pending[]): Box & { items: Map<string, Pending> } => {
  const m = new Map(items.map((p) => [p.id, p]));
  return { items: m, all: async () => [...m.values()], put: async (p) => void m.set(p.id, p), del: async (id) => void m.delete(id) };
};
const item = (id: string, at: number): Pending => ({ id, account: 'crew-1', scope: 'portal:DCP-1', name: 'portalRecordStep', payload: { seq: at, clientId: id }, label: `Step ${at}`, at });
const yes: Result<unknown> = { ok: true, data: { status: 'verified' } };
const offline: Result<unknown> = { ok: false, error: { code: 'INTERNAL', message: 'Failed to fetch' } };

const noSignal: Result<unknown> = { ok: false, error: { code: 'INTERNAL', message: 'Failed to fetch', details: { transport: true } } };
const serverDown: Result<unknown> = { ok: false, error: { code: 'UNAVAILABLE', message: 'Jira is not answering.' } };
const refused: Result<unknown> = { ok: false, error: { code: 'VALIDATION', message: 'Take a photo of this step.' } };

describe('the outbox', () => {
  it('sends oldest first and takes out each one answered, yes or a refusal, with the reason', async () => {
    const box = memBox([item('bbbbbbbb2', 2), item('aaaaaaaa1', 1)]);
    const sent: number[] = [];
    const done: string[] = [];
    const x = await flush(box, async (_n, p) => { sent.push(Number(p.seq)); return p.seq === 2 ? refused : yes; }, 0, (p, r) => done.push(`${p.id}:${r.ok ? 'yes' : r.error.message}`));
    expect(sent).toEqual([1, 2]);
    expect(x.left).toBe(0);
    expect(done).toEqual(['aaaaaaaa1:yes', 'bbbbbbbb2:Take a photo of this step.']);
    expect(box.items.size).toBe(0);
  });

  it('no answer at all stops the run: that send counts a try and the rest wait', async () => {
    const box = memBox([item('aaaaaaaa1', 1), item('bbbbbbbb2', 2), item('cccccccc3', 3)]);
    let n = 0;
    const x = await flush(box, async () => (++n === 2 ? noSignal : yes), 1000);
    expect(n).toBe(2);
    expect(x.left).toBe(2);
    expect(box.items.get('bbbbbbbb2')).toMatchObject({ tries: 1, nextAt: 1000 + backoffMs(1) });
    expect(await flush(box, async () => { throw new Error('offline'); }, 1000)).toMatchObject({ left: 2 });
  });

  it('five tries with no good answer: the send stops, kept with its photo, and goes again on wake', async () => {
    const box = memBox([item('aaaaaaaa1', 1)]);
    const done: string[] = [];
    let now = 0;
    let sends = 0;
    for (let i = 0; i < 20; i++) {
      const x = await flush(box, async () => { sends++; return serverDown; }, now, (p) => done.push(p.id));
      if (x.nextAt === undefined) break;
      now = x.nextAt;
    }
    expect(sends).toBe(MAX_TRIES);
    expect(done).toEqual([]);
    expect(box.items.get('aaaaaaaa1')).toMatchObject({ stopped: true, payload: { seq: 1 } });
    // A timer run leaves it; the page opening or the phone coming online sends it again.
    expect(await flush(box, async () => { sends++; return yes; }, now + 60_000)).toEqual({ left: 1 });
    expect(await flush(box, async () => { sends++; return yes; }, now + 60_000, (p) => done.push(p.id), true)).toEqual({ left: 0 });
    expect(done).toEqual(['aaaaaaaa1']);
    expect([backoffMs(1), backoffMs(4)]).toEqual([2000, 16000]);
  });

  it('a CONFLICT (the first send still finishing) is not a try', async () => {
    const box = memBox([item('aaaaaaaa1', 1)]);
    let now = 0;
    for (let i = 0; i < 8; i++) now = (await flush(box, async () => ({ ok: false, error: { code: 'CONFLICT', message: 'still being sent' } }), now)).nextAt ?? now;
    expect(box.items.get('aaaaaaaa1')).toMatchObject({ tries: 0 });
    expect(box.items.get('aaaaaaaa1')?.stopped).toBeUndefined();
  });

  it('sends only this person\'s sends, for a screen open now (never another request\'s)', () => {
    const a = { ...item('aaaaaaaa1', 1), scope: 'portal:DCP-1' };
    expect(sendable(a, 'crew-1', new Set(['portal:DCP-1']))).toBe(true);
    expect(sendable(a, 'crew-2', new Set(['portal:DCP-1']))).toBe(false);
    expect(sendable(a, 'crew-1', new Set(['portal:DCP-2']))).toBe(false);
    expect(sendable(a, 'crew-1', new Set(['portal:DCP-10']))).toBe(false);
  });

  it('a send not due yet is not sent', async () => {
    const box = memBox([{ ...item('aaaaaaaa1', 1), tries: 2, nextAt: 5000 }]);
    let sends = 0;
    expect(await flush(box, async () => { sends++; return yes; }, 4000)).toEqual({ left: 1, nextAt: 5000 });
    expect(sends).toBe(0);
  });

  it('retries only no answer and server failures, never a refusal', () => {
    expect([noSignal, serverDown, { ok: false, error: { code: 'CONFLICT', message: 'still being sent' } } as Result<unknown>].every(retryable)).toBe(true);
    expect(retryable(refused)).toBe(false);
    expect(retryable({ ok: false, error: { code: 'FORBIDDEN_ROLE', message: 'no' } })).toBe(false);
  });

  it('says "Waiting for signal" only when the device is offline', () => {
    expect(waitingLine(2, false)).toBe('Waiting for signal, 2 to send');
    expect(waitingLine(2, true)).toBe('Sending again shortly, 2 to send');
    expect(waitingLine(0, false)).toBe('');
    expect(keptWords('Step 3', true)).not.toMatch(/signal/);
    expect(stoppedLine(1)).toBe('One send did not go through. It goes again when this page opens or the phone is back online.');
    expect(newSendId()).toMatch(/^[a-z0-9]{8,32}$/);
  });
});

describe('crop.jpg around the pin', () => {
  it('is a square of half the short side, kept inside the frame, at most 768 px out', () => {
    expect(cropBox(4000, 3000, 0.5, 0.5)).toEqual({ x: 1250, y: 750, side: 1500, out: 768 });
    expect(cropBox(4000, 3000, 0, 0)).toMatchObject({ x: 0, y: 0 });
    expect(cropBox(4000, 3000, 1, 1)).toMatchObject({ x: 2500, y: 1500 });
    expect(cropBox(640, 480, 0.5, 0.5)).toEqual({ x: 200, y: 120, side: 240, out: 240 });
  });
  it('counts the bytes of a data URL', () => {
    expect(dataUrlBytes(`data:image/jpeg;base64,${btoa('abcd')}`)).toBe(4);
    expect(dataUrlBytes(`data:image/jpeg;base64,${btoa('abcde')}`)).toBe(5);
  });
});

describe('the photo read polling', () => {
  it('first at 4 s, every 3 s to 30 s, every 6 s to 60 s, then stops', () => {
    expect(lookDelay(0)).toBe(4000);
    expect(lookDelay(4000)).toBe(3000);
    expect(lookDelay(31_000)).toBe(6000);
    expect(lookDelay(60_000)).toBe(-1);
    let t = 0;
    let polls = 0;
    for (let d = lookDelay(t); d > 0; d = lookDelay(t)) { t += d; polls++; }
    expect(polls).toBeLessThanOrEqual(15);
  });
  it('measures staleness on the page clock from when it first saw the read waiting, never look.at', () => {
    const l = { round: 1, seen: '', trade: '', hazard: false, question: null, answers: [], status: 'pending' as const, model: '', at: '1999-01-01T00:00:00.000Z' };
    expect(lookState(null, 0)).toBe('pending');
    expect(lookState(l, 10_000)).toBe('pending');
    expect(lookState(l, 61_000)).toBe('error');
    expect(lookState(null, 61_000)).toBe('error');
    expect(lookState({ ...l, status: 'ready' }, 99_000)).toBe('ready');
  });
});
