// Materials for this repair: the approved plan's material allowances, drafted for purchasing. A person sends it.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import { checkItems, materialLines, requestDescription, requestSummary, suppliedBy } from '../src/core/materials';
import type { Step } from '../src/core/types';
import { makeService, procedure } from './helpers';

const step = (stepNo: number, material?: Step['material']): Step => ({
  stepId: `MS-X-01#${stepNo}`, stepNo, name: `Step ${stepNo}`, trade: 'Waterproofing', kind: 'work', required: true, beforeClosing: false, witness: false, evidence: 'Photo', limit: null,
  ...(material ? { material } : {}),
});
const PROC = { procedureId: 'MS-X-01', title: 'DemoDev MS-X-01 Sample repair', url: 'https://x/wiki/MS-X-01' };

describe('materialLines (pure)', () => {
  it('adds up the same material across steps and cites every step', () => {
    const lines = materialLines([step(2, { name: 'Membrane', max: 1.5, unit: 'gal' }), step(4, { name: 'membrane ', max: 0.75, unit: 'gal' })], PROC);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ name: 'Membrane', unit: 'gal', max: 2.25, steps: [2, 4], procedureId: 'MS-X-01', url: PROC.url });
    expect(lines[0].citations).toEqual(['[DemoDev MS-X-01 Sample repair, step 2](https://x/wiki/MS-X-01)', '[DemoDev MS-X-01 Sample repair, step 4](https://x/wiki/MS-X-01)']);
  });

  it('keeps different units apart', () => {
    const lines = materialLines([step(1, { name: 'Membrane', max: 1, unit: 'gal' }), step(2, { name: 'Membrane', max: 2, unit: 'qt' })], PROC);
    expect(lines.map((l) => `${l.name} ${l.max} ${l.unit}`)).toEqual(['Membrane 1 gal', 'Membrane 2 qt']);
  });

  it('a step with no material adds nothing', () => {
    expect(materialLines([step(1), step(2)], PROC)).toEqual([]);
    expect(materialLines([step(1), step(2, { name: 'Thinset', max: 1, unit: 'bag' })], PROC)).toHaveLength(1);
  });

  it('attaches the BOQ code by procedure id, and none when no BOQ item points at the procedure', () => {
    const steps = [step(6, { name: 'Membrane', max: 1.5, unit: 'gal' })];
    const boq = [
      { code: 'EL-01', description: 'Conduit', unit: 'ft', contractQty: 10, procedureId: 'MS-EL-02' },
      { code: 'WP-02', description: 'Waterproofing membrane', unit: 'sq ft', contractQty: 120, procedureId: 'MS-X-01' },
    ];
    expect(materialLines(steps, PROC, boq)[0].boqCode).toBe('WP-02');
    expect(materialLines(steps, PROC, [boq[0]])[0].boqCode).toBeUndefined();
    expect(materialLines(steps, PROC)[0]).not.toHaveProperty('boqCode');
  });
});

describe('checkItems (pure)', () => {
  const lines = materialLines([step(6, { name: 'Membrane', max: 1.5, unit: 'gal' }), step(8, { name: 'Thinset', max: 1, unit: 'bag' })], PROC);

  it('nothing sent means the full allowance', () => {
    expect(checkItems(lines, undefined)).toEqual({ ok: true, items: [{ name: 'Membrane', unit: 'gal', qty: 1.5 }, { name: 'Thinset', unit: 'bag', qty: 1 }] });
  });

  it('keeps a lowered quantity and drops a line at 0', () => {
    expect(checkItems(lines, [{ name: 'Membrane', unit: 'gal', qty: 1 }, { name: 'Thinset', unit: 'bag', qty: 0 }])).toEqual({ ok: true, items: [{ name: 'Membrane', unit: 'gal', qty: 1 }] });
  });

  it('refuses a quantity above the allowance, a name that is not in the draft, a bad number and an empty request', () => {
    const over = checkItems(lines, [{ name: 'Membrane', unit: 'gal', qty: 2 }]);
    expect(over.ok === false && over.message).toContain('at most 1.5 gal');
    expect(checkItems(lines, [{ name: 'Copper pipe', unit: 'ft', qty: 1 }]).ok).toBe(false);
    expect(checkItems(lines, [{ name: 'Membrane', unit: 'qt', qty: 1 }]).ok).toBe(false);
    for (const qty of [-1, Number.NaN, 'lots', null]) expect(checkItems(lines, [{ name: 'Membrane', unit: 'gal', qty }]).ok).toBe(false);
    expect(checkItems(lines, [{ name: 'Membrane', unit: 'gal', qty: 1 }, { name: 'Membrane', unit: 'gal', qty: 1 }]).ok).toBe(false);
    expect(checkItems(lines, 'Membrane').ok).toBe(false);
    expect(checkItems(lines, [{ name: 'Membrane', unit: 'gal', qty: 0 }]).ok).toBe(false);
  });
});

