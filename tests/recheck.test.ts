// Re-check: QA or a witness says, with a new photo, that an item claimed as done is not fixed (or still is).
// docs/planning SCENARIOS-DEEPDIVE-15DEC.md sections 1 and 2: the server's state decides the branch.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService, photo } from './helpers';
import type { Role } from '../src/core/types';
import { STATUS_PROP, type StatusProp } from '../src/core/status';

const me = { accountId: 'akash' };
const VARIANCE = 'HL-10'; // the seeded claim: Ready to sign once QA accepts it

async function setup() {
  const ctx = makeService();
  const seeded = await ctx.svc.seedDemo(me, {});
  if (!seeded.ok) throw new Error(JSON.stringify(seeded));
  const as = async (role: Role, issueKey?: string) => expect((await ctx.svc.setActingRole(me, { role, issueKey })).ok).toBe(true);
  const status = (key: string) => ctx.jira.properties.get(`${key}/${STATUS_PROP}`) as StatusProp | undefined;
  const readyToSign = async () => {
    await as('qa');
    expect((await ctx.svc.reviewClaim(me, { issueKey: VARIANCE, seq: 6, decision: 'accept', reason: 'Extra hand needed to carry tiles' })).ok).toBe(true);
    expect((await ctx.store.getSnag(VARIANCE))!.state).toBe('chain_complete');
  };
  const recheck = async (issueKey: string, extra: object = {}, seed = `${issueKey}-recheck`) =>
    ctx.svc.recheckItem(me, { issueKey, verdict: 'not_fixed', photoKey: await photo(ctx.svc, me, issueKey, seed), capturedAt: new Date(Date.parse(ctx.svc['now']())).toISOString(), note: 'Grout still cracked at the shower wall joint', ...extra });
  return { ...ctx, as, status, readyToSign, recheck };
}

/** The Capture app's issue: a labelled issue with the capture property and photo, then the created trigger. */
async function phone(ctx: Awaited<ReturnType<typeof setup>>, capture: object, accountId = 'akash', photoSeed?: string) {
  const [key] = await ctx.jira.createIssues('HL', 'Task', [{ summary: 'Phone capture', description: '' }]);
  ctx.jira.captures.set(key, { labels: ['handoverlens-capture'], capture, ...(photoSeed ? { photoDataUrl: jpeg(photoSeed) } : {}) });
  return { key, r: await ctx.svc.ingestCapture(key, accountId) };
}

