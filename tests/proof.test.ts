// Proof that's hard to fake: a step photo carries the time the app took it, the contractor enters the unit's door
// code, and someone other than the recorder confirms the crew on an over-allowance or sampled claim.
import { describe, expect, it } from 'vitest';
import { captureTimeProblem } from '../src/core/exif';
import { cleanDoorCode, crewLine, doorCode, needsHeadcount, proofFacts, sampleForHeadcount, sampledForHeadcount } from '../src/core/proof';
import { evaluateGate, stageStatuses } from '../src/core/gate';
import { jpeg, makeService, passVideoCheck, photo } from './helpers';
import { PropertySetup } from '../src/service/propertySetup';

const me = { accountId: 'akash' };
const qa = { accountId: 'qa-7' };

describe('capture time is required and never in the future', () => {
  const raisedAt = '2026-12-06T10:00:00.000Z';
  const now = '2026-12-06T12:00:00.000Z';
  it('refuses a photo with no capture time, and one stamped more than 5 minutes ahead of the server', () => {
    expect(captureTimeProblem(undefined, raisedAt, now)).toBe('Take the photo in SmartSnagFix so its time is recorded.');
    expect(captureTimeProblem('', raisedAt, now)).toMatch(/Take the photo in SmartSnagFix/);
    expect(captureTimeProblem('2026-12-06T12:06:00.000Z', raisedAt, now)).toMatch(/in the future/);
    expect(captureTimeProblem('2026-12-06T12:04:00.000Z', raisedAt, now)).toBeUndefined();
  });

  it('recordStage refuses a step photo without a capture time and stores the server receive time', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    const none = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'none'), capturedAt: undefined });
    expect(!none.ok && none.error.message).toBe('Take the photo in SmartSnagFix so its time is recorded.');
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'stamped') })).ok).toBe(true);
    const rec = (await m.store.listRecords('HL-3')).find((r) => r.seq === 3 && !r.seeded)!;
    expect(rec.capturedAt).toBeTruthy();
    expect(Date.parse(rec.receivedAt!)).toBeGreaterThanOrEqual(Date.parse(rec.capturedAt!));
  });

  it('the portal and the quick fix refuse it too', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    m.jira.links.set('DCP-1', 'HL-3');
    const sub = { accountId: 'portal-customer-1' };
    const r = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('p-none'), capturedAt: undefined });
    expect(!r.ok && r.error.message).toMatch(/Take the photo in SmartSnagFix/);
    await m.svc.setActingRole(me, { role: 'qa' });
    const q = await m.svc.createSnag(me, { unitId: 'A-12-1204', room: 'Living', discipline: 'architectural', rawText: 'Scuffed paint by the door' });
    if (!q.ok) throw new Error(JSON.stringify(q));
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: q.data.issueKey });
    const quick = await m.svc.recordStage(me, { issueKey: q.data.issueKey, seq: 1, photoKey: await photo(m.svc, me, q.data.issueKey, 'q'), capturedAt: undefined });
    expect(!quick.ok && quick.error.message).toMatch(/Take the photo in SmartSnagFix/);
  });
});

