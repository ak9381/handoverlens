// Materials phase 2 through the service: the company's policy page, approval with limits, issue and receipt, returns,
// the reconciliation at sign-off and the recovery line on the bill check. Every gate is checked on the server.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { parsePolicyPage, renderPolicyPage, type PolicyDraft } from '../src/core/materialsPolicy';
import { DEMO_POLICY, DEMO_POLICY_TITLE } from '../src/seed/materialsPolicy';
import * as handlers from '../src/index';
import { PropertySetup } from '../src/service/propertySetup';

const admin = { accountId: 'judge' };
const priya = { accountId: 'priya' }; // QA: requests and issues
const quinn = { accountId: 'quinn' }; // a second QA
const meera = { accountId: 'meera' }; // approver: the policy's costing engineer
const omar = { accountId: 'omar' }; // a second approver
const arun = { accountId: 'arun' }; // witness: signs off
const ravi = { accountId: 'ravi' }; // AquaSeal's crew
const vik = { accountId: 'vik' }; // another company's crew
const ITEM = 'HL-10'; // WO-113, AquaSeal: every step recorded, one crew claim waiting
const MEMBRANE = { name: 'Membrane', unit: 'gal' };

/** The seeded demo with real people: one account, one role. */
async function site(policy?: (d: PolicyDraft) => void) {
  const ctx = makeService();
  await ctx.svc.seedDemo(admin, {});
  const s = await ctx.store.getSettings();
  let pinned = await ctx.store.getMaterialsPolicy();
  if (policy && pinned) {
    const d = structuredClone(DEMO_POLICY);
    policy(d);
    const parsed = parsePolicyPage(renderPolicyPage(d, 'Approved', 'Sample'));
    if (!parsed.ok || parsed.problems.length) throw new Error('bad test policy');
    pinned = { ...pinned, policy: parsed.policy, version: 2 };
  }
  await ctx.store.putSettings({
    ...s, demoMode: false, materialsPolicy: pinned,
    roleMap: { priya: 'qa', quinn: 'qa', meera: 'approver', omar: 'approver', arun: 'witness' as never /* stored before 18 Dec: read as the site engineer */, ravi: 'contractor', vik: 'contractor' },
    companyMap: { ravi: 'AquaSeal Contractors', vik: 'VoltLine Electric' },
  });
  return ctx;
}
type Ctx = Awaited<ReturnType<typeof site>>;
const must = <T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'ok' : r.error!.code);
const message = (r: { ok: boolean; error?: { message: string } }) => (r.ok ? '' : r.error!.message);
const view = async ({ svc }: Ctx, who = priya) => must(await svc.getMaterials(who, { issueKey: ITEM }));
const send = async ({ svc }: Ctx, items?: unknown) => must(await svc.sendMaterialRequest(priya, { issueKey: ITEM, items })).request;
const approve = async ({ svc }: Ctx, who = meera, extraId?: string) => svc.reviewMaterialRequest(who, { issueKey: ITEM, decision: 'approve', extraId });
const issue = async ({ svc }: Ctx, qty: number, who = priya) => svc.issueMaterials(who, { issueKey: ITEM, ...MEMBRANE, qty });
/** Issues a quantity and has the crew confirm it. */
async function handOver(ctx: Ctx, qty: number, who = priya) {
  const slip = must(await issue(ctx, qty, who)).slip;
  must(await ctx.svc.confirmMaterialReceipt(ravi, { issueKey: ITEM, slipId: slip.id }));
  return slip;
}
/** Clears the one waiting claim and signs the punch item off. */
async function signOff({ svc }: Ctx) {
  must(await svc.reviewClaim(quinn, { issueKey: ITEM, seq: 6, decision: 'accept', reason: 'Counted on site' }));
  return must(await svc.signAndClose(arun, { issueKey: ITEM }));
}
/** Request 1.5 gal, an approved extra of 1.5 gal, both issued and received, then sign-off: 3 gal out against 1.65 allowed. */
async function overIssued(ctx: Ctx, secondIssuer = priya) {
  await send(ctx);
  must(await approve(ctx));
  await handOver(ctx, 1.5);
  const extra = must(await ctx.svc.requestExtraMaterials(priya, { issueKey: ITEM, items: [{ ...MEMBRANE, qty: 1.5 }], reason: 'damage_by_trade' })).extra;
  must(await approve(ctx, meera, extra.id));
  await handOver(ctx, 1.5, secondIssuer);
  await signOff(ctx);
}

