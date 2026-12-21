// The four premium changes from the 16 Dec competitor review: the dollars on each crew step, held money that ends in
// an ask, the one tap claim check, and the door code once per unit per day.
import { describe, expect, it } from 'vitest';
import { heldSentence, jobLine, stepLine, type CrewPiece } from '../src/core/crewMoney';
import { itemThread } from '../src/core/thread';
import { makeService, photo } from './helpers';

const me = { accountId: 'akash' };
const CREW = 'crew-portal-1';
const sum = (l: { amount: number }[]) => Number(l.reduce((n, p) => n + p.amount, 0).toFixed(2));

async function demo() {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  return m;
}

describe('1. each crew step shows the dollars on the open pay app', () => {
  it('equals WO-113 Pay app #1 exactly: every held piece of the sheet sits on its job', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'approver' });
    const sheet = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!sheet.ok) throw new Error(JSON.stringify(sheet));
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-10' });
    const r = await m.svc.crewMoney(me);
    if (!r.ok) throw new Error(JSON.stringify(r));
    const jobs = r.data.jobs;
    // The held pieces on WO-113 come from Pay app #1, the open one with the lowest number, line for line.
    const wo113 = ['HL-10', 'HL-14', 'HL-19'];
    expect(wo113.every((k) => jobs[k]?.label === 'Pay app #1')).toBe(true);
    expect(sum(wo113.map((k) => ({ amount: jobs[k].held })))).toBe(sheet.data.sheet.totals.hold);
    const held = sheet.data.money.units.flatMap((u) => u.pieces).filter((p) => p.reason !== 'proven');
    for (const k of wo113) expect(sum(jobs[k].pieces)).toBe(sum(held.filter((p) => p.issueKey === k)));
    expect(jobs['HL-19']).toMatchObject({ held: 4200, pieces: [{ reason: 'proof_missing', amount: 4200, seq: 6, lump: true }] });
    expect(jobs['HL-10'].pieces.map((p) => [p.reason, p.amount])).toEqual([['not_seen', 1440], ['over_allowance', 720]]);
    expect(jobs['HL-14'].pieces[0]).toMatchObject({ reason: 'came_back', amount: 3800, opens: 'HL-19' });
    // The words on the job and on the step.
    // The demo's seeded ask for this photo is late (compete review B: one demo clock, red when late).
    expect(jobLine(jobs['HL-19'])).toBe('$4,200 waits for the step 6 photo, late, was due Dec 2.');
    expect(jobLine(jobs['HL-10'])).toBe('$1,440 waits for the site engineer to check your crew photos, and $720 more.');
    expect(jobLine(jobs['HL-14'])).toBe('$3,800 waits for HL-19 to be proven.');
    expect(stepLine(jobs['HL-19'], 6)).toBe('$4,200 of Pay app #1 waits for this photo and the sign-off.');
    expect(stepLine(jobs['HL-19'], 7)).toBe('No money on this step.');
    expect(stepLine(jobs['HL-3'], 3)).toBe('No money on this step.');
  });

  it('a step with its own line releases it; nothing is added up here', () => {
    const own: CrewPiece = { reason: 'proof_missing', amount: 1654, seq: 6 };
    expect(stepLine({ label: 'Pay app #2', currency: 'USD', held: 1654, pieces: [own] }, 6)).toBe('This photo releases $1,654 of Pay app #2.');
    expect(heldSentence({ reason: 'proof_missing', amount: 12.5 })).toBe('$12.50 waits for proof of the work');
  });

  it('only a contractor sees it, and only their own company\'s jobs', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.crewMoney(me)).ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'contractor', company: 'VoltLine Electric' });
    const other = await m.svc.crewMoney(me);
    expect(other.ok && Object.keys(other.data.jobs).filter((k) => ['HL-10', 'HL-14', 'HL-19'].includes(k))).toEqual([]);
  });

  it('the portal step reads its own job only, after the person is checked', async () => {
    const m = await demo();
    await m.store.putSettings({ ...(await m.store.getSettings()), portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'u' }, portalCompanyMap: { [CREW]: 'AquaSeal Contractors' } });
    m.jira.links.set('DCP-19', 'HL-19');
    m.jira.links.set('DCP-3', 'HL-3');
    const r = await m.svc.portalMoney({ accountId: CREW }, { requestKey: 'DCP-19' });
    expect(r.ok && r.data.job).toMatchObject({ label: 'Pay app #1', held: 4200 });
    const none = await m.svc.portalMoney({ accountId: CREW }, { requestKey: 'DCP-3' });
    expect(none.ok && none.data.job).toBeUndefined();
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false });
    expect((await m.svc.portalMoney({ accountId: 'stranger' }, { requestKey: 'DCP-19' })).ok).toBe(false);
  });
});

