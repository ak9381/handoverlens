// A builder's own property: from a few numbers or a unit list, contractors by trade and area, owners, starter procedures.
import { describe, expect, it } from 'vitest';
import { buildProperty, commonRoomsFor, parseUnitCsv } from '../src/core/property';
import { findWorkOrder } from '../src/core/scope';
import { parseProcedurePage, renderProcedurePage } from '../src/core/procedure';
import { STARTER_PROCEDURES } from '../src/seed/starter';
import { PropertySetup } from '../src/service/propertySetup';
import { makeService, photo } from './helpers';

const admin = { accountId: 'akash' };

function setup() {
  const m = makeService();
  return { ...m, ps: new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence }) };
}

describe('property from numbers', () => {
  it('one home: one unit named after the home, with its rooms', () => {
    const r = buildProperty({ name: '12 Elm St', kind: 'home', rooms: ['Kitchen', 'Bath', 'Kitchen'] });
    expect(r.ok && r.units).toEqual([{ unitId: 'H-01-1', tower: 'H', floor: 1, flat: '12 Elm St', typeId: 'default', rooms: ['Kitchen', 'Bath'] }]);
  });
  it('a building: floor 3, unit 4 is "304"; too many units is refused with a reason', () => {
    const r = buildProperty({ name: 'Maple Court', kind: 'building', floors: 8, unitsPerFloor: 4, rooms: ['Living'] });
    expect(r.ok && r.units.length).toBe(32);
    expect(r.ok && r.units.find((u) => u.flat === '304')?.unitId).toBe('A-03-304');
    const big = buildProperty({ name: 'X', kind: 'building', buildings: 3, floors: 60, unitsPerFloor: 20, rooms: ['Living'] });
    expect(!big.ok && big.error).toMatch(/3600 units/);
  });
  it('a unit list: buildings, layouts, owners and handover dates; bad rows are named', () => {
    const csv = 'building,floor,unit,layout,rooms,owner_email,handover_date\nNorth,1,101,2 bedrooms,,a@x.com,2026-11-01\nNorth,1,102,Studio,Living;Bath,,\nSouth,2,201,,,,';
    const r = parseUnitCsv('Riverside', csv);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.property.buildings.map((b) => b.name)).toEqual(['North', 'South']);
    expect(r.units[0]).toMatchObject({ unitId: 'A-01-101', ownerEmail: 'a@x.com', handoverDate: '2026-11-01T00:00:00.000Z' });
    expect(r.units[0].rooms).toContain('Bedroom 2');
    expect(r.units[1].rooms).toEqual(['Living', 'Bath']);
    const bad = parseUnitCsv('R', 'unit,floor,owner_email\n101,1,not-an-email\n101,1,');
    expect(!bad.ok && bad.error).toMatch(/Row 2: owner_email/);
  });
});

describe('routing by trade and area', () => {
  it('the narrowest area wins: listed units, then a floor range, then the whole property', () => {
    const wos = [
      { woId: 'all', contractorName: 'Any Plumbing', trade: 'Plumbing', discipline: 'plumbing', tower: '*', floorFrom: -99, floorTo: 999 },
      { woId: 'low', contractorName: 'Low Floors', trade: 'Plumbing', discipline: 'plumbing', tower: 'A', floorFrom: 1, floorTo: 4 },
      { woId: 'unit', contractorName: 'Unit Fixer', trade: 'Plumbing', discipline: 'plumbing', tower: '*', floorFrom: -99, floorTo: 999, units: ['A-03-304'] },
    ];
    expect(findWorkOrder(wos, { tower: 'A', floor: 3, unitId: 'A-03-304' }, 'plumbing')?.woId).toBe('unit');
    expect(findWorkOrder(wos, { tower: 'A', floor: 3, unitId: 'A-03-301' }, 'plumbing')?.woId).toBe('low');
    expect(findWorkOrder(wos, { tower: 'A', floor: 7, unitId: 'A-07-701' }, 'plumbing')?.woId).toBe('all');
    expect(findWorkOrder(wos, { tower: 'A', floor: 7 }, 'electrical')).toBeUndefined();
  });
});

