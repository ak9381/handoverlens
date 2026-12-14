// The demo's property book: the DemoDev setup, Run setup again and Reset write DemoDev Skyline's pages (the tower, its
// unit types and their rooms) through the same writer as an own property, so Rovo answers "what rooms does unit 1204
// have" with a cited page. Same pages every run; a property the user set up is never touched.
import { describe, expect, it } from 'vitest';
import { makeService } from './helpers';
import { PropertyBook } from '../src/service/propertyBook';
import { PropertySetup } from '../src/service/propertySetup';
import { BOOK_LABEL, BOOK_PROPERTY_KEY } from '../src/core/propertyBook';
import { FLAT_TYPES } from '../src/core/layout';

const admin = { accountId: 'akash' };
const TITLES = ['DemoDev Skyline property book', 'DemoDev Skyline: Building', 'DemoDev Skyline: Type A', 'DemoDev Skyline: Type B'];
const roomsOf = (t: 'A' | 'B') => FLAT_TYPES[t].rooms.map((r) => r.room);

async function demoSite() {
  const m = makeService();
  const r = await m.svc.setupDemoDev(admin, { projectKey: 'HL', spaceKey: 'DD' });
  if (!r.ok) throw new Error(JSON.stringify(r));
  const book = new PropertyBook({ store: m.store, jira: m.jira, confluence: m.confluence });
  const bookPages = () => [...m.confluence.pages.values()].filter((p) => p.label === BOOK_LABEL);
  return { ...m, setup: r.data, book, bookPages };
}

