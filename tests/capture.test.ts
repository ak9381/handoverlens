// Android capture app: a phone-raised Jira issue (label handoverlens-capture) becomes a punch item.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService } from './helpers';

const cap = { unitId: 'A-12-1204', room: 'Master bath', trade: 'plumbing', text: 'Damp patch at the skirting by the shower', pointX: 0.4, pointY: 0.7 };

async function seeded(demoMode = true) {
  const ctx = makeService();
  await ctx.svc.seedDemo({ accountId: 'akash' }, {});
  await ctx.store.putSettings({ ...(await ctx.store.getSettings()), demoMode, roleMap: { 'qa-phone': 'qa' } });
  const [key] = await ctx.jira.createIssues('HL', 'Task', [{ summary: 'capture', description: 'from the phone' }]);
  return { ...ctx, key };
}

describe('phone capture ingest', () => {
  it('turns a labelled capture into a routed punch item with the photo fingerprinted from the attachment', async () => {
    const { svc, jira, store, key } = await seeded(true);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: cap, photoDataUrl: jpeg('phone') });
    const r = await svc.ingestCapture(key, 'qa-phone');
    expect(r.ok && r.data).toMatchObject({ issueKey: key, woId: 'WO-113' });
    const snag = await store.getSnag(key);
    expect(snag).toMatchObject({ source: 'field', unitId: 'A-12-1204', room: 'Master bath', state: 'raised', pinX: 0.4 });
    expect(snag?.triage).toBeUndefined();
    expect(snag?.photoKey).toMatch(new RegExp(`^${key}/[a-f0-9]{16}$`));
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(false);
  });

  it('queues a capture from someone without a SmartSnagFix role for QA triage (demo mode off)', async () => {
    const { svc, jira, store, key } = await seeded(false);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: cap });
    expect((await svc.ingestCapture(key, 'stranger')).ok).toBe(true);
    expect((await store.getSnag(key))?.triage).toBe('pending');
  });

  it('takes a capture with no trade (the phone no longer asks) as a draft trade from the words, waiting for QA triage', async () => {
    const { svc, jira, store, key } = await seeded(true);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' } });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(true);
    expect(await store.getSnag(key)).toMatchObject({ discipline: 'plumbing', triage: 'pending', source: 'field' });
    const [other] = await jira.createIssues('HL', 'Task', [{ summary: 'capture', description: 'from the phone' }]);
    jira.captures.set(other, { labels: ['handoverlens-capture'], capture: { ...cap, trade: 'roofing' } });
    const r = await svc.ingestCapture(other, 'qa-phone');
    expect(!r.ok && r.error.message).toBe('Unknown trade.');
  });

  it('ignores issues without the label, with an unknown room, or outside the project', async () => {
    const { svc, jira, key } = await seeded(true);
    jira.captures.set(key, { labels: [], capture: cap });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(false);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { ...cap, room: 'Garage' } });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(false);
    expect((await svc.ingestCapture('OTHER-1', 'qa-phone')).ok).toBe(false);
  });

  it('picks up the photo when it arrives after the issue (the phone uploads it second)', async () => {
    const { svc, jira, store, key } = await seeded(true);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: cap });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(true);
    expect((await store.getSnag(key))?.photoKey).toBeUndefined();
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: cap, photoDataUrl: jpeg('late') });
    expect((await svc.fillCapturePhoto(key)).ok).toBe(true);
    expect((await store.getSnag(key))?.photoKey).toMatch(/^HL-\d+\/[a-f0-9]{16}$/);
  });
});