describe('the Materials policy page (service)', () => {
  it('the demo seed writes the DemoDev page next to the procedures and pins its version', async () => {
    const { store, confluence } = await site();
    const pinned = (await store.getMaterialsPolicy())!;
    const page = confluence.pages.get(pinned.pageId)!;
    expect(page).toMatchObject({ title: DEMO_POLICY_TITLE, label: 'materials-policy', space: 'DD' });
    expect(pinned).toMatchObject({ version: 1, title: DEMO_POLICY_TITLE, seeded: true });
    expect(pinned.policy.supply.map((r) => r.category)).toEqual(['Membrane', 'Thinset', 'Conduit', 'Patching plaster']);
    expect(page.body).not.toMatch(/[\u2013\u2014]/);
  });

  it('with no Confluence space the demo keeps a local copy', async () => {
    const ctx = makeService();
    await ctx.store.putSettings({ ...(await ctx.store.getSettings()), spaceKey: undefined });
    await ctx.svc.seedDemo(admin, {});
    expect((await ctx.store.getMaterialsPolicy())).toMatchObject({ pageId: 'local-materials-policy', version: 1 });
  });

  it('loading the demo again keeps a policy a person approved', async () => {
    const ctx = await site();
    const s = await ctx.store.getSettings();
    await ctx.store.putSettings({ ...s, demoMode: true, materialsPolicy: { ...(await ctx.store.getMaterialsPolicy())!, version: 7, seeded: undefined } });
    await ctx.svc.seedDemo(admin, {});
    expect((await ctx.store.getMaterialsPolicy())?.version).toBe(7);
  });

  it('a person puts the company page up; the one who did cannot approve it; the approver pins the version', async () => {
    const ctx = await site();
    const { svc, store, confluence } = ctx;
    const s = await store.getSettings();
    const pageId = (await store.getMaterialsPolicy())!.pageId;
    await store.putSettings({ ...s, materialsPolicy: undefined });
    expect(must(await svc.getMaterialsPolicy(priya))).toMatchObject({ canDraft: true, canApprove: false });
    expect(must(await svc.getMaterialsPolicy(priya)).note).toContain('no approved Materials policy');
    // The company edited its page (v2): it is read, never overwritten.
    await confluence.updatePage(pageId, DEMO_POLICY_TITLE, renderPolicyPage({ ...DEMO_POLICY, wastage: [['Membrane', '15', 'none']] }, 'Draft', 'Ours'));
    const d = must(await svc.draftMaterialsPolicy(omar));
    expect(d).toMatchObject({ pageId, created: false, problems: [] });
    expect(confluence.pages.get(pageId)!.version).toBe(2);
    expect(code(await svc.approveMaterialsPolicy(priya))).toBe('FORBIDDEN_ROLE');
    expect(code(await svc.approveMaterialsPolicy(omar))).toBe('SOD_VIOLATION');
    expect((await store.getMaterialsPolicy())).toBeUndefined();
    expect(must(await svc.approveMaterialsPolicy(meera))).toEqual({ cite: 'Materials policy v2', version: 2 });
    const after = await store.getSettings();
    const pinnedNow = await store.getMaterialsPolicy();
    expect(pinnedNow).toMatchObject({ pageId, version: 2, by: 'meera' });
    expect(pinnedNow!.policy.wastage).toEqual([{ material: 'Membrane', pct: 15 }]);
    expect(after.materialsPolicyDraft).toBeUndefined();
    // A later edit does not apply until a person approves it.
    await confluence.updatePage(pageId, DEMO_POLICY_TITLE, renderPolicyPage(DEMO_POLICY, 'Draft', 'Ours'));
    const pv = must(await svc.getMaterialsPolicy(meera));
    expect(pv).toMatchObject({ approved: { version: 2, cite: 'Materials policy v2' }, newer: { version: 3 } });
    expect((await view(ctx)).supply[0].wastagePct).toBe(15);
  });

  it('a page that cannot be read cleanly is not approved, and says what to fix', async () => {
    const { svc, store, confluence } = await site();
    const s = await store.getSettings();
    await confluence.updatePage((await store.getMaterialsPolicy())!.pageId, DEMO_POLICY_TITLE, renderPolicyPage({ ...DEMO_POLICY, approvals: [['material request', '500', 'Finance head', 'none']] }, 'Draft', 'Ours'));
    const d = must(await svc.draftMaterialsPolicy(priya));
    expect(d.problems.join(' ')).toContain('"Finance head" is not a SmartSnagFix role');
    const r = await svc.approveMaterialsPolicy(meera);
    expect(code(r)).toBe('VALIDATION');
    expect(message(r)).toContain('fix these on the page first');
    expect((await store.getMaterialsPolicy())?.version).toBe(1);
  });

  it('with no page a first draft is written with the label, and a contractor or an owner never sees the policy', async () => {
    const { svc, store, confluence } = await site();
    const s = await store.getSettings();
    confluence.pages.delete((await store.getMaterialsPolicy())!.pageId);
    await store.putSettings({ ...s, materialsPolicy: undefined });
    expect(must(await svc.getMaterialsPolicy(priya)).starter?.supply).toHaveLength(4);
    const d = must(await svc.draftMaterialsPolicy(priya));
    expect(d.created).toBe(true);
    expect(confluence.pages.get(d.pageId)).toMatchObject({ label: 'materials-policy' });
    expect(code(await svc.getMaterialsPolicy(ravi))).toBe('FORBIDDEN_ROLE');
    expect(code(await svc.draftMaterialsPolicy(ravi))).toBe('FORBIDDEN_ROLE');
    expect(code(await svc.getMaterialsPolicy({ accountId: 'stranger' }))).toBe('FORBIDDEN_ROLE');
  });

  it('in demo mode one person playing both roles gets the labelled override, written to the audit log', async () => {
    const { svc, store } = makeService();
    await svc.seedDemo(admin, {});
    await svc.setActingRole(admin, { role: 'qa' });
    const d = must(await svc.draftMaterialsPolicy(admin));
    await svc.setActingRole(admin, { role: 'approver' });
    const refused = await svc.approveMaterialsPolicy(admin);
    expect(code(refused)).toBe('SOD_VIOLATION');
    expect(!refused.ok && (refused.error.details as { demoOverride?: boolean }).demoOverride).toBe(true);
    expect((await svc.approveMaterialsPolicy(admin, { demoOverride: true })).ok).toBe(true);
    expect((await store.listAudit(d.pageId)).some((a) => a.action === 'demo_override')).toBe(true);
  });
});

describe('who supplies, from the policy or the work order', () => {
  it('each line says who supplies it, from where, and the allowance with the policy wastage, cited', async () => {
    const v = await view(await site());
    expect(v.policy).toMatchObject({ cite: 'Materials policy v1', version: 1 });
    expect(v.policyNote).toBe('Follows Materials policy v1.');
    expect(v.taxNote).toBe('Contract type for tax: lump sum. SmartSnagFix shows this only and never works out tax.');
    expect(v.supply[0]).toMatchObject({ name: 'Membrane', by: 'builder', from: 'policy', source: 'approved vendor', vendor: 'DemoDev Sample Supply Co', wastagePct: 10, allowed: 1.65, cite: 'Materials policy v1, Membrane' });
    expect(v.supply[1]).toMatchObject({ name: 'Thinset', by: 'builder', source: 'own yard or factory', wastagePct: 5, allowed: 1.05 });
    expect(v.reasonCodes).toHaveLength(5);
  });

  it('no policy: says so plainly and falls back to the work order', async () => {
    const ctx = await site();
    await ctx.store.putSettings({ ...(await ctx.store.getSettings()), materialsPolicy: undefined });
    const v = await view(ctx);
    expect(v.policy).toBeUndefined();
    expect(v.policyNote).toContain('no approved Materials policy');
    expect(v.supply.map((s) => `${s.by} ${s.from} ${s.wastagePct}`)).toEqual(['builder work order 0', 'builder work order 0']);
    expect(v).toMatchObject({ suppliedBy: 'builder', canSend: true });
  });

  it('a material the policy does not name: says so and uses the work order; a policy row beats the work order', async () => {
    const ctx = await site((d) => {
      d.supply = d.supply.filter((r) => r[0] !== 'Thinset');
      d.supply[0][1] = 'contractor';
      d.supply[0][2] = "contractor's choice";
    });
    const v = await view(ctx);
    expect(v.policyNote).toContain('Thinset: not on the Materials policy');
    expect(v.supply.map((s) => `${s.name} ${s.by} ${s.from}`)).toEqual(['Membrane contractor policy', 'Thinset builder work order']);
    // Only the builder's line can go to purchasing.
    const r = await ctx.svc.sendMaterialRequest(priya, { issueKey: ITEM, items: [{ ...MEMBRANE, qty: 1 }] });
    expect(code(r)).toBe('VALIDATION');
    expect((await send(ctx)).items).toEqual([{ name: 'Thinset', unit: 'bag', qty: 1 }]);
  });
});

