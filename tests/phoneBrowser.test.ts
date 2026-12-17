// A phone browser does what the Android app does (except point-and-speak): the web walk raises with the photo read,
// the resident taps their own photo in the portal, and a send the outbox repeats is recorded once.
import { describe, expect, it } from 'vitest';
import { PhotoLookDesk } from '../src/service/photoLook';
import { PropertySetup } from '../src/service/propertySetup';
import { LOOK_PROPERTY, type LookReply, type PhotoLook } from '../src/core/look';
import type { LookCall } from '../src/service/ports';
import { jpeg, makeService } from './helpers';

const QA = { accountId: 'akash' };
const reply = (over: Partial<LookReply> = {}): LookReply => ({ seen: 'A brown stain on the ceiling.', trade: 'mold-water', hazard: false, question: 'Is it wet now?', confidence: 0.7, model: 'test-model', ...over });
const looker = () => {
  const calls: LookCall[] = [];
  return { calls, async look(i: LookCall) { calls.push(i); return i.history?.length ? reply({ seen: 'It is wet.', question: null, hazard: true }) : reply(); } };
};
const crop = jpeg('crop');
const raise = { unitId: 'A-14-1401', room: 'Master bath', discipline: 'plumbing', rawText: 'Water stain on the ceiling', dataUrl: jpeg('frame') };

async function qaSite() {
  const l = looker();
  const m = makeService({ looker: l });
  await m.svc.seedDemo(QA, {});
  await m.svc.setActingRole(QA, { role: 'qa' });
  return { ...m, l };
}

describe('the web walk raises with the photo read', () => {
  it('makes a labelled capture issue with the property, crop.jpg and the photo; the capture trigger reads the crop', async () => {
    const w = await qaSite();
    const r = await w.svc.raiseCapture(QA, { ...raise, cropDataUrl: crop, pointX: 0.3, pointY: 0.6, clientId: 'walk0001' });
    expect(r.ok && r.data.look).toBe(true);
    const key = r.ok ? r.data.issueKey : '';
    expect(w.jira.issues.get(key)?.labels).toContain('handoverlens-capture');
    expect(await w.jira.getIssueProperty(key, 'handoverlens.capture')).toMatchObject({ unitId: 'A-14-1401', room: 'Master bath', pointX: 0.3, pointY: 0.6 });
    expect((await w.jira.listAttachments(key)).map((a) => a.fileName).sort()).toEqual(['crop.jpg', 'photo.jpg']);
    // The trigger on the same issue: the item is already made (never a second one), then the read starts from the crop.
    const again = await w.svc.ingestCapture(key, QA.accountId);
    expect(!again.ok && again.error.code).toBe('INVALID_STATE');
    const desk = new PhotoLookDesk({ jira: w.jira, looker: w.l, log: () => undefined });
    expect((await desk.onCapture(key))?.status).toBe('ready');
    expect(w.l.calls[0]).toMatchObject({ crop, words: raise.rawText, room: 'Master bath' });
    const read = await w.svc.photoRead(QA, { issueKey: key });
    expect(read.ok && read.data.status).toBe('ready');
    const chain = await w.svc.getSnagChain(QA, { issueKey: key });
    expect(chain.ok && chain.data.look?.seen).toBe('A brown stain on the ceiling.');
  });

  it('one send raises once: the outbox repeat gets the same item; a refusal frees the id for the fixed send', async () => {
    const w = await qaSite();
    const bad = await w.svc.raiseCapture(QA, { ...raise, room: 'Garage', clientId: 'walk0002' });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    const first = await w.svc.raiseCapture(QA, { ...raise, cropDataUrl: crop, clientId: 'walk0002' });
    const repeat = await w.svc.raiseCapture(QA, { ...raise, cropDataUrl: crop, clientId: 'walk0002' });
    expect(first.ok && repeat.ok && repeat.data.issueKey).toBe(first.ok ? first.data.issueKey : 'none');
    expect([...w.jira.issues.values()].filter((i) => i.labels?.includes('handoverlens-capture')).length).toBe(1);
    // The send's row expires on its own (KVS ttl), so per-send keys never pile up.
    expect(w.store.metaTtl.get(`send:${QA.accountId}:walk0002`)).toBe(30);
  });

  it('refuses a send id or a crop that is not what the phone sends', async () => {
    const w = await qaSite();
    const id = await w.svc.raiseCapture(QA, { ...raise, clientId: 'NOT valid!' });
    expect(!id.ok && id.error.code).toBe('VALIDATION');
    const big = `data:image/jpeg;base64,${btoa('x'.repeat(171_000))}`;
    const c = await w.svc.raiseCapture(QA, { ...raise, cropDataUrl: big });
    expect(!c.ok && c.error.message).toMatch(/170 KB/);
    const png = await w.svc.raiseCapture(QA, { ...raise, cropDataUrl: 'data:image/png;base64,aGk=' });
    expect(png.ok).toBe(false);
  });

  it('with no photo it is the plain raise: no label, no read', async () => {
    const w = await qaSite();
    const { dataUrl: _d, ...words } = raise;
    const r = await w.svc.raiseCapture(QA, words);
    expect(r.ok && r.data.look).toBe(false);
    expect(w.jira.issues.get(r.ok ? r.data.issueKey : '')?.labels ?? []).not.toContain('handoverlens-capture');
  });

  it('the site team answers the open question in the page: the next round runs; an owner cannot', async () => {
    const w = await qaSite();
    const r = await w.svc.raiseCapture(QA, { ...raise, cropDataUrl: crop });
    const key = r.ok ? r.data.issueKey : '';
    await new PhotoLookDesk({ jira: w.jira, looker: w.l, log: () => undefined }).onCapture(key);
    const a = await w.svc.answerPhotoRead(QA, { issueKey: key, answer: 'Yes, wet' });
    expect(a.ok && a.data.look).toMatchObject({ round: 2, seen: 'It is wet.', hazard: true, answers: [{ q: 'Is it wet now?', a: 'Yes, wet' }] });
    expect((await w.svc.answerPhotoRead(QA, { issueKey: key, answer: 'again' })).ok).toBe(false);
    await w.svc.setPersonaView(QA, { persona: 'tenant', unitId: 'A-14-1401' });
    expect((await w.svc.answerPhotoRead(QA, { issueKey: key, answer: 'x' })).ok).toBe(false);
  });
});

