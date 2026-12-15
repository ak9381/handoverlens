// Each test proves one bypass found in the 7 Dec audit is closed. They fail if the fix is reverted.
import { describe, expect, it } from 'vitest';
import { jpeg, makeService, photo, sha } from './helpers';
import type { Role } from '../src/core/types';
import { renderProcedurePage } from '../src/core/procedure';
import { PROCEDURES } from '../src/seed/demodev';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

describe('the property book action', () => {
  it('read-property-book is a GET action, and its caller comes from the context, never from an input', () => {
    const m = parse(readFileSync('manifest.yml', 'utf8'));
    expect(m.modules.action.find((a: { key: string }) => a.key === 'read-property-book').actionVerb).toBe('GET');
    expect(m.modules['rovo:agent'][0].actions).toContain('read-property-book');
    expect(readFileSync('src/index.ts', 'utf8')).toMatch(/actReadPropertyBook = async \(p: ActionPayload, ctx: ActionContext\) => out\(Date\.now\(\), 'read-property-book', p, ctx, await book\(\)\.readBook\(actionCaller\(ctx\)/);
    expect(m.permissions.scopes).not.toContain('write:confluence-props');
    expect(m.permissions.scopes).not.toContain('write:confluence-file');
  });
});

const admin = { accountId: 'akash' };
const stranger = { accountId: 'mallory' };

async function seeded() {
  const ctx = makeService();
  const r = await ctx.svc.seedDemo(admin, {});
  if (!r.ok) throw new Error(JSON.stringify(r));
  ctx.jira.admins = new Set(['akash']);
  const as = async (role: Role) => expect((await ctx.svc.setActingRole(admin, { role })).ok).toBe(true);
  return { ...ctx, as };
}

describe('1. setup is for Jira admins only', () => {
  it('a non-admin cannot read setup, give themselves a role, switch demo mode or reseed', async () => {
    const { svc, store } = await seeded();
    const before = await store.getSettings();
    const grab = await svc.saveSetup(stranger, { roleMap: { mallory: 'witness' }, demoMode: false });
    expect(!grab.ok && grab.error.code).toBe('FORBIDDEN_ROLE');
    expect(await store.getSettings()).toEqual(before);
    const read = await svc.getSetup(stranger);
    expect(!read.ok && read.error.code).toBe('FORBIDDEN_ROLE');
    const reseed = await svc.seedDemo(stranger, { reset: true });
    expect(!reseed.ok && reseed.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('an admin still can', async () => {
    const { svc } = await seeded();
    expect((await svc.saveSetup(admin, { issueTypeName: 'Task' })).ok).toBe(true);
    expect((await svc.getSetup(admin)).ok).toBe(true);
  });
});

describe('2. the photo fingerprint is computed on the server', () => {
  it('ignores the browser hash: the same photo under a made-up hash is still refused', async () => {
    const { svc, as } = await seeded();
    await as('contractor');
    expect((await svc.recordStage(admin, { issueKey: 'HL-3', seq: 3, photoKey: await photo(svc, admin, 'HL-3', 'after') })).ok).toBe(true);
    // Re-upload the same bytes while claiming a different hash: the server returns its own hash, the same key.
    const again = await svc.uploadPhoto(admin, { issueKey: 'HL-3', dataUrl: jpeg('after'), sha: sha('f') } as never);
    expect(again.ok && again.data.sha).not.toBe(sha('f'));
    const reuse = await svc.recordStage(admin, { issueKey: 'HL-3', seq: 4, photoKey: again.ok ? again.data.photoKey : '', photoSha: sha('e') } as never);
    expect(reuse.ok ? '' : reuse.error.message).toContain('already used on HL-3 step 3');
  });

  it("refuses a photo key that belongs to another punch item, or that was never uploaded", async () => {
    const { svc, as } = await seeded();
    await as('contractor');
    const other = await photo(svc, admin, 'HL-1', 'from-another-item');
    expect((await svc.recordStage(admin, { issueKey: 'HL-3', seq: 3, photoKey: other })).ok).toBe(false);
    expect((await svc.recordStage(admin, { issueKey: 'HL-3', seq: 3, photoKey: 'HL-3/0000000000000000' })).ok).toBe(false);
  });

  it('refuses something that is not an image', async () => {
    const { svc } = await seeded();
    const r = await svc.uploadPhoto(admin, { issueKey: 'HL-3', dataUrl: 'data:text/html;base64,PHNjcmlwdD4=' });
    expect(r.ok).toBe(false);
  });
});

describe('4. no role, no fix chain', () => {
  it('a user with no SmartSnagFix role (demo mode off) cannot read a chain, the block explanation or a photo', async () => {
    const { svc, store } = await seeded();
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: { akash: 'qa' } });
    const chain = await svc.getSnagChain(stranger, { issueKey: 'HL-3' });
    expect(!chain.ok && chain.error.code).toBe('FORBIDDEN_ROLE');
    const why = await svc.explainBlock(stranger, { issueKey: 'HL-3' });
    expect(!why.ok && why.error.code).toBe('FORBIDDEN_ROLE');
    expect((await svc.getPhoto(stranger, { photoKey: 'HL-3/x' })).ok).toBe(false);
    expect((await svc.findProcedureFor(stranger, { query: 'bathroom leak' })).ok).toBe(false);
    // Someone with a role still can.
    expect((await svc.explainBlock(admin, { issueKey: 'HL-3' })).ok).toBe(true);
  });
});

describe('5. procedures come only from the space set in admin', () => {
  it('a look-alike procedure page in another space is never offered or accepted', async () => {
    const { svc, confluence } = await seeded();
    // A well-formed copy of the real procedure, placed in another space: it parses, so only the space check stops it.
    const body = renderProcedurePage(PROCEDURES.find((d) => d.procedureId === 'MS-WP-03')!);
    const fake = await confluence.createPage('ROGUE', 'MS-WP-03 Bathroom waterproofing repair (quick)', body, 'punchwalk-procedure');
    const pageId = 'conflict' in fake ? '' : fake.pageId;
    const found = await svc.findProcedure({ query: 'bathroom waterproofing repair' });
    expect(found.ok && found.data.candidates.every((c) => c.pageId !== pageId)).toBe(true);
    const got = await svc.getProcedure({ pageId });
    expect(got.ok ? '' : got.error.message).toContain('not in the procedures space');
  });
});

describe('demo mode: the duty check runs on the person, with a logged override', () => {
  it('refuses first, allows only with the explicit override, and logs it', async () => {
    const { svc, store, as } = await seeded();
    await as('contractor');
    for (const seq of [3, 4]) expect((await svc.recordStage(admin, { issueKey: 'HL-3', seq, photoKey: await photo(svc, admin, 'HL-3', `d${seq}`) })).ok).toBe(true);
    expect((await svc.recordStage(admin, { issueKey: 'HL-3', seq: 5, photoKey: await photo(svc, admin, 'HL-3', 'd5'), reading: 0.05 })).ok).toBe(true);
    await as('witness');
    const refused = await svc.witnessStage(admin, { issueKey: 'HL-3', seq: 5, decision: 'witnessed' });
    expect(!refused.ok && refused.error.code).toBe('SOD_VIOLATION');
    expect(!refused.ok && (refused.error.details as { demoOverride?: boolean }).demoOverride).toBe(true);
    expect((await svc.witnessStage(admin, { issueKey: 'HL-3', seq: 5, decision: 'witnessed', demoOverride: true })).ok).toBe(true);
    expect((await store.listAudit('HL-3')).some((a) => a.action === 'demo_override')).toBe(true);
  });

  it('outside demo mode the override flag does nothing: a different account is required', async () => {
    const { svc, store } = await seeded();
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: { akash: 'witness' } });
    const r = await svc.witnessStage(admin, { issueKey: 'HL-3', seq: 1, decision: 'witnessed', demoOverride: true });
    expect(r.ok).toBe(false);
    expect((await store.listAudit('HL-3')).some((a) => a.action === 'demo_override')).toBe(false);
  });
});

describe('9 Dec review: money on work orders', () => {
  const MONEY = ['labourRate', 'materialRates', 'boq', 'retentionPct'] as const;
  const hasMoney = (w: object) => MONEY.some((k) => k in w);

  it('a contractor sees rates on their own work orders only, in the plan view and the punch item chain', async () => {
    const { svc, store, jira } = await seeded();
    jira.admins = new Set();
    await svc.setActingRole(admin, { role: 'contractor', company: 'AquaSeal Contractors' });
    const plan = await svc.getPlanView(admin, {});
    if (!plan.ok) throw new Error(JSON.stringify(plan));
    const own = plan.data.workorders.find((w) => w.woId === 'WO-113')!;
    expect(own).toMatchObject({ labourRate: 320, materialRates: [{ name: 'Membrane', unit: 'gal', rate: 45 }], boq: [expect.objectContaining({ code: 'WP-02', rate: 6.5 })] });
    const other = plan.data.workorders.find((w) => w.woId === 'WO-121')!;
    expect(other.contractorName).toBe('VoltLine Electric');
    expect(hasMoney(other)).toBe(false);
    for (const w of plan.data.workorders) expect('crew' in w || 'roster' in w).toBe(false);
    const key = (await store.listSnags()).find((s) => s.woId === 'WO-113' && s.triage !== 'pending' && s.triage !== 'rejected')!.issueKey;
    const chain = await svc.getSnagChain(admin, { issueKey: key });
    if (!chain.ok) throw new Error(JSON.stringify(chain));
    expect(chain.data.workorder).toMatchObject({ woId: 'WO-113', labourRate: 320 });
    expect(chain.data.workorders.filter((w) => w.contractorName !== 'AquaSeal Contractors').some(hasMoney)).toBe(false);
  });

  it('a witness who is not a Jira admin sees no rates; QA, the approver and a Jira admin see all', async () => {
    const { svc, jira, as } = await seeded();
    jira.admins = new Set();
    await as('witness');
    const w = await svc.getPlanView(admin, {});
    expect(w.ok && w.data.workorders.some(hasMoney)).toBe(false);
    jira.admins = new Set(['akash']);
    const wa = await svc.getPlanView(admin, {});
    expect(wa.ok && wa.data.workorders.find((x) => x.woId === 'WO-121')?.labourRate).toBe(360);
    jira.admins = new Set();
    for (const role of ['qa', 'approver'] as Role[]) {
      await as(role);
      const r = await svc.getPlanView(admin, {});
      expect(r.ok && r.data.workorders.find((x) => x.woId === 'WO-121')).toMatchObject({ labourRate: 360, materialRates: expect.any(Array) });
      expect(r.ok && r.data.workorders.find((x) => x.woId === 'WO-113')?.boq?.[0].code).toBe('WP-02');
    }
  });

  it('no SmartSnagFix role and the tenant view are refused the plan view', async () => {
    const { svc, store } = await seeded();
    await svc.setPersonaView(admin, { persona: 'tenant', unitId: 'A-12-1204' });
    const tenant = await svc.getPlanView(admin, {});
    expect(!tenant.ok && tenant.error.code).toBe('FORBIDDEN_ROLE');
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: {} });
    const none = await svc.getPlanView(stranger, {});
    expect(!none.ok && none.error.code).toBe('FORBIDDEN_ROLE');
    expect(JSON.stringify(none)).not.toMatch(/AquaSeal|labourRate/);
  });
});