describe('approval against the policy limits', () => {
  it('the policy approver approves; the requester and other roles cannot; nothing is issued before', async () => {
    const ctx = await site();
    const { svc, store } = ctx;
    expect(code(await approve(ctx))).toBe('INVALID_STATE'); // nothing sent yet
    const req = await send(ctx);
    const v = await view(ctx);
    expect(v.approval).toMatchObject({ status: 'waiting', needs: 'Costing engineer', amount: 67.5, noRate: ['Thinset (bag)'], cite: 'Materials policy v1', canApprove: false });
    expect(v.next).toBe(`Sent to purchasing as ${req.issueKey}. Waiting for Costing engineer to approve.`);
    expect(code(await issue(ctx, 1))).toBe('VALIDATION');
    for (const who of [priya, quinn, arun, ravi]) expect(code(await approve(ctx, who))).toBe('FORBIDDEN_ROLE');
    // The contractor reads who approves, never the builder's amount or limit.
    for (const who of [ravi]) {
      const theirs = (await view(ctx, who)).approval!;
      expect(theirs).toMatchObject({ needs: 'Costing engineer', why: 'Costing engineer approves.', canApprove: false });
      expect(JSON.stringify(theirs)).not.toMatch(/67\.5|500/);
    }
    expect((await view(ctx, meera)).can.approve).toBe(true);
    expect(must(await approve(ctx))).toEqual({ status: 'approved' });
    expect(code(await approve(ctx, omar))).toBe('INVALID_STATE');
    const stored = (await store.getSnag(ITEM))!.materialsRequest!.approval!;
    expect(stored).toMatchObject({ amount: 67.5, cite: 'Materials policy v1', first: { by: 'meera' }, need: { role: 'approver', limit: 500 } });
    expect((await store.listAudit(ITEM)).some((a) => a.action === 'materials_approved')).toBe(true);
    expect((await view(ctx)).can).toMatchObject({ issue: true, extra: true, approve: false });
  });

  it('an approver who sent the request cannot approve it', async () => {
    const ctx = await site();
    must(await ctx.svc.sendMaterialRequest(meera, { issueKey: ITEM }));
    const r = await approve(ctx, meera);
    expect(code(r)).toBe('SOD_VIOLATION');
    expect(message(r)).toContain('a different person');
    expect((await approve(ctx, omar)).ok).toBe(true);
  });

  it('over the limit the second approver signs too, and is neither the requester nor the first approver', async () => {
    const ctx = await site((d) => {
      d.approvals[0][1] = '50';
      d.approvals[1][3] = 'QA lead (qa)';
    });
    await send(ctx);
    expect((await view(ctx)).approval).toMatchObject({ needs: 'Costing engineer', second: 'QA lead' });
    expect(code(await approve(ctx, quinn))).toBe('FORBIDDEN_ROLE'); // the second approver cannot go first
    expect(must(await approve(ctx))).toEqual({ status: 'waiting_second', waitingFor: 'QA lead' });
    expect(code(await issue(ctx, 1))).toBe('VALIDATION');
    expect(code(await approve(ctx, omar))).toBe('FORBIDDEN_ROLE');
    expect(code(await approve(ctx, priya))).toBe('SOD_VIOLATION'); // the requester
    expect(must(await approve(ctx, quinn))).toEqual({ status: 'approved' });
    expect((await issue(ctx, 1)).ok).toBe(true);
  });

  it('over the top limit with no second approver named: nobody can approve, and the message says what to add', async () => {
    const ctx = await site((d) => (d.approvals = [['material request', '50', 'approver', 'none'], ...d.approvals.slice(2)]));
    await send(ctx);
    const r = await approve(ctx);
    expect(code(r)).toBe('INVALID_STATE');
    expect(message(r)).toContain('names no second approver');
    expect((await view(ctx)).approval?.blocked).toContain('Add a row to the Approvals table');
  });

  it('no rate at all: a quantity-only approval by the policy approver; no policy: the approving engineer', async () => {
    const ctx = await site((d) => (d.supply[0][1] = 'contractor'));
    await send(ctx); // Thinset only, which has no rate
    const a = (await view(ctx, meera)).approval!;
    expect(a).not.toHaveProperty('amount');
    expect(a.why).toContain('quantity alone');
    expect((await approve(ctx)).ok).toBe(true);
    const bare = await site();
    await bare.store.putSettings({ ...(await bare.store.getSettings()), materialsPolicy: undefined });
    await send(bare);
    expect((await view(bare)).approval).toMatchObject({ needs: 'the approving engineer' });
    expect(code(await approve(bare, quinn))).toBe('FORBIDDEN_ROLE');
    expect((await approve(bare)).ok).toBe(true);
  });

  it('sent back with a reason; the request can then be sent again as a new one', async () => {
    const ctx = await site();
    const { svc } = ctx;
    const first = await send(ctx);
    expect(code(await svc.reviewMaterialRequest(meera, { issueKey: ITEM, decision: 'send_back' }))).toBe('VALIDATION');
    expect(must(await svc.reviewMaterialRequest(meera, { issueKey: ITEM, decision: 'send_back', reason: 'Half a gallon is enough' }))).toEqual({ status: 'sent_back' });
    const v = await view(ctx);
    expect(v).toMatchObject({ canSend: true });
    expect(v.request).toBeUndefined();
    expect(v.next).toContain('Sent back: Half a gallon is enough');
    expect(code(await approve(ctx))).toBe('INVALID_STATE');
    const again = must(await svc.sendMaterialRequest(priya, { issueKey: ITEM, items: [{ ...MEMBRANE, qty: 0.5 }] }));
    expect(again.existing).toBe(false);
    expect(again.request.issueKey).not.toBe(first.issueKey);
    expect((await approve(ctx)).ok).toBe(true);
  });

  it('a bad decision or a bad key is refused', async () => {
    const ctx = await site();
    await send(ctx);
    expect(code(await ctx.svc.reviewMaterialRequest(meera, { issueKey: ITEM, decision: 'maybe' as 'approve' }))).toBe('VALIDATION');
    expect(code(await ctx.svc.reviewMaterialRequest(meera, { issueKey: ITEM, decision: 'approve', extraId: 'X-nope' }))).toBe('NOT_FOUND');
    expect(code(await ctx.svc.reviewMaterialRequest(meera, { issueKey: 'nope', decision: 'approve' }))).toBe('VALIDATION');
  });

  it('demo mode: one person in two roles gets the real refusal, then the labelled override', async () => {
    const { svc, store } = makeService();
    await svc.seedDemo(admin, {});
    await svc.setActingRole(admin, { role: 'qa' });
    must(await svc.sendMaterialRequest(admin, { issueKey: ITEM }));
    await svc.setActingRole(admin, { role: 'approver' });
    const refused = await svc.reviewMaterialRequest(admin, { issueKey: ITEM, decision: 'approve' });
    expect(code(refused)).toBe('SOD_VIOLATION');
    expect(!refused.ok && (refused.error.details as { demoOverride?: boolean }).demoOverride).toBe(true);
    expect((await svc.reviewMaterialRequest(admin, { issueKey: ITEM, decision: 'approve', demoOverride: true })).ok).toBe(true);
    expect((await store.listAudit(ITEM)).some((a) => a.action === 'demo_override')).toBe(true);
  });
});

