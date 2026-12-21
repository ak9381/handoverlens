// "Show the workers" (owner, 15 Dec): when the bill withholds labor because fewer workers were counted on site than
// the crew claimed, the contractor shows evidence and QA reviews it. The rule stays (labor per person-day is the lower
// of claimed and headcount); an accepted review raises that day's headcount, at most to the crew claimed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addEvidence, askText, checkEvidence, decideEvidence, evidenceLine, evidenceViews, laborAsks, photoMark, reviewProblem, type LaborEvidence } from '../src/core/laborEvidence';
import { labourDays, type Muster } from '../src/core/muster';
import { billStatement, type BillRow } from '../src/core/bill';
import { formatBlock, laborLine, laborLinesOf, parseBlock, readCard, type CrewBlock } from '../src/core/phoneBlock';
import type { WorkOrder } from '../src/core/types';
import { PhoneDesk } from '../src/service/phone';
import { FakeConfluence, FakeJira, MemoryStore } from '../src/service/memory';
import { jpeg } from './helpers';

const DAY = '2026-12-08';
const wo: WorkOrder = { woId: 'WO-1', contractorName: 'Acme', trade: 'Plumbing', discipline: 'plumbing', tower: 'A', floorFrom: 1, floorTo: 2, labourRate: 320 };
const row = (r: Partial<BillRow>): BillRow => ({ issueKey: 'HL-1', unitId: 'A-01-101', room: 'Bath', seq: 6, day: DAY, recordedAt: `${DAY}T15:00:00.000Z`, status: 'within', ...r });
const ev = (over: Partial<LaborEvidence> = {}): LaborEvidence => ({ id: 'ev1', notSeen: 2, photos: [{ key: 'labor/WO-1/x', sha: 'x' }], names: ['Ana', 'Ben'], by: 'crew:contractor', at: `${DAY}T23:00:00.000Z`, channel: 'portal', status: 'waiting', ...over });
const muster = (headcount: number, evidence?: LaborEvidence[]): Muster => ({ key: `WO-1#${DAY}`, woId: 'WO-1', day: DAY, headcount, recordedBy: 'priya:qa', recordedAt: `${DAY}T13:00:00.000Z`, ...(evidence ? { evidence } : {}) });
const QA = { actorId: 'dana:qa', role: 'qa', persona: 'developer' };
const by = { by: 'dana:qa', at: '2026-12-09T15:00:00.000Z' };