describe('door codes', () => {
  it('a 6-character code per unit, the same every time, different per unit and per secret', async () => {
    const a = await doorCode('s1', 'HL', 'A-12-1204');
    expect(a).toMatch(/^[A-HJ-KMNP-Z2-9]{6}$/);
    expect(await doorCode('s1', 'HL', 'A-12-1204')).toBe(a);
    expect(await doorCode('s1', 'HL', 'A-12-1203')).not.toBe(a);
    expect(await doorCode('s2', 'HL', 'A-12-1204')).not.toBe(a);
    expect(cleanDoorCode(' ab-c d12 ')).toBe('ABCD12');
  });

  it('are off by default and on for the demo tower; only a Jira admin switches them', async () => {
    const m = makeService();
    expect((await m.store.getSettings()).doorCodes).toBeFalsy();
    await m.svc.seedDemo(me, {});
    expect((await m.store.getSettings()).doorCodes).toBe(true);
    m.jira.admins = new Set();
    expect((await m.svc.setDoorCodes({ accountId: 'not-admin' }, { on: false })).ok).toBe(false);
    m.jira.admins = undefined;
    // A builder's own property starts with them off; an admin turns them on.
    await m.svc.resetDemo(me).catch(() => undefined);
    const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
    expect((await ps.createProperty(me, { spec: { name: 'X', kind: 'building', floors: 1, unitsPerFloor: 2, rooms: ['Bath'] }, handoverDate: '2026-01-01' })).ok).toBe(true);
    expect((await m.store.getSettings()).doorCodes).toBeFalsy();
    expect((await m.svc.setDoorCodes(me, { on: true })).ok).toBe(true);
    expect((await m.store.getSettings()).doorCodes).toBe(true);
  });

  it('the site team gets the sheet; a contractor never does', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'qa' });
    const sheet = await m.svc.doorCodes(me);
    expect(sheet.ok && sheet.data.codes.find((c) => c.unitId === 'A-12-1204')?.code).toMatch(/^[A-Z2-9]{6}$/);
    // The sheet prints in unit order (live 17 Dec: 0103, 0104, 0102, 0101).
    const ids = sheet.ok ? sheet.data.codes.map((c) => c.unitId) : [];
    expect(ids).toEqual([...ids].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })));
    expect(ids.slice(0, 3)).toEqual(['A-01-0101', 'A-01-0102', 'A-01-0103']);
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect((await m.svc.doorCodes(me)).ok).toBe(false);
  });

  it('a step needs the right unit\'s code: missing or another unit\'s code is refused; the record says door checked', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'qa' });
    const sheet = await m.svc.doorCodes(me);
    if (!sheet.ok) throw new Error('sheet');
    const code = (u: string) => sheet.data.codes.find((c) => c.unitId === u)!.code;
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    const none = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'd0'), doorCode: undefined });
    expect(!none.ok && none.error.message).toMatch(/door code/i);
    const wrong = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'd1'), doorCode: code('A-12-1203') });
    expect(!wrong.ok && wrong.error.message).toMatch(/doesn't match/);
    const right = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'd2'), doorCode: code('A-12-1204').toLowerCase() });
    expect(right.ok, JSON.stringify(right)).toBe(true);
    expect((await m.store.listRecords('HL-3')).find((r) => r.seq === 3 && !r.seeded)?.doorCheck).toBe('ok');
  });

  it('the portal checks it the same way', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    m.jira.links.set('DCP-1', 'HL-3');
    const sub = { accountId: 'portal-customer-1' };
    const view = await m.svc.portalView(sub, { requestKey: 'DCP-1' });
    expect(view.ok && view.data.doorCodes).toBe(true);
    const r = await m.svc.portalRecordStep(sub, { requestKey: 'DCP-1', seq: 3, dataUrl: jpeg('p-door'), doorCode: 'ZZZZZZ' });
    expect(!r.ok && r.error.message).toMatch(/doesn't match/);
  });
});