describe('where the request goes', () => {
  it('a Jira work item when the property has no portal, with the approver and the policy named', async () => {
    const ctx = await site();
    const req = await send(ctx);
    const issue = ctx.jira.issues.get(req.issueKey)!;
    expect(req.via).toBeUndefined();
    expect(issue.labels).toEqual(['materials-request']);
    expect(issue.description).toContain('Approval: Costing engineer.');
    expect(issue.description).toContain('Policy: Materials policy v1');
    expect(issue.description).toContain('never works out tax');
    expect(issue.description).not.toMatch(/[\u2013\u2014]/);
  });

  it('a request in the service project when the portal has a purchasing request type, and it never opens as a repair request', async () => {
    const ctx = await site();
    const { svc, store, jira } = ctx;
    const s = await store.getSettings();
    await store.putSettings({ ...s, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', purchasingRequestTypeId: '322', url: 'https://x' } });
    const before = jira.issues.size;
    const req = await send(ctx);
    expect(req).toMatchObject({ via: 'jsm' });
    expect(req.issueKey).toMatch(/^DCP-/);
    expect(jira.portalRequests.at(-1)).toMatchObject({ punchKey: ITEM, requestTypeId: '322', summary: `Materials for ${ITEM}: Membrane 1.5 gal, Thinset 1 bag` });
    expect(jira.issues.size).toBe(before);
    expect((await view(ctx)).request).toMatchObject({ issueKey: req.issueKey, via: 'jsm' });
    const portal = await svc.portalView(ravi, { requestKey: req.issueKey });
    expect(code(portal)).toBe('NOT_FOUND');
    expect(message(portal)).toContain('materials request for purchasing');
  });

  it('a portal without the purchasing request type falls back to the Jira work item', async () => {
    const ctx = await site();
    const s = await ctx.store.getSettings();
    await ctx.store.putSettings({ ...s, portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', url: 'https://x' } });
    const req = await send(ctx);
    expect(req.issueKey).toMatch(/^HL-/);
    expect(ctx.jira.portalRequests.some((r) => r.key === req.issueKey)).toBe(false);
  });

  it('setup stores the purchasing request type when the site has JSM', async () => {
    const { svc, store } = makeService();
    must(await svc.setupDemoDev(admin, {}));
    expect((await store.getSettings()).portal).toMatchObject({ purchasingRequestTypeId: '322' });
  });
});

describe('extra requests and reason codes', () => {
  it('an extra needs one of the fixed reasons, its own approval on the extra PO row, and then raises what can be issued', async () => {
    const ctx = await site();
    const { svc, jira } = ctx;
    const extraOf = (reason: unknown, qty: unknown = 1.5) => svc.requestExtraMaterials(priya, { issueKey: ITEM, items: [{ ...MEMBRANE, qty }], reason, note: 'Membrane torn by the tiler' });
    await send(ctx);
    expect(code(await extraOf('damage_by_trade'))).toBe('INVALID_STATE'); // the first request is not approved yet
    must(await approve(ctx));
    expect(code(await extraOf('because'))).toBe('VALIDATION');
    expect(message(await extraOf(undefined))).toContain('Damage by trade, Waste over allowance, Lost or stolen, Rework after failed check, Design change (builder pays)');
    expect(code(await extraOf('damage_by_trade', 2))).toBe('VALIDATION');
    expect(code(await svc.requestExtraMaterials(ravi, { issueKey: ITEM, items: [{ ...MEMBRANE, qty: 1 }], reason: 'damage_by_trade' }))).toBe('FORBIDDEN_ROLE');
    const extra = must(await extraOf('damage_by_trade')).extra;
    expect(jira.issues.get(extra.issueKey)!.summary).toBe(`Extra materials for ${ITEM}: Membrane 1.5 gal`);
    expect(jira.issues.get(extra.issueKey)!.description).toContain('Extra request, for this reason: Damage by trade. Membrane torn by the tiler');
    must(await issue(ctx, 1.5));
    expect(message(await issue(ctx, 0.5))).toContain('More needs an extra request');
    const v = await view(ctx, meera);
    expect(v.extras[0]).toMatchObject({ reason: 'damage_by_trade', reasonLabel: 'Damage by trade', approval: { status: 'waiting', needs: 'Costing engineer', amount: 67.5, canApprove: true } });
    expect(code(await approve(ctx, priya, extra.id))).toBe('FORBIDDEN_ROLE');
    must(await approve(ctx, meera, extra.id));
    expect((await issue(ctx, 1.5)).ok).toBe(true);
  });
});

describe('issue slip, crew receipt, returns and the site store', () => {
  it('site staff issue what is approved; the crew on the work order confirms, never the issuer or another company', async () => {
    const ctx = await site();
    const { svc, store } = ctx;
    await send(ctx);
    must(await approve(ctx));
    for (const who of [ravi]) expect(code(await issue(ctx, 1, who))).toBe('FORBIDDEN_ROLE');
    for (const qty of [0, -1, 2, Number.NaN]) expect(code(await issue(ctx, qty))).toBe('VALIDATION');
    expect(code(await svc.issueMaterials(priya, { issueKey: ITEM, name: 'Gold leaf', unit: 'oz', qty: 1 }))).toBe('VALIDATION');
    const slip = must(await issue(ctx, 1.5)).slip;
    expect(slip).toMatchObject({ name: 'Membrane', unit: 'gal', qty: 1.5, toCompany: 'AquaSeal Contractors', by: 'priya' });
    expect((await view(ctx)).next).toContain('waiting for the crew to confirm receipt');
    expect((await view(ctx, ravi)).can.confirm).toBe(true);
    expect((await view(ctx, ravi)).slips[0].canConfirm).toBe(true);
    for (const who of [priya, meera, arun]) expect(code(await svc.confirmMaterialReceipt(who, { issueKey: ITEM, slipId: slip.id }))).toBe('FORBIDDEN_ROLE');
    expect(code(await svc.confirmMaterialReceipt(vik, { issueKey: ITEM, slipId: slip.id }))).toBe('NOT_FOUND'); // not their punch item
    expect(code(await svc.confirmMaterialReceipt(ravi, { issueKey: ITEM, slipId: 'S-nope' }))).toBe('NOT_FOUND');
    expect(must(await svc.confirmMaterialReceipt(ravi, { issueKey: ITEM, slipId: slip.id })).slip.confirmed).toMatchObject({ by: 'ravi' });
    expect(code(await svc.confirmMaterialReceipt(ravi, { issueKey: ITEM, slipId: slip.id }))).toBe('INVALID_STATE');
    expect((await store.getSnag(ITEM))!.materialsRequest!.slips).toHaveLength(1);
    expect((await store.listAudit(ITEM)).map((a) => a.action)).toEqual(expect.arrayContaining(['materials_issued', 'materials_received']));
    expect((await view(ctx)).supply[0]).toMatchObject({ approved: 1.5, issued: 1.5, confirmed: 1.5 });
  });

  it('demo mode: the person who issued cannot confirm receipt as the crew without the labelled override', async () => {
    const { svc } = makeService();
    await svc.seedDemo(admin, {});
    await svc.setActingRole(admin, { role: 'qa' });
    must(await svc.sendMaterialRequest(admin, { issueKey: ITEM }));
    await svc.setActingRole(admin, { role: 'approver' });
    must(await svc.reviewMaterialRequest(admin, { issueKey: ITEM, decision: 'approve', demoOverride: true }));
    const slip = must(await svc.issueMaterials(admin, { issueKey: ITEM, ...MEMBRANE, qty: 1 })).slip;
    await svc.setActingRole(admin, { role: 'contractor', issueKey: ITEM });
    expect(code(await svc.confirmMaterialReceipt(admin, { issueKey: ITEM, slipId: slip.id }))).toBe('SOD_VIOLATION');
    expect((await svc.confirmMaterialReceipt(admin, { issueKey: ITEM, slipId: slip.id, demoOverride: true })).ok).toBe(true);
  });

  it('the crew can confirm from the contractor portal, where the slip waits for them', async () => {
    const ctx = await site();
    const { svc, store } = ctx;
    await store.putSettings({ ...(await store.getSettings()), portal: { projectKey: 'DCP', serviceDeskId: '14', requestTypeId: '320', url: 'https://x' }, portalCompanyMap: { ravi: 'AquaSeal Contractors', vik: 'VoltLine Electric' } });
    const requestKey = await ctx.jira.raisePortalRequest({ serviceDeskId: '14', requestTypeId: '320' }, ITEM, 'Repair steps');
    await send(ctx);
    must(await approve(ctx));
    const slip = must(await issue(ctx, 1)).slip;
    expect(must(await svc.portalView(ravi, { requestKey })).materialsToConfirm).toEqual([{ slipId: slip.id, name: 'Membrane', unit: 'gal', qty: 1, at: slip.at }]);
    expect(code(await svc.portalConfirmReceipt(vik, { requestKey, slipId: slip.id }))).toBe('FORBIDDEN_ROLE');
    expect(must(await svc.portalConfirmReceipt(ravi, { requestKey, slipId: slip.id }))).toEqual({ slipId: slip.id });
    expect(must(await svc.portalView(ravi, { requestKey })).materialsToConfirm).toEqual([]);
  });

  it('the site store ledger follows receipts, issues and returns, and an issue cannot exceed counted stock', async () => {
    const ctx = await site();
    const { svc } = ctx;
    const membrane = async () => must(await svc.getStock(priya)).items.find((i) => i.name === 'Membrane')!;
    expect(await membrane()).toMatchObject({ received: 12, issued: 0, onHand: 12 });
    await send(ctx);
    must(await approve(ctx));
    await handOver(ctx, 1.5);
    expect(await membrane()).toMatchObject({ issued: 1.5, onHand: 10.5 });
    must(await svc.returnMaterials(priya, { issueKey: ITEM, ...MEMBRANE, qty: 0.5 }));
    expect(await membrane()).toMatchObject({ returned: 0.5, onHand: 11 });
    expect(code(await svc.returnMaterials(priya, { issueKey: ITEM, ...MEMBRANE, qty: 1.5 }))).toBe('VALIDATION');
    expect(code(await svc.returnMaterials(ravi, { issueKey: ITEM, ...MEMBRANE, qty: 0.5 }))).toBe('FORBIDDEN_ROLE');
    expect(must(await svc.receiveStock(priya, { name: 'Conduit', unit: 'ft', qty: '40' })).item).toMatchObject({ received: 40, onHand: 40 });
    for (const bad of [{ name: '', unit: 'ft', qty: 1 }, { name: 'Conduit', unit: 'ft', qty: 0 }, { name: 'Conduit', unit: 'ft', qty: 'lots' }]) expect(code(await svc.receiveStock(priya, bad))).toBe('VALIDATION');
    for (const who of [ravi]) expect(code(await svc.getStock(who))).toBe('FORBIDDEN_ROLE');
    expect(code(await svc.receiveStock(ravi, { name: 'Conduit', unit: 'ft', qty: 1 }))).toBe('FORBIDDEN_ROLE');
    expect(must(await svc.getStock(meera)).moves[0]).toMatchObject({ kind: 'receive', name: 'Conduit' });
  });

  it('Reset DemoDev puts the sample store back to its opening stock', async () => {
    const ctx = makeService();
    const { svc } = ctx;
    await svc.seedDemo(admin, {});
    await svc.setActingRole(admin, { role: 'qa' });
    must(await svc.receiveStock(admin, { ...MEMBRANE, qty: 5 }));
    expect(must(await svc.getStock(admin)).items.find((i) => i.name === 'Membrane')).toMatchObject({ received: 17 });
    must(await svc.resetDemo(admin));
    expect(must(await svc.getStock(admin)).items.map((i) => `${i.name} ${i.onHand}`)).toEqual(['Membrane 12', 'Thinset 20']);
    expect((await ctx.store.getMaterialsPolicy())?.version).toBe(1);
  });

  it('an issue is refused when the counted store holds less', async () => {
    const ctx = await site();
    await send(ctx);
    must(await approve(ctx));
    const led = (await ctx.store.getMeta<{ items: Record<string, { received: number }> }>('materials:stock'))!;
    led.items['membrane|gal'].received = 1;
    await ctx.store.putMeta('materials:stock', led);
    const r = await issue(ctx, 1.5);
    expect(code(r)).toBe('INVALID_STATE');
    expect(message(r)).toContain('The site store holds 1 gal of Membrane');
  });

  it('a material the policy does not take back cannot be returned', async () => {
    const ctx = await site();
    await send(ctx);
    must(await approve(ctx));
    must(await ctx.svc.issueMaterials(priya, { issueKey: ITEM, name: 'Thinset', unit: 'bag', qty: 1 }));
    const r = await ctx.svc.returnMaterials(priya, { issueKey: ITEM, name: 'Thinset', unit: 'bag', qty: 1 });
    expect(code(r)).toBe('INVALID_STATE');
    expect(message(r)).toBe('Thinset is not taken back (Materials policy v1, Thinset).');
  });
});

describe('reconciliation at sign-off and the recovery line', () => {
  it('nothing issued: sign-off writes no reconciliation', async () => {
    const ctx = await site();
    await signOff(ctx);
    expect((await ctx.store.getSnag(ITEM))!.materialsRequest).toBeUndefined();
    expect(must(await ctx.svc.billStatement(meera, { woId: 'WO-113' })).statements[0].recovery).toBeUndefined();
  });

  it('issued within the allowance with its wastage: reconciled, nothing to recover', async () => {
    const ctx = await site();
    await send(ctx);
    must(await approve(ctx));
    await handOver(ctx, 1.5);
    await signOff(ctx);
    const v = await view(ctx, meera);
    expect(v.recon?.lines).toHaveLength(1);
    expect(v.recon!.lines[0]).toMatchObject({ issued: 1.5, allowed: 1.65, excess: 0, status: 'none', canDecide: false });
    expect(v.next).toBe('Reconciled at sign-off.');
    expect(must(await ctx.svc.billStatement(meera, { woId: 'WO-113' })).statements[0].recovery).toBeUndefined();
  });

  it('an excess becomes a recovery line on the contractor bill check, priced at the company rate', async () => {
    const ctx = await site();
    await overIssued(ctx);
    const used = (await view(ctx)).supply[0].used;
    const line = (await view(ctx, meera)).recon!.lines[0];
    expect(line).toMatchObject({ name: 'Membrane', issued: 3, returned: 0, allowance: 1.5, wastagePct: 10, allowed: 1.65, used, excess: 1.35, rate: 45, multiplier: 1, amount: 60.75, status: 'open', canDecide: true, needs: 'Costing engineer', policyCite: 'Materials policy v1, Membrane', procedureCite: 'MS-WP-03, step 6' });
    expect(line.words).toBe(`Membrane: issued 3 gal, allowed 1.65 (1.5 + 10% wastage), used ${used}, none returned: 1.35 gal over the allowance. Recover 1.35 gal at your rate, or accept with a reason.`);
    const st = must(await ctx.svc.billStatement(meera, { woId: 'WO-113' })).statements[0];
    expect(st.recovery).toMatchObject({ open: 1, toRecover: 0, noRate: 0 });
    expect(st.recovery!.lines[0]).toMatchObject({ issueKey: ITEM, room: expect.any(String), name: 'Membrane', excess: 1.35, amount: 60.75, status: 'open', recoverFrom: 'pay application', noticeDays: 7 });
    expect((await ctx.store.listAudit(ITEM)).some((a) => a.action === 'materials_reconciled')).toBe(true);
    // The contractor sees the line on their own bill check and card, without the builder's rate.
    expect(must(await ctx.svc.billStatement(ravi, {})).statements.find((s) => s.woId === 'WO-113')?.recovery?.lines).toHaveLength(1);
    const theirs = (await view(ctx, ravi)).recon!.lines[0];
    expect(theirs).not.toHaveProperty('rate');
    expect(theirs).not.toHaveProperty('amount');
    expect(theirs.canDecide).toBe(false);
  });

  it('the handover record carries one short materials line per material, quantities only', async () => {
    const ctx = await site();
    await overIssued(ctx);
    const record = [...ctx.confluence.pages.values()].find((p) => p.body.includes(`Handover record`) && p.body.includes(ITEM))!;
    expect(record.body).toContain('<h2>Materials</h2>');
    expect(record.body).toMatch(/Membrane: issued 3 gal, allowed 1\.65 \(1\.5 \+ 10% wastage\), used [\d.]+, none returned: 1\.35 gal over the allowance\. Recover 1\.35 gal at your rate, or accept with a reason\. \(Materials policy v1, Membrane\)/);
    expect(record.body).not.toContain('60.75');
  });

  it('the policy multiplier is applied to the recovery', async () => {
    const ctx = await site((d) => (d.recovery[0][2] = '2'));
    await overIssued(ctx);
    expect((await view(ctx, meera)).recon!.lines[0]).toMatchObject({ multiplier: 2, amount: 121.5, policyCite: 'Materials policy v2, Membrane' });
  });

  it('the costing role decides, never a person who requested or issued; a reason code is required', async () => {
    const ctx = await site();
    const { svc, store } = ctx;
    await overIssued(ctx, omar); // omar, an approver, issued the second slip
    const amountsBefore = must(await svc.billStatement(meera, { woId: 'WO-113' })).statements[0].amounts;
    const decide = (who: { accountId: string }, action: unknown, reason: unknown) => svc.decideRecovery(who, { issueKey: ITEM, ...MEMBRANE, action, reason });
    for (const who of [priya, quinn, arun, ravi]) expect(code(await decide(who, 'recover', 'lost_or_stolen'))).toBe('FORBIDDEN_ROLE');
    const own = await decide(omar, 'recover', 'lost_or_stolen');
    expect(code(own)).toBe('SOD_VIOLATION');
    expect(message(own)).toContain('a different person');
    expect(code(await decide(meera, 'recover', 'because'))).toBe('VALIDATION');
    expect(code(await decide(meera, 'refund', 'lost_or_stolen'))).toBe('VALIDATION');
    expect(message(await decide(meera, 'recover', 'design_change'))).toContain('cannot be recovered from the contractor');
    expect(code(await svc.decideRecovery(meera, { issueKey: ITEM, name: 'Thinset', unit: 'bag', action: 'accept', reason: 'design_change' }))).toBe('NOT_FOUND');
    expect(must(await decide(meera, 'recover', 'lost_or_stolen'))).toEqual({ status: 'recover', amount: 60.75 });
    expect(code(await decide(meera, 'accept', 'design_change'))).toBe('INVALID_STATE');
    const st = must(await svc.billStatement(meera, { woId: 'WO-113' })).statements[0];
    expect(st.recovery).toMatchObject({ open: 0, toRecover: 60.75 });
    expect(st.recovery!.lines[0]).toMatchObject({ status: 'recover', reason: 'lost_or_stolen', reasonLabel: 'Lost or stolen', decidedBy: 'the approver' });
    expect(st.recovery!.lines[0].words).toContain('Recover 1.35 gal (lost or stolen).');
    expect((await store.listAudit(ITEM)).some((a) => a.action === 'materials_recovery_decided')).toBe(true);
    // The bill's own totals are untouched: a recovery is its own line.
    expect(st.amounts).toEqual(amountsBefore);
    expect(code(await svc.returnMaterials(priya, { issueKey: ITEM, ...MEMBRANE, qty: 1 }))).toBe('INVALID_STATE');
  });

  it('accepting with a reason recovers nothing', async () => {
    const ctx = await site();
    await overIssued(ctx);
    expect(must(await ctx.svc.decideRecovery(meera, { issueKey: ITEM, ...MEMBRANE, action: 'accept', reason: 'design_change', note: 'Layout changed after issue' }))).toEqual({ status: 'accepted' });
    const st = must(await ctx.svc.billStatement(meera, { woId: 'WO-113' })).statements[0];
    expect(st.recovery).toMatchObject({ open: 0, toRecover: 0 });
    expect(st.recovery!.lines[0]).toMatchObject({ status: 'accepted', reasonLabel: 'Design change (builder pays)', note: 'Layout changed after issue' });
  });

  it('over the back-charge limit the second approver confirms the same decision', async () => {
    const ctx = await site((d) => (d.approvals[4][1] = '50'));
    await overIssued(ctx);
    const decide = (who: { accountId: string }, action: string, reason: string) => ctx.svc.decideRecovery(who, { issueKey: ITEM, ...MEMBRANE, action, reason });
    expect(must(await decide(meera, 'recover', 'waste_over_allowance'))).toEqual({ status: 'waiting_second', waitingFor: 'QA lead' });
    expect(must(await ctx.svc.billStatement(meera, { woId: 'WO-113' })).statements[0].recovery).toMatchObject({ open: 1, toRecover: 0 });
    expect(code(await decide(omar, 'recover', 'waste_over_allowance'))).toBe('FORBIDDEN_ROLE');
    expect(code(await decide(priya, 'recover', 'waste_over_allowance'))).toBe('SOD_VIOLATION'); // requested and issued
    expect(code(await decide(quinn, 'accept', 'design_change'))).toBe('VALIDATION'); // not the first approver's decision
    expect(must(await decide(quinn, 'recover', 'waste_over_allowance'))).toEqual({ status: 'recover', amount: 60.75 });
  });

  it('an unconfirmed slip cannot be recovered, only accepted, until the crew confirms', async () => {
    const ctx = await site();
    await send(ctx);
    must(await approve(ctx));
    await handOver(ctx, 1.5);
    const extra = must(await ctx.svc.requestExtraMaterials(priya, { issueKey: ITEM, items: [{ ...MEMBRANE, qty: 1.5 }], reason: 'rework_after_failed_check' })).extra;
    must(await approve(ctx, meera, extra.id));
    must(await issue(ctx, 1.5)); // never confirmed
    await signOff(ctx);
    expect((await view(ctx, meera)).recon!.lines[0]).toMatchObject({ unconfirmed: 1.5, excess: 1.35 });
    const r = await ctx.svc.decideRecovery(meera, { issueKey: ITEM, ...MEMBRANE, action: 'recover', reason: 'lost_or_stolen' });
    expect(code(r)).toBe('INVALID_STATE');
    expect(message(r)).toContain('The crew has not confirmed receiving 1.5 gal of Membrane');
  });

  it('a return after sign-off lowers the excess until someone has decided', async () => {
    const ctx = await site();
    await overIssued(ctx);
    must(await ctx.svc.returnMaterials(priya, { issueKey: ITEM, ...MEMBRANE, qty: 1 }));
    expect((await view(ctx, meera)).recon!.lines[0]).toMatchObject({ returned: 1, excess: 0.35, amount: 15.75 });
    expect(must(await ctx.svc.billStatement(meera, { woId: 'WO-113' })).statements[0].recovery!.lines[0]).toMatchObject({ excess: 0.35, amount: 15.75 });
    must(await ctx.svc.returnMaterials(priya, { issueKey: ITEM, ...MEMBRANE, qty: 0.35 }));
    expect(must(await ctx.svc.billStatement(meera, { woId: 'WO-113' })).statements[0].recovery).toBeUndefined();
  });

  it('nothing is decided before sign-off, and a closed punch item takes no more requests or issues', async () => {
    const ctx = await site();
    await send(ctx);
    must(await approve(ctx));
    await handOver(ctx, 1);
    expect(code(await ctx.svc.decideRecovery(meera, { issueKey: ITEM, ...MEMBRANE, action: 'accept', reason: 'design_change' }))).toBe('INVALID_STATE');
    await signOff(ctx);
    expect(code(await issue(ctx, 0.5))).toBe('INVALID_STATE');
    expect(code(await ctx.svc.requestExtraMaterials(priya, { issueKey: ITEM, items: [{ ...MEMBRANE, qty: 1 }], reason: 'damage_by_trade' }))).toBe('INVALID_STATE');
    expect((await view(ctx, meera)).recon!.lines[0]).toMatchObject({ issued: 1, excess: 0, shortUse: true });
  });
});

describe('Rovo explains and reads; it decides nothing', () => {
  it('explain-materials cites the policy row and the procedure step and writes nothing', async () => {
    const ctx = await site();
    await overIssued(ctx);
    const before = JSON.stringify([await ctx.store.getSnag(ITEM), await ctx.store.listAudit(ITEM), ctx.jira.issues.size, await ctx.store.getSettings()]);
    const e = must(await ctx.svc.explainMaterials(meera, { issueKey: ITEM }));
    const text = e.lines.join('\n');
    expect(text).toContain('Follows Materials policy v1.');
    expect(text).toContain('Membrane: supplied by the builder (approved vendor: DemoDev Sample Supply Co), from Materials policy v1, Membrane.');
    expect(text).toContain('(MS-WP-03, step 6), plus 10% wastage is 1.65.');
    expect(text).toContain('1.35 gal over the allowance.');
    expect(text).toContain('(Materials policy v1, Membrane; MS-WP-03, step 6). Costing engineer decides.');
    expect(text).toContain('never works out tax');
    expect(e.note).toContain('I cannot');
    expect(text).not.toMatch(/[\u2013\u2014]/);
    expect(JSON.stringify([await ctx.store.getSnag(ITEM), await ctx.store.listAudit(ITEM), ctx.jira.issues.size, await ctx.store.getSettings()])).toBe(before);
    expect(code(await ctx.svc.explainMaterials({ accountId: 'stranger' }, { issueKey: ITEM }))).toBe('FORBIDDEN_ROLE');
    expect(code(await ctx.svc.explainMaterials(vik, { issueKey: ITEM }))).toBe('NOT_FOUND');
  });

  it('the new actions are read actions on the agent, wired to their handlers; the storage entity declares the recovery lines', () => {
    const doc = parse(readFileSync('manifest.yml', 'utf8'));
    for (const [key, fn, handler] of [['explain-materials', 'act-explain-materials', 'index.actExplainMaterials'], ['materials-policy', 'act-materials-policy', 'index.actMaterialsPolicy']]) {
      expect(doc.modules.action.find((a: { key: string }) => a.key === key)).toMatchObject({ function: fn, actionVerb: 'GET' });
      expect(doc.modules.function.find((f: { key: string }) => f.key === fn).handler).toBe(handler);
      expect(doc.modules['rovo:agent'][0].actions).toContain(key);
    }
    expect([typeof handlers.actMaterialsPolicy, typeof handlers.actExplainMaterials]).toEqual(['function', 'function']);
    expect(Object.keys(doc.app.storage.entities.find((e: { name: string }) => e.name === 'bill_part').attributes)).toContain('recovery');
    // No action can approve, issue, confirm, return or decide.
    const text = JSON.stringify(doc.modules.action.map((a: { key: string; function: string }) => [a.key, a.function]));
    expect(text).not.toMatch(/review-material|issue-material|confirm-material|decide-recovery|approve-materials/);
  });
});

describe('a property of the builder', () => {
  const spec = { name: 'Maple Court', kind: 'building' as const, floors: 2, unitsPerFloor: 2, rooms: ['Living', 'Bath'] };
  const propertySetup = (ctx: ReturnType<typeof makeService>) => new PropertySetup({ store: ctx.store, jira: ctx.jira, confluence: ctx.confluence });

  it('the demo sample policy does not follow a builder to their own property, and its first draft asks for the company rules', async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    expect((await ctx.store.getMaterialsPolicy())?.seeded).toBe(true);
    must(await propertySetup(ctx).createProperty(admin, { spec }));
    expect((await ctx.store.getMaterialsPolicy())).toBeUndefined();
    await ctx.svc.setActingRole(admin, { role: 'qa' });
    const d = must(await ctx.svc.draftMaterialsPolicy(admin));
    expect(d).toMatchObject({ title: 'Maple Court Materials policy', created: true });
    expect(d.problems.join(' ')).toContain('not set');
    expect(ctx.confluence.pages.get(d.pageId)!.body).not.toContain('DemoDev Sample Supply Co');
  });

  it('a policy the company approved stays when the property is set up again', async () => {
    const ctx = makeService();
    await ctx.svc.seedDemo(admin, {});
    const s = await ctx.store.getSettings();
    await ctx.store.putSettings({ ...s, materialsPolicy: { ...(await ctx.store.getMaterialsPolicy())!, seeded: undefined, version: 4 } });
    must(await propertySetup(ctx).createProperty(admin, { spec }));
    expect((await ctx.store.getMaterialsPolicy())?.version).toBe(4);
  });
});