describe('the demo property book', () => {
  it('the demo setup writes it: the tower, Types A and B with their rooms, each page with its facts', async () => {
    const { setup, store, confluence, bookPages } = await demoSite();
    expect(setup.steps.find((x) => x.label === 'Property book')).toEqual({ label: 'Property book', ok: true, detail: '4 pages in DD: the tower, its unit types and their rooms' });
    const s = await store.getSettings();
    expect(s.book?.demo).toBe(true);
    expect(s.book?.pages.map((p) => p.title)).toEqual(TITLES);
    expect(bookPages().map((p) => p.title).sort()).toEqual([...TITLES].sort());
    const typeB = s.book!.pages.find((p) => p.key === 'B')!;
    expect((await confluence.getPageProperty(typeB.pageId, BOOK_PROPERTY_KEY))?.value).toMatchObject({ kind: 'unitType', property: 'DemoDev Skyline', typeId: 'B', label: 'Type B', rooms: roomsOf('B'), units: 40 });
    const tower = s.book!.pages.find((p) => p.kind === 'building')!;
    expect((await confluence.getPageProperty(tower.pageId, BOOK_PROPERTY_KEY))?.value).toMatchObject({ name: 'Tower A', floors: 20, unitsPerFloor: 4, units: 80, unitTypes: ['Type A', 'Type B'], projectKey: 'HL' });
  });

  it('Rovo reads unit 1204: Type B and its rooms, cited to the Type B page and version', async () => {
    const { book } = await demoSite();
    const r = await book.readBook(admin, { unit: '1204' });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.data).toMatchObject({ found: true, answer: `Unit 1204 is Type B. Rooms: ${roomsOf('B').join(', ')}.`, citations: [{ title: 'DemoDev Skyline: Type B', url: expect.stringMatching(/^https:\/\//), version: expect.any(Number) }], pendingEdits: [] });
  });

  it('Run setup again and Reset rewrite the same pages, never new ones; Reset puts an edited Rooms table back', async () => {
    const { svc, store, confluence, book, bookPages } = await demoSite();
    const ids = (await store.getSettings()).book!.pages.map((p) => p.pageId);
    const again = await svc.setupDemoDev(admin, { projectKey: 'HL', spaceKey: 'DD' });
    expect(again.ok && again.data.steps.find((x) => x.label === 'Property book')?.ok).toBe(true);
    expect((await store.getSettings()).book!.pages.map((p) => p.pageId)).toEqual(ids);
    expect(bookPages()).toHaveLength(4);

    // Someone adds a Study to the Type B page: listed as a pending edit, never applied to the demo.
    const typeB = (await store.getSettings()).book!.pages.find((p) => p.key === 'B')!;
    const page = confluence.pages.get(typeB.pageId)!;
    await confluence.updatePage(typeB.pageId, page.title, page.body.replace(/<\/tbody><\/table>$/, '<tr><td>Study</td><td>No</td></tr></tbody></table>'));
    const edited = await book.readBook(admin, { unit: '1204' });
    expect(edited.ok && edited.data.pendingEdits).toEqual([{ title: 'DemoDev Skyline: Type B', changes: [{ kind: 'add', room: 'Study' }] }]);
    const check = await book.checkBook(admin);
    expect(check.ok && check.data.pages.map((p) => p.changes)).toEqual([[{ kind: 'add', room: 'Study' }]]);
    const apply = await book.applyBookChanges(admin, { pageId: typeB.pageId, version: confluence.pages.get(typeB.pageId)!.version, decisions: [{ kind: 'add', room: 'Study', accept: true }] });
    expect(!apply.ok && apply.error.message).toBe("The demo's rooms come from its drawing and can't change. Reset the demo to put its pages back.");

    expect((await svc.resetDemo(admin)).ok).toBe(true);
    expect((await store.getSettings()).book!.pages.map((p) => p.pageId)).toEqual(ids);
    expect(bookPages()).toHaveLength(4);
    const back = await book.readBook(admin, { unit: '1204' });
    expect(back.ok && back.data.pendingEdits).toEqual([]);
  });

  it('a site that loaded the demo before the book existed gets it from Run setup again', async () => {
    const m = makeService();
    expect((await m.svc.seedDemo(admin, {})).ok).toBe(true);
    expect((await m.store.getSettings()).book).toBeUndefined();
    const r = await m.svc.setupDemoDev(admin, { projectKey: 'HL', spaceKey: 'DD' });
    expect(r.ok && r.data.steps.find((x) => x.label === 'Demo data')?.detail).toBe('already loaded');
    expect(r.ok && r.data.steps.find((x) => x.label === 'Property book')?.ok).toBe(true);
    expect((await m.store.getSettings()).book?.pages).toHaveLength(4);
  });

  it("a property the user set up is never touched: its own book replaces the demo's, and the demo coming back leaves its pages alone", async () => {
    const { svc, store, confluence, jira, book } = await demoSite();
    const ps = new PropertySetup({ store, jira, confluence });
    expect((await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms: ['Living', 'Bath'] } })).ok).toBe(true);
    // The demo's book is not the own property's: Rovo says there is none until the admin writes it.
    expect((await store.getSettings()).book).toBeUndefined();
    expect((await book.writeDemoBook(admin)).ok).toBe(false);
    const own = await book.writeBook(admin);
    if (!own.ok) throw new Error(JSON.stringify(own));
    expect(own.data.pages.map((p) => p.title)).toEqual(['Maple Court property book', 'Maple Court: Building', 'Maple Court: Standard']);
    const ownBodies = own.data.pages.map((p) => [p.pageId, confluence.pages.get(p.pageId)!.body, confluence.pages.get(p.pageId)!.version]);

    // Bring the demo back: the demo's pages are rewritten, Maple Court's are not.
    expect((await ps.clearProperty(admin, { confirmName: 'Maple Court' })).ok).toBe(true);
    const back = await svc.setupDemoDev(admin, { projectKey: 'HL', spaceKey: 'DD' });
    expect(back.ok && back.data.steps.find((x) => x.label === 'Property book')?.ok).toBe(true);
    const s = await store.getSettings();
    expect(s.book?.pages.map((p) => p.title)).toEqual(TITLES);
    for (const [id, body, version] of ownBodies) expect([id, confluence.pages.get(id as string)!.body, confluence.pages.get(id as string)!.version]).toEqual([id, body, version]);
    expect((await book.readBook(admin, { unit: '1204' })).ok).toBe(true);
  });
});