describe('2. held money ends in an ask for the proof', () => {
  it('the approver asks AquaSeal for the step 6 photo once a day: a crew comment, the item thread, "Asked" on the piece, no money moved', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'approver' });
    const before = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    const r = await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 });
    expect(r.ok && r.data).toMatchObject({ askedOn: '2026-12-06', sent: true });
    const said = m.jira.issueComments.filter((c) => c.issueKey === 'HL-19');
    expect(said).toHaveLength(1);
    expect(said[0].text).toBe('AquaSeal Contractors: $4,200 of Pay app #1 waits for the step 6 photo on HL-19, Unit 1302, Bath. Record step 6 with its photo in SmartSnagFix. The site team checks it before any money moves.');
    // Again the same day: nothing sent twice.
    const again = await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 });
    expect(again.ok && again.data).toEqual({ askedOn: '2026-12-06', sent: false });
    expect(m.jira.issueComments.filter((c) => c.issueKey === 'HL-19')).toHaveLength(1);
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!after.ok || !before.ok) throw new Error('sheet');
    expect(after.data.sheet.totals).toEqual(before.data.sheet.totals);
    expect(after.data.money.units.flatMap((u) => u.pieces).find((p) => p.issueKey === 'HL-19')?.askedOn).toBe('2026-12-06');
    const audit = await m.store.listAudit('HL-19');
    // The seed's late ask, five working days back, and this one.
    expect(audit.filter((a) => a.action === 'proof_asked')).toHaveLength(2);
    expect(JSON.stringify(itemThread(audit, [], () => 'Ray', () => undefined))).toContain('Asked AquaSeal Contractors for the step 6 photo; no money moved');
    // The next day it can be asked again.
    m.wait(24 * 3600_000);
    const next = await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 });
    expect(next.ok && next.data.sent).toBe(true);
  });

  it('The site engineer can ask; a contractor or owner cannot; the piece comes from the sheet, never the payload', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 })).ok).toBe(true);
    const wrong = await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 7 });
    expect(!wrong.ok && wrong.error.code).toBe('INVALID_STATE');
    const notHeldForPhoto = await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-10', seq: 6 });
    expect(notHeldForPhoto.ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-19' });
    expect((await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 })).ok).toBe(false);
  });

  it('a crew with a portal request gets it there', async () => {
    const m = await demo();
    const sn = (await m.store.getSnag('HL-19'))!;
    await m.store.putSnag({ ...sn, portalRequestKey: 'DCP-19' });
    await m.svc.setActingRole(me, { role: 'approver' });
    const r = await m.svc.askForProof(me, { woId: 'WO-113', billNo: 'RA-1', issueKey: 'HL-19', seq: 6 });
    expect(r.ok && r.data.channel).toBe('portal');
    expect(m.jira.comments.filter((c) => c.key === 'DCP-19')).toHaveLength(1);
  });
});

describe('3. the claim check in one tap', () => {
  it('Accept (with its reason, above the allowance) still never releases crew not seen on site', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'approver' });
    const before = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: 'Extra area opened' })).ok).toBe(true);
    await m.svc.setActingRole(me, { role: 'approver' });
    const after = await m.svc.runningBillSheet(me, { woId: 'WO-113', billNo: 'RA-1' });
    if (!after.ok || !before.ok) throw new Error('sheet');
    // The over-allowance worker is now accepted; the 2 workers nobody counted stay withheld until evidence is reviewed.
    expect(before.data.money.byReason.not_seen).toBe(1440);
    expect(after.data.money.byReason.not_seen).toBe(1440);
  });

  it('Send back asks for the reason and refuses without one; the recorder can never check their own claim', async () => {
    const m = await demo();
    await m.svc.setActingRole(me, { role: 'qa' });
    const none = await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'send_back', reason: ' ' });
    expect(!none.ok && none.error.code).toBe('VALIDATION');
    // The same person who recorded the step (as the crew) is refused as QA, with or without a reason.
    const rec = (await m.store.listRecords('HL-10')).filter((r) => r.seq === 6 && !r.superseded).at(-1)!;
    await m.store.putRecord({ ...rec, recordedBy: 'akash:contractor' });
    const own = await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'accept', reason: '' });
    expect(!own.ok && own.error.code).toBe('SOD_VIOLATION');
    await m.store.putRecord(rec);
    expect((await m.svc.reviewClaim(me, { issueKey: 'HL-10', seq: 6, decision: 'send_back', reason: 'Not justified' })).ok).toBe(true);
  });
});

