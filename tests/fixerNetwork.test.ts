// Fixer network: ranking, offer states, and the join, approve, send, reply and pick path through the service.
import { describe, expect, it } from 'vitest';
import { finishOffer, fixerForm, nearestFixers, pickOffer, replyTo, type Fixer, type FixerJob, type Offer } from '../src/core/fixerNetwork';
import { DEMO_FIXERS } from '../src/seed/fixers';
import { jpeg, makeService } from './helpers';
import type { Result } from '../src/core/types';

const data = <T>(r: Result<T>): T => (r.ok ? r.data : expect.fail(r.error.message));
const code = (r: Result<unknown>) => (r.ok ? 'ok' : r.error.code);

const fx = (id: string, trades: string[], baseZip: string, radiusMiles = 25, status: Fixer['status'] = 'approved'): Fixer => ({ id, name: id, trades, baseZip, radiusMiles, licence: 'L-1', licenceState: 'TX', contact: 'x@y.z', status });
const FORM = { name: 'Northgate Roof Care', trades: ['roofer'], baseZip: '78727', radiusMiles: 30, licence: 'RC-20931', licenceState: 'tx', contact: '512-555-0142' };

describe('ranking and offer states (pure)', () => {
  it('nearest approved fixers of the trade who cover the ZIP, nearest first, at most 3', () => {
    const list = [fx('far', ['roofer'], '78613', 40), fx('near', ['roofer'], '78702'), fx('pending', ['roofer'], '78701', 25, 'pending'), fx('plumb', ['plumber'], '78701'), fx('out', ['roofer'], '78758', 2), fx('mid', ['roofer'], '78731'), fx('mid2', ['roofer'], '78745')];
    expect(nearestFixers(list, 'roofer', '78701').map((r) => r.fixer.id)).toEqual(['near', 'mid', 'mid2']);
    expect(nearestFixers(list, 'roofer', '78701', 10).map((r) => r.fixer.id)).toEqual(['near', 'mid', 'mid2', 'far']);
    expect(nearestFixers(list, 'roofer', '10001')).toEqual([]);
  });
  it('the DemoDev fixers are approved, fictional, in Texas and pass their own form check', () => {
    expect(DEMO_FIXERS.length).toBeGreaterThanOrEqual(6);
    for (const f of DEMO_FIXERS) {
      expect(f).toMatchObject({ status: 'approved', fictional: true, licenceState: 'TX' });
      expect(fixerForm({ ...f, contact: '512-555-0100' }).ok).toBe(true);
    }
    expect(nearestFixers(DEMO_FIXERS, 'roofer', '78701').map((r) => r.fixer.name)).toEqual(['Shinglecrest Roofing', 'Raftmark Roofing']);
  });
  it('the join form refuses each bad field in words', () => {
    expect(fixerForm(FORM)).toMatchObject({ ok: true, value: { licenceState: 'TX', trades: ['roofer'] } });
    expect(fixerForm({ ...FORM, name: ' ' })).toMatchObject({ ok: false, problem: 'Give your business name.' });
    expect(fixerForm({ ...FORM, trades: ['roofer', 'astrologer'] })).toMatchObject({ ok: false });
    expect(fixerForm({ ...FORM, baseZip: '7872' })).toMatchObject({ ok: false });
    expect(fixerForm({ ...FORM, radiusMiles: 0 })).toMatchObject({ ok: false });
    expect(fixerForm({ ...FORM, licence: 'RC 20931; drop' })).toMatchObject({ ok: false });
    expect(fixerForm({ ...FORM, licenceState: 'ZZ' })).toMatchObject({ ok: false });
    expect(fixerForm({ ...FORM, contact: '1' })).toMatchObject({ ok: false });
  });
  it('a reply: a price and a date today or later, or a decline; once only', () => {
    const o: Offer = { fixerId: 'a', name: 'A', status: 'sent' };
    expect(replyTo(o, { price: 450, earliest: '2026-12-20' }, 'T', '2026-12-14')).toMatchObject({ ok: true, offer: { status: 'quoted', price: 450, earliest: '2026-12-20' } });
    expect(replyTo(o, { decline: true }, 'T', '2026-12-14')).toMatchObject({ ok: true, offer: { status: 'declined' } });
    for (const bad of [{ price: 0, earliest: '2026-12-20' }, { price: 'abc', earliest: '2026-12-20' }, { price: 10.001, earliest: '2026-12-20' }, { price: 450, earliest: '2026-12-01' }, { price: 450, earliest: 'soon' }]) expect(replyTo(o, bad, 'T', '2026-12-14').ok).toBe(false);
    expect(replyTo({ ...o, status: 'quoted' }, { decline: true }, 'T', '2026-12-14')).toMatchObject({ ok: false, problem: 'You already replied to this job.' });
    expect(replyTo({ ...o, status: 'not_chosen' }, { decline: true }, 'T', '2026-12-14')).toMatchObject({ ok: false });
  });
  it('a pick: only a fixer who quoted; the others still open are not chosen; once only', () => {
    const job: FixerJob = { jobId: 'FJ-1', by: 'p', trade: 'roofer', zip: '78701', area: '', defect: 'd', answers: '', photoRead: '', at: 'T', trail: [], offers: [
      { fixerId: 'a', name: 'A', status: 'quoted', price: 1, earliest: '2026-12-20' }, { fixerId: 'b', name: 'B', status: 'sent' }, { fixerId: 'c', name: 'C', status: 'declined' }] };
    expect(pickOffer(job, 'b', 'T2')).toMatchObject({ ok: false, problem: 'B has not sent a price for this job.' });
    const r = pickOffer(job, 'a', 'T2');
    expect(r.ok && r.job.offers.map((o) => o.status)).toEqual(['chosen', 'not_chosen', 'declined']);
    expect(r.ok && r.job.trail.at(-1)?.text).toBe('You picked A.');
    expect(r.ok && pickOffer(r.job, 'a', 'T3')).toMatchObject({ ok: false, problem: 'You already picked a fixer for this job.' });
  });
});