describe('PropertySetup service', () => {
  it('only a Jira admin can set up a property', async () => {
    const { ps, jira } = setup();
    jira.admins = new Set(['akash']);
    const r = await ps.createProperty({ accountId: 'mallory' }, { spec: { name: 'X', kind: 'home', rooms: ['Bath'] } });
    expect(!r.ok && r.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('common areas follow the building: one floor of two homes has 3, the 20-floor tower all 7', () => {
    expect(commonRoomsFor({ floors: 1, unitsPerFloor: 2 })).toEqual(['Entrance', 'Roof', 'Exterior']);
    expect(commonRoomsFor({ floors: 20, unitsPerFloor: 4 })).toEqual(['Lobby', 'Corridors', 'Stairs', 'Elevators', 'Roof', 'Exterior', 'Parking']);
    expect(commonRoomsFor({ floors: 3, unitsPerFloor: 4 })).toEqual(['Lobby', 'Corridors', 'Stairs', 'Roof', 'Exterior', 'Parking']);
  });

  it('creates units plus common areas, replaces the demo, and keeps real punch items safe', async () => {
    const { ps, svc, store } = setup();
    expect((await svc.seedDemo(admin)).ok).toBe(true);
    const demoItems = (await store.listSnags()).length;
    const r = await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Living', 'Bath'] }, handoverDate: '2027-01-15' });
    expect(r.ok && r.data).toEqual({ units: 4, rooms: 4 * 2, common: 4, removedDemoItems: demoItems, layouts: [{ id: 'default', label: 'Standard', rooms: ['Living', 'Bath'] }] });
    // Two floors of two homes: an entrance, stairs, the roof and the exterior. No lobby, elevators or parking.
    expect((await store.getUnit('A-00-common'))?.rooms).toEqual(['Entrance', 'Stairs', 'Roof', 'Exterior']);
    const units = await store.listUnits();
    expect(units.map((u) => u.unitId).sort()).toEqual(['A-00-common', 'A-01-101', 'A-01-102', 'A-02-201', 'A-02-202']);
    expect(units.find((u) => u.unitId === 'A-01-101')?.handoverDate).toBe('2027-01-15T00:00:00.000Z');
    expect((await store.getSettings()).seedKeys).toBeUndefined();
    expect(await store.listWorkOrders()).toEqual([]);
  });

  it('contractors: one company, two trades, a floor range; routing uses it; delete is refused with open items', async () => {
    const { ps, svc, store } = setup();
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 4, unitsPerFloor: 2, rooms: ['Bath'] } });
    const bad = await ps.saveContractor(admin, { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' }, emails: ['nope'] });
    expect(bad.ok).toBe(false);
    const r = await ps.saveContractor(admin, { company: 'Acme Plumbing', trades: ['plumbing', 'mechanical'], area: { kind: 'floors', building: 'A', from: 1, to: 2 }, emails: ['crew@acme.test', 'boss@acme.test'] });
    expect(r.ok && r.data.contractors).toEqual([{ company: 'Acme Plumbing', trades: ['plumbing', 'mechanical'], area: { kind: 'floors', building: 'A', from: 1, to: 2 }, emails: ['crew@acme.test', 'boss@acme.test'] }]);
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'HL' });
    const raised = await svc.createSnag(admin, { unitId: 'A-02-201', room: 'Bath', discipline: 'plumbing', rawText: 'Leak under the sink' });
    expect(raised.ok && raised.data.woId).toBe('C-acme-plumbing-plumbing');
    const del = await ps.deleteContractor(admin, { company: 'Acme Plumbing' });
    expect(!del.ok && del.error.code).toBe('CONFLICT');
  });

  it('dashboard: counts homes only (not the common areas) and names units without a made-up tower letter', async () => {
    const { ps, svc, store } = setup();
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 3, unitsPerFloor: 2, rooms: ['Bath'] } });
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'HL' });
    await svc.createSnag(admin, { unitId: 'A-02-201', room: 'Bath', discipline: 'plumbing', rawText: 'Leak at the shower' });
    await svc.createSnag(admin, { unitId: 'A-00-common', room: 'Entrance', discipline: 'architectural', rawText: 'Crack in the entrance wall' });
    await svc.setPersonaView(admin, { persona: 'developer' });
    const d = await svc.getDashboard(admin);
    if (!d.ok) throw new Error(d.error.message);
    expect(d.data.flatsTotal).toBe(6);
    expect(d.data.flats.map((f) => [f.unitId, f.label]).sort()).toEqual([['A-00-common', 'Common areas'], ['A-02-201', 'Unit 201']]);
  });

  it('owners: emails and handover dates per unit', async () => {
    const { ps, store } = setup();
    await ps.createProperty(admin, { spec: { name: '12 Elm St', kind: 'home', rooms: ['Kitchen'] } });
    expect((await ps.saveOwners(admin, { owners: [{ unitId: 'H-01-1', email: 'Owner@Example.com', handoverDate: '2026-12-01' }] })).ok).toBe(true);
    expect(await store.getUnit('H-01-1')).toMatchObject({ ownerEmail: 'owner@example.com', handoverDate: '2026-12-01T00:00:00.000Z' });
  });

  it('starter procedures: every page parses, and they are written once', async () => {
    for (const def of STARTER_PROCEDURES) {
      const r = parseProcedurePage(renderProcedurePage(def), { pageId: 'p', title: def.title, version: 1, url: 'u' });
      expect(r.ok, `${def.procedureId}: ${!r.ok && r.error}`).toBe(true);
    }
    const { ps, store } = setup();
    await store.putSettings({ ...(await store.getSettings()), spaceKey: 'DD' });
    const first = await ps.createStarterProcedures(admin);
    expect(first.ok && first.data.created).toBe(5);
    const again = await ps.createStarterProcedures(admin);
    expect(again.ok && again.data).toMatchObject({ created: 0, kept: 5 });
  });
});

