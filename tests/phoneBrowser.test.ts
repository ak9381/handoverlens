// A phone browser does what the Android app does (except point-and-speak): the web walk raises with the photo read,
// the resident taps their own photo in the portal, and a send the outbox repeats is recorded once.
import { describe, expect, it } from 'vitest';
import { PhotoLookDesk } from '../src/service/photoLook';
import { PropertySetup } from '../src/service/propertySetup';
import { otherRequest } from '../src/service/surfaces';
import { sendLabel } from '../src/service/service';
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
    expect(w.store.metaTtl.get(`send:raiseCapture:${QA.accountId}:walk0002`)).toBe(30);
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
    // The crew on its own item passes the item check; only the site team may answer.
    const r2 = await w.svc.raiseCapture(QA, { ...raise, rawText: 'Second stain by the vent', cropDataUrl: crop });
    const k2 = r2.ok ? r2.data.issueKey : '';
    await new PhotoLookDesk({ jira: w.jira, looker: w.l, log: () => undefined }).onCapture(k2);
    await w.svc.setActingRole(QA, { role: 'contractor', issueKey: k2, company: 'AquaSeal Contractors' });
    const crewTry = await w.svc.answerPhotoRead(QA, { issueKey: k2, answer: 'Yes' });
    expect(!crewTry.ok && crewTry.error.message).toBe('The site team answers the photo read.');
  });
});