describe('done (pure)', () => {
  it('only the chosen fixer, only with a photo of the finished work, once', () => {
    const o: Offer = { fixerId: 'a', name: 'A', status: 'chosen', price: 1, earliest: '2030-01-05' };
    expect(finishOffer(o, 'HL-9/abc', 'T')).toMatchObject({ ok: true, offer: { status: 'done', finishedPhotoKey: 'HL-9/abc', doneAt: 'T' } });
    expect(finishOffer(o, undefined, 'T')).toMatchObject({ ok: false, problem: 'Add a photo of the finished work first.' });
    for (const status of ['sent', 'quoted', 'declined', 'not_chosen'] as const) expect(finishOffer({ ...o, status }, 'HL-9/abc', 'T')).toMatchObject({ ok: false, problem: 'Done comes after the person picks you for this job.' });
    expect(finishOffer({ ...o, status: 'done' }, 'HL-9/abc', 'T')).toMatchObject({ ok: false, problem: 'You marked this job done already.' });
  });
});

describe('the defect photo, the finished photo and Done (service)', () => {
  const OWNER = { accountId: 'owner-1' };
  const STRANGER = { accountId: 'stranger-1' };
  async function job() {
    const m = makeService();
    await m.svc.seedDemo({ accountId: 'akash' });
    await m.store.putSettings({ ...(await m.store.getSettings()), roleMap: { qa2: 'qa' } });
    await m.svc.setPersonaView(OWNER, { persona: 'tenant', unitId: 'A-13-1302' });
    const raised = await m.svc.tenantRaiseSnag(OWNER, { room: 'Kitchen', description: 'Water drips under the kitchen sink', dataUrl: jpeg('defect') });
    const issueKey = data(raised).ref;
    const sent = data(await m.svc.sendFixerRequest(OWNER, { trade: 'plumber', zip: '78701', defect: 'Water drips under the kitchen sink', issueKey }));
    const key = sent.sent ? `${sent.jobId}-1` : '';
    return { m, issueKey, key, jobId: sent.sent ? sent.jobId : '' };
  }

  it('a job from the owner\'s own item carries its photo; another person\'s item is refused', async () => {
    const { m, issueKey, key } = await job();
    const v = data(await m.svc.fixerPortalView(OWNER, { requestKey: key }));
    expect(v).toMatchObject({ kind: 'job', issueKey, photo: true });
    expect(data(await m.svc.fixerJobPhoto(OWNER, { requestKey: key, which: 'defect' })).dataUrl).toBe(jpeg('defect'));
    expect(code(await m.svc.fixerJobPhoto(OWNER, { requestKey: key, which: 'finished' }))).toBe('NOT_FOUND');
    await m.svc.setPersonaView(STRANGER, { persona: 'tenant', unitId: 'A-03-0302' });
    expect(code(await m.svc.sendFixerRequest(STRANGER, { trade: 'plumber', zip: '78701', defect: 'not mine', issueKey }))).toBe('NOT_FOUND');
  });

  it('Done: refused before the pick and without a photo; then the photo is kept, the site engineer is told, a second tap changes nothing', async () => {
    const { m, issueKey, key, jobId } = await job();
    expect(code(await m.svc.fixerJobDone(OWNER, { requestKey: key, dataUrl: jpeg('finished') }))).toBe('INVALID_STATE');
    await m.svc.fixerJobReply(OWNER, { requestKey: key, price: 180, earliest: '2030-01-05' });
    const picked = data(await m.svc.fixerReplies(OWNER, { jobId })).rows.find((r) => r.status === 'quoted')!.fixer;
    data(await m.svc.pickFixer(OWNER, { jobId, fixer: picked }));
    expect(await m.svc.fixerJobDone(OWNER, { requestKey: key })).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: 'Add a photo of the finished work first.' } });
    expect(code(await m.svc.fixerJobDone(OWNER, { requestKey: key, dataUrl: 'data:text/plain;base64,aGk=' }))).toBe('VALIDATION');
    expect(code(await m.svc.fixerJobDone(STRANGER, { requestKey: 'FJ-99-1', dataUrl: jpeg('finished') }))).toBe('NOT_FOUND');
    const done = data(await m.svc.fixerJobDone(OWNER, { requestKey: key, dataUrl: jpeg('finished') }));
    expect(done).toMatchObject({ status: 'done', finishedPhoto: true });
    expect(data(await m.svc.fixerJobPhoto(OWNER, { requestKey: key, which: 'finished' })).dataUrl).toBe(jpeg('finished'));
    const audits = (await m.store.listAudit(issueKey)).filter((a) => a.action === 'fixer_done');
    expect(audits).toHaveLength(1);
    expect(m.jira.issueComments.filter((c) => c.issueKey === issueKey).at(-1)).toMatchObject({ mentions: ['qa2'], text: expect.stringContaining('It waits on your check of the fix.') });
    // The fixer never closes or signs: the item is where it was.
    expect((await m.store.getSnag(issueKey))!.state).toBe('raised');
    expect(data(await m.svc.fixerJobDone(OWNER, { requestKey: key, dataUrl: jpeg('again') }))).toMatchObject({ status: 'done' });
    expect((await m.store.listAudit(issueKey)).filter((a) => a.action === 'fixer_done')).toHaveLength(1);
  });
});