describe('quick fix lane', () => {
  async function raised(text: string, discipline = 'architectural') {
    const m = setup();
    await m.ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Living', 'Bath'] } });
    await m.ps.saveContractor(admin, { company: 'Finecraft', trades: ['architectural', 'plumbing'], area: { kind: 'all' }, emails: [] });
    await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', demoMode: true });
    const r = await m.svc.createSnag(admin, { unitId: 'A-01-101', room: 'Living', discipline, rawText: text });
    if (!r.ok) throw new Error(JSON.stringify(r));
    return { ...m, key: r.data.issueKey, lane: r.data.lane };
  }

  it('a real property: whoami and the chain say so, and no demo door code is handed out', async () => {
    const { svc, key, store } = await raised('Paint scuff on the wall by the door');
    const w = await svc.whoami(admin);
    expect(w.ok && (w.data as { ownProperty?: boolean }).ownProperty).toBe(true);
    await store.putSettings({ ...(await store.getSettings()), doorCodes: true });
    const c = await svc.getSnagChain(admin, { issueKey: key });
    expect(c.ok && c.data.viewer?.ownProperty).toBe(true);
    expect(c.ok && c.data.doorCodes).toBe(true);
    expect(c.ok && c.data.demoDoorCode).toBeUndefined();
    // The dashboard is titled with the property's own name, never the demo's.
    const dash = await svc.getDashboard(admin);
    expect(dash.ok && dash.data.projectName).toBe('Maple Court');
    // The demo: not your own property, and the door's code is shown (one person plays every role).
    const d = makeService();
    await d.svc.seedDemo(admin);
    const dw = await d.svc.whoami(admin);
    expect(dw.ok && (dw.data as { ownProperty?: boolean }).ownProperty).toBe(false);
  });

  it('a raise with a starter plan names the procedure in plain words, not its page id', async () => {
    const m = setup();
    await m.ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Living', 'Bath'] } });
    await m.ps.saveContractor(admin, { company: 'Finecraft', trades: ['architectural'], area: { kind: 'all' }, emails: [] });
    await m.store.putSettings({ ...(await m.store.getSettings()), projectKey: 'HL', spaceKey: 'DD', demoMode: true });
    await m.ps.createStarterProcedures(admin);
    const r = await m.svc.createSnag(admin, { unitId: 'A-01-101', room: 'Living', discipline: 'architectural', rawText: 'Water leak at the window sill, wall damp below' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data.planFrom).toBe('SP-EN-01');
    expect(r.data.planName).toBe('Window or door water ingress');
  });

  it('lane comes from the symptom: a scuff is a quick fix, a leak is a proven repair', async () => {
    expect((await raised('Paint scuff on the wall by the door')).lane).toBe('quick');
    expect((await raised('Water leak under the sink', 'plumbing')).lane).toBe('proven');
  });

  it('after photo, then someone else verifies; the fixer cannot verify; Jira Done follows the same gate', async () => {
    const { svc, jira, key } = await raised('Paint scuff on the wall by the door');
    expect((await jira.transition(key, 'done'))).toBe(false);
    await svc.setActingRole(admin, { role: 'contractor', issueKey: key });
    const pk = await photo(svc, admin, key, 'after');
    expect((await svc.recordStage(admin, { issueKey: key, seq: 1, photoKey: pk })).ok).toBe(true);
    // Same person, now as the witness: the server refuses (demo mode offers a logged override instead).
    await svc.setActingRole(admin, { role: 'witness' });
    const self = await svc.signAndClose(admin, { issueKey: key });
    expect(!self.ok && self.error.code).toBe('SOD_VIOLATION');
    const other = { accountId: 'qa-2' };
    await svc.setActingRole(other, { role: 'witness' });
    const signed = await svc.signAndClose(other, { issueKey: key });
    expect(signed.ok, JSON.stringify(signed)).toBe(true);
  });

  it('a rejected quick fix becomes a proven repair when the company has a procedure for the trade', async () => {
    const { svc, store, key } = await raised('Paint scuff on the wall by the door');
    await svc.setActingRole(admin, { role: 'contractor', issueKey: key });
    await svc.recordStage(admin, { issueKey: key, seq: 1, photoKey: await photo(svc, admin, key, 'a1') });
    const qa = { accountId: 'qa-2' };
    await svc.setActingRole(qa, { role: 'qa' });
    expect((await svc.rejectQuickFix(qa, { issueKey: key, reason: '' })).ok).toBe(false);
    const back = await svc.rejectQuickFix(qa, { issueKey: key, reason: 'Still marked' });
    expect(back.ok && back.data).toEqual({ lane: 'quick', state: 'in_progress' });
    await svc.setActingRole(admin, { role: 'contractor', issueKey: key });
    await svc.recordStage(admin, { issueKey: key, seq: 1, photoKey: await photo(svc, admin, key, 'a2') });
    await store.putProcedureCache({ ...(await import('./helpers')).procedure('MS-WP-03'), discipline: 'architectural' });
    const up = await svc.rejectQuickFix(qa, { issueKey: key, reason: 'Wall is wet behind it' });
    expect(up.ok && up.data).toEqual({ lane: 'proven', state: 'raised' });
  });

  it('a trade nobody covers is still raised, waiting for a contractor', async () => {
    const { svc } = await raised('Paint scuff on the wall by the door');
    const r = await svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'electrical', rawText: 'Outlet cover cracked' });
    expect(r.ok && r.data).toMatchObject({ woId: '', lane: 'quick' });
  });
});

