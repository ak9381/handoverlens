// The four premium changes from the 16 Dec competitor review: the dollars on each crew step, held money that ends in
// an ask, the one tap claim check, and the door code once per unit per day.
import { describe, expect, it } from 'vitest';
import { heldSentence, jobLine, stepLine, type CrewPiece } from '../src/core/crewMoney';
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
    expect(jobs['HL-19']).toMatchObject({ held: 650, pieces: [{ reason: 'proof_missing', amount: 650, seq: 6, lump: true }] });
    expect(jobs['HL-10'].pieces.map((p) => [p.reason, p.amount])).toEqual([['not_seen', 640], ['over_allowance', 320]]);
    expect(jobs['HL-14'].pieces[0]).toMatchObject({ reason: 'came_back', amount: 450, opens: 'HL-19' });
    // The words on the job and on the step.
    expect(jobLine(jobs['HL-19'])).toBe('$650 waits for the step 6 photo.');
    expect(jobLine(jobs['HL-10'])).toBe('$640 waits for QA to check your crew photos, and $320 more.');
    expect(jobLine(jobs['HL-14'])).toBe('$450 waits for HL-19 to be proven.');
    expect(stepLine(jobs['HL-19'], 6)).toBe('$650 of Pay app #1 waits for this photo and the sign-off.');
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
    expect(r.ok && r.data.job).toMatchObject({ label: 'Pay app #1', held: 650 });
    const none = await m.svc.portalMoney({ accountId: CREW }, { requestKey: 'DCP-3' });
    expect(none.ok && none.data.job).toBeUndefined();
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false });
    expect((await m.svc.portalMoney({ accountId: 'stranger' }, { requestKey: 'DCP-19' })).ok).toBe(false);
  });
});