describe('crew evidence (core)', () => {
  it('asks in the owner\'s words, with the amount the rule holds for crew not seen', () => {
    expect(askText(2, DAY)).toBe('2 crew not seen on site on Dec 8. Show who worked.');
    expect(askText(1, DAY)).toBe('1 crew not seen on site on Dec 8. Show who worked.');
    const days = labourDays([row({ crewClaimed: 5, crewAccepted: 5 })], [muster(3)]);
    const [a] = laborAsks('WO-1', days, 320, 'USD');
    expect(a).toMatchObject({ woId: 'WO-1', day: DAY, notSeen: 2, claimed: 5, withheld: 640, state: 'open', issueKeys: ['HL-1'] });
    // A day everyone claimed was seen on site asks for nothing; no rate: no amount, still asked.
    expect(laborAsks('WO-1', labourDays([row({ crewClaimed: 3, crewAccepted: 3 })], [muster(3)]), 320, 'USD')).toEqual([]);
    expect(laborAsks('WO-1', days, undefined, 'USD')[0].withheld).toBeUndefined();
  });

  it('marks a photo whose capture date is not that day, or that has none', () => {
    expect(photoMark(`${DAY}T15:00:00.000Z`, DAY)).toBeUndefined();
    expect(photoMark('2026-12-09T15:00:00.000Z', DAY)).toBe('other_day');
    expect(photoMark(undefined, DAY)).toBe('no_date');
    expect(photoMark('not a time', DAY)).toBe('no_date');
    // The site's day: 9 PM in Texas on Dec 8 is Dec 9 in UTC.
    expect(photoMark('2026-12-09T03:00:00.000Z', DAY, 'America/Chicago')).toBeUndefined();
    expect(photoMark('2026-12-09T03:00:00.000Z', DAY, 'UTC')).toBe('other_day');
  });

  it('checks what the contractor sends: photos, names, the note, nothing waiting', () => {
    const ask = { notSeen: 2, claimed: 5, waiting: false };
    expect(checkEvidence({ names: 'Ana, Ben', photos: 1, sheet: false }, ask)).toEqual({ ok: true, names: ['Ana', 'Ben'] });
    expect(checkEvidence({ names: 'Ana', photos: 0, sheet: true }, ask)).toMatchObject({ ok: false, message: /at least one photo/ });
    expect(checkEvidence({ names: 'Ana', photos: 4, sheet: false }, ask)).toMatchObject({ ok: false, message: /at most 3/ });
    expect(checkEvidence({ names: '  ', photos: 1, sheet: false }, ask)).toMatchObject({ ok: false, message: /Name the crew/ });
    expect(checkEvidence({ names: 'A, B, C, D, E, F', photos: 1, sheet: false }, ask)).toMatchObject({ ok: false, message: /named 6 crew; the crew claimed that day was 5/ });
    expect(checkEvidence({ names: 'Ana', note: 'x'.repeat(301), photos: 1, sheet: false }, ask)).toMatchObject({ ok: false });
    expect(checkEvidence({ names: 'Ana', photos: 1, sheet: false }, { ...ask, waiting: true })).toMatchObject({ ok: false, message: /waiting on the site engineer/ });
    expect(checkEvidence({ names: 'Ana', photos: 1, sheet: false }, { ...ask, notSeen: 0 })).toMatchObject({ ok: false, message: /Nothing to show/ });
  });

  it('only the site engineer reviews: never the contractor, never someone who recorded a step with crew that day, never the sender', () => {
    expect(reviewProblem(QA, ['ravi:contractor'], ev())).toBeUndefined();
    expect(reviewProblem({ actorId: 'ravi:contractor', role: 'contractor', persona: 'contractor' }, [], ev())).toMatch(/contractor can't review/);
    expect(reviewProblem({ actorId: 'x', role: 'qa', persona: 'contractor' }, [], ev())).toMatch(/contractor can't review/);
    expect(reviewProblem({ actorId: 'meera:approver', role: 'approver', persona: 'developer' }, [], ev())).toMatch(/Switch to Site engineer/);
    expect(reviewProblem(QA, ['dana:qa'], ev())).toMatch(/recorded a step/);
    expect(reviewProblem(QA, [], ev({ by: 'dana:qa' }))).toMatch(/You sent this evidence/);
  });

  it('accept raises the crew count by the number accepted and keeps the earlier count with the evidence, reviewer and reason', () => {
    const out = decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'accept', accepted: 2, reason: 'Five in the photo', ...by }, 5);
    if (!out.ok) throw new Error(out.message);
    expect(out.accepted).toBe(2);
    expect(out.muster).toMatchObject({ headcount: 5, recordedBy: 'dana:qa', evidenceIds: ['ev1'], reason: 'Five in the photo' });
    expect(out.muster.edits).toEqual([{ headcount: 3, by: 'priya:qa', at: `${DAY}T13:00:00.000Z` }]);
    expect(out.muster.evidence![0]).toMatchObject({ status: 'accepted', review: { by: 'dana:qa', reason: 'Five in the photo', accepted: 2 } });
    // The trail never carries actor ids: the reviewer reads as QA.
    expect(evidenceViews(out.muster.evidence)[0]).not.toHaveProperty('by');
    expect(evidenceViews(out.muster.evidence)[0].review).toEqual({ at: by.at, reason: 'Five in the photo', accepted: 2, by: 'QA' });
  });

  it('an over-claim is capped at the crew claimed; a second decision is refused', () => {
    const out = decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'accept', accepted: 9, reason: 'All of them', ...by }, 5);
    expect(out).toMatchObject({ ok: true, accepted: 2, muster: { headcount: 5 } });
    if (!out.ok) return;
    expect(decideEvidence(out.muster, 'ev1', { decision: 'accept', ...by }, 5)).toMatchObject({ ok: false, code: 'INVALID_STATE', message: /already accepted/ });
    expect(decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'accept', accepted: 0, ...by }, 5)).toMatchObject({ ok: false, code: 'VALIDATION' });
    expect(decideEvidence(muster(3, [ev()]), 'nope', { decision: 'accept', ...by }, 5)).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    // Blank accepted: everything not seen, still within the crew claimed.
    expect(decideEvidence(muster(4, [ev()]), 'ev1', { decision: 'accept', ...by }, 5)).toMatchObject({ ok: true, accepted: 1, muster: { headcount: 5 } });
    expect(decideEvidence(muster(5, [ev()]), 'ev1', { decision: 'accept', ...by }, 5)).toMatchObject({ ok: false, code: 'INVALID_STATE' });
  });

  it('reject needs a reason the contractor reads; the crew count stays and they may send again', () => {
    expect(decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'reject', reason: ' ', ...by }, 5)).toMatchObject({ ok: false, code: 'VALIDATION', message: /Say why/ });
    const out = decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'reject', reason: 'Photo shows three people', ...by }, 5);
    if (!out.ok) throw new Error(out.message);
    expect(out.muster.headcount).toBe(3);
    expect(out.muster.edits).toBeUndefined();
    const [d] = labourDays([row({ crewClaimed: 5, crewAccepted: 5 })], [out.muster]);
    expect(laborAsks('WO-1', [d], 320, 'USD')[0]).toMatchObject({ state: 'rejected', reason: 'Photo shows three people', withheld: 640 });
    expect(evidenceLine(d)).toBe('2 crew not seen on site on Dec 8; the site engineer rejected the evidence: Photo shows three people. It stays held until the contractor sends more.');
    const again = addEvidence(out.muster, ev({ id: 'ev2' }));
    expect(laborAsks('WO-1', labourDays([row({ crewClaimed: 5, crewAccepted: 5 })], [again]), 320, 'USD')[0].state).toBe('waiting');
  });

  it('accept releases exactly the rule amount: the bill recomputes from the raised crew count', () => {
    const rows = [row({ crewClaimed: 5, crewAccepted: 5, status: 'accepted' })];
    const before = billStatement(wo, rows, {}, 'USD', [muster(3, [ev()])]);
    expect(before.amounts).toMatchObject({ claimed: 1600, certified: 960, withheld: 640 });
    expect(before.labour!.days[0]).toMatchObject({ notSeen: 2, notSeenAmount: 640 });
    expect(evidenceLine(before.labour!.days[0])).toMatch(/waiting on the site engineer's review/);
    const out = decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'accept', accepted: 2, reason: 'Five in the photo', ...by }, 5);
    if (!out.ok) throw new Error(out.message);
    const after = billStatement(wo, rows, {}, 'USD', [out.muster]);
    expect(after.amounts).toMatchObject({ claimed: 1600, certified: 1600, withheld: 0 });
    expect(after.amounts.certified - before.amounts.certified).toBe(640);
    expect(evidenceLine(after.labour!.days[0])).toBe('The site engineer accepted 2 crew on the crew evidence (Five in the photo).');
    // One of two accepted: half released, the other still asked for.
    const one = decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'accept', accepted: 1, reason: 'One more seen', ...by }, 5);
    if (!one.ok) throw new Error(one.message);
    const part = billStatement(wo, rows, {}, 'USD', [one.muster]);
    expect(part.amounts.withheld).toBe(320);
    expect(laborAsks('WO-1', part.labour!.days, 320, 'USD')[0]).toMatchObject({ notSeen: 1, state: 'open', withheld: 320 });
  });

  it('HL-37 shape: with the claim over the allowance still waiting, the workers shown move from not seen to over allowance', () => {
    const rows = [row({ crewClaimed: 5, crewAllowed: 2, crewAccepted: 2, crewOver: 3, status: 'waiting' })];
    const out = decideEvidence(muster(3, [ev()]), 'ev1', { decision: 'accept', reason: 'Five in the photo', ...by }, 5);
    if (!out.ok) throw new Error(out.message);
    const [d] = billStatement(wo, rows, {}, 'USD', [out.muster]).labour!.days;
    expect(d).toMatchObject({ seen: 5, certified: 2, notSeen: 0, overAllowance: 3 });
  });
});

