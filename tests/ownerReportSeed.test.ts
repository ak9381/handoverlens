// The demo's owner report waiting for QA triage: the owner of unit 0704 reported water at the hall bath vanity from
// their own home, with an AI sample photo. The setup, Run setup again (a site on the older 26-item seed gets it) and
// Reset make it like the other seed items; it stays labelled fictional, and the resident brief reads it.
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { makeService } from './helpers';
import { SEED_SNAGS } from '../src/seed/demodev';
import { seedSampleUrl } from '../src/seed/illustrations';

const admin = { accountId: 'akash' };
const IDX = SEED_SNAGS.findIndex((s) => s.ownerReport);
const WORDS = 'Water on the floor in front of the vanity in the hall bath every morning. The bottom of the cabinet is swollen and peeling.';

describe('the seeded owner report', () => {
  it('is the last seed item: from the owner app, waiting for the site engineer\'s review, with the owner photo, with no fictional label in Jira', async () => {
    expect(IDX).toBe(SEED_SNAGS.length - 1);
    const m = makeService();
    expect((await m.svc.seedDemo(admin, {})).ok).toBe(true);
    const key = (await m.store.getSettings()).seedKeys![IDX];
    const sn = await m.store.getSnag(key);
    expect(sn).toMatchObject({ unitId: 'A-07-0704', room: 'Hall bath', discipline: 'plumbing', rawText: WORDS, state: 'raised', source: 'tenant', triage: 'pending', stage: 'warranty', lane: 'proven', raisedBy: 'tenant:A-07-0704', photoKey: `seed/${key}/raised/resident-vanity`, woId: 'WO-114' });
    expect(await m.store.getPlan(key)).toBeUndefined();
    expect(seedSampleUrl(sn!.photoKey)).toBe('./seed/resident-vanity.jpg');
    expect(existsSync('static/building/public/seed/resident-vanity.jpg')).toBe(true);
    const issue = m.jira.issues.get(key)!;
    expect(issue.summary).toMatch(/^\[Owner report\] /);
    expect(issue.description).toMatch(/^Reported by the homeowner through SmartSnagFix\. Needs the site engineer's review\.\n\n/);
    expect(issue.description).not.toMatch(/fictional|AI sample/i);
    expect((await m.store.listAudit(key)).find((a) => a.action === 'raised')).toMatchObject({ actor: 'tenant:A-07-0704', detail: { seeded: true, source: 'tenant', unitId: 'A-07-0704', room: 'Hall bath' } });
    // Waiting on QA, not on a contractor.
    const chain = await m.svc.getSnagChain(admin, { issueKey: key });
    expect(chain.ok && chain.data.waitingOn).toMatch(/QA/);
  });

  it('the resident brief reads it: the owner words frozen, unit and room from the owner, a photo Rovo cannot see', async () => {
    const m = makeService();
    expect((await m.svc.seedDemo(admin, {})).ok).toBe(true);
    const key = (await m.store.getSettings()).seedKeys![IDX];
    await m.svc.setActingRole(admin, { role: 'qa' });
    const r = await m.svc.residentBrief(admin, { issueKey: key });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data).toMatchObject({ issueKey: key, unitLabel: 'Unit 0704', triage: 'pending', words: WORDS, photo: true, procedure: { found: true, procedureId: 'MS-WP-03' } });
    expect(r.data.suggestion.unit.reason).toBe('The owner reported it from their own home in SmartSnagFix.');
    expect(r.data.suggestion.room).toMatchObject({ value: 'Hall bath', reason: 'The words say "hall bath".' });
    expect(r.data.suggestion.trade.value).toBe('plumbing');
  });

  it('Reset puts it back to waiting for the site engineer\'s review after the site engineer accepted it', async () => {
    const m = makeService();
    expect((await m.svc.seedDemo(admin, {})).ok).toBe(true);
    const key = (await m.store.getSettings()).seedKeys![IDX];
    await m.svc.setActingRole(admin, { role: 'qa' });
    expect((await m.svc.triageSnag(admin, { issueKey: key, decision: 'accept', discipline: 'plumbing' })).ok).toBe(true);
    expect((await m.store.getSnag(key))?.triage).toBe('accepted');
    expect((await m.svc.resetDemo(admin)).ok).toBe(true);
    expect(await m.store.getSnag(key)).toMatchObject({ triage: 'pending', source: 'tenant', photoKey: `seed/${key}/raised/resident-vanity` });
  });

  it('Run setup again on a site with the 26-item seed adds only the owner report and leaves the 26 alone', async () => {
    const m = makeService();
    expect((await m.svc.seedDemo(admin, {})).ok).toBe(true);
    const s = await m.store.getSettings();
    const last = s.seedKeys![IDX];
    await m.store.clearChain(last);
    m.jira.issues.delete(last);
    await m.store.putSettings({ ...s, seedKeys: s.seedKeys!.slice(0, IDX) });
    const before = JSON.stringify(await Promise.all(s.seedKeys!.slice(0, IDX).map((k) => m.store.getSnag(k))));
    const r = await m.svc.setupDemoDev(admin, { deferChains: true });
    expect(r.ok && r.data.steps.find((x) => x.label === 'Skyline')?.detail).toBe('added 1 new Skyline item');
    expect(r.ok && r.data).toMatchObject({ chainsPending: true, addFrom: IDX });
    let next: number | undefined = IDX;
    while (next !== undefined) {
      const b = await m.svc.resetDemo(admin, { from: next, count: 5, add: true });
      if (!b.ok) throw new Error(JSON.stringify(b));
      next = b.data.next;
    }
    const keys = (await m.store.getSettings()).seedKeys!;
    expect(keys).toHaveLength(SEED_SNAGS.length);
    expect(await m.store.getSnag(keys[IDX])).toMatchObject({ source: 'tenant', triage: 'pending', unitId: 'A-07-0704' });
    expect(m.jira.issues.get(keys[IDX])?.summary).toMatch(/^\[Owner report\]/);
    expect(JSON.stringify(await Promise.all(keys.slice(0, IDX).map((k) => m.store.getSnag(k))))).toBe(before);
  });
});