describe('start over', () => {
  it('needs the exact name; forgets units, contractors and items; then the demo can load', async () => {
    const { ps, svc, store } = setup();
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } });
    expect((await svc.seedDemo(admin)).ok).toBe(false);
    expect((await ps.clearProperty(admin, { confirmName: 'maple' })).ok).toBe(false);
    expect((await ps.clearProperty(admin, { confirmName: 'Maple Court' })).ok).toBe(true);
    expect(await store.listUnits()).toEqual([]);
    expect((await svc.seedDemo(admin)).ok).toBe(true);
  });

  it('the demo comes back on the same Jira issues after a property replaced it', async () => {
    const { ps, svc, store, jira } = setup();
    await svc.seedDemo(admin);
    const keys = (await store.getSettings()).seedKeys!;
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } });
    await ps.clearProperty(admin, { confirmName: 'Maple Court' });
    const before = jira.snapshot().counter;
    const back = await svc.seedDemo(admin);
    expect(back.ok && back.data.snags).toBe(26);
    expect((await store.getSettings()).seedKeys).toEqual(keys);
    expect(jira.snapshot().counter).toBe(before);
    expect((await store.getSnag(keys[2]))?.unitId).toBe('A-12-1204');
  });
});

describe('the demo put away by an own property', () => {
  it('its items still refuse Done, the panel and Bring in say how to bring the demo back, and Settings knows', async () => {
    const { ps, svc, store } = setup();
    await svc.seedDemo(admin);
    const key = (await store.getSettings()).seedKeys![2];
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'home', rooms: ['Bath'] } });
    const gate = await svc.validateClose(key);
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toMatch(/demo item/);
    expect(gate.errorMessage).toMatch(/Bring the demo back/);
    const panel = await svc.getSnagChain(admin, { issueKey: key });
    expect(!panel.ok && panel.error.message).toMatch(/Bring the demo back/);
    expect(!panel.ok && (panel.error.details as { notInHoldpoint?: boolean } | undefined)?.notInHoldpoint).toBeFalsy();
    const s = await ps.summary(admin);
    expect(s.ok && s.data.demoParked).toBe(true);
  });
});

