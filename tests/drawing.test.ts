// Drawing to property: Rovo reads a floor plan and proposes unit types (a draft); a person confirms in setup. The
// plan image becomes the walk screen: a pin on the drawing, then the room.
import { describe, expect, it } from 'vitest';
import { buildProperty, parseLayoutTypes } from '../src/core/property';
import { PropertySetup } from '../src/service/propertySetup';
import { isPlanImage, PLAN_MAX_CHARS } from '../src/service/planImage';
import { actProposeLayouts } from '../src/index';
import { demoPlanPoint, demoPlanUrl } from '../src/seed/demoPlan';
import { makeService } from './helpers';

const admin = { accountId: 'akash' };
const TYPES = 'Type A: Living, Kitchen, Bedroom 1, Bath; Type B: Living, Kitchen, Bath';
// A real PNG and JPEG start: the plan check reads the first bytes, not only the label.
const png = (n = 40) => `data:image/png;base64,${btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) + 'x'.repeat(n))}`;
const jpg = (n = 40) => `data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xe0) + 'y'.repeat(n))}`;

function setup() {
  const m = makeService();
  return { ...m, ps: new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence, now: () => '2026-12-08T10:00:00.000Z' }) };
}

describe('reading the drawing: validation of what the model sends', () => {
  it('lines or JSON; duplicates in a type collapse', () => {
    const r = parseLayoutTypes(TYPES);
    expect(r.ok && r.types).toEqual([
      { name: 'Type A', rooms: ['Living', 'Kitchen', 'Bedroom 1', 'Bath'] },
      { name: 'Type B', rooms: ['Living', 'Kitchen', 'Bath'] },
    ]);
    const j = parseLayoutTypes(JSON.stringify([{ name: 'Studio', rooms: ['Living', 'living', 'Bath'] }]));
    expect(j.ok && j.types).toEqual([{ name: 'Studio', rooms: ['Living', 'Bath'] }]);
  });
  it('refuses empty, too many types or rooms, long names, markup and links', () => {
    const bad = (x: unknown) => { const r = parseLayoutTypes(x); return r.ok ? '' : r.error; };
    expect(bad('')).toMatch(/at least one unit type/);
    expect(bad('Type A:')).toMatch(/needs at least one room/);
    expect(bad(Array.from({ length: 13 }, (_, i) => `T${i}: Living`).join(';'))).toMatch(/Up to 12/);
    expect(bad(`Big: ${Array.from({ length: 21 }, (_, i) => `Room ${i}`).join(', ')}`)).toMatch(/21 rooms; up to 20/);
    expect(bad(`${'L'.repeat(41)}: Living`)).toMatch(/40 characters/);
    expect(bad('Type A: Living, <img src=x>')).toMatch(/plain words/);
    expect(bad('Type A: https://evil.example')).toMatch(/plain words/);
    expect(bad('Type A: Living; type a: Bath')).toMatch(/listed twice/);
    expect(bad('[not json')).toMatch(/not valid JSON/);
  });
});

