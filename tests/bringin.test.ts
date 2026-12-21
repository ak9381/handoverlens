// Gate gap: an issue created straight in Jira in the SmartSnagFix project has no fix chain. It must not close ungated;
// the issue panel brings it into SmartSnagFix through the same triage path as an owner report.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeService } from './helpers';

const me = { accountId: 'akash' };
// The panel's own button wording (Chain.tsx), so Jira's refusal names the button a person actually sees.
const BUTTON = /data-testid="bring-in-go">([^<]+)</.exec(readFileSync('static/building/src/Chain.tsx', 'utf8'))![1];
const raiseFirst = (key: string) => `Can't close ${key}: it is not a SmartSnagFix punch item yet. Open the SmartSnagFix panel and press ${BUTTON}.`;

async function withJiraIssue(summary = 'Water leak in unit 1204 master bath', description = 'Found on the walk. Tiles wet near the shower.') {
  const m = makeService();
  await m.svc.seedDemo(me, {});
  const [key] = await m.jira.createIssues('HL', 'Task', [{ summary, description }]);
  return { ...m, key };
}

describe('validateClose on an issue with no SmartSnagFix chain', () => {
  it('refuses Done for an issue in the SmartSnagFix project that never went through SmartSnagFix', async () => {
    const m = await withJiraIssue();
    expect(BUTTON).toBe('Bring into SmartSnagFix');
    // Judge 14c: lead with the same "Can't close <key>:" shape as every other refusal.
    expect(await m.svc.validateClose(m.key)).toEqual({ result: false, errorMessage: raiseFirst(m.key) });
    expect(raiseFirst(m.key).length).toBeLessThan(255);
    expect(await m.jira.transition(m.key, 'done')).toBe(false);
  });

  it('still lets issues in other projects through, and anything when no project is set up', async () => {
    const m = await withJiraIssue();
    expect((await m.svc.validateClose('OPS-7')).result).toBe(true);
    const fresh = makeService();
    await fresh.store.putSettings({ demoMode: true });
    expect((await fresh.svc.validateClose('HL-99')).result).toBe(true);
  });

  it('demo items still being built keep their own message', async () => {
    const m = await withJiraIssue();
    const keys = (await m.store.getSettings()).seedKeys!;
    await m.store.removeSnag(keys[0]);
    expect((await m.svc.validateClose(keys[0])).errorMessage).toMatch(/still building this Skyline item/);
  });
});

describe('bring into SmartSnagFix', () => {
  it('The site engineer brings it in: the unit is read from the words, it waits for triage, then the gate applies', async () => {
    const m = await withJiraIssue();
    await m.svc.setActingRole(me, { role: 'qa' });
    const chain = await m.svc.getSnagChain(me, { issueKey: m.key });
    expect(!chain.ok && chain.error.details).toEqual({ notInHoldpoint: true });
    const r = await m.svc.bringIntoHoldpoint(me, { issueKey: m.key });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const sn = await m.store.getSnag(m.key);
    expect(sn).toMatchObject({ unitId: 'A-12-1204', room: 'Master bath', discipline: 'plumbing', source: 'qa', triage: 'pending', state: 'raised', raisedBy: 'akash:qa', rawText: 'Water leak in unit 1204 master bath\nFound on the walk. Tiles wet near the shower.' });
    expect((await m.store.listAudit(m.key)).map((a) => a.action)).toContain('raised');
    // Triage as for an owner report, then the normal gate refuses Done until the chain is complete.
    expect((await m.svc.triageSnag(me, { issueKey: m.key, decision: 'accept', discipline: 'plumbing', room: 'Master bath' })).ok).toBe(true);
    const v = await m.svc.validateClose(m.key);
    expect(v.result).toBe(false);
    expect(v.errorMessage).not.toBe(raiseFirst(m.key));
    expect((await m.store.getSnag(m.key))?.woId).toBe('WO-113');
  });

  it('asks for the unit number when the words do not name one, and stores nothing', async () => {
    const m = await withJiraIssue('Something is wrong', 'Please look');
    await m.svc.setActingRole(me, { role: 'qa' });
    const r = await m.svc.bringIntoHoldpoint(me, { issueKey: m.key });
    expect(!r.ok && r.error.code).toBe('VALIDATION');
    expect(!r.ok && r.error.message).toMatch(/unit number/);
    expect(await m.store.getSnag(m.key)).toBeUndefined();
  });

  it('refuses contractors, owners, items already in SmartSnagFix and other projects', async () => {
    const m = await withJiraIssue();
    await m.svc.setActingRole(me, { role: 'contractor' });
    const asContractor = await m.svc.bringIntoHoldpoint(me, { issueKey: m.key });
    expect(!asContractor.ok && asContractor.error.code).toBe('FORBIDDEN_ROLE');
    await m.svc.setActingRole(me, { role: 'qa' });
    await m.svc.setPersonaView(me, { persona: 'tenant', unitId: 'A-12-1204' });
    const asOwner = await m.svc.bringIntoHoldpoint(me, { issueKey: m.key });
    expect(!asOwner.ok && asOwner.error.code).toBe('FORBIDDEN_ROLE');
    await m.svc.setPersonaView(me, { persona: 'developer' });
    const already = await m.svc.bringIntoHoldpoint(me, { issueKey: 'HL-3' });
    expect(!already.ok && already.error.code).toBe('INVALID_STATE');
    const other = await m.svc.bringIntoHoldpoint(me, { issueKey: 'OPS-7' });
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
    expect(await m.store.getSnag(m.key)).toBeUndefined();
  });

  it('a phone capture goes through the capture path', async () => {
    const m = await withJiraIssue();
    m.jira.captures.set(m.key, { labels: ['handoverlens-capture'], capture: { unitId: 'A-12-1201', room: 'Living', trade: 'architectural', text: 'Scuffed skirting by the door' } });
    await m.svc.setActingRole(me, { role: 'qa' });
    const r = await m.svc.bringIntoHoldpoint(me, { issueKey: m.key });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await m.store.getSnag(m.key)).toMatchObject({ unitId: 'A-12-1201', room: 'Living', source: 'field' });
  });
});