describe('a site without Confluence', () => {
  it('an own property still raises punch items, and the gate holds them', async () => {
    const { ps, svc, confluence, store } = setup();
    confluence.down = true;
    await ps.createProperty(admin, { spec: { name: 'Judge Test Tower', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Bath'] } });
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'HL', spaceKey: 'DD' });
    const r = await svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'architectural', rawText: 'Cracked tile by the tub' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await svc.validateClose(r.data.issueKey)).result).toBe(false);
  });
});

describe('replacing a property', () => {
  it('a real property with items on removed units is protected; demo items are not', async () => {
    const { ps, svc, store } = setup();
    await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 1, rooms: ['Bath'] } });
    await ps.saveContractor(admin, { company: 'Acme', trades: ['plumbing'], area: { kind: 'all' }, emails: [] });
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'HL' });
    await svc.createSnag(admin, { unitId: 'A-02-201', room: 'Bath', discipline: 'plumbing', rawText: 'Leak at the trap' });
    const smaller = await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 1, unitsPerFloor: 1, rooms: ['Bath'] } });
    expect(!smaller.ok && smaller.error.code).toBe('CONFLICT');
  });
});

describe('units for the phone app', () => {
  it('published as project properties, rooms de-duplicated, in chunks', async () => {
    const { svc, store, jira, ps } = setup();
    await ps.createProperty(admin, { spec: { name: 'Big', kind: 'building', buildings: 2, floors: 20, unitsPerFloor: 20, rooms: ['Living', 'Bath'] } });
    await store.putSettings({ ...(await store.getSettings()), projectKey: 'HL' });
    const r = await svc.publishUnits();
    expect(r.chunks).toBe(2);
    const idx = jira.projectProps.get('HL/handoverlens.units') as { chunks: number; rooms: string[][]; name: string };
    expect(idx).toMatchObject({ chunks: 2, name: 'Big' });
    expect(idx.rooms.length).toBe(2);
    const c0 = jira.projectProps.get('HL/handoverlens.units.0') as { units: unknown[] };
    expect(c0.units.length).toBe(600);
    expect(JSON.stringify(c0).length).toBeLessThan(32_000);
  });
});

describe('starter procedures respect the company’s own', () => {
  it('a space that already has procedures gets no starters', async () => {
    const { ps, store, svc } = setup();
    await svc.seedDemo(admin);
    await store.putSettings({ ...(await store.getSettings()), spaceKey: 'DD' });
    const r = await ps.createStarterProcedures(admin);
    expect(r.ok && r.data.created).toBe(0);
  });
});