describe('4. the door code once per unit per day', () => {
  async function codeOf(m: Awaited<ReturnType<typeof demo>>, unitId: string) {
    await m.svc.setActingRole(me, { role: 'qa' });
    const sheet = await m.svc.doorCodes(me);
    if (!sheet.ok) throw new Error('sheet');
    return sheet.data.codes.find((c) => c.unitId === unitId)!.code;
  }

  it('after a right code the same person is not asked again for that unit that day; the record still says door checked', async () => {
    const m = await demo();
    const code = await codeOf(m, 'A-12-1204');
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    const view0 = await m.svc.getIssuePanel(me, { issueKey: 'HL-3' });
    expect(view0.ok && view0.data.chain.ok && view0.data.chain.data.doorToday).toBeUndefined();
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'a'), doorCode: code })).ok).toBe(true);
    const view = await m.svc.getIssuePanel(me, { issueKey: 'HL-3' });
    expect(view.ok && view.data.chain.ok && view.data.chain.data.doorToday).toBe(true);
    const r = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 4, photoKey: await photo(m.svc, me, 'HL-3', 'b'), doorCode: '' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect((await m.store.listRecords('HL-3')).find((x) => x.seq === 4 && !x.superseded)?.doorCheck).toBe('ok');
    // A wrong code typed is still refused.
    const wrong = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 5, photoKey: await photo(m.svc, me, 'HL-3', 'c'), doorCode: 'ZZZZZZ' });
    expect(!wrong.ok && wrong.error.message).toMatch(/doesn't match/);
  });

  it('never across accounts, never another unit, and not the next day', async () => {
    const m = await demo();
    const code = await codeOf(m, 'A-12-1204');
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect((await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 3, photoKey: await photo(m.svc, me, 'HL-3', 'a'), doorCode: code })).ok).toBe(true);
    const mate = { accountId: 'crew-mate' };
    await m.svc.setActingRole(mate, { role: 'contractor', issueKey: 'HL-3' });
    const theirs = await m.svc.recordStage(mate, { issueKey: 'HL-3', seq: 4, photoKey: await photo(m.svc, mate, 'HL-3', 'b'), doorCode: '' });
    expect(!theirs.ok && theirs.error.message).toMatch(/door code/i);
    // Another unit (HL-19 is in 1302) still asks.
    const other = await m.svc.recordStage(me, { issueKey: 'HL-19', seq: 6, photoKey: await photo(m.svc, me, 'HL-19', 'x'), doorCode: '' });
    expect(!other.ok && other.error.message).toMatch(/door code/i);
    m.wait(24 * 3600_000);
    const tomorrow = await m.svc.recordStage(me, { issueKey: 'HL-3', seq: 4, photoKey: await photo(m.svc, me, 'HL-3', 'c'), doorCode: '' });
    expect(!tomorrow.ok && tomorrow.error.message).toMatch(/door code/i);
  });
});

describe('5. the back-charge on the crew\'s own job (k6 persona finding, 16 Dec)', () => {
  it('the portal names the notice to cure and the cure date, and whose charge it is', async () => {
    const m = await demo();
    m.jira.links.set('DCP-21', 'HL-21');
    // HL-21 was repaired by AquaSeal and back-charged to Finecraft: AquaSeal's crew reads whose notice it is.
    const v = await m.svc.portalView({ accountId: CREW }, { requestKey: 'DCP-21' });
    expect(v.ok && v.data.charge).toMatch(/^Finecraft Interiors: Notice to cure [A-Z][a-z]{2} \d+\. Cure by [A-Z][a-z]{2} \d+\.( .+)?$/);
    // The charged company's own crew reads it without its name.
    const sn = (await m.store.getSnag('HL-21'))!;
    await m.store.putSnag({ ...sn, woId: 'WO-111' });
    const own = await m.svc.portalView({ accountId: CREW }, { requestKey: 'DCP-21' });
    expect(own.ok && own.data.charge).toMatch(/^Notice to cure [A-Z][a-z]{2} \d+\. Cure by [A-Z][a-z]{2} \d+\./);
  });
});
