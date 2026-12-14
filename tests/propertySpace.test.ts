// An own property's pages live in a Confluence space of its own, never in the demo's DemoDev Skyline space.
import { describe, expect, it } from 'vitest';
import { PropertySetup } from '../src/service/propertySetup';
import { PropertyBook } from '../src/service/propertyBook';
import { makeService } from './helpers';

const admin = { accountId: 'akash' };

async function propertyAfterDemo(taken: string[] = []) {
  const m = makeService();
  m.confluence.spaces = new Set(['DD', ...taken]);
  await m.svc.setupDemoDev(admin, {});
  const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
  expect((await ps.createProperty(admin, { spec: { name: 'Cedar Row Lofts', kind: 'building', rooms: ['Bath'], floors: 2, unitsPerFloor: 2 } })).ok).toBe(true);
  return { ...m, ps };
}

describe('an own property gets its own Confluence space', () => {
  it('setup makes a space named for the property, and the book and procedures go there', async () => {
    const m = await propertyAfterDemo();
    const ws = await m.svc.setupDemoDev(admin, { withDemo: false });
    expect(ws.ok && ws.data.steps.find((x) => x.label === 'Confluence space')?.detail).toBe('Procedures and handover records are pages in the new Confluence space CRL');
    const s = await m.store.getSettings();
    expect([s.spaceKey, s.property?.spaceKey]).toEqual(['CRL', 'CRL']);
    expect((await m.ps.createStarterProcedures(admin)).ok).toBe(true);
    const book = await new PropertyBook({ store: m.store, jira: m.jira, confluence: m.confluence }).writeBook(admin);
    if (!book.ok) throw new Error(JSON.stringify(book));
    expect(book.data.pages.map((p) => m.confluence.pages.get(p.pageId)?.space)).toEqual(book.data.pages.map(() => 'CRL'));
    const procs = [...m.confluence.pages.values()].filter((p) => p.label === 'punchwalk-procedure' && p.space === 'CRL');
    expect(procs.length).toBeGreaterThan(0);
    // Run again: the same space, never a second one.
    await m.svc.setupDemoDev(admin, { withDemo: false });
    expect((await m.store.getSettings()).spaceKey).toBe('CRL');
    expect([...m.confluence.spaces!].sort()).toEqual(['CRL', 'DD']);
  });

  it('a key already taken on the site gets a number, and bringing the demo back goes back to the demo space', async () => {
    const m = await propertyAfterDemo(['CRL']);
    await m.svc.setupDemoDev(admin, { withDemo: false, phase: 'space' });
    expect((await m.store.getSettings()).spaceKey).toBe('CRL2');
    expect((await m.ps.clearProperty(admin, { confirmName: 'Cedar Row Lofts' })).ok).toBe(true);
    await m.svc.setupDemoDev(admin, { phase: 'space' });
    expect((await m.store.getSettings()).spaceKey).toBe('DD');
  });
});
