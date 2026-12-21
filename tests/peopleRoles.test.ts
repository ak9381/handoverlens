// Lane F1: a Jira admin gives people their SmartSnagFix role on a strip of faces (Setup, People). The server keeps the
// rules: admins only, people only (no bots), and demo mode cannot be switched off while the admin has no role.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { HandoverService } from '../src/service/service';
import { FakePeople } from '../src/service/memory';

function world() {
  const m = makeService();
  const people = new FakePeople();
  people.project = [{ accountId: 'site-config-bot', name: 'site-config-bot' }, { accountId: 'dana-lee', name: 'Dana Lee' }, { accountId: 'omar-diaz', name: 'Omar Diaz' }];
  let t = Date.parse('2026-12-06T06:00:00.000Z');
  const svc = new HandoverService({ store: m.store, jira: m.jira, confluence: m.confluence, jiraAdmin: m.jiraAdmin, people, now: () => new Date((t += 60_000)).toISOString() });
  m.jira.admins = new Set(['akash']);
  return { ...m, svc, people };
}
const admin = { accountId: 'akash' };

describe('people and roles (Setup, People)', () => {
  it('setup lists the admin and everyone with a role, with names and roles', async () => {
    const w = world();
    await w.svc.saveSetup(admin, { roleMap: { 'dana-lee': 'approver' } });
    const r = await w.svc.getSetup(admin);
    expect(r.ok && r.data.people).toEqual([
      { accountId: 'akash', name: 'Person akash', you: true },
      { accountId: 'dana-lee', name: 'Dana Lee', role: 'approver' },
    ]);
  });

  it('demo mode cannot go off while the admin has no role (nobody could open the app)', async () => {
    const w = world();
    const r = await w.svc.saveSetup(admin, { demoMode: false });
    expect(!r.ok && r.error.message).toMatch(/Give yourself a role/);
    expect((await w.svc.saveSetup(admin, { demoMode: false, roleMap: { akash: 'qa' } })).ok).toBe(true);
    const v = await w.svc.viewer(admin);
    expect(v?.role).toBe('qa');
  });

  it('setup checks the gate on Done and the portal too (lane F17)', async () => {
    const w = world();
    await w.svc.saveSetup(admin, { projectKey: 'HL' });
    const before = await w.svc.getSetup(admin);
    const ids = before.ok ? before.data.checks.map((c) => c.id) : [];
    expect(ids).toEqual(expect.arrayContaining(['validator', 'portal']));
    expect(before.ok && before.data.checks.find((c) => c.id === 'validator')?.ok).toBe(false);
    expect(before.ok && before.data.checks.find((c) => c.id === 'portal')?.ok).toBe(false);
    w.jiraAdmin.projects.get('HL')!.scheme = 'HL: SmartSnagFix gated';
    const portal = await w.jiraAdmin.ensurePortal('DCP');
    await w.store.putSettings({ ...(await w.store.getSettings()), portal: portal! });
    const after = await w.svc.getSetup(admin);
    expect(after.ok && after.data.checks.find((c) => c.id === 'validator')?.ok).toBe(true);
    expect(after.ok && after.data.checks.find((c) => c.id === 'portal')).toMatchObject({ ok: true, hint: expect.stringMatching(/DCP/) });
  });
});
