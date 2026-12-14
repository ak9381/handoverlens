// The property book service: writes the page tree on Run, as the calling Jira admin.
import { describe, expect, it } from 'vitest';
import { FLAT_TYPES } from '../src/core/layout';
import { BOOK_PROPERTY_KEY, roomsOnPage } from '../src/core/propertyBook';
import type { FakeConfluence } from '../src/service/memory';
import { demoPlanBoxes } from '../src/seed/demoPlan';
import { PropertyBook } from '../src/service/propertyBook';
import { PropertySetup } from '../src/service/propertySetup';
import { makeService } from './helpers';

const admin = { accountId: 'akash' };
const roomsOf = (t: 'A' | 'B') => FLAT_TYPES[t].rooms.map((r) => r.room);

async function setup() {
  const m = makeService();
  const ps = new PropertySetup({ store: m.store, jira: m.jira, confluence: m.confluence });
  await m.store.putSettings({ ...(await m.store.getSettings()), spaceKey: 'DD', projectKey: 'HL' });
  const r = await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 3, unitsPerFloor: 2, rooms: [], typeOrder: [0, 1], layouts: [{ label: 'Type A', rooms: roomsOf('A'), boxes: demoPlanBoxes('A') }, { label: 'Type B', rooms: roomsOf('B') }] } });
  if (!r.ok) throw new Error(r.error.message);
  let t = Date.parse('2026-12-14T10:00:00.000Z');
  const book = new PropertyBook({ store: m.store, jira: m.jira, confluence: m.confluence, now: () => new Date((t += 60_000)).toISOString() });
  return { ...m, ps, book };
}

describe('writing the property book', () => {
  it('writes an index, one building page and one page per unit type, each with its facts in smartsnagfix.property', async () => {
    const { book, confluence, store, ps } = await setup();
    const r = await book.writeBook(admin);
    expect(r.ok && r.data.created).toBe(4);
    const pages = (await store.getSettings()).book!.pages;
    expect(pages.map((p) => p.kind)).toEqual(['index', 'building', 'unitType', 'unitType']);
    const typeA = pages.find((p) => p.key === 'typea')!;
    expect((await confluence.getPageProperty(typeA.pageId, BOOK_PROPERTY_KEY))?.value).toMatchObject({ kind: 'unitType', label: 'Type A' });
    expect((await confluence.getPageProperty(pages[0].pageId, BOOK_PROPERTY_KEY))?.value).toMatchObject({ kind: 'index', units: 6 });
    expect(confluence.parents.get(typeA.pageId)).toBe(pages[0].pageId);
    expect(confluence.parents.has(pages[0].pageId)).toBe(false);
    expect(confluence.pages.get(typeA.pageId)!.label).toBe('smartsnagfix-property-book');
    expect(confluence.pages.get(pages[0].pageId)!.body).toContain(typeA.url);
    const s = await ps.summary(admin);
    expect(s.ok && s.data.book).toHaveLength(4);
  });

  it('Run twice: the same pages are updated, none are added', async () => {
    const { book, confluence } = await setup();
    await book.writeBook(admin);
    const before = confluence.pages.size;
    const again = await book.writeBook(admin);
    expect(again.ok && again.data).toMatchObject({ created: 0, updated: 4 });
    expect(confluence.pages.size).toBe(before);
  });

  it('a page deleted in Confluence is written again', async () => {
    const { book, confluence, store } = await setup();
    await book.writeBook(admin);
    const typeB = (await store.getSettings()).book!.pages.find((p) => p.key === 'typeb')!;
    confluence.pages.delete(typeB.pageId);
    const again = await book.writeBook(admin);
    expect(again.ok && again.data).toMatchObject({ created: 1, updated: 3 });
  });

  it('the app forgot its pages: its own pages are found by title and their facts, not made again', async () => {
    const { book, confluence, store } = await setup();
    await book.writeBook(admin);
    const before = confluence.pages.size;
    await store.putSettings({ ...(await store.getSettings()), book: undefined });
    const again = await book.writeBook(admin);
    expect(again.ok && again.data).toMatchObject({ created: 0, updated: 4 });
    expect(confluence.pages.size).toBe(before);
  });

  it('a title someone else already uses gets " (2)"', async () => {
    const { book, confluence, store } = await setup();
    await confluence.createPage('DD', 'Maple Court: Type B', '<p>Someone else</p>', 'other');
    const r = await book.writeBook(admin);
    expect(r.ok).toBe(true);
    const typeB = (await store.getSettings()).book!.pages.find((p) => p.key === 'typeb')!;
    expect(typeB.title).toBe('Maple Court: Type B (2)');
    expect(confluence.pages.get(typeB.pageId)!.label).toBe('smartsnagfix-property-book');
  });

  it('only a Jira admin writes the book, and it needs a property and a space (Check needs a written book)', async () => {
    const { book, jira, store } = await setup();
    jira.admins = new Set(['someone-else']);
    expect(await book.writeBook(admin)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
    jira.admins = undefined;
    const s = await store.getSettings();
    await store.putSettings({ ...s, spaceKey: undefined });
    expect(await book.writeBook(admin)).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: 'Set the Confluence space first.' } });
    await store.putSettings({ ...s, property: undefined });
    expect(await book.writeBook(admin)).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: 'Set up a property first.' } });
    expect(await book.checkBook(admin)).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  });
});