describe('crew seen on site', () => {
  it('one claimed step in five is sampled, by punch item and step', () => {
    let n = 0;
    for (let i = 0; i < 2000; i++) if (sampledForHeadcount(`X-${i}`, 3)) n++;
    expect(n / 2000).toBeGreaterThan(0.15);
    expect(n / 2000).toBeLessThan(0.25);
    expect(sampledForHeadcount('HL-10', 6)).toBe(sampledForHeadcount('HL-10', 6));
  });

  it('on a real property the sample is keyed with a stored secret: the same per punch item and step, different with another secret', async () => {
    const pick = async (secret: string) => (await Promise.all(Array.from({ length: 200 }, (_, i) => sampleForHeadcount(secret, `HL-${i}`, 3)))).map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
    const a = await pick('secret-a');
    expect(await pick('secret-a')).toEqual(a);
    expect(a.length / 200).toBeGreaterThan(0.1);
    expect(a.length / 200).toBeLessThan(0.3);
    expect(await pick('secret-b')).not.toEqual(a);
    expect(await sampleForHeadcount('secret-a', 'HL-7', 3)).toBe(await sampleForHeadcount('secret-a', 'HL-7', 3));
    // The record carries the server's decision; the public hash is only the fallback for records made before it.
    const step = { stepId: 'S#1', stepNo: 1, name: 'x', trade: 't', kind: 'work' as const, required: true, beforeClosing: false, witness: false, evidence: '', limit: null, crewMax: 4 };
    const rec = { key: 'k', issueKey: 'HL-3', seq: 6, attempt: 1, stepId: 'S#1', pinRoom: 'r', recordedBy: 'a', recordedAt: 'x', pass: true, crew: 2 };
    expect(needsHeadcount(step, { ...rec, headcountSample: true })).toBe(true);
    expect(needsHeadcount(step, { ...rec, headcountSample: false })).toBe(false);
  });

  it('a step recorded on a builder\'s own property stores the keyed sample', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.store.putSettings({ ...(await m.store.getSettings()), property: { name: 'Own' } as never });
    await m.store.putMeta('sampleSecret', 'secret-a');
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4]) expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `k${seq}`) })).ok).toBe(true);
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'k5'), reading: 0.05 })).ok).toBe(true);
    await passVideoCheck(m.svc, me, 'HL-3', 5);
    const six = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'k6'), crew: 2, materialQty: 1 });
    if (!six.ok) throw new Error(JSON.stringify(six));
    // The public hash leaves HL-3 step 6 out; this site's secret puts it in the sample.
    expect(sampledForHeadcount('HL-3', 6)).toBe(false);
    expect(await sampleForHeadcount('secret-a', 'HL-3', 6)).toBe(true);
    expect((await m.store.listRecords('HL-3')).find((r) => r.seq === 6)?.headcountSample).toBe(true);
    expect(six.data.status).toBe('headcount_pending');
  });

  it('over the allowance waits for a crew count by someone who did not record it, then for the engineer', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4]) expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `h${seq}`) })).ok).toBe(true);
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'h5'), reading: 0.05 })).ok).toBe(true);
    await passVideoCheck(m.svc, me, 'HL-3', 5);
    const six = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'h6'), crew: 5, materialQty: 1 });
    expect(six.ok && six.data.status).toBe('headcount_pending');
    const chain = (await m.svc.getSnagChain(me, { issueKey: 'HL-3' }));
    if (!chain.ok) throw new Error('chain');
    expect(chain.data.stages.find((s) => s.seq === 6)?.status).toBe('headcount_pending');
    expect(chain.data.gate.missing.some((x) => x.code === 'HEADCOUNT_PENDING' && x.seq === 6)).toBe(true);
    // The recorder can't confirm their own crew; a contractor can't confirm at all.
    expect((await m.svc.confirmCrew(me, { issueKey: 'HL-3', seq: 6, crewSeen: 5 })).ok).toBe(false);
    await m.svc.setActingRole(qa, { role: 'qa' });
    const seen = await m.svc.confirmCrew(qa, { issueKey: 'HL-3', seq: 6, crewSeen: 5 });
    expect(seen.ok && seen.data.status).toBe('claim_pending');
    const rec = (await m.store.listRecords('HL-3')).find((r) => r.seq === 6 && !r.superseded)!;
    expect(rec).toMatchObject({ witnessCrew: 5, claimFlag: 'over' });
    expect(rec.headcountBy).toBeTruthy();
    expect((await m.svc.confirmCrew(qa, { issueKey: 'HL-3', seq: 6, crewSeen: 5 })).ok).toBe(false); // already confirmed
  });

  it('a different count flags the claim for an engineer, like a hold point witness', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4]) await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `x${seq}`) });
    await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'x5'), reading: 0.05 });
    await passVideoCheck(m.svc, me, 'HL-3', 5);
    await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'x6'), crew: 4, materialQty: 1 });
    await m.svc.setActingRole(qa, { role: 'qa' });
    expect((await m.svc.confirmCrew(qa, { issueKey: 'HL-3', seq: 6, crewSeen: 2 })).ok).toBe(true);
    const rec = (await m.store.listRecords('HL-3')).find((r) => r.seq === 6 && !r.superseded)!;
    expect(rec.claimReason).toMatch(/saw 2 crew, contractor claimed 4/);
    expect((await m.store.listAudit('HL-3')).some((a) => a.action === 'crew_confirmed' && (a.detail as { headcountMismatch?: boolean }).headcountMismatch)).toBe(true);
  });

  it('within the allowance and not sampled needs no crew count', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    expect(sampledForHeadcount('HL-3', 6)).toBe(false);
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    for (const seq of [3, 4]) await m.svc.recordStage(me, { issueKey: 'HL-3', seq, photoKey: await photo(m.svc, me, 'HL-3', `w${seq}`) });
    await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'w5'), reading: 0.05 });
    await passVideoCheck(m.svc, me, 'HL-3', 5);
    const six = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 6, photoKey: await photo(m.svc, me, 'HL-3', 'w6'), crew: 2, materialQty: 1 });
    expect(six.ok && six.data.status).toBe('verified');
  });

  it('hold points keep the witness count; seeded demo chains that need a count already have one', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    const step = { stepId: 'S#1', stepNo: 1, name: 'x', trade: 't', kind: 'work' as const, required: true, beforeClosing: false, witness: true, evidence: '', limit: null, crewMax: 2 };
    expect(needsHeadcount(step, { key: 'k', issueKey: 'HL-1', seq: 1, attempt: 1, stepId: 'S#1', pinRoom: 'r', recordedBy: 'a', recordedAt: 'x', pass: true, crew: 9 })).toBe(false);
    for (const sn of await m.store.listSnags()) {
      const c = await m.svc.getSnagChain(me, { issueKey: sn.issueKey });
      if (!c.ok) continue;
      expect(c.data.stages.filter((s) => s.status === 'headcount_pending').map((s) => `${sn.issueKey}#${s.seq}`)).toEqual([]);
      if (sn.state === 'closed') expect(evaluateGate({ snag: c.data.snag, rca: c.data.rca, plan: c.data.plan, records: (await m.store.listRecords(sn.issueKey)), procedure: c.data.procedure }).allowed).toBe(true);
    }
    expect(stageStatuses).toBeTypeOf('function');
  });
});

