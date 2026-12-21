// Lane G (G4): Belle, Hermes and Archie each have work behind their mark: the daily nudge, the WhatsApp webtrigger and
// the Teamwork Graph push each log one hop on the item, so the Agents lens draws them.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HandoverService } from '../src/service/service';
import { WhatsAppDesk } from '../src/service/whatsapp';
import { FakeConfluence, FakeGraph, FakeJira, MemoryStore } from '../src/service/memory';
import { CONNECTION_KEY } from '../src/service/graphSync';
import { hopsKey, type Hop } from '../src/core/hops';
import { doorCode } from '../src/core/proof';

const me = { accountId: 'akash' };

describe('Belle, Hermes and Archie log their hops', () => {
  it('Belle: the daily nudge on a late item is one hop, the newest, however many days it runs', async () => {
    let t = Date.parse('2026-12-06T06:00:00.000Z');
    const store = new MemoryStore();
    const svc = new HandoverService({ store, jira: new FakeJira('HL'), confluence: new FakeConfluence(), now: () => new Date((t += 1000)).toISOString() });
    await svc.seedDemo(me, {});
    const sn = (await store.listSnags()).find((s) => s.state !== 'closed' && s.state !== 'signed' && s.triage !== 'pending' && s.woId)!;
    await store.putSnag({ ...sn, portalRequestKey: 'DCP-9' });
    await store.deleteMeta(hopsKey(sn.issueKey));
    t += 400 * 86_400_000;
    await svc.nudgeOverdue();
    t += 86_400_000;
    await svc.nudgeOverdue();
    const log = (await store.getMeta<Hop[]>(hopsKey(sn.issueKey)))!;
    expect(log.filter((h) => h.agent === 'belle')).toHaveLength(1);
    expect(log[log.length - 1]).toMatchObject({ agent: 'belle', started: { kind: 'schedule' }, ranOn: 'forge' });
    expect(log[log.length - 1].out!.text).toMatch(/^Reminded the crew: \d+ days late$/);
  });

  it('Hermes: a step sent on WhatsApp is his hop, started by the webtrigger, with the step and its photo', async () => {
    let t = Date.parse('2026-12-06T06:00:00.000Z');
    const store = new MemoryStore();
    const desk = new WhatsAppDesk({ store, jira: new FakeJira('HL'), confluence: new FakeConfluence(), now: () => new Date((t += 1000)).toISOString() });
    await desk.seedDemo(me, {});
    await store.deleteMeta(hopsKey('HL-3'));
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9, 8, 7]);
    const sn = (await store.getSnag('HL-3'))!;
    const code = await doorCode((await store.getMeta<string>('doorSecret'))!, (await store.getSettings()).projectKey ?? '', sn.unitId);
    const r = await desk.whatsappRecordStep({ phone: '15555550100', issueKey: 'HL-3', seq: 3, photo: { base64: bytes.toString('base64'), mime: 'image/jpeg', sha256: createHash('sha256').update(bytes).digest('hex') }, sentAt: new Date(t).toISOString(), doorCode: code, waMessageId: 'wamid.H' });
    expect(r.ok).toBe(true);
    const h = (await store.getMeta<Hop[]>(hopsKey('HL-3')))!.find((x) => x.agent === 'hermes')!;
    expect(h).toMatchObject({ started: { kind: 'webtrigger' }, in: { step: 'Step 3' }, out: { text: 'Filed step 3 on HL-3 from WhatsApp' } });
    expect(h.in!.frames).toHaveLength(1);
  });

  it('Archie: a chain write pushed to Teamwork Graph is one hop per item, never repeated, and never an agent note on the record', async () => {
    let t = Date.parse('2026-12-06T06:00:00.000Z');
    const store = new MemoryStore();
    const svc = new HandoverService({ store, jira: new FakeJira('HL'), confluence: new FakeConfluence(), graph: new FakeGraph(), now: () => new Date((t += 1000)).toISOString() });
    await svc.seedDemo(me, {});
    await store.putMeta(CONNECTION_KEY, { connectionId: 'conn-1', at: new Date(t).toISOString() });
    await store.deleteMeta(hopsKey('HL-3'));
    await svc.publishGate('HL-3');
    await svc.publishGate('HL-3');
    const log = (await store.getMeta<Hop[]>(hopsKey('HL-3')))!;
    expect(log).toEqual([expect.objectContaining({ agent: 'archie', ranOn: 'forge', out: { text: 'Filed HL-3 in Teamwork Graph' } })]);
    const { agentNotes } = await import('../src/service/graphSync');
    expect(agentNotes(log)).toEqual([]);
    // Not connected: no push, no hop.
    await store.deleteMeta(CONNECTION_KEY);
    await store.deleteMeta(hopsKey('HL-3'));
    await svc.publishGate('HL-3');
    expect(await store.getMeta(hopsKey('HL-3'))).toBeUndefined();
  });
});