async function written() {
  const m = await setup();
  await m.book.writeBook(admin);
  const typeA = (await m.store.getSettings()).book!.pages.find((p) => p.key === 'typea')!;
  return { ...m, typeA };
}

/** A person edits the Rooms table in Confluence: the body changes and the page version goes up. */
async function editRooms(confluence: FakeConfluence, pageId: string, rooms: string[]) {
  const p = confluence.pages.get(pageId)!;
  const table = `<table><tbody><tr><th>Room</th><th>On the drawing</th></tr>${rooms.map((r) => `<tr><td>${r}</td><td></td></tr>`).join('')}</tbody></table>`;
  await confluence.updatePage(pageId, p.title, p.body.replace(/<h2>Rooms<\/h2><table>.*<\/table>$/, `<h2>Rooms</h2>${table}`));
}

describe('the agent reads the book as the asking user', () => {
  it('answers from the pages, cited, with edits nobody accepted yet', async () => {
    const { book, confluence, typeA } = await written();
    await editRooms(confluence, typeA.pageId, [...roomsOf('A'), 'Study']);
    const r = await book.readBook({ accountId: 'reader' }, { unit: '301', room: 'Bath' });
    expect(r.ok && r.data).toMatchObject({ found: true, hidden: 0, citations: [{ title: 'Maple Court: Type A', url: typeA.url, version: 2 }], pendingEdits: [{ title: 'Maple Court: Type A', changes: [{ kind: 'add', room: 'Study' }] }] });
    expect(r.ok && r.data.answer).toMatch(/^Unit 301 is Type A\. Type A has Bath\./);
  });

  it('readBook reads each page as the caller; pages the caller cannot read are left out and counted', async () => {
    const { book, confluence, store } = await written();
    const typeB = (await store.getSettings()).book!.pages.find((p) => p.key === 'typeb')!;
    const read = confluence.getPageProperty.bind(confluence);
    confluence.getPageProperty = async <T,>(id: string, key: string) => {
      if (id === typeB.pageId) throw new Error('Confluence property read failed (403)');
      return read<T>(id, key);
    };
    const r = await book.readBook(admin, { unit: '302' }); // 302 is Type B
    expect(r.ok && r.data).toMatchObject({ found: false, answer: 'Unit 302 is not in the property book.', hidden: 1 });
    expect(JSON.stringify(r)).not.toContain('Master bath');
  });

  it('readBook validates its inputs and needs a caller from the context', async () => {
    const { book } = await written();
    expect((await book.readBook({ accountId: '' }, {})).ok).toBe(false);
    expect(await book.readBook(admin, { room: '<b>x</b>' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await book.readBook(admin, { unit: 'x'.repeat(41) })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await book.readBook(admin, { unit: 42 })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(await book.readBook(admin, { unit: '', room: ' ' })).toMatchObject({ ok: true, data: { found: true } });
  });

  it('no book yet: the answer says so and points to setup', async () => {
    const { book } = await setup();
    expect(await book.readBook(admin, {})).toMatchObject({ ok: true, data: { found: false, answer: 'No property book yet. A Jira admin writes it in SmartSnagFix setup.', citations: [], hidden: 0 } });
  });
});

describe('check page changes, a person accepts or rejects each', () => {
  it('a room a person adds on the page shows as a change; nothing changes until a person applies it', async () => {
    const { book, confluence, store, typeA } = await written();
    await editRooms(confluence, typeA.pageId, [...roomsOf('A'), 'Study']);
    const c = await book.checkBook(admin);
    expect(c.ok && c.data.pages.map((p) => [p.typeId, p.changes])).toEqual([['typea', [{ kind: 'add', room: 'Study' }]]]);
    expect((await store.getSettings()).property!.layouts[0].rooms).not.toContain('Study');
    const v = c.ok ? c.data.pages[0].version : 0;
    const a = await book.applyBookChanges(admin, { pageId: typeA.pageId, version: v, decisions: [{ kind: 'add', room: 'Study', accept: true }] });
    expect(a.ok && a.data.rooms).toContain('Study');
    expect(a.ok && a.data.pages).toEqual([]);
    expect((await store.listUnits()).filter((u) => u.typeId === 'typea').every((u) => u.rooms.includes('Study'))).toBe(true);
    expect((await store.listUnits()).filter((u) => u.typeId === 'typeb').some((u) => u.rooms.includes('Study'))).toBe(false);
    expect((await confluence.getPageProperty(typeA.pageId, BOOK_PROPERTY_KEY))?.value).toMatchObject({ updatedBy: 'akash', rooms: [...roomsOf('A'), 'Study'] });
    const again = await book.checkBook(admin);
    expect(again.ok && again.data.pages).toEqual([]);
  });

  it('a rejected change puts the page back to the accepted rooms', async () => {
    const { book, confluence, store, typeA } = await written();
    await editRooms(confluence, typeA.pageId, roomsOf('A').filter((r) => r !== 'Bath'));
    const c = await book.checkBook(admin);
    const v = c.ok ? c.data.pages[0].version : 0;
    const a = await book.applyBookChanges(admin, { pageId: typeA.pageId, version: v, decisions: [{ kind: 'remove', room: 'Bath', accept: false }] });
    expect(a.ok && a.data.rooms).toEqual(roomsOf('A'));
    expect(roomsOnPage(confluence.pages.get(typeA.pageId)!.body)).toEqual({ rooms: roomsOf('A') });
    expect((await store.getSettings()).property!.layouts[0]).toMatchObject({ rooms: roomsOf('A'), boxes: demoPlanBoxes('A') });
  });

  it('an accepted remove drops the room and its box', async () => {
    const { book, confluence, store, typeA } = await written();
    await editRooms(confluence, typeA.pageId, roomsOf('A').filter((r) => r !== 'Balcony'));
    const c = await book.checkBook(admin);
    const a = await book.applyBookChanges(admin, { pageId: typeA.pageId, version: c.ok ? c.data.pages[0].version : 0, decisions: [{ kind: 'remove', room: 'Balcony', accept: true }] });
    expect(a.ok).toBe(true);
    const l = (await store.getSettings()).property!.layouts[0];
    expect(l.rooms).not.toContain('Balcony');
    expect(l.boxes!.map((b) => b.room)).not.toContain('Balcony');
  });

  it('removing a room that has punch items is refused, naming them, and nothing changes', async () => {
    const { book, confluence, store, ps, svc, typeA } = await written();
    await ps.saveContractor(admin, { company: 'Acme Plumbing', trades: ['plumbing'], area: { kind: 'all' }, emails: [] });
    const raised = await svc.createSnag(admin, { unitId: 'A-01-101', room: 'Bath', discipline: 'plumbing', rawText: 'Leak under the sink' });
    expect(raised.ok).toBe(true);
    const propBefore = await confluence.getPageProperty(typeA.pageId, BOOK_PROPERTY_KEY);
    await editRooms(confluence, typeA.pageId, roomsOf('A').filter((r) => r !== 'Bath'));
    const c = await book.checkBook(admin);
    const a = await book.applyBookChanges(admin, { pageId: typeA.pageId, version: c.ok ? c.data.pages[0].version : 0, decisions: [{ kind: 'remove', room: 'Bath', accept: true }] });
    expect(!a.ok && a.error.message).toMatch(/^Bath has 1 punch item: HL-\d+\. Keep the room, or move them first\.$/);
    expect((await store.getSettings()).property!.layouts[0].rooms).toContain('Bath');
    expect(await confluence.getPageProperty(typeA.pageId, BOOK_PROPERTY_KEY)).toEqual(propBefore);
  });

  it('the page changed again after Check: Apply refuses and asks to check again', async () => {
    const { book, confluence, store, typeA } = await written();
    await editRooms(confluence, typeA.pageId, [...roomsOf('A'), 'Study']);
    const c = await book.checkBook(admin);
    await editRooms(confluence, typeA.pageId, [...roomsOf('A'), 'Study', 'Laundry']);
    const a = await book.applyBookChanges(admin, { pageId: typeA.pageId, version: c.ok ? c.data.pages[0].version : 0, decisions: [{ kind: 'add', room: 'Study', accept: true }] });
    expect(a).toMatchObject({ ok: false, error: { code: 'CONFLICT', message: 'The page changed, so check it again.' } });
    expect((await store.getSettings()).property!.layouts[0].rooms).not.toContain('Study');
  });

  it("decisions must match the page's changes exactly, and only a Jira admin applies", async () => {
    const { book, confluence, jira, typeA } = await written();
    await editRooms(confluence, typeA.pageId, [...roomsOf('A'), 'Study']);
    const c = await book.checkBook(admin);
    const version = c.ok ? c.data.pages[0].version : 0;
    const wrong = await book.applyBookChanges(admin, { pageId: typeA.pageId, version, decisions: [{ kind: 'add', room: 'Garage', accept: true }] });
    expect(wrong).toMatchObject({ ok: false, error: { code: 'CONFLICT', message: 'The page changed, so check it again.' } });
    const none = await book.applyBookChanges(admin, { pageId: typeA.pageId, version, decisions: [] });
    expect(none.ok).toBe(false);
    const notOurs = await book.applyBookChanges(admin, { pageId: '1', version, decisions: [{ kind: 'add', room: 'Study', accept: true }] });
    expect(notOurs).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    jira.admins = new Set(['someone-else']);
    expect(await book.applyBookChanges(admin, { pageId: typeA.pageId, version, decisions: [{ kind: 'add', room: 'Study', accept: true }] })).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
    expect(await book.checkBook(admin)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
  });

  it('a page with a problem (markup in a room, or no rooms) shows the problem and cannot be applied', async () => {
    const { book, confluence, typeA } = await written();
    await editRooms(confluence, typeA.pageId, [...roomsOf('A'), '&lt;script&gt;x&lt;/script&gt;']);
    const c = await book.checkBook(admin);
    expect(c.ok && c.data.pages[0].problems[0]).toMatch(/plain words/);
    const a = await book.applyBookChanges(admin, { pageId: typeA.pageId, version: c.ok ? c.data.pages[0].version : 0, decisions: [] });
    expect(a).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
    expect(!a.ok && a.error.message).toMatch(/plain words/);
    await editRooms(confluence, typeA.pageId, []);
    const empty = await book.checkBook(admin);
    expect(empty.ok && empty.data.pages[0].problems).toEqual(['A unit type needs at least one room.']);
  });
});
