// Android capture app: a phone-raised Jira issue (label handoverlens-capture) becomes a punch item.
import { describe, expect, it } from 'vitest';
import { cameBack, jpeg, makeService } from './helpers';

const cap = { unitId: 'A-12-1204', room: 'Master bath', trade: 'plumbing', text: 'Damp patch at the skirting by the shower', pointX: 0.4, pointY: 0.7 };

async function seeded(demoMode = true) {
  const ctx = makeService();
  await ctx.svc.seedDemo({ accountId: 'akash' }, {});
  await ctx.store.putSettings({ ...(await ctx.store.getSettings()), demoMode, roleMap: { 'qa-phone': 'qa' } });
  const [key] = await ctx.jira.createIssues('HL', 'Task', [{ summary: 'capture', description: 'from the phone' }]);
  return { ...ctx, key };
}

describe('two trigger runs for one capture (live 15 Dec: HL-62 got its triage notice twice, 0.8 s apart)', () => {
  const told = (ctx: Awaited<ReturnType<typeof seeded>>) => ctx.jira.issueComments.filter((c) => c.issueKey === ctx.key && /It waits on/.test(c.text)).length;

  it('issue created and issue updated at once: one punch item, one raised row, one notice', async () => {
    const ctx = await seeded(true);
    ctx.jira.captures.set(ctx.key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' }, photoDataUrl: jpeg('phone') });
    const runs = await Promise.all([ctx.svc.ingestCapture(ctx.key, 'qa-phone'), ctx.svc.ingestCapture(ctx.key, 'qa-phone')]);
    expect(runs.filter((r) => r.ok)).toHaveLength(1);
    expect(runs.find((r) => !r.ok)).toMatchObject({ error: { code: 'INVALID_STATE' } });
    expect((await ctx.store.listAudit(ctx.key)).filter((a) => a.action === 'raised')).toHaveLength(1);
    expect(told(ctx)).toBe(1);
  });

  it('the notice claims its event: two runs telling the same raise at once post one comment', async () => {
    const ctx = await seeded(true);
    ctx.jira.captures.set(ctx.key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' } });
    expect((await ctx.svc.ingestCapture(ctx.key, 'qa-phone')).ok).toBe(true);
    const snag = (await ctx.store.getSnag(ctx.key))!;
    const raised = (await ctx.store.listAudit(ctx.key)).find((a) => a.action === 'raised')!;
    const loop = (ctx.svc as unknown as { loop: { afterEvent: (e: typeof raised, s: typeof snag) => Promise<void> } }).loop;
    // Each run wrote its own raised row (another key, a moment later): still the same event.
    await Promise.all([loop.afterEvent({ ...raised, key: `${raised.key}-b`, at: new Date(Date.parse(raised.at) + 800).toISOString() }, snag), loop.afterEvent(raised, snag)]);
    expect(told(ctx)).toBe(1);
    expect((await ctx.store.listAudit(ctx.key)).filter((a) => a.action === 'reviewer_notified')).toHaveLength(1);
  });
});

describe('what a phone capture shows on lists and the record (wave 2B)', () => {
  it('the waiting row carries the spot and the clip flag; getClip returns the clip as the app read it', async () => {
    const { svc, jira, key } = await seeded(true);
    const clip = await jira.addAttachment(key, 'clip.mp4', new TextEncoder().encode('clip bytes'), 'video/mp4');
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' }, photoDataUrl: jpeg('phone'), clip: { id: clip.id, fileName: 'clip.mp4' } });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(true);
    const d = await svc.getDashboard({ accountId: 'akash' });
    const row = d.ok ? d.data.approvals.find((a) => a.issueKey === key) : undefined;
    expect(row).toMatchObject({ clip: true, photo: { spot: { x: 0.4, y: 0.7 } } });
    // A seeded item raised on the plan has a pin on the plan, not a spot on its photo, and no clip.
    const other = d.ok ? d.data.approvals.find((a) => a.issueKey === 'HL-10') : undefined;
    expect(other?.photo?.spot).toBeUndefined();
    expect(other?.clip).toBeUndefined();
    const got = await svc.getClip({ accountId: 'akash' }, { issueKey: key });
    expect(got.ok && got.data.dataUrl).toBe(`data:video/mp4;base64,${btoa('clip bytes')}`);
    expect(await svc.getClip({ accountId: 'akash' }, { issueKey: 'HL-10' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('a clip too large to send in one answer is not sent: the panel links the attachment instead', async () => {
    const { svc, jira, key } = await seeded(true);
    const clip = await jira.addAttachment(key, 'clip.mp4', new Uint8Array(3_500_001), 'video/mp4');
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' }, photoDataUrl: jpeg('phone'), clip: { id: clip.id, fileName: 'clip.mp4' } });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(true);
    expect(await svc.getClip({ accountId: 'akash' }, { issueKey: key })).toEqual({ ok: true, data: { tooBig: true } });
  });
});

describe('phone capture ingest', () => {
  it('a photo picked from the gallery is marked on the item with its own time; a camera photo is not', async () => {
    const { svc, store, jira, key } = await seeded(true);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { ...cap, picked: true, capturedAt: '2026-12-14T15:30:00Z' }, photoDataUrl: jpeg('gallery') });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(true);
    expect(await store.getSnag(key)).toMatchObject({ photoPicked: true, photoTakenAt: '2026-12-14T15:30:00.000Z' });
    const chain = await svc.getSnagChain({ accountId: 'qa-phone' }, { issueKey: key });
    expect(chain.ok && chain.data.snag.photoPicked).toBe(true);
    const other = await seeded(true);
    other.jira.captures.set(other.key, { labels: ['handoverlens-capture'], capture: cap, photoDataUrl: jpeg('camera') });
    await other.svc.ingestCapture(other.key, 'qa-phone');
    expect(await other.store.getSnag(other.key)).not.toHaveProperty('photoPicked');
  });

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

  it('queues a capture from someone without a SmartSnagFix role for the site engineer\'s review (demo mode off)', async () => {
    const { svc, jira, store, key } = await seeded(false);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: cap });
    expect((await svc.ingestCapture(key, 'stranger')).ok).toBe(true);
    expect((await store.getSnag(key))?.triage).toBe('pending');
  });

  it('takes a capture with no trade (the phone no longer asks) as a draft trade from the words, waiting for the site engineer\'s review', async () => {
    const { svc, jira, store, key } = await seeded(true);
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' } });
    expect((await svc.ingestCapture(key, 'qa-phone')).ok).toBe(true);
    expect(await store.getSnag(key)).toMatchObject({ discipline: 'plumbing', triage: 'pending', source: 'field' });
    const [other] = await jira.createIssues('HL', 'Task', [{ summary: 'capture', description: 'from the phone' }]);
    jira.captures.set(other, { labels: ['handoverlens-capture'], capture: { ...cap, trade: 'roofing' } });
    const r = await svc.ingestCapture(other, 'qa-phone');
    expect(!r.ok && r.error.message).toBe('That trade is not known.');
  });

  it('a phone capture waiting for triage is in the triage queue as a field capture, with its own waiting line', async () => {
    const ctx = await seeded(true);
    ctx.jira.captures.set(ctx.key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' } });
    expect((await ctx.svc.ingestCapture(ctx.key, 'qa-phone')).ok).toBe(true);
    const me = { accountId: 'akash' };
    await ctx.svc.setActingRole(me, { role: 'qa' });
    const q = await ctx.svc.triageQueue(me);
    expect(q.ok && q.data.items.find((i) => i.issueKey === ctx.key)).toMatchObject({ source: 'field', trade: 'plumbing', room: 'Master bath' });
    const chain = await ctx.svc.getSnagChain(me, { issueKey: ctx.key });
    expect(chain.ok && chain.data.waitingOn).toBe('QA: review the phone capture');
    const dash = await ctx.svc.getDashboard(me);
    expect(dash.ok && dash.data.approvals.find((a) => a.issueKey === ctx.key)?.what).toBe('Review the phone capture');
    // An owner report keeps its words, and a comeback keeps its own line.
    await ctx.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-13-1302' });
    const own = await ctx.svc.tenantRaiseSnag(me, { room: 'Bath', description: 'Water stain under the sink cabinet' });
    await ctx.svc.setPersonaView(me, { persona: 'developer' });
    const ref = own.ok ? own.data.ref : '';
    const q2 = await ctx.svc.triageQueue(me);
    expect(q2.ok && q2.data.items.find((i) => i.issueKey === ref)?.source).toBe('tenant');
    const oc = await ctx.svc.getSnagChain(me, { issueKey: ref });
    expect(oc.ok && oc.data.waitingOn).toBe('QA: review the owner report');
    const back = await cameBack(ctx, 'A-03-0302', 'HL-1', 'Leaking again at the joint');
    await ctx.svc.setPersonaView(me, { persona: 'developer' });
    const bc = await ctx.svc.getSnagChain(me, { issueKey: back });
    expect(bc.ok && bc.data.waitingOn).toBe('QA: mark the step that failed');
  });

  it('accepting a phone capture keeps the raw words frozen and takes the trade the site engineer confirms', async () => {
    const ctx = await seeded(true);
    ctx.jira.captures.set(ctx.key, { labels: ['handoverlens-capture'], capture: { ...cap, trade: '' } });
    await ctx.svc.ingestCapture(ctx.key, 'qa-phone');
    const me = { accountId: 'akash' };
    await ctx.svc.setActingRole(me, { role: 'qa' });
    const raw = (await ctx.store.getSnag(ctx.key))!.rawText;
    const r = await ctx.svc.triageSnag(me, { issueKey: ctx.key, decision: 'accept', discipline: 'architectural', room: 'Master bath' });
    expect(r.ok).toBe(true);
    expect(await ctx.store.getSnag(ctx.key)).toMatchObject({ rawText: raw, discipline: 'architectural', triage: 'accepted' });
    const q = await ctx.svc.triageQueue(me);
    expect(q.ok && q.data.items.some((i) => i.issueKey === ctx.key)).toBe(false);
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