describe('one crew number per step and day, each labelled by its source', () => {
  it('HL-10 step 6: the contractor claimed 5, the muster counted 3, the site engineer confirmed 3; nothing typed by the contractor is called seen', async () => {
    const m = makeService();
    await m.svc.seedDemo(me, {});
    await m.svc.setActingRole(me, { role: 'approver' });
    const c = await m.svc.getSnagChain(me, { issueKey: 'HL-10' });
    if (!c.ok) throw new Error(JSON.stringify(c));
    const six = c.data.stages.find((s) => s.seq === 6)!;
    expect(six.crew).toEqual({ claimed: 5, muster: 3, confirmed: 3, confirmedBy: 'the site engineer' });
    expect(crewLine(six.crew!)).toBe('claimed 5, crew count 3, confirmed by the site engineer 3');
    // A step with a claim and nobody's confirmation, on a day with no muster: said plainly, never a guess.
    expect(crewLine({ claimed: 2, muster: null })).toBe('claimed 2, no crew count, not confirmed');
    expect(crewLine({ claimed: 2 })).toBe('claimed 2, not confirmed');
    // Owners never see claims.
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: (await m.store.getSnag('HL-10'))!.unitId });
    const t = await m.svc.getSnagChain(me, { issueKey: 'HL-10' });
    expect(t.ok ? t.data.stages.some((s) => s.crew) : false).toBe(false);
  });
});

describe('proofFacts', () => {
  const st = (status: string, recordedBy?: string, extra: Record<string, unknown> = {}) => ({ status, ...(recordedBy ? { record: { photoKey: 'p', recordedBy, ...extra } } : {}) });
  it('counts proven steps, photos, witnessed hold points and confirmed crews from the chain', () => {
    const f = proofFacts([st('verified', 'ravi', { witnessDecision: 'witnessed' }), { ...st('verified', 'ravi'), crew: { claimed: 5, confirmed: 3 } }, st('open')], 'priya');
    expect(f).toEqual({ steps: 3, proven: 2, photos: 2, witnessed: 1, crewConfirmed: 1, signerRecordedNone: true });
  });
  it('never says the signer recorded none when they recorded one, or when nothing is recorded', () => {
    expect(proofFacts([st('verified', 'ravi'), st('verified', 'priya')], 'priya').signerRecordedNone).toBe(false);
    expect(proofFacts([st('open')], 'priya').signerRecordedNone).toBe(false);
    expect(proofFacts([st('verified', 'ravi')]).signerRecordedNone).toBe(false);
    // Demo mode: one account plays contractor and witness; it is the same person, so never "recorded none".
    expect(proofFacts([st('verified', '712020:abc:contractor')], '712020:abc:witness').signerRecordedNone).toBe(false);
  });
});