describe('crew evidence on the phone (SSF1 crew and SSF1 labor)', () => {
  it('round-trips a crew line with three photos, a sign-in sheet, names and a note', () => {
    const b: CrewBlock = { kind: 'crew', id: 'abc12345', day: DAY, photos: [{ photo: 'ssf-abc12345.jpg', taken: `${DAY}T15:00:00.000Z` }, { photo: 'ssf-abc12345-2.jpg' }, { photo: 'ssf-abc12345-3.jpg', taken: '2026-12-09T10:00:00.000Z' }], sheet: { photo: 'ssf-abc12345-sheet.jpg', taken: `${DAY}T13:00:00.000Z` }, names: ['Ana Ruiz', 'Ben Cole'], note: 'Came at 11; carried tile' };
    const text = formatBlock(b);
    expect(text.split('\n')[0]).toBe('Crew evidence for Dec 8 sent from the SmartSnagFix phone app.');
    expect(text.split('\n')[1]).toBe(`SSF1 crew; id abc12345; day ${DAY}; photo ssf-abc12345.jpg; taken ${DAY}T15:00:00.000Z; photo2 ssf-abc12345-2.jpg; photo3 ssf-abc12345-3.jpg; taken3 2026-12-09T10:00:00.000Z; sheet ssf-abc12345-sheet.jpg; sheettaken ${DAY}T13:00:00.000Z; names Ana Ruiz, Ben Cole; note Came at 11, carried tile`);
    expect(parseBlock(text)).toEqual({ ...b, note: 'Came at 11, carried tile' });
  });

  it('refuses a broken crew line in words', () => {
    expect(parseBlock('SSF1 crew; id abc12345; day Dec 8; photo ssf-abc12345.jpg; names A')).toMatch(/day/);
    expect(parseBlock(`SSF1 crew; id abc12345; day ${DAY}; names A`)).toMatch(/no photo of the crew/);
    expect(parseBlock(`SSF1 crew; id abc12345; day ${DAY}; photo ssf-abc12345.jpg`)).toMatch(/names no crew/);
    expect(parseBlock(`SSF1 crew; id abc12345; day ${DAY}; photo ssf-abc12345.jpg; photo2 ssf-other.jpg; names A`)).toMatch(/photo name/);
    expect(parseBlock(`SSF1 crew; id abc12345; day ${DAY}; photo ssf-abc12345.jpg; sheet ssf-x.jpg; names A`)).toMatch(/sign-in sheet/);
  });

  it('the job card carries one labor line per request and keeps it when the card is written again', () => {
    const line = laborLine({ day: DAY, notSeen: 2, withheld: 640, currency: 'USD', state: 'rejected', reason: 'Only 3; blurry' });
    expect(line).toBe(`SSF1 labor; day ${DAY}; notseen 2; withheld 640; currency USD; state rejected; reason Only 3, blurry`);
    const card = `SSF1 job; item HL-3; next 0; total 8\n${line}`;
    expect(readCard(card)?.labor).toEqual([{ day: DAY, notseen: '2', withheld: '640', currency: 'USD', state: 'rejected', reason: 'Only 3, blurry' }]);
    expect(laborLinesOf(card)).toEqual([line]);
  });
});