describe('request words (pure)', () => {
  const lines = materialLines([step(6, { name: 'Membrane', max: 1.5, unit: 'gal' })], PROC, [{ code: 'WP-02', procedureId: 'MS-X-01' }]);
  const items = [{ name: 'Membrane', unit: 'gal', qty: 1.5 }];

  it('the summary lists the quantities', () => {
    expect(requestSummary('HL-10', [...items, { name: 'Thinset', unit: 'bag', qty: 1 }])).toBe('Materials for HL-10: Membrane 1.5 gal, Thinset 1 bag');
  });

  it('the description has the lines, citations, place and who asked, and no price words or long dashes', () => {
    const d = requestDescription({ punchKey: 'HL-10', place: 'Unit 1401, Common bath', items, lines, askedBy: 'Priya N. (QA)', workOrder: 'WO-113 (AquaSeal Contractors)' });
    expect(d).toContain('Membrane: 1.5 gal');
    expect(d).toContain('[DemoDev MS-X-01 Sample repair, step 6](https://x/wiki/MS-X-01)');
    expect(d).toContain('BOQ WP-02');
    expect(d).toContain('Unit 1401, Common bath');
    expect(d).toContain('Priya N. (QA)');
    expect(d).toContain('Upper limits from your procedure, not a quote');
    expect(d).not.toMatch(/[\u2013\u2014$]|price|supplier|lead time/i);
  });

  it('absent means the contractor supplies', () => {
    expect(suppliedBy(undefined)).toBe('contractor');
    expect(suppliedBy({})).toBe('contractor');
    expect(suppliedBy({ materialsBy: 'builder' })).toBe('builder');
  });
});

// ---------- the service: Rovo drafts, a person sends ----------
const me = { accountId: 'judge' };
async function seeded() {
  const ctx = makeService();
  await ctx.svc.seedDemo(me, {});
  return ctx;
}
/** HL-10: every step recorded on WO-113 (AquaSeal, the builder supplies). HL-7: plan approved on VoltLine (contractor supplies). HL-6: no approved plan. */
const BUILDER = 'HL-10';
const CONTRACTOR_SUPPLIES = 'HL-7';
const NOT_APPROVED = 'HL-6';

