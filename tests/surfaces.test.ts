// Audit 15 Dec, findings 1 and 2: the portal module reaches only the portal's own calls, a portal customer never gets a
// role (demo mode included), and a stored photo is read only by someone who may see what it belongs to.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ADMIN, freshSite } from './evals/harness';
import * as app from '../src/index';
import { PORTAL_CALLS, mayCall } from '../src/service/surfaces';
import { photoIssueKey } from '../src/service/service';
import { jpeg } from './helpers';

type R = { ok: boolean; data?: any; error?: { code: string } };
const CREW = 'crew-on-portal';
/** One call through the real Forge resolver, as Custom UI sends it from a module. */
const invoke = (name: string, payload: Record<string, unknown>, accountId: string, context: Record<string, unknown>) =>
  (app.handler as (r: unknown, b: unknown) => Promise<R>)({ call: { functionKey: name, payload }, context }, { principal: { accountId } });
const portal = { moduleKey: 'hl-portal-step', accountType: 'customer', extension: { request: { key: 'DCP-1' } } };

describe('1. the portal module reaches only the portal calls', () => {
  it('a JSM customer in demo mode cannot switch role or sign off from the portal, and still sees their request', async () => {
    const site = await freshSite();
    site.jira.links.set('DCP-1', 'HL-3');
    expect((await site.store.getSettings()).demoMode).toBe(true);
    const role = await invoke('setActingRole', { role: 'qa' }, CREW, portal);
    expect(!role.ok && role.error?.code).toBe('FORBIDDEN_ROLE');
    expect(await site.store.getPersona(CREW)).toBeUndefined();
    const before = await site.store.getSnag('HL-3');
    for (const name of ['signAndClose', 'reviewPlan', 'witnessStage', 'reviewPayer', 'getSnagChain', 'getPhoto', 'getClip', 'setPersonaView', 'resetDemo', 'videoStory']) {
      const r = await invoke(name, { issueKey: 'HL-3', role: 'witness', photoKey: 'HL-3/x' }, CREW, portal);
      expect([name, r.ok, r.error?.code]).toEqual([name, false, 'FORBIDDEN_ROLE']);
    }
    expect(await site.store.getSnag('HL-3')).toEqual(before);
    // The portal's own screen still works: demo mode lets any signed-in person act as the work order's crew.
    expect((await invoke('portalView', {}, CREW, portal)).ok).toBe(true);
  });

  it('a customer naming another module still gets no role and no staff call', async () => {
    await freshSite();
    const spoof = { moduleKey: 'hl-home', accountType: 'customer' };
    const who = await invoke('whoami', {}, CREW, spoof);
    expect(who.ok).toBe(false);
    expect((await invoke('signAndClose', { issueKey: 'HL-3' }, CREW, spoof)).ok).toBe(false);
    // A licensed person on the Jira page keeps the demo's roles.
    expect((await invoke('whoami', {}, ADMIN, { moduleKey: 'hl-home', accountType: 'licensed' })).data?.role).toBeTruthy();
  });

  it('a customer flag on the caller removes the demo role in the service too', async () => {
    const { svc } = await freshSite();
    expect(((await svc.whoami({ accountId: CREW, customer: true })) as R).data).toMatchObject({ role: null });
    expect((await svc.setActingRole({ accountId: CREW, customer: true }, { role: 'qa' })).ok).toBe(false);
    expect(((await svc.whoami({ accountId: CREW })) as R).data).toMatchObject({ role: 'qa' });
  });

  it('a kept step that names another request than the one open is CONFLICT; one that names none is refused', async () => {
    const site = await freshSite();
    site.jira.links.set('DCP-1', 'HL-3');
    const step = { seq: 3, dataUrl: 'data:image/jpeg;base64,/9j/AA==', clientId: 'step0003z' };
    const other = await invoke('portalRecordStep', { ...step, requestKey: 'DCP-2' }, CREW, portal);
    expect(other.ok === false && other.error?.code).toBe('CONFLICT');
    const none = await invoke('portalRecordStep', step, CREW, portal);
    expect(none.ok === false && none.error?.code).toBe('VALIDATION');
    expect((await site.store.listRecords('HL-3')).filter((r) => r.seq === 3).length).toBe(0);
  });

  it('every call the portal UI makes is on the allow-list, and nothing else is', () => {
    const src = ['PortalStep.tsx', 'FixerPortal.tsx'].map((f) => readFileSync(`static/building/src/${f}`, 'utf8')).join('\n');
    const used = new Set([...src.matchAll(/\bcall(?:<[^>]*>)?\('([a-zA-Z]+)'/g)].map((m) => m[1]));
    // A crew step goes through the outbox (sendOrKeep(scope, 'name', ...)), which calls the same resolver.
    for (const m of src.matchAll(/\bsendOrKeep(?:<[^>]*>)?\([^,]+, '([a-zA-Z]+)'/g)) used.add(m[1]);
    used.add('portalReplay').add('portalPhoto');
    // The owner's What happens next in the portal (OwnerNext.tsx callsFor): the portal branch's four calls.
    const portalBranch = /\{ near: [^}]*requestKey: portal \}/.exec(readFileSync('static/building/src/OwnerNext.tsx', 'utf8'))?.[0] ?? '';
    for (const m of portalBranch.matchAll(/'([a-zA-Z]+)'/g)) used.add(m[1]);
    // The owner's visit answer on the portal card (VisitAnswer.tsx): its portal call.
    for (const m of readFileSync('static/building/src/VisitAnswer.tsx', 'utf8').matchAll(/portal \? '([a-zA-Z]+)'/g)) used.add(m[1]);
    expect([...used].filter((n) => !PORTAL_CALLS.has(n))).toEqual([]);
    expect([...PORTAL_CALLS].filter((n) => !used.has(n))).toEqual([]);
    expect(mayCall('signAndClose', { moduleKey: 'hl-chain' })).toBe(true);
    expect(mayCall('signAndClose', { moduleKey: 'hl-portal-step' })).toBe(false);
  });
});

describe('2. a photo is read per key', () => {
  it('keys that are not punch item photos are never returned', () => {
    expect(photoIssueKey('HL-3/0123456789abcdef')).toBe('HL-3');
    expect(photoIssueKey('seed/HL-3/raised/a')).toBe('HL-3');
    for (const k of ['billsnap/WO-114', 'plan/T1/abc/0', 'roomscan-up/HL-3/me/0', 'NEW/abc', 'HL-3', 'labor/WO-114/2026-12-01/abc', 'HL-3/a/b']) expect(photoIssueKey(k)).toBeUndefined();
  });

  it("a contractor reads their own items' photos only, never a bill snapshot or another company's crew photos", async () => {
    const { svc, store } = await freshSite();
    const snags = await store.listSnags();
    const aqua = snags.find((s) => s.woId === 'WO-114' && s.triage !== 'pending' && s.triage !== 'rejected')!;
    const fine = snags.find((s) => s.woId.startsWith('WO-11') && s.woId !== 'WO-114' && s.woId !== 'WO-113' && s.triage !== 'pending' && s.triage !== 'rejected')!;
    const aquaKey = `${aqua.issueKey}/0123456789abcdef`;
    await store.putPhoto(aquaKey, jpeg('aqua'));
    await store.putPhoto('billsnap/WO-114', '{"money":1}');
    await store.putPhoto('labor/WO-114/2026-12-01/0123456789abcdef', jpeg('crew'));
    await store.putPhoto('muster/WO-114/2026-12-01', jpeg('muster'));
    const finecraft = { accountId: 'finecraft-crew' };
    expect((await svc.setActingRole(finecraft, { role: 'contractor', company: 'Finecraft Interiors' })).ok).toBe(true);
    for (const k of [aquaKey, 'billsnap/WO-114', 'labor/WO-114/2026-12-01/0123456789abcdef', 'muster/WO-114/2026-12-01', 'plan/T1/x/0']) {
      expect([k, (await svc.getPhoto(finecraft, { photoKey: k })).ok]).toEqual([k, false]);
    }
    const ownKey = `${fine.issueKey}/0123456789abcdef`;
    await store.putPhoto(ownKey, jpeg('fine'));
    expect(((await svc.getPhoto(finecraft, { photoKey: ownKey })) as R).data?.dataUrl).toBe(jpeg('fine'));
    // AquaSeal's crew and QA read AquaSeal's photos and crew evidence; QA never gets the bill snapshot here.
    const aquaCrew = { accountId: 'aqua-crew' };
    await svc.setActingRole(aquaCrew, { role: 'contractor', company: 'AquaSeal Contractors' });
    expect(((await svc.getPhoto(aquaCrew, { photoKey: aquaKey })) as R).data?.dataUrl).toBe(jpeg('aqua'));
    expect((await svc.getPhoto(aquaCrew, { photoKey: 'labor/WO-114/2026-12-01/0123456789abcdef' })).ok).toBe(true);
    const qa = { accountId: ADMIN };
    await svc.setActingRole(qa, { role: 'qa' });
    expect(((await svc.getPhoto(qa, { photoKey: 'muster/WO-114/2026-12-01' })) as R).data?.dataUrl).toBe(jpeg('muster'));
    expect((await svc.getPhoto(qa, { photoKey: aquaKey })).ok).toBe(true);
    expect((await svc.getPhoto(qa, { photoKey: 'billsnap/WO-114' })).ok).toBe(false);
  });

  it("the crew portal's replay reads only its own item's photos", async () => {
    const { svc, store, jira } = await freshSite();
    jira.links.set('DCP-1', 'HL-3');
    const wo = (await store.getSnag('HL-3'))!.woId;
    const other = (await store.listSnags()).find((s) => s.woId !== wo)!;
    await store.putPhoto('HL-3/0123456789abcdef', jpeg('own'));
    await store.putPhoto(`${other.issueKey}/0123456789abcdef`, jpeg('other'));
    const crew = { accountId: CREW, customer: true };
    expect(((await svc.portalPhoto(crew, { requestKey: 'DCP-1', photoKey: 'HL-3/0123456789abcdef' })) as R).data?.dataUrl).toBe(jpeg('own'));
    expect((await svc.portalPhoto(crew, { requestKey: 'DCP-1', photoKey: `${other.issueKey}/0123456789abcdef` })).ok).toBe(false);
    expect((await svc.portalPhoto(crew, { requestKey: 'DCP-1', photoKey: `billsnap/${wo}` })).ok).toBe(false);
  });
});
