// Lane I (21 Dec): the owner's fixer chain end to end. Report, the fixers a job goes to on the rings, ask, replies, pick
// (Call, Email, license, earliest day), the fixer's Done, QA's Check tile with both photos, QA's look, the owner's card.
// Plus the portal's own calls, staff's read-only What happens next, the owner-next screen for app reports, Skyline.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService } from './helpers';
import { builderLinks, reachOf } from '../src/service/fixers';
import { mayCall } from '../src/service/surfaces';
import { fixersNear } from '../remote-agent/src/public';
import { demoDirectory } from '../src/core/publicDirectory';
import type { Result } from '../src/core/types';

const data = <T>(r: Result<T>): T => (r.ok ? r.data : expect.fail(r.error.message));
const code = (r: Result<unknown>) => (r.ok ? 'ok' : r.error.code);
const OWNER = { accountId: 'owner-1' };
const QA = { accountId: 'qa2' };

async function chain() {
  const m = makeService();
  await m.svc.seedDemo({ accountId: 'akash' });
  await m.store.putSettings({ ...(await m.store.getSettings()), roleMap: { qa2: 'qa' } });
  await m.svc.setPersonaView(OWNER, { persona: 'tenant', unitId: 'A-13-1302' });
  const issueKey = data(await m.svc.tenantRaiseSnag(OWNER, { room: 'Kitchen', description: 'Water drips under the kitchen sink', dataUrl: jpeg('defect') })).ref;
  return { m, issueKey };
}

describe('reach and the public builder name', () => {
  it('a free text contact gives a phone and an email when it holds them', () => {
    expect(reachOf('(512) 555-0101, jobs@leakwise.example')).toEqual({ phone: '(512) 555-0101', email: 'jobs@leakwise.example' });
    expect(reachOf('512-555-0142')).toEqual({ phone: '512-555-0142' });
    expect(reachOf('a@b.co')).toEqual({ email: 'a@b.co' });
    expect(reachOf('Front desk')).toEqual({});
  });
  it('the public page gets each fixer\'s bearing, so it draws the same rings as the app', () => {
    const rows = fixersNear(demoDirectory(), 'plumber', '78701');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => typeof r.miles === 'number' && typeof r.bearing === 'number')).toBe(true);
  });
  it('the public report button falls back to Skyline, never the old fictional name', () => {
    const l = builderLinks({ portal: { url: 'https://x.atlassian.net/servicedesk/customer/portal/1', ownerRequestTypeId: '5' } } as never);
    expect(l?.name).toBe('Skyline');
  });
});