describe('propose-layouts (Rovo action)', () => {
  it('refuses a caller who is not a Jira admin, whatever the inputs say', async () => {
    const { ps, jira, store } = setup();
    jira.admins = new Set(['akash']);
    const r = await ps.proposeLayouts({ accountId: 'mallory' }, { types: TYPES });
    expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
    expect((await store.getSettings()).layoutDraft).toBeUndefined();
    const none = await ps.proposeLayouts({ accountId: '' }, { types: TYPES });
    expect(!none.ok && none.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('the handler takes the caller from the context, never from the inputs', async () => {
    // No Forge runtime here: the admin check fails closed, so an "accountId" input can't make anyone an admin.
    const r = (await actProposeLayouts({ types: TYPES, accountId: 'akash' }, { principal: { accountId: '' } })) as { ok: boolean; error?: { code: string } };
    expect(r.ok === false && r.error?.code).toBe('FORBIDDEN_ROLE');
  });

  it('stores a draft only: no units, no property, until a person uses it', async () => {
    const { ps, store } = setup();
    const r = await ps.proposeLayouts(admin, { types: TYPES, notes: '4 units per floor: types A, B, B, A. Bath 2 label unreadable.' });
    expect(r.ok && r.data.next).toMatch(/draft/i);
    const s = await store.getSettings();
    expect(s.layoutDraft).toEqual({ types: [{ name: 'Type A', rooms: ['Living', 'Kitchen', 'Bedroom 1', 'Bath'] }, { name: 'Type B', rooms: ['Living', 'Kitchen', 'Bath'] }], notes: '4 units per floor: types A, B, B, A. Bath 2 label unreadable.', proposedAt: '2026-12-08T10:00:00.000Z', proposedBy: 'akash' });
    expect(s.property).toBeUndefined();
    expect(await store.listUnits()).toEqual([]);
    const bad = await ps.proposeLayouts(admin, { types: 'Type A:' });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION');
    expect((await store.getSettings()).layoutDraft?.types).toHaveLength(2);
  });

  it('"Use these": the property is built with the draft\'s rooms per type, and the draft is spent', async () => {
    const { ps, store } = setup();
    await ps.proposeLayouts(admin, { types: TYPES });
    const draft = (await ps.getLayoutDraft(admin));
    if (!draft.ok || !draft.data) throw new Error('no draft');
    const layouts = draft.data.types.map((t) => ({ label: t.name, rooms: t.rooms }));
    const r = await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 4, rooms: [], layouts, typeOrder: [0, 1, 1, 0] }, usedDraft: true });
    expect(r.ok && r.data.units).toBe(8);
    const u = await store.getUnit('A-01-101');
    const b = await store.getUnit('A-02-202');
    expect(u?.rooms).toEqual(['Living', 'Kitchen', 'Bedroom 1', 'Bath']);
    expect(b?.rooms).toEqual(['Living', 'Kitchen', 'Bath']);
    expect(u?.typeId).not.toBe(b?.typeId);
    const s = await store.getSettings();
    expect(s.property?.layouts.map((l) => l.label)).toEqual(['Type A', 'Type B']);
    expect(s.layoutDraft).toBeUndefined();
  });

  it('discard clears the draft; admin only', async () => {
    const { ps, store, jira } = setup();
    await ps.proposeLayouts(admin, { types: TYPES });
    jira.admins = new Set(['akash']);
    expect((await ps.clearLayoutDraft({ accountId: 'mallory' })).ok).toBe(false);
    expect((await store.getSettings()).layoutDraft).toBeDefined();
    expect((await ps.clearLayoutDraft(admin)).ok).toBe(true);
    expect((await store.getSettings()).layoutDraft).toBeUndefined();
    const again = await ps.getLayoutDraft(admin);
    expect(again.ok && again.data).toBeNull();
  });
});

describe('buildProperty with unit types', () => {
  it('several homes cycle through the picked types; the old one-layout spec is unchanged', () => {
    const r = buildProperty({ name: 'Elm Row', kind: 'homes', count: 3, rooms: [], layouts: [{ label: 'Corner', rooms: ['Living', 'Garage'] }, { label: 'Middle', rooms: ['Living'] }], typeOrder: [0, 1] });
    expect(r.ok && r.units.map((u) => [u.flat, u.typeId, u.rooms.length])).toEqual([['Home 1', 'corner', 2], ['Home 2', 'middle', 1], ['Home 3', 'corner', 2]]);
    const old = buildProperty({ name: 'X', kind: 'home', rooms: ['Bath'] });
    expect(old.ok && old.property.layouts).toEqual([{ id: 'default', label: 'Standard', rooms: ['Bath'] }]);
    const bad = buildProperty({ name: 'X', kind: 'home', rooms: [], layouts: [{ label: 'A', rooms: [] }] });
    expect(!bad.ok && bad.error).toMatch(/at least one room to A/);
  });
});