describe('Re-check on a Proven item opens a linked comeback', () => {
  it('links the comeback, keeps the signed record, flips the status word and drops proven first time', async () => {
    const ctx = await setup();
    const { svc, store, jira, as, status } = ctx;
    const vp0 = await svc.getVpSummary(me);
    const first0 = vp0.ok ? vp0.data.numbers.provenFirstTime.sources : [];
    expect(first0).toContain('HL-8');
    expect(status('HL-8')).toMatchObject({ word: 'proven', unitId: 'A-05-0504', room: 'Living', raisedBy: 'akash' });
    const signed = (await store.getSnag('HL-8'))!;
    await as('qa');
    const r = await ctx.recheck('HL-8', { failedStep: 4, urgent: true });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data).toMatchObject({ branch: 'comeback', verdict: 'not_fixed' });
    const key = r.data.comeback!;
    const back = (await store.getSnag(key))!;
    expect(back).toMatchObject({ comebackOf: 'HL-8', raisedBy: 'akash:qa', source: 'field', lane: 'proven', triage: 'accepted', urgent: true, woId: signed.woId });
    expect(back.photoKey?.startsWith(`${key}/`)).toBe(true);
    expect((await store.getSnag('HL-8'))?.cameBackAs).toBe(key);
    expect((await store.getMeta<Record<string, { stepId: string }>>('comebackSteps'))![key]).toMatchObject({ stepId: 'MS-EL-02#4' });
    // The signed record is never edited; Jira's Done stays Done on the original.
    expect(await store.getSnag('HL-8')).toMatchObject({ state: 'closed', signedBy: signed.signedBy, signedAt: signed.signedAt });
    expect(jira.links.get('HL-8')).toBe(key);
    const audit = (await store.listAudit('HL-8')).find((a) => a.action === 'recheck_not_fixed');
    expect(audit).toMatchObject({ actor: 'akash:qa', detail: { comeback: key, beforeKey: expect.any(String), reason: 'Grout still cracked at the shower wall joint' } });
    expect((await store.listAudit(key)).find((a) => a.action === 'raised')?.detail).toMatchObject({ source: 'field', comebackOf: 'HL-8', recheck: true });
    // My reports: the original came back; the comeback is the re-checker's.
    expect(status('HL-8')).toMatchObject({ word: 'came_back', cameBackAs: key });
    expect(status(key)).toMatchObject({ raisedBy: 'akash', comebackOf: 'HL-8' });
    // The thread shows both photos for the one row.
    const t = await svc.getItemThread(me, { issueKey: 'HL-8' });
    const row = t.ok ? t.data.rows.find((x) => x.action === 'recheck_not_fixed') : undefined;
    expect(row).toMatchObject({ words: `Re-checked: not fixed, came back as ${key}`, evidence: { photoKey: expect.stringMatching(/^HL-8\//), beforeKey: expect.any(String) } });
    // Proven first time drops for HL-8 and the chain card says it came back.
    const vp1 = await svc.getVpSummary(me);
    expect(vp1.ok && vp1.data.numbers.provenFirstTime.sources).not.toContain('HL-8');
    const chain = await svc.getSnagChain(me, { issueKey: 'HL-8' });
    expect(chain.ok && chain.data.cameBackAs).toBe(key);
  });

  it('the re-checker cannot sign the comeback before it is fixed, and a second re-check makes no second comeback', async () => {
    const ctx = await setup();
    const { svc, store, as } = ctx;
    await as('qa');
    const r = await ctx.recheck('HL-8');
    if (!r.ok) throw new Error(JSON.stringify(r));
    const key = r.data.comeback!;
    const sign = await svc.signAndClose(me, { issueKey: key });
    // Raising the comeback is not fix work, so only the gate holds it: nothing is fixed yet.
    expect(!sign.ok && sign.error.code).toBe('GATE_BLOCKED');
    const again = await ctx.recheck('HL-8', {}, 'second');
    expect(!again.ok && again.error.message).toMatch(new RegExp(`already came back as ${key}`));
    expect((await store.listSnags()).filter((x) => x.comebackOf === 'HL-8')).toHaveLength(1);
  });

  it('no step picked: the comeback waits for the site engineer\'s review; the original signer is mentioned and the contractor told', async () => {
    const ctx = await setup();
    const { svc, store, jira, as } = ctx;
    // A signer with an Atlassian account and a portal request on the original.
    const hl8 = (await store.getSnag('HL-8'))!;
    await store.atomically([{ kind: 'snag', value: { ...hl8, signedBy: 'signer-acct', portalRequestKey: 'DCP-9' } }]);
    await as('qa');
    const r = await ctx.recheck('HL-8');
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect((await store.getSnag(r.data.comeback!))!.triage).toBe('pending');
    expect(jira.comments.find((c) => c.key === 'DCP-9')?.body).toMatch(/re-checked HL-8: not fixed\. It came back as HL-\d+/);
    expect(jira.issueComments.find((c) => c.issueKey === 'HL-8' && c.mentions.includes('signer-acct'))?.text).toMatch(/which you signed: not fixed/);
    expect((await store.listAudit('HL-8')).some((a) => a.action === 'reviewer_notified')).toBe(true);
    void svc;
  });

  it('refuses the wrong people, an old photo, a photo sent twice and empty words', async () => {
    const ctx = await setup();
    const { svc, store, as } = ctx;
    await as('contractor', 'HL-8');
    expect(((await ctx.recheck('HL-8')) as { error: { code: string } }).error.code).toMatch(/FORBIDDEN_ROLE|NOT_FOUND/);
    await as('approver');
    expect(((await ctx.recheck('HL-8')) as { error: { code: string } }).error.code).toBe('FORBIDDEN_ROLE');
    expect((await svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-05-0504' })).ok).toBe(true);
    expect(((await ctx.recheck('HL-8')) as { error: { code: string } }).error.code).toBe('FORBIDDEN_ROLE');
    expect((await svc.setPersonaView(me, { persona: 'developer' })).ok).toBe(true);
    await as('qa');
    const words = await ctx.recheck('HL-8', { note: 'bad' });
    expect(!words.ok && words.error.message).toMatch(/what is still wrong/);
    const old = await ctx.recheck('HL-8', { capturedAt: '2026-11-01T00:00:00.000Z' }, 'old');
    expect(!old.ok && old.error.message).toMatch(/before it was signed/);
    // The same photo twice: refused the second time.
    const same = await photo(svc, me, 'HL-1', 'same-shot');
    expect((await svc.recheckItem(me, { issueKey: 'HL-1', verdict: 'still_fixed', photoKey: same, capturedAt: svc['now']() })).ok).toBe(true);
    const twice = await svc.recheckItem(me, { issueKey: 'HL-1', verdict: 'still_fixed', photoKey: same, capturedAt: svc['now']() });
    expect(!twice.ok && twice.error.message).toMatch(/already sent/);
    // A raised item: nothing claimed as done yet.
    const early = await ctx.recheck('HL-4');
    expect(!early.ok && early.error.code).toBe('INVALID_STATE');
    expect((await store.listSnags()).some((x) => x.comebackOf === 'HL-8')).toBe(false);
  });
});

describe('Re-check on Ready to sign sends the step back in place', () => {
  it('supersedes the picked step and the steps after it, the gate refuses Done, the redo photo must be newer', async () => {
    const ctx = await setup();
    const { svc, store, jira, as, readyToSign } = ctx;
    await readyToSign();
    await as('qa');
    const r = await ctx.recheck(VARIANCE, { failedStep: 8 });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data).toMatchObject({ branch: 'reopened', seq: 8 });
    const sn = (await store.getSnag(VARIANCE))!;
    expect(sn.state).toBe('in_progress');
    expect(sn.recheckAt).toBeTruthy();
    const live = (await store.listRecords(VARIANCE)).filter((x) => !x.superseded).map((x) => x.seq);
    expect(live).not.toContain(8);
    expect(live).toContain(7);
    // The gate refuses Done by itself: in the panel and in Jira.
    const sign = await svc.signAndClose(me, { issueKey: VARIANCE });
    expect(!sign.ok && sign.error.code).toMatch(/GATE_BLOCKED|INVALID_STATE/);
    expect((await svc.validateClose(VARIANCE)).result).toBe(false);
    expect(await jira.transition(VARIANCE, 'done')).toBe(false);
    // A redo photo taken before the re-check is refused; a new one is fine.
    await as('contractor', VARIANCE);
    const before = await svc.recordStage(me, { issueKey: VARIANCE, seq: 8, photoKey: await photo(svc, me, VARIANCE, 'redo-old'), capturedAt: new Date(Date.parse(sn.recheckAt!) - 60 * 60_000).toISOString(), crew: 2, materialQty: 1 });
    expect(!before.ok && before.error.message).toMatch(/before the re-check/);
    const after = await svc.recordStage(me, { issueKey: VARIANCE, seq: 8, photoKey: await photo(svc, me, VARIANCE, 'redo-new'), crew: 2, materialQty: 1 });
    expect(after.ok ? "ok" : after.error.message).toBe("ok");
    // The thread says which step; VP: the item is never "proven first time" once signed.
    const t = await svc.getItemThread(me, { issueKey: VARIANCE });
    void t;
    await as('qa');
    const t2 = await svc.getItemThread(me, { issueKey: VARIANCE });
    expect(t2.ok && t2.data.rows.find((x) => x.action === 'recheck_not_fixed')?.words).toBe('Re-checked: not fixed, step 8 sent back');
  });

  it('Still fixed records the photo and changes nothing', async () => {
    const ctx = await setup();
    const { store, as, readyToSign } = ctx;
    await readyToSign();
    await as('qa');
    const r = await ctx.recheck(VARIANCE, { verdict: 'still_fixed', note: '' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.branch).toBe('passed');
    expect((await store.getSnag(VARIANCE))!.state).toBe('chain_complete');
    expect((await store.listAudit(VARIANCE)).find((a) => a.action === 'recheck_passed')).toBeTruthy();
  });

  it('a signed item re-checked before sign is not proven first time', async () => {
    const ctx = await setup();
    const { svc, store, as, readyToSign } = ctx;
    await readyToSign();
    const sn = (await store.getSnag(VARIANCE))!;
    // As if the redo was done and signed: closed with the re-check time kept.
    await store.atomically([{ kind: 'snag', value: { ...sn, state: 'closed', signedBy: 'demo:arun:witness', signedAt: svc['now'](), recheckAt: svc['now']() } }]);
    await as('qa');
    const vp = await svc.getVpSummary(me);
    expect(vp.ok && vp.data.numbers.provenFirstTime.sources).not.toContain(VARIANCE);
  });
});

describe('Re-check from the phone (capture trigger with recheckOf)', () => {
  it('the capture issue becomes the comeback; the event user is checked against the role map', async () => {
    const ctx = await setup();
    const { store, jira } = ctx;
    const s = await store.getSettings();
    await store.putSettings({ ...s, demoMode: false, roleMap: { 'qa-1': 'qa', 'crew-1': 'contractor' } });
    const cap = { recheckOf: 'HL-8', verdict: 'not_fixed', unitId: 'A-05-0504', room: 'Living', text: 'Outlet dead again after a week' };
    const crew = await phone(ctx, cap, 'crew-1', 'crew-shot');
    expect(!crew.r.ok && crew.r.error.code).toBe('FORBIDDEN_ROLE');
    const owner = await phone(ctx, cap, 'stranger', 'stranger-shot');
    expect(!owner.r.ok && owner.r.error.code).toBe('FORBIDDEN_ROLE');
    const wrong = await phone(ctx, { ...cap, room: 'Kitchen' }, 'qa-1', 'wrong-shot');
    expect(!wrong.r.ok && wrong.r.error.message).toMatch(/another place/);
    // The photo arrives after the issue: the first event waits, the update event records it.
    const qa = await phone(ctx, cap, 'qa-1');
    expect(!qa.r.ok && qa.r.error.message).toMatch(/Waiting for the re-check photo/);
    jira.captures.set(qa.key, { ...jira.captures.get(qa.key)!, photoDataUrl: jpeg('qa-shot') });
    const again = await ctx.svc.ingestCapture(qa.key, 'qa-1');
    if (!again.ok) throw new Error(JSON.stringify(again));
    expect(await store.getSnag(qa.key)).toMatchObject({ comebackOf: 'HL-8', raisedBy: 'qa-1', source: 'field' });
    // A later update event makes nothing twice.
    const third = await ctx.svc.ingestCapture(qa.key, 'qa-1');
    expect(!third.ok && third.error.code).toBe('INVALID_STATE');
    expect((await store.listSnags()).filter((x) => x.comebackOf === 'HL-8')).toHaveLength(1);
  });

  it('a Ready to sign re-check from the phone reopens the item and closes the capture issue as its re-check', async () => {
    const ctx = await setup();
    const { store, jira, readyToSign } = ctx;
    await readyToSign();
    const { key, r } = await phone(ctx, { recheckOf: VARIANCE, verdict: 'not_fixed', failedStep: 6, unitId: 'A-14-1401', room: 'Hall bath', text: 'Valve still weeping behind the wall' }, 'akash', 'phone-shot');
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect((await store.getSnag(VARIANCE))!.state).toBe('in_progress');
    expect(await store.getSnag(key)).toBeUndefined();
    expect(jira.issues.get(key)?.status).toBe('Done');
    expect(jira.links.get(VARIANCE)).toBe(key);
  });
});

describe('My reports: handoverlens.status and its JQL', () => {
  it('the demo seed backfills every item, and the JQL finds what the person raised', async () => {
    const ctx = await setup();
    const { jira, status } = ctx;
    for (let i = 1; i <= 27; i++) expect(status(`HL-${i}`)?.word).toBeTruthy();
    expect(status('HL-3')?.word).toBe('fixing');
    expect(status('HL-4')?.word).toBe('open');
    expect(status('HL-14')).toMatchObject({ word: 'came_back', cameBackAs: 'HL-19' });
    expect(status('HL-19')).toMatchObject({ word: 'fixing', comebackOf: 'HL-14' });
    // No names, no words: account ids, codes and a time only.
    expect(Object.keys(status('HL-3')!).sort()).toEqual(['raisedBy', 'room', 'unitId', 'updatedAt', 'word']);
    const mine = await jira.searchJql('project = "HL" AND ssfRaisedBy = currentUser() ORDER BY updated DESC', 'akash');
    expect(mine.length).toBeGreaterThan(20);
    expect(await jira.searchJql('project = "HL" AND ssfRaisedBy = currentUser() ORDER BY updated DESC', 'nobody')).toEqual([]);
  });

  it('a failed write never blocks the chain and the daily nudge writes it again', async () => {
    const ctx = await setup();
    const { svc, store, jira, as } = ctx;
    const set = jira.setIssueProperty.bind(jira);
    jira.setIssueProperty = async (k, p, v) => { if (p === STATUS_PROP) throw new Error('503'); return set(k, p, v); };
    await as('qa');
    const r = await ctx.recheck('HL-8');
    expect(r.ok).toBe(true);
    expect((await store.listMeta('statusRetry:')).map((x) => x.key)).toContain('statusRetry:HL-8');
    jira.setIssueProperty = set;
    await svc.nudgeOverdue();
    expect(ctx.status('HL-8')?.word).toBe('came_back');
    expect(await store.listMeta('statusRetry:')).toEqual([]);
  });
});

describe('Field cases around the re-check', () => {
  it("Couldn't get in: a fact on the trail, and the owner is asked for a time", async () => {
    const ctx = await setup();
    const { svc, store, jira, as } = ctx;
    const hl8 = (await store.getSnag('HL-8'))!;
    await store.atomically([{ kind: 'snag', value: { ...hl8, ownerRequestKey: 'DCP-7' } }]);
    await as('qa');
    const r = await svc.recheckNoAccess(me, { issueKey: 'HL-8', note: 'Nobody home' });
    expect(r.ok && r.data.askedOwner).toBe(true);
    expect(jira.comments.filter((c) => c.key === 'DCP-7').map((c) => c.body).join(' ')).toMatch(/could not get in/);
    const t = await svc.getItemThread(me, { issueKey: 'HL-8' });
    expect(t.ok && t.data.rows.filter((r) => r.action !== 'owner_told').at(-1)?.words).toBe('Tried to re-check: no access');
    expect((await store.getSnag('HL-8'))!.state).toBe('closed');
  });

  it('Same as HL-x closes the report as a duplicate onto the other trail, never as no defect', async () => {
    const ctx = await setup();
    const { svc, store, as, status } = ctx;
    const { key } = await phone(ctx, { unitId: 'A-12-1204', room: 'Master bath', text: 'Water under the shower screen again' }, 'akash', 'dup-shot');
    await as('qa');
    const other = await svc.markDuplicate(me, { issueKey: key, of: 'HL-4' });
    expect(!other.ok && other.error.message).toMatch(/another unit/);
    const r = await svc.markDuplicate(me, { issueKey: key, of: 'HL-3' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(await store.getSnag(key)).toMatchObject({ state: 'no_defect', duplicateOf: 'HL-3', triageNote: 'Same as HL-3' });
    const merged = (await store.listAudit('HL-3')).find((a) => a.action === 'duplicate_merged');
    expect(merged?.detail).toMatchObject({ from: key, words: 'Water under the shower screen again', photoKey: expect.stringMatching(new RegExp(`^${key}/`)) });
    expect(status(key)).toMatchObject({ word: 'fixing', sameAs: 'HL-3' });
    const twice = await svc.markDuplicate(me, { issueKey: key, of: 'HL-3' });
    expect(!twice.ok && twice.error.code).toBe('INVALID_STATE');
  });

  it('Wrong unit: moved at review and re-routed; refused once a step is recorded', async () => {
    const ctx = await setup();
    const { svc, store, jira, as } = ctx;
    const { key } = await phone(ctx, { unitId: 'A-12-1204', room: 'Master bath', text: 'Cracked tile by the tub' }, 'akash', 'move-shot');
    await as('qa');
    const opts = await svc.moveOptions(me, { issueKey: key });
    expect(opts.ok && opts.data.units.map((u) => u.unitId)).toContain('A-12-1202');
    const r = await svc.moveItem(me, { issueKey: key, unitId: 'A-12-1202', room: 'Living', reason: 'Wrong door' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const sn = (await store.getSnag(key))!;
    expect(sn).toMatchObject({ unitId: 'A-12-1202', room: 'Living', rawText: 'Cracked tile by the tub' });
    expect(jira.issues.get(key)?.summary).toMatch(/1202, Living/);
    expect((await store.listAudit(key)).find((a) => a.action === 'moved')?.detail).toMatchObject({ from: '1204 Master bath', to: '1202 Living', reason: 'Wrong door' });
    const late = await svc.moveItem(me, { issueKey: 'HL-3', unitId: 'A-12-1202', room: 'Living' });
    expect(!late.ok && late.error.message).toMatch(/Steps were recorded/);
    await as('contractor', key);
    expect((await svc.moveItem(me, { issueKey: key, unitId: 'A-12-1204', room: 'Master bath' })).ok).toBe(false);
  });

  it('Moved out of Done in plain Jira: recorded, Came back? on the phone, cleared by a re-check', async () => {
    const ctx = await setup();
    const { svc, store, jira, as, status } = ctx;
    expect(await svc.jiraUpdated('HL-8', { category: 'done', fields: ['status'], by: 'ray' })).toBe('none');
    expect(await svc.jiraUpdated('HL-8', { category: 'new', fields: ['summary'], by: 'ray' })).toBe('edited');
    expect(await svc.jiraUpdated('HL-8', { category: 'new', fields: ['status'], by: 'ray' })).toBe('reopened');
    expect((await store.getSnag('HL-8'))!.reopenedInJira).toMatchObject({ by: 'ray' });
    expect(status('HL-8')).toMatchObject({ word: 'proven', reopenedInJira: true });
    // The app never moves Jira on that event; a person's "Still fixed" puts it back in Done.
    jira.issues.get('HL-8')!.status = 'To Do';
    await as('qa');
    const r = await ctx.recheck('HL-8', { verdict: 'still_fixed', note: '' });
    expect(r.ok).toBe(true);
    expect((await store.getSnag('HL-8'))!.reopenedInJira).toBeUndefined();
    expect(jira.issues.get('HL-8')!.status).toBe('Done');
    // The demo reset's own rewrite is not an outside edit.
    await store.putMeta('appEdit:HL-3', svc['now']());
    expect(await svc.jiraUpdated('HL-3', { category: 'indeterminate', fields: ['summary'] })).toBe('none');
  });

  it('a phone capture: dangerous now, the clip kept as evidence, pointed at the spot, the image as the raise photo', async () => {
    const ctx = await setup();
    const { svc, store, jira, as } = ctx;
    const [key] = await jira.createIssues('HL', 'Task', [{ summary: 'Phone capture', description: '' }]);
    const clip = await jira.addAttachment(key, 'clip.mp4', new TextEncoder().encode('clip'), 'video/mp4');
    jira.captures.set(key, { labels: ['handoverlens-capture'], capture: { unitId: 'A-14-1401', room: 'Hall bath', text: 'Cracked tile by the light', hazard: true, pointFound: true }, photoDataUrl: jpeg('frame'), clip: { id: clip.id, fileName: 'clip.mp4' } });
    const r = await svc.ingestCapture(key, 'akash');
    if (!r.ok) throw new Error(JSON.stringify(r));
    const sn = (await store.getSnag(key))!;
    expect(sn).toMatchObject({ urgent: true, clip: { attachmentId: clip.id, fileName: 'clip.mp4' } });
    expect(await store.getPhoto(sn.photoKey!)).toBe(jpeg('frame'));
    await as('qa');
    const chain = await svc.getSnagChain(me, { issueKey: key });
    expect(chain.ok && chain.data.clipUrl).toMatch(new RegExp(`/secure/attachment/${clip.id}/clip\\.mp4$`));
    const t = await svc.getItemThread(me, { issueKey: key });
    expect(t.ok && t.data.rows[0].words).toBe('Captured on the phone, pointed at the spot');
    // Dangerous now is first in the contractor's queue.
    await as('contractor', key);
    const q = await svc.contractorQueue(me);
    const items = q.ok ? q.data.items : [];
    const firstCalm = items.findIndex((x) => !x.urgent);
    expect(items.findIndex((x) => x.issueKey === key)).toBeLessThan(firstCalm);
    expect(items.slice(firstCalm).some((x) => x.urgent)).toBe(false);
  });
});