describe('the owner fixer chain (service)', () => {
  it('rings, ask, reply, pick with Call and Email, Done, the Check tile, the site engineer looks, the owner card shows it; nothing closes', async () => {
    const { m, issueKey } = await chain();
    const near = data(await m.svc.fixersNear(OWNER, { trade: 'plumbing' }));
    expect(near.homeZip).toBe('78701');
    expect(near.nearby.length).toBeGreaterThan(0);
    expect(near.nearby.every((n) => n.miles !== undefined && n.bearing !== undefined)).toBe(true);
    const sent = data(await m.svc.sendFixerRequest(OWNER, { trade: 'plumbing', zip: '78701', defect: 'Water drips under the kitchen sink', issueKey }));
    if (!sent.sent) return expect.fail('not sent');
    // The rings before asking are the fixers the job went to, in the same order.
    expect(sent.sentTo.map((s) => s.fixer)).toEqual(near.nearby.map((n) => n.name));
    const key = `${sent.jobId}-1`;
    data(await m.svc.fixerJobReply(OWNER, { requestKey: key, price: 180, earliest: '2030-01-05' }));
    const rep = data(await m.svc.fixerReplies(OWNER, { jobId: sent.jobId }));
    expect(rep.rows[0]).toMatchObject({ status: 'quoted', price: 180 });
    expect(rep.rows[0].bearing).toBeTypeOf('number');
    const pick = data(await m.svc.pickFixer(OWNER, { jobId: sent.jobId, fixer: rep.rows[0].fixer }));
    expect(pick.pickedFixer).toMatchObject({ fixer: rep.rows[0].fixer, earliest: '2030-01-05', price: 180, licenceState: 'TX' });
    expect(pick.pickedFixer?.phone).toMatch(/555-01/);
    expect(pick.pickedFixer?.email).toMatch(/@.*\.example$/);
    expect(data(await m.svc.fixerReplies(OWNER, { jobId: sent.jobId })).pickedFixer?.phone).toBe(pick.pickedFixer?.phone);
    // The owner's card: the faces, the pick, and the way back into What happens next.
    let card = data(await m.svc.tenantView(OWNER)).snags.find((s) => s.ref === issueKey)!;
    expect(card.fixer).toMatchObject({ jobId: sent.jobId, picked: rep.rows[0].fixer });
    expect(card.fixer?.faces[0]).toMatchObject({ status: 'chosen', price: 180 });
    const again = data(await m.svc.tenantNext(OWNER, { ref: issueKey }));
    expect(again).toMatchObject({ jobId: sent.jobId, room: 'Kitchen' });
    expect(again.next.link).toBeUndefined();
    // No Check tile before the fixer is done.
    const tile = async () => data(await m.svc.getDashboard(QA)).approvals.find((a) => a.issueKey === issueKey && /fixer/.test(a.what));
    expect(await tile()).toBeUndefined();
    expect(code(await m.svc.checkFixerWork(QA, { issueKey, looksDone: true }))).toBe('INVALID_STATE');
    data(await m.svc.fixerJobDone(OWNER, { requestKey: key, dataUrl: jpeg('finished') }));
    const t = await tile();
    expect(t).toMatchObject({ role: 'qa', unitId: 'A-13-1302', photo: { key: expect.stringContaining(issueKey) }, done: { key: expect.stringContaining(issueKey) } });
    expect(t!.photo!.key).not.toBe(t!.done!.key);
    card = data(await m.svc.tenantView(OWNER)).snags.find((s) => s.ref === issueKey)!;
    expect(card.fixer?.done?.photoKey).toBe(t!.done!.key);
    expect(card.fixer?.check).toBeUndefined();
    // Only QA looks; the owner cannot, and a missing answer is refused.
    expect(code(await m.svc.checkFixerWork(OWNER, { issueKey, looksDone: true }))).toBe('FORBIDDEN_ROLE');
    expect(code(await m.svc.checkFixerWork(QA, { issueKey }))).toBe('VALIDATION');
    const state = (await m.store.getSnag(issueKey))!.state;
    expect(data(await m.svc.checkFixerWork(QA, { issueKey, looksDone: true }))).toEqual({ issueKey, ok: true });
    // A second tap answers with the first; the tile is gone; the owner's card shows QA's look.
    expect(data(await m.svc.checkFixerWork(QA, { issueKey, looksDone: false }))).toEqual({ issueKey, ok: true });
    expect(await tile()).toBeUndefined();
    expect(data(await m.svc.tenantView(OWNER)).snags.find((s) => s.ref === issueKey)!.fixer?.check).toBe('done');
    expect((await m.store.listAudit(issueKey)).filter((a) => a.action === 'fixer_checked')).toHaveLength(1);
    // A look is not a sign: the item stays where the gate keeps it.
    expect((await m.store.getSnag(issueKey))!.state).toBe(state);
  });

  // Round 3, K2: QA's look leads somewhere. Looks done becomes the Sign tile (the gate still decides); Not done goes
  // back to the fixer with both photos and Done open again; the staff item shows the done photo and QA's mark.
  async function doneJob() {
    const { m, issueKey } = await chain();
    const sent = data(await m.svc.sendFixerRequest(OWNER, { trade: 'plumbing', zip: '78701', defect: 'Water drips under the kitchen sink', issueKey }));
    if (!sent.sent) throw new Error('not sent');
    const key = `${sent.jobId}-1`;
    data(await m.svc.fixerJobReply(OWNER, { requestKey: key, price: 180, earliest: '2030-01-05' }));
    const rep = data(await m.svc.fixerReplies(OWNER, { jobId: sent.jobId }));
    data(await m.svc.pickFixer(OWNER, { jobId: sent.jobId, fixer: rep.rows[0].fixer }));
    data(await m.svc.fixerJobDone(OWNER, { requestKey: key, dataUrl: jpeg('finished') }));
    const tiles = async () => data(await m.svc.getDashboard(QA)).approvals.filter((a) => a.issueKey === issueKey);
    return { m, issueKey, key, tiles };
  }

  it('K2: Looks done turns the Check tile into the Sign tile; the item stays where the gate keeps it', async () => {
    const { m, issueKey, tiles } = await doneJob();
    const state = (await m.store.getSnag(issueKey))!.state;
    data(await m.svc.checkFixerWork(QA, { issueKey, looksDone: true }));
    const t = await tiles();
    expect(t.some((a) => /^Check the fixer's work/.test(a.what))).toBe(false);
    const sign = t.find((a) => /^Sign and close/.test(a.what));
    expect(sign).toMatchObject({ role: 'qa', unitId: 'A-13-1302' });
    expect(sign!.done).toBeUndefined();
    expect((await m.store.getSnag(issueKey))!.state).toBe(state);
    const job = data(await m.svc.itemFixerJob(QA, { issueKey }))!;
    expect(job).toMatchObject({ check: 'done', done: { photoKey: expect.stringContaining(issueKey) }, report: expect.stringContaining(issueKey) });
  });

  it('K2: Not done shows the fixer both photos with the mark and opens Done again; a new Done brings the Check back', async () => {
    const { m, issueKey, key, tiles } = await doneJob();
    const first = data(await m.svc.itemFixerJob(QA, { issueKey }))!.done!.photoKey;
    data(await m.svc.checkFixerWork(QA, { issueKey, looksDone: false }));
    expect((await tiles()).some((a) => /fixer|^Sign and close/.test(a.what))).toBe(false);
    const v = data(await m.svc.fixerPortalView(OWNER, { requestKey: key }));
    expect(v).toMatchObject({ kind: 'job', status: 'chosen', check: 'not', photo: true, finishedPhoto: true });
    expect(data(await m.svc.tenantView(OWNER)).snags.find((s) => s.ref === issueKey)!.fixer?.check).toBe('not');
    expect(data(await m.svc.itemFixerJob(QA, { issueKey }))).toMatchObject({ check: 'not' });
    // The fixer fixes it again: a new photo and Done; QA looks again.
    data(await m.svc.fixerJobDone(OWNER, { requestKey: key, dataUrl: jpeg('finished-again') }));
    const again = (await tiles()).find((a) => /^Check the fixer's work/.test(a.what));
    expect(again?.done?.key).toBeTruthy();
    expect(again!.done!.key).not.toBe(first);
    expect(data(await m.svc.fixerPortalView(OWNER, { requestKey: key }))).not.toHaveProperty('check');
    expect(data(await m.svc.checkFixerWork(QA, { issueKey, looksDone: true }))).toEqual({ issueKey, ok: true });
    expect((await m.store.listAudit(issueKey)).filter((a) => a.action === 'fixer_checked')).toHaveLength(2);
  });

  it('K3: the staff rings and the owner\'s rings are one source; a ring pick is sent the job by name; offers carry bearings', async () => {
    const { m, issueKey } = await chain();
    const staff = data(await m.svc.nearbyContractors(QA, { trade: 'plumbing', issueKey }));
    const owner = data(await m.svc.fixersNear(OWNER, { trade: 'plumbing' }));
    const loose = staff.nearby.filter((n) => !n.onWorkOrder).map((n) => n.name);
    expect(owner.nearby.map((n) => n.name).every((n) => loose.includes(n))).toBe(true);
    expect(loose.every((n) => owner.nearby.some((o) => o.name === n) || staff.nearby.find((x) => x.name === n)?.fixer)).toBe(true);
    const sent = data(await m.svc.sendItemJob(QA, { issueKey, fixer: loose[0] }));
    expect(sent.sent && sent.sentTo.map((s) => s.fixer)).toEqual([loose[0]]);
    const job = data(await m.svc.itemFixerJob(QA, { issueKey }))!;
    expect(job.rows[0].bearing).toBeTypeOf('number');
  });

  it('K4: the ask, each price and the pick reach the item trail; the one price is the quote, never summed', async () => {
    const { m, issueKey, tiles: _t } = await doneJob();
    const acts = (await m.store.listAudit(issueKey)).map((a) => a.action);
    for (const a of ['fixer_asked', 'fixer_priced', 'fixer_picked', 'fixer_done']) expect(acts).toContain(a);
    const thread = data(await m.svc.getItemThread(QA, { issueKey })).rows.map((r) => r.words);
    expect(thread).toEqual(expect.arrayContaining([expect.stringMatching(/^Asked 3 fixers near the home for a price$/), expect.stringMatching(/quoted \$180$/), expect.stringMatching(/^Picked .* at the quoted \$180$/)]));
    expect(data(await m.svc.ownerNextForUnit(QA, { unitId: 'A-13-1302' })).items.find((i) => i.issueKey === issueKey)?.fixer?.quote).toMatchObject({ amount: 180, picked: true });
  });

  it('K4: jobQuote is the picked price, else the lowest quote with from; the record shows it as a lozenge', async () => {
    const { jobQuote, fixerQuoteWords } = await import('../src/core/fixerNetwork');
    const o = (fixerId: string, status: string, price?: number) => ({ fixerId, name: fixerId, status, ...(price !== undefined ? { price } : {}) }) as never;
    expect(jobQuote({ offers: [o('a', 'sent')] })).toBeUndefined();
    expect(jobQuote({ offers: [o('a', 'quoted', 300), o('b', 'quoted', 200)] })).toEqual({ fixer: 'b', amount: 200, picked: false, from: true });
    expect(jobQuote({ offers: [o('a', 'chosen', 300), o('b', 'not_chosen', 200)], pickedFixerId: 'a' })).toEqual({ fixer: 'a', amount: 300, picked: true });
    expect(fixerQuoteWords({ fixer: 'Leakwise Plumbing', amount: 180, picked: true })).toBe('Leakwise Plumbing quoted $180, picked');
  });

  it('staff see the owner\'s What happens next read only, with the Jira link; the owner cannot call it', async () => {
    const { m, issueKey } = await chain();
    const r = data(await m.svc.ownerNextForUnit(QA, { unitId: 'A-13-1302' }));
    expect(r.items.map((i) => i.issueKey)).toContain(issueKey);
    expect(r.items.find((i) => i.issueKey === issueKey)!.next.link).toMatch(new RegExp(`/browse/${issueKey}$`));
    expect(code(await m.svc.ownerNextForUnit(OWNER, { unitId: 'A-13-1302' }))).toBe('FORBIDDEN_ROLE');
  });

  it('open-screen owner-next for a report made in the owner app opens the Owners lens on the unit', async () => {
    const { m, issueKey } = await chain();
    (m.svc as unknown as { deps: { towerUrl: (q: string) => Promise<string> } }).deps.towerUrl = async (q) => `https://site/p?${q}`;
    expect(await m.svc.openScreen(QA, { screen: 'owner-next', issueKey })).toMatchObject({ ok: true, data: { link: `[Open what happens next for the owner of ${issueKey}](https://site/p?tab=owners&flat=A-13-1302)` } });
  });

  it('the portal owner asks, reads replies and picks on their own request only; the calls are on the portal list', async () => {
    const m = makeService();
    await m.svc.seedDemo({ accountId: 'akash' });
    const s = await m.store.getSettings();
    await m.store.putSettings({ ...s, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'https://x/servicedesk/customer/portal/14' } });
    const sn = (await m.store.listSnags()).find((x) => x.discipline === 'plumbing' && !['signed', 'closed', 'no_defect'].includes(x.state))!;
    await m.store.putSnag({ ...sn, ownerRequestKey: 'DCP-9', source: 'tenant' });
    m.jira.ownerRequests.set('DCP-9', { requestTypeId: '321', reporterAccountId: OWNER.accountId, summary: 'Leak', description: '' });
    expect(code(await m.svc.ownerFixersNear({ accountId: 'someone' }, { requestKey: 'DCP-9' }))).toBe('FORBIDDEN_ROLE');
    expect(data(await m.svc.ownerFixersNear(OWNER, { requestKey: 'DCP-9' })).nearby.length).toBeGreaterThan(0);
    const sent = data(await m.svc.ownerAskFixers(OWNER, { requestKey: 'DCP-9' }));
    if (!sent.sent) return expect.fail('not sent');
    expect((await m.store.getMeta<{ issueKey?: string }>(`fixerjob:${sent.jobId}`))?.issueKey).toBe(sn.issueKey);
    expect(data(await m.svc.ownerFixerReplies(OWNER, { requestKey: 'DCP-9', jobId: sent.jobId })).rows.length).toBe(sent.sentTo.length);
    expect(code(await m.svc.ownerPickFixer(OWNER, { requestKey: 'DCP-9', jobId: sent.jobId, fixer: sent.sentTo[0].fixer }))).toBe('INVALID_STATE');
    // The crew proposed a visit: the owner answers it from the portal card, on their own request only.
    await m.store.putSnag({ ...(await m.store.getSnag(sn.issueKey))!, accessRequest: 'Tue 9 to 11' });
    expect(code(await m.svc.ownerAnswerVisit({ accountId: 'someone' }, { requestKey: 'DCP-9', answer: 'suits' }))).toBe('FORBIDDEN_ROLE');
    expect(code(await m.svc.ownerAnswerVisit(OWNER, { requestKey: 'DCP-9', answer: 'maybe' }))).toBe('VALIDATION');
    expect(data(await m.svc.ownerAnswerVisit(OWNER, { requestKey: 'DCP-9', answer: 'another' }))).toEqual({ answer: 'another' });
    const portal = { moduleKey: 'hl-portal-step' };
    for (const n of ['ownerFixersNear', 'ownerAskFixers', 'ownerFixerReplies', 'ownerPickFixer', 'ownerAnswerVisit']) expect(mayCall(n, portal)).toBe(true);
    for (const n of ['fixersNear', 'checkFixerWork', 'ownerNextForUnit', 'tenantNext', 'sendFixerRequest']) expect(mayCall(n, portal)).toBe(false);
  });
});