describe('join, approve, send, reply, pick (service)', () => {
  const QA = { accountId: 'akash' };
  const FIXER = { accountId: 'fixer-1' };
  const PERSON = { accountId: 'resident-1' };
  async function site() {
    const m = makeService();
    await m.svc.seedDemo(QA);
    const s = await m.store.getSettings();
    await m.store.putSettings({ ...s, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', url: 'https://x/servicedesk/customer/portal/14', fixerJoinRequestTypeId: '323', fixerJobRequestTypeId: '324' } });
    m.jira.ownerRequests.set('DCP-50', { requestTypeId: '323', reporterAccountId: FIXER.accountId, summary: 'Join as a fixer', description: '' });
    m.jira.admins = new Set([QA.accountId]);
    return m;
  }

  it('a fixer fills the join form on their own request only, and waits for the check', async () => {
    const m = await site();
    expect(data(await m.svc.fixerPortalView(FIXER, { requestKey: 'dcp-50' }))).toMatchObject({ kind: 'join', requestKey: 'DCP-50' });
    expect(code(await m.svc.fixerPortalView(PERSON, { requestKey: 'DCP-50' }))).toBe('NOT_FOUND');
    expect(code(await m.svc.fixerJoinSave(PERSON, { ...FORM, requestKey: 'DCP-50' }))).toBe('NOT_FOUND');
    expect(code(await m.svc.fixerJoinSave(FIXER, { ...FORM, licence: '', requestKey: 'DCP-50' }))).toBe('VALIDATION');
    const r = await m.svc.fixerJoinSave(FIXER, { ...FORM, requestKey: 'DCP-50', status: 'approved', accountId: QA.accountId });
    expect(data(r).fixer).toMatchObject({ status: 'pending', licenseUrl: 'https://www.tdlr.texas.gov/verify.htm' });
    expect((await m.store.getMeta<Fixer>('fixer:f-DCP-50'))!.accountId).toBe(FIXER.accountId);
  });

  it('The site engineer or a Jira admin approves; the fixer cannot, a person with no role cannot; the fixer is told on their request', async () => {
    const m = await site();
    await m.svc.fixerJoinSave(FIXER, { ...FORM, requestKey: 'DCP-50' });
    // In demo mode everyone plays QA, so the fixer could reach the check: they still never decide their own application.
    expect(code(await m.svc.decideFixer(FIXER, { fixerId: 'f-DCP-50', decision: 'approve' }))).toBe('SOD_VIOLATION');
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false, roleMap: { [QA.accountId]: 'qa' } });
    expect(code(await m.svc.decideFixer(PERSON, { fixerId: 'f-DCP-50', decision: 'approve' }))).toBe('FORBIDDEN_ROLE');
    const list = await m.svc.listFixers(QA);
    expect(data(list).fixers[0]).toMatchObject({ id: 'f-DCP-50', status: 'pending', licence: 'RC-20931' });
    expect(code(await m.svc.decideFixer(QA, { fixerId: 'demo-fixer-1', decision: 'decline' }))).toBe('INVALID_STATE');
    expect(code(await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'maybe' }))).toBe('VALIDATION');
    expect(data(await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'approve' })).fixer.status).toBe('approved');
    expect(m.jira.comments.at(-1)).toEqual({ key: 'DCP-50', body: expect.stringMatching(/^You are approved\./) });
    expect(code(await m.svc.fixerJoinSave(FIXER, { ...FORM, requestKey: 'DCP-50' }))).toBe('INVALID_STATE');
  });

  it('a job goes to the real fixer as a portal request they take part in; they reply; the person picks; the others are told', async () => {
    const m = await site();
    await m.svc.fixerJoinSave(FIXER, { ...FORM, requestKey: 'DCP-50' });
    await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'approve' });
    const sent = await m.svc.sendFixerRequest(PERSON, { trade: 'roofer', zip: '78701', defect: 'damp patch on the ceiling', area: 'Upstairs bedroom', answers: 'Q: Wet now?\nA: Damp' });
    expect(sent.ok && sent.data.sent).toBe(true);
    const names = sent.ok && sent.data.sent ? sent.data.sentTo.map((x) => x.fixer) : [];
    expect(names).toContain('Northgate Roof Care');
    expect(names.length).toBe(3);
    const req = m.jira.portalRequests.at(-1)!;
    expect(req).toMatchObject({ requestTypeId: '324', punchKey: '' });
    expect(req.description).not.toMatch(/resident-1/);
    expect(m.jira.participants.get(req.key)).toEqual([FIXER.accountId]);
    // Only that fixer sees it; a person with no tie to it gets "not found".
    expect(code(await m.svc.fixerPortalView(PERSON, { requestKey: req.key }))).toBe('NOT_FOUND');
    expect(data(await m.svc.fixerPortalView(FIXER, { requestKey: req.key }))).toMatchObject({ kind: 'job', area: 'Upstairs bedroom', status: 'sent' });
    expect(data(await m.svc.fixerJobReply(FIXER, { requestKey: req.key, price: 450, earliest: '2030-01-05' }))).toMatchObject({ status: 'quoted', price: 450 });
    expect(code(await m.svc.fixerJobReply(FIXER, { requestKey: req.key, decline: true }))).toBe('INVALID_STATE');
    // A fictional fixer replies too (demo mode), then the person picks the real one.
    const other = sent.ok && sent.data.sent ? sent.data.jobId : '';
    await m.svc.fixerJobReply(PERSON, { requestKey: `${other}-1`, price: 600, earliest: '2030-01-03' });
    const replies = await m.svc.fixerReplies(PERSON, {});
    expect(data(replies).rows.filter((r) => r.status === 'quoted').length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(data(replies))).not.toMatch(/recommend|best|top rated/i);
    expect(code(await m.svc.fixerReplies(FIXER, {}))).toBe('NOT_FOUND');
    expect(code(await m.svc.pickFixer(FIXER, { fixer: 'Northgate Roof Care' }))).toBe('NOT_FOUND');
    const pick = await m.svc.pickFixer(PERSON, { fixer: 'northgate roof care' });
    expect(data(pick)).toMatchObject({ picked: 'Northgate Roof Care', contact: '512-555-0142', licence: 'RC-20931' });
    expect(m.jira.comments.filter((c) => c.key === req.key).map((c) => c.body)).toEqual(['You were chosen for this job. The person will contact you with the address.']);
    expect(code(await m.svc.pickFixer(PERSON, { fixer: 'Northgate Roof Care' }))).toBe('INVALID_STATE');
    expect(code(await m.svc.fixerJobReply(FIXER, { requestKey: req.key, price: 1, earliest: '2030-01-05' }))).toBe('INVALID_STATE');
  });

  it('a declined fixer gets no jobs', async () => {
    const m = await site();
    await m.svc.fixerJoinSave(FIXER, { ...FORM, requestKey: 'DCP-50' });
    await m.svc.decideFixer(QA, { fixerId: 'f-DCP-50', decision: 'decline' });
    const sent = await m.svc.sendFixerRequest(PERSON, { trade: 'roofer', zip: '78701', defect: 'damp patch on the ceiling' });
    expect(sent.ok && sent.data.sent && sent.data.sentTo.map((x) => x.fixer)).not.toContain('Northgate Roof Care');
  });
});