describe('plan image: the walk screen', () => {
  async function withProperty() {
    const m = setup();
    await m.ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 1, unitsPerFloor: 2, rooms: [], layouts: [{ label: 'Type A', rooms: ['Living', 'Bath'] }] } });
    await m.ps.saveContractor(admin, { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' }, emails: [] });
    await m.svc.setActingRole(admin, { role: 'qa' });
    return m;
  }

  it('PNG or JPEG only, by its bytes; size capped; admin only; a known unit type only', async () => {
    const { ps, jira } = await withProperty();
    expect(isPlanImage(png())).toBe(true);
    expect(isPlanImage(jpg())).toBe(true);
    expect(isPlanImage(`data:image/png;base64,${btoa('GIF89a-not-a-png')}`)).toBe(false);
    expect(isPlanImage('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect((await ps.savePlanImage(admin, { typeId: 'nope', dataUrl: png() })).ok).toBe(false);
    const big = await ps.savePlanImage(admin, { typeId: 'typea', dataUrl: png(PLAN_MAX_CHARS) });
    expect(!big.ok && big.error.message).toMatch(/too large/);
    jira.admins = new Set(['akash']);
    expect((await ps.savePlanImage({ accountId: 'mallory' }, { typeId: 'typea', dataUrl: png() })).ok).toBe(false);
  });

  it('a large plan is stored in chunks under the KVS value limit and read back whole', async () => {
    const { ps, svc, store } = await withProperty();
    const image = jpg(330_000);
    const r = await ps.savePlanImage(admin, { typeId: 'typea', dataUrl: image });
    expect(r.ok && r.data.plan.chunks).toBe(3);
    for (let i = 0; i < 3; i++) expect((await store.getPhoto(`${r.ok && r.data.plan.key}/${i}`))!.length).toBeLessThanOrEqual(200_000);
    const back = await svc.getPlanImage(admin, { typeId: 'typea' });
    expect(back.ok && back.data.dataUrl).toBe(image);
    const view = await svc.getPlanView(admin);
    expect(view.ok && Object.keys(view.data.plans)).toEqual(['typea']);
  });

  it('a pin on the plan keeps its fractions of the whole drawing and is marked as on the plan', async () => {
    const { ps, svc, store } = await withProperty();
    await ps.savePlanImage(admin, { typeId: 'typea', dataUrl: png() });
    const r = await svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'plumbing', rawText: 'Leak at the trap', pinX: 0.02, pinY: 0.731, onPlan: true });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(await store.getSnag(r.data.issueKey)).toMatchObject({ pinX: 0.02, pinY: 0.731, pinOnPlan: true, room: 'Bath' });
    // No plan for that type: the claim "on the plan" is ignored and the pin is a room pin as before.
    await ps.removePlanImage(admin, { typeId: 'typea' });
    const r2 = await svc.createSnag(admin, { unitId: 'A-01-102', room: 'Bath', discipline: 'plumbing', rawText: 'Leak at the trap', pinX: 0.02, pinY: 0.5, onPlan: true });
    if (!r2.ok) throw new Error(JSON.stringify(r2));
    const s2 = await store.getSnag(r2.data.issueKey);
    expect(s2?.pinOnPlan).toBeUndefined();
    expect(s2?.pinX).toBe(0.05);
  });

  it('a new property starts without the old plans', async () => {
    const { ps, store } = await withProperty();
    await ps.savePlanImage(admin, { typeId: 'typea', dataUrl: png() });
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } });
    expect((await store.getSettings()).plans).toBeUndefined();
  });

  it('the demo: Types A and B both have a drawn illustration, to scale, in feet; owners see only their own unit type', async () => {
    const { svc } = setup();
    await svc.seedDemo(admin);
    const view = await svc.getPlanView(admin);
    expect(view.ok && view.data.plans).toEqual({ A: { at: '', illustration: true }, B: { at: '', illustration: true } });
    expect(decodeURIComponent(demoPlanUrl())).toMatch(/>Illustration of the DemoDev Type A plan, fictional/);
    // No all-caps label in the drawing (the owner's AI-slop rules: no eyebrows).
    expect(decodeURIComponent(demoPlanUrl())).not.toMatch(/>[A-Z]{2,}[A-Z ]*</);
    const b = decodeURIComponent(demoPlanUrl('B'));
    expect(b).toMatch(/Type B plan, fictional, sizes in feet/);
    // On a builder's own property the same drawing says it is a sample, never DemoDev.
    const own = decodeURIComponent(demoPlanUrl('A', true));
    expect(own).toMatch(/>Sample drawing of a Type A plan, not your building/);
    expect(own).not.toMatch(/DemoDev|Illustration/);
    // The hall bath is a real hall bath (5 x 10 ft), smaller than the master bath (9 x 10 ft); doors are drawn.
    expect(b).toContain('>Hall bath<');
    expect(b).toContain('>5 x 10 ft<');
    expect(b).toContain('>9 x 10 ft<');
    expect((b.match(/<path d="M/g) ?? []).length).toBe(7);
    const p = demoPlanPoint('Bath', 0.5, 0.5)!;
    expect(p.x).toBeGreaterThan(0.6);
    expect(p.y).toBeLessThan(0.5);
    // A room pin lands in the right type's drawing: the hall bath only exists on Type B.
    expect(demoPlanPoint('Hall bath', 0.5, 0.5)).toBeUndefined();
    const hb = demoPlanPoint('Hall bath', 0.5, 0.5, 'B')!;
    expect(hb.x).toBeGreaterThan(0.6);
    expect(hb.y).toBeGreaterThan(0.6);
    await svc.setPersonaView(admin, { persona: 'tenant', unitId: 'A-12-1204' });
    expect((await svc.getPlanImage(admin, { typeId: 'A' })).ok).toBe(false);
    expect((await svc.getPlanImage(admin, { typeId: 'B' })).ok).toBe(true);
  });
});