describe('the crew step from the outbox', () => {
  it('a duplicate send records the step once and answers the same', async () => {
    const m = makeService();
    await m.svc.seedDemo(QA, {});
    m.jira.links.set('DCP-1', 'HL-3');
    const sub = { accountId: 'portal-customer-1' };
    const send = { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('portal-3'), clientId: 'step0003a' };
    const one = await m.svc.portalRecordStep(sub, send);
    const two = await m.svc.portalRecordStep(sub, send);
    expect(one.ok && one.data.status).toBe('verified');
    expect(two).toEqual(one);
    expect((await m.store.listRecords('HL-3')).filter((x) => x.seq === 3).length).toBe(1);
    expect(m.store.metaTtl.get('send:portal-customer-1:step0003a')).toBe(30);
    expect((await m.svc.portalRecordStep(sub, { ...send, clientId: 'bad id' })).ok).toBe(false);
  });
});

describe('the resident taps their own photo in the portal', () => {
  async function ownerSite() {
    const l = looker();
    const m = makeService({ looker: l });
    const admin = { accountId: 'akash' };
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Kitchen', 'Bath'] }, handoverDate: '2026-10-01' });
    await ps.saveOwners(admin, { owners: [{ unitId: 'A-02-201', email: 'pat@example.test' }] });
    await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', demoMode: true, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' } });
    m.jira.ownerRequests.set('DCP-9', { requestTypeId: '321', reporterAccountId: 'owner-1', reporterEmail: 'pat@example.test', summary: 'Water under the kitchen sink', description: 'It drips when the tap runs.', photoDataUrl: jpeg('owner') });
    const made = await m.svc.ingestOwnerReport('DCP-9');
    return { ...m, l, key: made.ok ? made.data.issueKey! : '' };
  }
  const owner = { accountId: 'owner-1' };

  it('their photo to tap, then the read on the punch item, then their answer; QA sees it in the panel', async () => {
    const w = await ownerSite();
    const v = await w.svc.ownerView(owner, { requestKey: 'DCP-9' });
    expect(v.ok && v.data.pinPhoto).toBe(jpeg('owner'));
    const r = await w.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5, cropDataUrl: crop });
    expect(r.ok && r.data.look).toMatchObject({ status: 'ready', question: 'Is it wet now?' });
    expect(w.l.calls[0]).toMatchObject({ crop, frame: jpeg('owner'), words: 'It drips when the tap runs.', room: 'Kitchen' });
    expect((await w.jira.getIssueProperty(w.key, LOOK_PROPERTY)) as PhotoLook).toMatchObject({ status: 'ready' });
    const after = await w.svc.ownerView(owner, { requestKey: 'DCP-9' });
    expect(after.ok && after.data.pinPhoto).toBeUndefined();
    expect(after.ok && after.data.look?.seen).toBe('A brown stain on the ceiling.');
    expect((await w.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5 })).ok).toBe(false);
    const a = await w.svc.ownerLookAnswer(owner, { requestKey: 'DCP-9', answer: 'Yes it is wet' });
    expect(a.ok && a.data.look.round).toBe(2);
  });

  it('only the person who reported it; a tap must be on the photo', async () => {
    const w = await ownerSite();
    expect((await w.svc.ownerPinLook({ accountId: 'someone-else' }, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5 })).ok).toBe(false);
    expect((await w.svc.ownerLookAnswer({ accountId: 'someone-else' }, { requestKey: 'DCP-9', answer: 'x' })).ok).toBe(false);
    const off = await w.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 2, pointY: 0.5 });
    expect(!off.ok && off.error.code).toBe('VALIDATION');
    expect(w.l.calls.length).toBe(0);
  });
});
