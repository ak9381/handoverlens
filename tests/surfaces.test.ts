// Audit 15 Dec, findings 1 and 2: the portal module reaches only the portal's own calls, a portal customer never gets a
// role (demo mode included), and a stored photo is read only by someone who may see what it belongs to.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { ADMIN, freshSite } from './evals/harness';
import * as app from '../src/index';
import { PORTAL_CALLS, mayCall } from '../src/service/surfaces';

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
    const role = await invoke('setActingRole', { role: 'witness' }, CREW, portal);
    expect(!role.ok && role.error?.code).toBe('FORBIDDEN_ROLE');
    expect(await site.store.getPersona(CREW)).toBeUndefined();
    const before = await site.store.getSnag('HL-3');
    for (const name of ['signAndClose', 'reviewPlan', 'witnessStage', 'reviewPayer', 'getSnagChain', 'getPhoto', 'setPersonaView', 'resetDemo', 'videoStory']) {
      const r = await invoke(name, { issueKey: 'HL-3', role: 'witness', photoKey: 'HL-3/x' }, CREW, portal);
      expect([name, r.ok, r.error?.code]).toEqual([name, false, 'FORBIDDEN_ROLE']);
    }
    expect(await site.store.getSnag('HL-3')).toEqual(before);
    // The portal's own screen still works: demo mode lets any signed-in person act as the work order's crew.
    expect((await invoke('portalView', {}, CREW, portal)).ok).toBe(true);
    expect((await invoke('getContextIssue', {}, CREW, portal)).ok).toBe(true);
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

  it('every call the portal UI makes is on the allow-list, and nothing else is', () => {
    const src = ['PortalStep.tsx', 'FixerPortal.tsx'].map((f) => readFileSync(`static/building/src/${f}`, 'utf8')).join('\n');
    const used = new Set([...src.matchAll(/\bcall(?:<[^>]*>)?\('([a-zA-Z]+)'/g)].map((m) => m[1]));
    used.add('portalReplay').add('portalPhoto').add('getContextIssue');
    expect([...used].filter((n) => !PORTAL_CALLS.has(n))).toEqual([]);
    expect([...PORTAL_CALLS].filter((n) => !used.has(n))).toEqual([]);
    expect(mayCall('signAndClose', { moduleKey: 'hl-chain' })).toBe(true);
    expect(mayCall('signAndClose', { moduleKey: 'hl-portal-step' })).toBe(false);
  });
});