// ---------- the service, on the seeded demo ----------
const ME = { accountId: 'akash' };
const CREW = 'crew-aqua-1';
class TestDesk extends PhoneDesk {
  protected pause(): Promise<void> {
    return Promise.resolve();
  }
}
async function demo() {
  let t = Date.parse('2026-12-06T06:00:00.000Z');
  const store = new MemoryStore();
  const jira = new FakeJira('HL');
  const svc = new TestDesk({ store, jira, confluence: new FakeConfluence(), now: () => new Date((t += 60_000)).toISOString() });
  jira.validator = (k) => svc.validateClose(k);
  await svc.seedDemo(ME, {});
  await store.putSettings({ ...(await store.getSettings()), portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' }, portalCompanyMap: { [CREW]: 'AquaSeal Contractors' } });
  jira.links.set('DCP-10', 'HL-10');
  await store.putSnag({ ...(await store.getSnag('HL-10'))!, portalRequestKey: 'DCP-10' });
  const as = (role: 'qa' | 'approver' | 'contractor') => svc.setActingRole(ME, { role, ...(role === 'contractor' ? { company: 'AquaSeal Contractors' } : {}) });
  const list = async () => {
    const r = await svc.laborEvidence(ME, { woId: 'WO-113' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.data;
  };
  const wo113 = async () => {
    const r = await svc.billStatement(ME, { woId: 'WO-113' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return r.data.statements[0];
  };
  return { svc, store, jira, as, list, wo113, now: () => t };
}
const story = (days: { issueKeys: string[] }[]) => days.find((d) => d.issueKeys.includes('HL-10'))! as Awaited<ReturnType<Awaited<ReturnType<typeof demo>>['list']>>['days'][number];

describe('crew evidence (service, the demo)', () => {
  it('the demo: HL-10\'s day has the crew evidence waiting on the site engineer, and the request reads in the owner\'s words', async () => {
    const m = await demo();
    await m.as('qa');
    const l = await m.list();
    expect(l.canReview).toBe(true);
    const d = story(l.days);
    expect(d).toMatchObject({ woId: 'WO-113', claimed: 5, seen: 3, notSeen: 2, withheld: 1440, state: 'waiting', text: `2 crew not seen on site on ${new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}. Show who worked.` });
    expect(d.evidence).toHaveLength(1);
    expect(d.evidence[0]).toMatchObject({ status: 'waiting', names: ['Luis Ortega', 'Sam Patel', 'Ana Ruiz', 'Ben Cole', 'Joe Kim'] });
    expect(d.evidence[0].photos.map((p) => p.mark)).toEqual([undefined, 'no_date']);
    // The bill line carries the same trail for the billing engineer.
    const day = (await m.wo113()).labour!.days.find((x) => x.day === d.day)!;
    expect(day.evidence).toHaveLength(1);
    expect(day.evidence![0]).not.toHaveProperty('by');
    // The crew's portal and phone card carry it too.
    await m.as('contractor');
    const portal = await m.svc.portalView({ accountId: CREW }, { requestKey: 'DCP-10' });
    expect(portal.ok && portal.data.laborAsks?.[0]).toMatchObject({ day: d.day, notSeen: 2, state: 'waiting' });
  });

  it('reject (reason required) keeps the money held; the crew sends again; the site engineer accepts and the bill releases exactly the rule amount', async () => {
    const m = await demo();
    await m.as('qa');
    const d = story((await m.list()).days);
    // The engineer accepts the claim over the allowance first: only the workers not seen stay withheld.
    expect((await m.svc.reviewClaim(ME, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Extra hand to carry tiles' })).ok).toBe(true);
    const before = (await m.wo113()).labour!.days.find((x) => x.day === d.day)!;
    expect(before).toMatchObject({ certified: 3, notSeen: 2, withheldAmount: 1440 });
    const first = d.evidence[0].id;
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: first, decision: 'reject', reason: '' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: first, decision: 'reject', reason: 'The second photo has no date' })).toMatchObject({ ok: true, data: { status: 'rejected', headcount: 3 } });
    expect((await m.wo113()).labour!.days.find((x) => x.day === d.day)).toMatchObject({ withheldAmount: 1440 });
    // The contractor sees why, and sends again from the portal: a photo taken that day, one from another day.
    await m.as('contractor');
    const portal = await m.svc.portalView({ accountId: CREW }, { requestKey: 'DCP-10' });
    expect(portal.ok && portal.data.laborAsks?.[0]).toMatchObject({ state: 'rejected', reason: 'The second photo has no date' });
    const sent = await m.svc.portalLaborEvidence({ accountId: CREW }, { requestKey: 'DCP-10', day: d.day, photos: [{ dataUrl: jpeg('crew-a'), capturedAt: `${d.day}T16:00:00.000Z` }, { dataUrl: jpeg('crew-b'), capturedAt: '2026-11-01T16:00:00.000Z' }], sheet: { dataUrl: jpeg('gate-log') }, names: 'Luis Ortega, Sam Patel, Ana Ruiz, Ben Cole, Joe Kim', note: 'Gate log shows five' });
    expect(sent).toMatchObject({ ok: true, data: { marked: 2 } });
    // Sending again while it waits is refused.
    expect(await m.svc.portalLaborEvidence({ accountId: CREW }, { requestKey: 'DCP-10', day: d.day, photos: [{ dataUrl: jpeg('crew-c') }], names: 'Ana' })).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    const again = story((await m.list()).days);
    const latest = again.evidence[again.evidence.length - 1];
    expect(latest).toMatchObject({ status: 'waiting', channel: 'portal', note: 'Gate log shows five' });
    expect(latest.photos.map((p) => p.mark)).toEqual([undefined, 'other_day']);
    expect(latest.sheet?.mark).toBe('no_date');
    // The contractor can't review; nor can the billing engineer.
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: latest.id, decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE', message: /contractor can't review/ } });
    await m.as('approver');
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: latest.id, decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE', message: /Switch to Site engineer/ } });
    // QA accepts 9: capped at the 2 not seen. Twice: refused.
    await m.as('qa');
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: latest.id, decision: 'accept', accepted: 9, reason: 'Gate log names all five' })).toMatchObject({ ok: true, data: { status: 'accepted', headcount: 5, accepted: 2, notSeen: 0 } });
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: latest.id, decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'INVALID_STATE' } });
    const after = (await m.wo113()).labour!.days.find((x) => x.day === d.day)!;
    expect(after).toMatchObject({ seen: 5, certified: 5, notSeen: 0, withheldAmount: 0 });
    expect(after.certifiedAmount! - before.certifiedAmount!).toBe(1440);
    // The muster keeps the earlier count, with the evidence, the reviewer and the reason.
    const mu = (await m.store.listMusters('WO-113')).find((x) => x.day === d.day)!;
    expect(mu).toMatchObject({ headcount: 5, evidenceIds: [latest.id], reason: 'Gate log names all five', recordedBy: 'akash:qa' });
    expect(mu.edits?.at(-1)).toMatchObject({ headcount: 3 });
    expect((await m.store.listAudit('muster:WO-113')).map((a) => a.action)).toEqual(expect.arrayContaining(['labor_evidence_rejected', 'labor_evidence_sent', 'labor_evidence_accepted']));
    // The pay app sheet reads the same proof: Pay app #1's labor line no longer holds anything for workers not seen.
    const sheet = await m.svc.runningBillSheet(ME, { woId: 'WO-113', billNo: 'RA-1' });
    expect(sheet.ok && sheet.data.sheet.lines[0].reasons.join(' ')).not.toMatch(/not seen on site/);
  });

  it('refuses a reviewer who recorded a step with crew that day', async () => {
    const m = await demo();
    await m.as('qa');
    const d = story((await m.list()).days);
    const rec = (await m.store.listRecords('HL-10')).find((r) => r.seq === 6 && !r.superseded)!;
    await m.store.putRecord({ ...rec, recordedBy: 'akash:qa' });
    await m.svc.recalcBills(ME, { woId: 'WO-113' });
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: d.evidence[0].id, decision: 'accept' })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE', message: /recorded a step/ } });
  });

  it('from the phone: an SSF1 crew comment with its photos goes through the same path, and the card asks', async () => {
    const m = await demo();
    await m.as('qa');
    const d = story((await m.list()).days);
    expect(await m.svc.reviewLaborEvidence(ME, { woId: 'WO-113', day: d.day, evidenceId: d.evidence[0].id, decision: 'reject', reason: 'Blurry' })).toMatchObject({ ok: true });
    // The phone's card on the crew's request carries the request with QA's reason.
    expect(readCard(m.jira.descriptions.get('DCP-10') ?? '')?.labor).toEqual([expect.objectContaining({ day: d.day, notseen: '2', state: 'rejected', reason: 'Blurry' })]);
    // Both phones check their reader and writer against these two files (Android SelfCheck, the iPhone's tests).
    const assets = join(__dirname, '../android/app/src/debug/assets');
    const card = `${(m.jira.descriptions.get('DCP-10') ?? '').replace(/; due \d{4}-\d{2}-\d{2}/, '; due 2026-12-18')}\n`;
    const crew = `${formatBlock({ kind: 'crew', id: 'c0ffee12ab', day: d.day, photos: [{ photo: 'ssf-c0ffee12ab.jpg', taken: `${d.day}T16:00:00Z` }, { photo: 'ssf-c0ffee12ab-2.jpg' }], sheet: { photo: 'ssf-c0ffee12ab-sheet.jpg', taken: `${d.day}T12:30:00Z` }, names: ['Ana Ruiz', 'Ben Cole', 'Joe Kim'], note: 'Ben and Joe came at 11; after the gate count' })}\n`;
    if (process.env.UPDATE_CARD) {
      writeFileSync(join(assets, 'labor-card-sample.txt'), card);
      writeFileSync(join(assets, 'crew-comment-sample.txt'), crew);
    }
    expect(readFileSync(join(assets, 'labor-card-sample.txt'), 'utf8')).toBe(card);
    expect(readFileSync(join(assets, 'crew-comment-sample.txt'), 'utf8')).toBe(crew);
    const id = 'crew0001abcd';
    const bytes = (s: string) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(s)]);
    m.jira.phonePost(CREW, 'DCP-10', '', { fileName: `ssf-${id}-2.jpg`, bytes: bytes('two') });
    m.jira.phonePost(CREW, 'DCP-10', '', { fileName: `ssf-${id}-sheet.jpg`, bytes: bytes('sheet') });
    const text = formatBlock({ kind: 'crew', id, day: d.day, photos: [{ photo: `ssf-${id}.jpg`, taken: `${d.day}T16:00:00.000Z` }, { photo: `ssf-${id}-2.jpg` }], sheet: { photo: `ssf-${id}-sheet.jpg` }, names: ['Ana Ruiz', 'Ben Cole'] });
    const commentId = m.jira.phonePost(CREW, 'DCP-10', text, { fileName: `ssf-${id}.jpg`, bytes: bytes('one') });
    const out = await m.svc.phoneComment({ issueKey: 'DCP-10', commentId, atlassianId: CREW });
    expect(out.done).toBe('recorded');
    expect(out.reply).toMatch(/^Crew evidence for \w+ \d+ saved\. The site engineer reviews it\. 2 photos were not dated that day, so they are marked\. \(ref crew0001\)$/);
    const latest = story((await m.list()).days).evidence.at(-1)!;
    expect(latest).toMatchObject({ channel: 'phone', status: 'waiting', names: ['Ana Ruiz', 'Ben Cole'] });
    expect(readCard(m.jira.descriptions.get('DCP-10') ?? '')?.labor[0]).toMatchObject({ state: 'waiting' });
    // Someone not on the crew: refused in words.
    const other = m.jira.phonePost('stranger', 'DCP-10', formatBlock({ kind: 'crew', id: 'crew0002abcd', day: d.day, photos: [{ photo: 'ssf-crew0002abcd.jpg' }], names: ['X'] }), { fileName: 'ssf-crew0002abcd.jpg', bytes: bytes('x') });
    expect((await m.svc.phoneComment({ issueKey: 'DCP-10', commentId: other, atlassianId: 'stranger' })).done).toBe('refused');
  });
});
