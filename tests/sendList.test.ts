// "Send AquaSeal their list" (PunchWalk's per-trade send; subs who never open Procore or Buildertrend): the list builder,
// the one comment on the contractor's portal list, the links, and once per site day unless the list changed.
import { describe, expect, it } from 'vitest';
import { dueWords, itemLine, listCsv, listMessage, listSig, nextStep, onList, oneLine, sentLine, sentToday, shortName, type ContractorList, type ListItem } from '../src/core/sendList';
import { itemThread } from '../src/core/thread';
import { makeService } from './helpers';
import type { Snag } from '../src/core/types';

const me = { accountId: 'akash' };
const CREW = 'aquaseal-crew-1';
const CO = 'AquaSeal Contractors';
const PORTAL = { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', ownerRequestTypeId: '321', url: 'https://demodev.example.atlassian.net/servicedesk/customer/portal/14' };

const item = (o: Partial<ListItem> = {}): ListItem => ({ issueKey: 'HL-3', unit: 'Unit 1204', room: 'Master bath', wrong: 'Water at the baseboard', next: 'Step 3 of 8, open up', due: '2026-12-27', ...o });

describe('the list builder', () => {
  it('cuts the frozen words to one line and names the short company', () => {
    expect(oneLine('Water seeping at the baseboard outside the shower. The tile in this corner is loose.')).toBe('Water seeping at the baseboard outside the shower');
    expect(oneLine('  \nFirst line only\nsecond line')).toBe('First line only');
    const long = oneLine('word '.repeat(40));
    expect(long.length).toBeLessThanOrEqual(83);
    expect(long.endsWith('...')).toBe(true);
    expect(shortName(CO)).toBe('AquaSeal');
  });

  it('says what is next, and keeps only items with a crew step or held money', () => {
    const snag = { issueKey: 'HL-1', lane: 'quick' } as Snag;
    expect(nextStep({ snag, records: [] })).toEqual({ words: 'Fix it and send the after photo', crew: true });
    expect(nextStep({ snag: { ...snag, lane: 'proven' }, records: [] })).toEqual({ words: 'Waiting for the repair plan to be approved', crew: false });
    expect(onList({ crew: false })).toBe(false);
    expect(onList({ crew: false }, 650)).toBe(true);
    expect(onList({ crew: true })).toBe(true);
  });

  it('writes one line per item with the due date, held money and link, and a CSV of the same', () => {
    expect(dueWords('2026-11-25', '2026-12-06')).toBe('late since Nov 25');
    expect(dueWords('2026-12-27', '2026-12-06')).toBe('due Dec 27');
    expect(itemLine(item({ held: 650, heldWhy: '$650 waits for the step 6 photo.' }), '2026-12-06', 'https://x/DCP-1')).toBe('HL-3, Unit 1204, Master bath: Water at the baseboard. Next: Step 3 of 8, open up, due Dec 27. $650 waits for the step 6 photo.\nhttps://x/DCP-1');
    const msg = listMessage(CO, [item(), item({ issueKey: 'HL-19' })], { day: '2026-12-06', link: (i) => `https://x/${i.issueKey}`, listUrl: 'https://x/DCP-9' });
    expect(msg.split('\n')[0]).toBe('AquaSeal Contractors: 2 open items as of Dec 6. Open each link to record the steps; no Jira seat is needed.');
    expect(msg.endsWith('This list: https://x/DCP-9')).toBe(true);
    const csv = listCsv([item({ wrong: '=cmd, "quoted"', held: 650, currency: 'USD' })], () => 'https://x/DCP-1').split('\r\n');
    expect(csv[0]).toBe('Punch item,Unit,Room,What is wrong,Next,Due,Held,Currency,Link');
    expect(csv[1]).toBe(`HL-3,Unit 1204,Master bath,"'=cmd, ""quoted""","Step 3 of 8, open up",2026-12-27,650,USD,https://x/DCP-1`);
  });

  it('blocks the same list the same day; a changed list, or the next day, goes again', () => {
    const sig = listSig([item()]);
    const list: ContractorList = { company: CO, sends: [{ day: '2026-12-06', at: 't', by: 'qa', sig, count: 1 }] };
    expect(sentToday(list, '2026-12-06', sig)).toBeTruthy();
    expect(sentToday(list, '2026-12-07', sig)).toBeUndefined();
    expect(sentToday(list, '2026-12-06', listSig([item({ next: 'Step 4 of 8' })]))).toBeUndefined();
    expect(sentToday(list, '2026-12-06', listSig([item({ held: 650 })]))).toBeUndefined();
    // A link made on send does not change the list.
    expect(listSig([item({ requestKey: 'DCP-1' })])).toBe(sig);
    expect(sentLine(list, () => 'Dana Lee')).toBe('Sent Dec 6 by Dana Lee, 1 item');
    expect(sentLine({ ...list, sends: [...list.sends, list.sends[0]] }, () => 'Dana Lee')).toBe('Sent Dec 6 by Dana Lee, 1 item. Sent 1 time before');
  });
});

async function demo(portal = true) {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  if (portal) await m.store.putSettings({ ...(await m.store.getSettings()), portal: PORTAL, portalCompanyMap: { [CREW]: CO } });
  await m.svc.setActingRole(me, { role: 'qa' });
  return m;
}

describe('sending AquaSeal their list', () => {
  it('previews the crew items with held money, sends one portal comment with a link per item, and records it', async () => {
    const m = await demo();
    const p = await m.svc.getContractorList(me, { company: CO });
    if (!p.ok) throw new Error(JSON.stringify(p));
    expect(p.data.items.map((i) => i.issueKey)).toEqual(['HL-2', 'HL-10', 'HL-19', 'HL-3']);
    expect(p.data.items.find((i) => i.issueKey === 'HL-19')).toMatchObject({ held: 4200, heldWhy: expect.stringMatching(/^\$4,200 waits for the step 6 photo(, late, was due [A-Z][a-z]{2} \d{1,2})?\.$/) });
    expect(p.data.items.find((i) => i.issueKey === 'HL-10')?.held).toBe(2160);
    // Items waiting on the builder's side with no money held are left off.
    expect(p.data.items.some((i) => i.issueKey === 'HL-17')).toBe(false);
    expect(p.data.sent).toBeUndefined();
    expect(m.jira.comments).toHaveLength(0);
    const before = m.jira.portalRequests.length;

    const r = await m.svc.sendContractorList(me, { company: CO, sig: p.data.sig });
    if (!r.ok) throw new Error(JSON.stringify(r));
    // Each item has its own portal request, linked to it, and the list has one with the crew on it.
    const made = m.jira.portalRequests.slice(before);
    const list = made.find((x) => x.punchKey === '')!;
    expect(list.summary).toBe('AquaSeal Contractors: open items');
    expect(m.jira.participants.get(list.key)).toEqual([CREW]);
    for (const i of r.data.items) {
      expect(i.requestKey).toBeTruthy();
      expect(m.jira.links.get(i.requestKey!)).toBe(i.issueKey);
      expect((await m.store.getSnag(i.issueKey))?.portalRequestKey).toBe(i.requestKey);
      expect(i.link).toBe(`${PORTAL.url}/${i.requestKey}`);
    }
    // One comment, exactly the message, every link in it.
    expect(m.jira.comments).toEqual([{ key: list.key, body: r.data.message }]);
    for (const i of r.data.items) expect(r.data.message).toContain(i.link);
    expect(r.data.message).toContain(`This list: ${PORTAL.url}/${list.key}`);
    expect(r.data.sent).toMatch(/^Sent Dec 6 by .+, 4 items$/);
    expect(r.data.sentToday).toBe(true);
    // Each item's thread says so.
    const audit = await m.store.listAudit('HL-19');
    expect(audit.filter((a) => a.action === 'list_sent')).toHaveLength(1);
    expect(JSON.stringify(itemThread(audit, [], () => 'Dana', () => undefined))).toContain('Sent to AquaSeal Contractors on their list of 4 items');

    // Again the same day: refused, nothing posted twice.
    const again = await m.svc.sendContractorList(me, { company: CO, sig: r.data.sig });
    expect(!again.ok && again.error.message).toMatch(/^Already sent today by .+\. Nothing changed since\.$/);
    expect(m.jira.comments).toHaveLength(1);
    expect((await m.svc.getContractorList(me, { company: CO })).ok && (await m.svc.getContractorList(me, { company: CO }) as { data: { sentToday?: boolean } }).data.sentToday).toBe(true);

    // The list changes (HL-2 is signed): the preview signature is stale, the new one goes out the same day.
    const hl2 = (await m.store.getSnag('HL-2'))!;
    await m.store.putSnag({ ...hl2, state: 'signed' });
    const stale = await m.svc.sendContractorList(me, { company: CO, sig: r.data.sig });
    expect(!stale.ok && stale.error.code).toBe('CONFLICT');
    const fresh = await m.svc.getContractorList(me, { company: CO });
    if (!fresh.ok) throw new Error('preview');
    expect(fresh.data.items).toHaveLength(3);
    expect(fresh.data.sentToday).toBeUndefined();
    const second = await m.svc.sendContractorList(me, { company: CO, sig: fresh.data.sig });
    expect(second.ok && second.data.sent).toMatch(/3 items\. Sent 1 time before$/);
    expect(m.jira.comments.map((c) => c.key)).toEqual([list.key, list.key]);
    // No second list request.
    expect(m.jira.portalRequests.filter((x) => x.punchKey === '')).toHaveLength(1);

    // The next day the same list may go again.
    m.wait(24 * 3600_000);
    const next = await m.svc.getContractorList(me, { company: CO });
    const third = next.ok ? await m.svc.sendContractorList(me, { company: CO, sig: next.data.sig }) : next;
    expect(third.ok).toBe(true);
  });

  it('the crew read their list in the portal; another company, a stranger or another request cannot', async () => {
    const m = await demo();
    const p = await m.svc.getContractorList(me, { company: CO });
    const r = p.ok ? await m.svc.sendContractorList(me, { company: CO, sig: p.data.sig }) : p;
    if (!r.ok) throw new Error(JSON.stringify(r));
    const key = r.data.listUrl!.split('/').pop()!;
    const crew = await m.svc.portalListView({ accountId: CREW, customer: true }, { requestKey: key });
    expect(crew.ok && crew.data).toMatchObject({ company: CO, items: r.data.items.map((i) => ({ issueKey: i.issueKey, link: i.link })) });
    expect(crew.ok && crew.data.sent).toMatch(/^Sent Dec 6 by /);
    // A5: each row comes as the crew's job tile (its floor of the tower, its photo) and the crew's record comes on top.
    if (!crew.ok) throw new Error('no list');
    for (const i of crew.data.items) expect(i.tile).toMatchObject({ issueKey: i.issueKey, floor: expect.any(Number), floors: expect.any(Number) });
    expect(crew.data.items.every((i) => i.tile!.floor >= 1 && i.tile!.floor <= i.tile!.floors)).toBe(true);
    expect(crew.data.record.length).toBeGreaterThan(0);
    for (const c of crew.data.record) expect(c.first + c.back).toBe(c.closed);
    await m.store.putSettings({ ...(await m.store.getSettings()), demoMode: false, portalCompanyMap: { [CREW]: CO, other: 'VoltLine Electric' } });
    expect((await m.svc.portalListView({ accountId: 'other', customer: true }, { requestKey: key })).ok).toBe(false);
    expect((await m.svc.portalListView({ accountId: 'stranger', customer: true }, { requestKey: key })).ok).toBe(false);
    const notList = await m.svc.portalListView({ accountId: CREW, customer: true }, { requestKey: r.data.items[0].requestKey });
    expect(!notList.ok && notList.error.code).toBe('NOT_FOUND');
  });

  it('only the site engineer or the approver sends; with no portal the CSV still works and Send is refused', async () => {
    const m = await demo(false);
    const p = await m.svc.getContractorList(me, { company: CO });
    if (!p.ok) throw new Error('preview');
    expect(p.data.noPortal).toBe(true);
    expect(p.data.csv.split('\r\n')).toHaveLength(6);
    const r = await m.svc.sendContractorList(me, { company: CO, sig: p.data.sig });
    expect(!r.ok && r.error.message).toMatch(/needs the contractor portal/);
    expect((await m.svc.getContractorList(me, { company: 'Nobody Ltd' })).ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'contractor', issueKey: 'HL-3' });
    expect((await m.svc.getContractorList(me, { company: CO })).ok).toBe(false);
    await m.svc.setActingRole(me, { role: 'qa' });
    expect((await m.svc.sendContractorList(me, { company: CO, sig: p.data.sig })).ok).toBe(false);
  });

  it('a comment that fails sends nothing and leaves the list free to send again', async () => {
    const m = await demo();
    const p = await m.svc.getContractorList(me, { company: CO });
    if (!p.ok) throw new Error('preview');
    const post = m.jira.commentOnRequest.bind(m.jira);
    m.jira.commentOnRequest = async () => { throw new Error('Portal comment failed (503)'); };
    expect((await m.svc.sendContractorList(me, { company: CO, sig: p.data.sig })).ok).toBe(false);
    m.jira.commentOnRequest = post;
    const r = await m.svc.sendContractorList(me, { company: CO, sig: p.data.sig });
    expect(r.ok).toBe(true);
    expect(m.jira.comments).toHaveLength(1);
  });
});