describe('one send id never makes a second Jira issue', () => {
  const issues = (w: { jira: { issues: Map<string, { labels?: string[] }> } }) => [...w.jira.issues.values()].filter((i) => i.labels?.includes('handoverlens-capture')).length;
  const row = 'send:raiseCapture:akash:walk0100';
  const OLD = '2020-01-01T00:00:00.000Z';
  const FUTURE = new Date(8.64e15).toISOString();

  it('a run that died after saving the item: the repeat returns that item', async () => {
    const w = await qaSite();
    const first = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    const key = first.ok ? first.data.issueKey : '';
    // A fresh row (not stale): only found can answer it, never a rerun.
    await w.store.putMeta(row, { at: new Date(8.64e15).toISOString(), issueKey: key });
    const again = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(again.ok && again.data.issueKey).toBe(key);
    expect(issues(w)).toBe(1);
  });

  it('a run that died after Jira made the issue but before the item: a young row waits, an old one is finished on that issue', async () => {
    const w = await qaSite();
    const [key] = await w.jira.createIssues('HL', 'Task', [{ summary: 'made by a run that died', description: '', labels: ['handoverlens-capture'] }]);
    await w.store.putMeta(row, { at: new Date(8.64e15).toISOString(), issueKey: key });
    const young = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(!young.ok && young.error.code).toBe('CONFLICT');
    await w.store.putMeta(row, { at: '2020-01-01T00:00:00.000Z', issueKey: key });
    const old = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(old.ok && old.data.issueKey).toBe(key);
    expect(await w.store.getSnag(key)).toBeTruthy();
    expect(issues(w)).toBe(1);
  });

  it('a crash between Jira\'s create and the row\'s write: the takeover finds the issue by its send label', async () => {
    const w = await qaSite();
    const label = await sendLabel(QA.accountId, 'walk0100');
    const [key] = await w.jira.createIssues('HL', 'Task', [{ summary: 'made, then the run died', description: '', labels: ['handoverlens-capture', label] }]);
    await w.store.putMeta(row, { at: OLD });
    const r = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(r.ok && r.data.issueKey).toBe(key);
    expect(issues(w)).toBe(1);
    // Once the row holds the key, the label comes off: labels never pile up in Jira.
    expect(w.jira.issues.get(key)?.labels).not.toContain(label);
  });

  it('a send leaves no send label on its issue', async () => {
    const w = await qaSite();
    const r = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0101' });
    const labels = w.jira.issues.get(r.ok ? r.data.issueKey : '')?.labels ?? [];
    expect(labels.filter((l) => l.startsWith('ssf-send-'))).toEqual([]);
    expect(labels).toContain('handoverlens-capture');
  });

  it("Jira made the issue but the answer was lost: the row stays stopped and the next send finds it, one issue", async () => {
    const w = await qaSite();
    const create = w.jira.createIssues.bind(w.jira);
    let lose = true;
    w.jira.createIssues = async (...a) => { const keys = await create(...a); if (lose) { lose = false; throw new Error('socket hang up'); } return keys; };
    const first = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(!first.ok && first.error.code).toBe('INTERNAL');
    expect(await w.store.getMeta(row)).toMatchObject({ stopped: true });
    const second = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(second.ok).toBe(true);
    expect(issues(w)).toBe(1);
  });

  it("another person's send never reaches this person's issue: the label is bound to the account", async () => {
    const w = await qaSite();
    const OTHER = { accountId: 'sam' };
    await w.svc.setActingRole(OTHER, { role: 'qa' });
    // QA's issue from a run that died before its item, with QA's label; the other person sends the same id.
    const [key] = await w.jira.createIssues('HL', 'Task', [{ summary: 'The site engineer made this', description: '', labels: ['handoverlens-capture', await sendLabel(QA.accountId, 'walk0100')] }]);
    await w.store.putMeta('send:raiseCapture:sam:walk0100', { at: OLD });
    const r = await w.svc.raiseCapture(OTHER, { ...raise, clientId: 'walk0100' });
    expect(r.ok && r.data.issueKey).not.toBe(key);
  });

  it("a row or a label that points at another person's item: a fresh raise, never theirs", async () => {
    const w = await qaSite();
    const OTHER = { accountId: 'sam' };
    await w.svc.setActingRole(OTHER, { role: 'qa' });
    const theirs = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0200' });
    const key = theirs.ok ? theirs.data.issueKey : '';
    const before = JSON.stringify(await w.store.getSnag(key));
    // The row says the other person's send made QA's issue.
    await w.store.putMeta('send:raiseCapture:sam:walk0300', { at: OLD, issueKey: key, stopped: true });
    const a = await w.svc.raiseCapture(OTHER, { ...raise, rawText: 'Sam saw this one', clientId: 'walk0300' });
    expect(a.ok && a.data.issueKey).not.toBe(key);
    // The other person's own label put on QA's issue.
    w.jira.issues.get(key)!.labels = [...(w.jira.issues.get(key)!.labels ?? []), await sendLabel('sam', 'walk0400')];
    await w.store.putMeta('send:raiseCapture:sam:walk0400', { at: OLD });
    const b = await w.svc.raiseCapture(OTHER, { ...raise, rawText: 'Sam saw another', clientId: 'walk0400' });
    expect(b.ok && b.data.issueKey).not.toBe(key);
    expect(JSON.stringify(await w.store.getSnag(key))).toBe(before);
  });

  it('one taker per stale row: a fresh takeover claim answers CONFLICT, a stale one is taken over', async () => {
    const w = await qaSite();
    await w.store.putMeta(row, { at: OLD });
    await w.store.putMeta(`${row}:again:${OLD}`, { at: FUTURE });
    const busy = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(!busy.ok && busy.error.code).toBe('CONFLICT');
    expect(issues(w)).toBe(0);
    await w.store.putMeta(`${row}:again:${OLD}`, { at: OLD });
    const taken = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(taken.ok).toBe(true);
    expect(issues(w)).toBe(1);
  });

  it('a takeover whose row write fails frees its claim', async () => {
    const w = await qaSite();
    await w.store.putMeta(row, { at: OLD });
    const put = w.store.putMeta.bind(w.store);
    w.store.putMeta = async (k, v, ttl) => { if (k === row) throw new Error('storage busy'); return put(k, v, ttl); };
    expect((await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' })).ok).toBe(false);
    expect(await w.store.getMeta(`${row}:again:${OLD}`)).toBeUndefined();
  });

  it('a save that fails after the issue is made: the row keeps the issue and the next send finishes it', async () => {
    const w = await qaSite();
    const atomically = w.store.atomically.bind(w.store);
    let fail = true;
    w.store.atomically = async (ops) => {
      if (fail) { fail = false; throw new Error('storage busy'); }
      return atomically(ops);
    };
    const first = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(first.ok).toBe(false);
    expect(await w.store.getMeta(row)).toMatchObject({ stopped: true });
    const second = await w.svc.raiseCapture(QA, { ...raise, clientId: 'walk0100' });
    expect(second.ok).toBe(true);
    expect(issues(w)).toBe(1);
  });
});

describe('a look claim whose pending write fails is freed', () => {
  it('the next try can start the read', async () => {
    const w = await qaSite();
    const r = await w.svc.raiseCapture(QA, { ...raise, cropDataUrl: crop });
    const key = r.ok ? r.data.issueKey : '';
    const set = w.jira.setIssueProperty.bind(w.jira);
    let broken = true;
    w.jira.setIssueProperty = async (k, prop, v) => { if (broken && prop === LOOK_PROPERTY) throw new Error('Jira busy'); return set(k, prop, v); };
    const desk = new PhotoLookDesk({ jira: w.jira, looker: w.l, log: () => undefined, claim: (k, v) => w.store.claimMeta(k, v), release: (k) => w.store.deleteMeta(k) });
    expect(await desk.onCapture(key)).toBeUndefined();
    expect(await w.store.getMeta(`look:${key}:start:new`)).toBeUndefined();
    broken = false;
    expect((await desk.onCapture(key))?.status).toBe('ready');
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
    expect(m.store.metaTtl.get('send:portalRecordStep:portal-customer-1:step0003a')).toBe(30);
    expect((await m.svc.portalRecordStep(sub, { ...send, clientId: 'bad id' })).ok).toBe(false);
  });

  it('a step that was saved before its run died: the rerun answers its status, not a refusal', async () => {
    const m = makeService();
    await m.svc.seedDemo(QA, {});
    m.jira.links.set('DCP-1', 'HL-3');
    const sub = { accountId: 'portal-customer-1' };
    const send = { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('portal-3'), clientId: 'step0003b' };
    const one = await m.svc.portalRecordStep(sub, send);
    // The answer was never written: the row is as a run that died after the record.
    await m.store.putMeta('send:portalRecordStep:portal-customer-1:step0003b', { at: '2020-01-01T00:00:00.000Z' });
    const again = await m.svc.portalRecordStep(sub, send);
    expect(one.ok && again.ok && again.data.status).toBe(one.ok ? one.data.status : 'none');
    expect((await m.store.listRecords('HL-3')).filter((x) => x.seq === 3).length).toBe(1);
  });
});

describe('a crew rerun answers only its own saved step', () => {
  async function crewSite() {
    const m = makeService();
    await m.svc.seedDemo(QA, {});
    m.jira.links.set('DCP-1', 'HL-3');
    return m;
  }
  const photo3 = jpeg('portal-3w');

  it('not a step another person recorded with the same photo (who)', async () => {
    const m = await crewSite();
    await m.svc.portalRecordStep({ accountId: 'crew-a' }, { requestKey: 'DCP-1', seq: 3, dataUrl: photo3 });
    await m.store.putMeta('send:portalRecordStep:crew-b:step0003w', { at: '2020-01-01T00:00:00.000Z' });
    const r = await m.svc.portalRecordStep({ accountId: 'crew-b' }, { requestKey: 'DCP-1', seq: 3, dataUrl: photo3, clientId: 'step0003w' });
    expect(r.ok).toBe(false);
  });

  it('not a step recorded before this send began (when)', async () => {
    const m = await crewSite();
    const sub = { accountId: 'crew-a' };
    await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: photo3 });
    // A send that began after that record (and is not stale): nothing of its own was saved.
    await m.store.putMeta('send:portalRecordStep:crew-a:step0003x', { at: new Date(8.64e15).toISOString() });
    const r = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: photo3, clientId: 'step0003x' });
    expect(!r.ok && r.error.code).toBe('CONFLICT');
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

  it('their photo to tap, then the read on the punch item, then their answer; the site engineer sees it in the panel', async () => {
    const w = await ownerSite();
    const v = await w.svc.ownerView(owner, { requestKey: 'DCP-9' });
    expect(v.ok && v.data.pinPhoto).toBe(jpeg('owner'));
    const r = await w.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5 });
    expect(r.ok && r.data.look).toMatchObject({ status: 'ready', question: 'Is it wet now?' });
    expect(w.l.calls[0]).toMatchObject({ frame: jpeg('owner'), pin: { x: 0.4, y: 0.5 }, words: 'It drips when the tap runs.', room: 'Kitchen' });
    expect(w.l.calls[0].crop).toBeUndefined();
    // A crop sent anyway is never passed on.
    const w2 = await ownerSite();
    await w2.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5, cropDataUrl: crop } as never);
    expect(w2.l.calls[0].crop).toBeUndefined();
    expect((await w.jira.getIssueProperty(w.key, LOOK_PROPERTY)) as PhotoLook).toMatchObject({ status: 'ready' });
    const after = await w.svc.ownerView(owner, { requestKey: 'DCP-9' });
    expect(after.ok && after.data.pinPhoto).toBeUndefined();
    expect(after.ok && after.data.look?.seen).toBe('A brown stain on the ceiling.');
    expect((await w.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5 })).ok).toBe(false);
    // The read's claim expires on its own, as the send rows do.
    expect(w.store.metaTtl.get(`look:${w.key}:start:new`)).toBe(30);
    const a = await w.svc.ownerLookAnswer(owner, { requestKey: 'DCP-9', answer: 'Yes it is wet' });
    expect(a.ok && a.data.look.round).toBe(2);
  });

  it('a closed repair takes no tap and no answer', async () => {
    const w = await ownerSite();
    await w.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5 });
    await w.store.putSnag({ ...(await w.store.getSnag(w.key))!, state: 'closed' });
    const pin = await w.svc.ownerPinLook(owner, { requestKey: 'DCP-9', pointX: 0.4, pointY: 0.5 });
    expect(!pin.ok && pin.error.message).toBe('This repair is already signed off.');
    const a = await w.svc.ownerLookAnswer(owner, { requestKey: 'DCP-9', answer: 'Yes' });
    expect(!a.ok && a.error.message).toBe('This repair is already signed off.');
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

describe('a step kept on one portal request', () => {
  it('is refused as CONFLICT from another request\'s page, never recorded there', () => {
    expect(otherRequest('DCP-2', 'DCP-1')).toBe(true);
    expect(otherRequest('DCP-1', 'dcp-1')).toBe(false);
    expect(otherRequest(undefined, 'DCP-1')).toBe(false);
    expect(otherRequest('DCP-1', undefined)).toBe(false);
  });
});