describe('materials for this repair (service)', () => {
  it('the seed is what these tests assume', async () => {
    const { store } = await seeded();
    const wos = await store.listWorkOrders();
    const s10 = (await store.getSnag(BUILDER))!;
    const s7 = (await store.getSnag(CONTRACTOR_SUPPLIES))!;
    expect(wos.find((w) => w.woId === s10.woId)).toMatchObject({ woId: 'WO-113', materialsBy: 'builder' });
    expect(wos.find((w) => w.woId === 'WO-114')?.materialsBy).toBe('builder');
    expect(wos.find((w) => w.woId === s7.woId)?.materialsBy).toBeUndefined();
    expect(wos.filter((w) => w.materialsBy).map((w) => w.woId).sort()).toEqual(['WO-113', 'WO-114']);
    expect((await store.getPlan(BUILDER))?.status).toBe('approved');
    expect((await store.getPlan(CONTRACTOR_SUPPLIES))?.status).toBe('approved');
    expect((await store.getPlan(NOT_APPROVED))?.status).not.toBe('approved');
  });

  it('the draft adds up the approved steps, cites them, carries the BOQ code and says who supplies', async () => {
    const { svc, jira } = await seeded();
    const before = jira.issues.size;
    const r = await svc.draftMaterialRequest(me, { issueKey: BUILDER });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.lines.map((l) => `${l.name} ${l.max} ${l.unit} ${l.boqCode ?? ''}`.trim())).toEqual(['Membrane 1.5 gal WP-02', 'Thinset 1 bag WP-02']);
    expect(r.data.lines[0].citations[0]).toMatch(/^\[DemoDev MS-WP-03 .*, step 6\]\(.+\)$/);
    expect(r.data).toMatchObject({ issueKey: BUILDER, suppliedBy: 'builder', canSend: true, note: 'Upper limits from your procedure, not a quote.' });
    expect(r.data.sendLink).toContain(`/browse/${BUILDER}`);
    expect(r.data.next).toContain('SmartSnagFix panel');
    // The draft never creates anything in Jira.
    expect(jira.issues.size).toBe(before);
    expect(JSON.stringify(r.data)).not.toMatch(/rate|price|\$/i);
  });

  it('a removed step adds nothing', async () => {
    const { svc, store } = await seeded();
    const plan = (await store.getPlan(BUILDER))!;
    await store.atomically([{ kind: 'plan', value: { ...plan, stages: plan.stages.map((s) => (s.seq === 8 ? { ...s, removed: true, removalReason: 'Tiles kept' } : s)) } }]);
    const r = await svc.getMaterials(me, { issueKey: BUILDER });
    expect(r.ok && r.data.lines.map((l) => l.name)).toEqual(['Membrane']);
  });

  it('is refused before the plan is approved, in plain words', async () => {
    const { svc } = await seeded();
    for (const r of [await svc.draftMaterialRequest(me, { issueKey: NOT_APPROVED }), await svc.getMaterials(me, { issueKey: NOT_APPROVED }), await svc.sendMaterialRequest(me, { issueKey: NOT_APPROVED })]) {
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error.code).toBe('INVALID_STATE');
      expect(!r.ok && r.error.message).toContain('fix plan is approved');
    }
    expect((await svc.getMaterials(me, { issueKey: 'HL-999' })).ok).toBe(false);
    expect((await svc.sendMaterialRequest(me, { issueKey: 'not a key' })).ok).toBe(false);
  });

  it('a contractor sees the lines but cannot send; nor can a witness', async () => {
    const { svc, jira } = await seeded();
    const before = jira.issues.size;
    await svc.setActingRole(me, { role: 'contractor', issueKey: BUILDER });
    const view = await svc.getMaterials(me, { issueKey: BUILDER });
    expect(view.ok && view.data.canSend).toBe(false);
    expect(view.ok && view.data.lines).toHaveLength(2);
    const sent = await svc.sendMaterialRequest(me, { issueKey: BUILDER });
    expect(!sent.ok && sent.error.code).toBe('FORBIDDEN_ROLE');
    await svc.setActingRole(me, { role: 'witness' });
    expect((await svc.sendMaterialRequest(me, { issueKey: BUILDER })).ok).toBe(false);
    expect(jira.issues.size).toBe(before);
  });

  it('refuses a quantity above the allowance and a name that is not in the draft', async () => {
    const { svc, jira } = await seeded();
    const before = jira.issues.size;
    const over = await svc.sendMaterialRequest(me, { issueKey: BUILDER, items: [{ name: 'Membrane', unit: 'gal', qty: 3 }] });
    expect(!over.ok && over.error.code).toBe('VALIDATION');
    expect((await svc.sendMaterialRequest(me, { issueKey: BUILDER, items: [{ name: 'Gold leaf', unit: 'oz', qty: 1 }] })).ok).toBe(false);
    expect(jira.issues.size).toBe(before);
  });

  it('QA sends it: one Jira work item with the summary, the label and the link, kept on the punch item', async () => {
    const { svc, jira, store } = await seeded();
    const r = await svc.sendMaterialRequest(me, { issueKey: BUILDER, items: [{ name: 'Membrane', unit: 'gal', qty: 1 }, { name: 'Thinset', unit: 'bag', qty: 1 }] });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const key = r.data.request.issueKey;
    expect(r.data.existing).toBe(false);
    const issue = jira.issues.get(key)!;
    expect(issue.summary).toBe(`Materials for ${BUILDER}: Membrane 1 gal, Thinset 1 bag`);
    expect(issue.labels).toEqual(['materials-request']);
    expect(issue.description).toContain('Membrane: 1 gal');
    expect(issue.description).toContain('step 6');
    expect(issue.description).toContain(BUILDER);
    expect(issue.description).not.toMatch(/[\u2013\u2014]/);
    expect(jira.links.get(key)).toBe(BUILDER);
    // The lowered quantity is what was stored: items, issueKey, at, by. Nothing else.
    const stored = (await store.getSnag(BUILDER))!.materialsRequest!;
    expect(Object.keys(stored).sort()).toEqual(['at', 'by', 'issueKey', 'items']);
    expect(stored.items).toEqual([{ name: 'Membrane', unit: 'gal', qty: 1 }, { name: 'Thinset', unit: 'bag', qty: 1 }]);
    expect((await store.listAudit(BUILDER)).some((a) => a.action === 'materials_requested')).toBe(true);
    const view = await svc.getMaterials(me, { issueKey: BUILDER });
    expect(view.ok && view.data).toMatchObject({ canSend: false, request: { issueKey: key, url: `https://demodev.example.atlassian.net/browse/${key}` } });
  });

  it('a second send returns the existing request and creates nothing', async () => {
    const { svc, jira } = await seeded();
    const first = await svc.sendMaterialRequest(me, { issueKey: BUILDER });
    const count = jira.issues.size;
    await svc.setActingRole(me, { role: 'approver' });
    const second = await svc.sendMaterialRequest(me, { issueKey: BUILDER, items: [{ name: 'Membrane', unit: 'gal', qty: 0.5 }] });
    if (!first.ok || !second.ok) throw new Error('expected ok');
    expect(second.data.existing).toBe(true);
    expect(second.data.request.issueKey).toBe(first.data.request.issueKey);
    expect(second.data.request.items[0].qty).toBe(1.5);
    expect(jira.issues.size).toBe(count);
  });

  it('when the contractor supplies, the lines are read only and a send is refused', async () => {
    const { svc, jira } = await seeded();
    const before = jira.issues.size;
    const view = await svc.getMaterials(me, { issueKey: CONTRACTOR_SUPPLIES });
    if (!view.ok) throw new Error(JSON.stringify(view));
    expect(view.data).toMatchObject({ suppliedBy: 'contractor', canSend: false, note: 'The contractor supplies these. Upper limits from your procedure, not a quote.' });
    expect(view.data.lines.map((l) => `${l.name} ${l.max} ${l.unit}`)).toEqual(['Conduit 10 ft', 'Patching plaster 5 lb']);
    const draft = await svc.draftMaterialRequest(me, { issueKey: CONTRACTOR_SUPPLIES });
    expect(draft.ok && draft.data.sendLink).toBeUndefined();
    expect(draft.ok && draft.data.next).toContain('contractor supplies');
    const sent = await svc.sendMaterialRequest(me, { issueKey: CONTRACTOR_SUPPLIES });
    expect(!sent.ok && sent.error.code).toBe('INVALID_STATE');
    expect(!sent.ok && sent.error.message).toContain('contractor supplies');
    expect(jira.issues.size).toBe(before);
  });

  it('needs a SmartSnagFix role', async () => {
    const { svc, store } = await seeded();
    await store.putSettings({ ...(await store.getSettings()), demoMode: false, roleMap: {} });
    expect((await svc.draftMaterialRequest(me, { issueKey: BUILDER })).ok).toBe(false);
    expect((await svc.sendMaterialRequest(me, { issueKey: BUILDER })).ok).toBe(false);
  });
});

describe('materials wiring', () => {
  const doc = parse(readFileSync('manifest.yml', 'utf8'));
  it('the storage entities declare the two new fields', () => {
    const attrs = (name: string) => Object.keys(doc.app.storage.entities.find((e: { name: string }) => e.name === name).attributes);
    expect(attrs('snag')).toContain('materialsRequest');
    expect(attrs('workorder')).toContain('materialsBy');
  });
  it('draft-material-request is a read action wired to its handler', () => {
    const action = doc.modules.action.find((a: { key: string }) => a.key === 'draft-material-request');
    expect(action).toMatchObject({ function: 'act-draft-materials', actionVerb: 'GET' });
    expect(doc.modules.function.find((f: { key: string }) => f.key === 'act-draft-materials').handler).toBe('index.actDraftMaterialRequest');
    expect(procedure('MS-WP-03').steps.filter((s) => s.material)).toHaveLength(2);
  });
});
