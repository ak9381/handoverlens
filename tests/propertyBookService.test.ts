// The property book service: writes the page tree on Run, as the calling Jira admin.
import { describe, expect, it } from 'vitest';
import { FLAT_TYPES } from '../src/core/layout';
import { BOOK_PROPERTY_KEY } from '../src/core/propertyBook';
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

  it('only a Jira admin writes the book, and it needs a property and a space', async () => {
    const { book, jira, store } = await setup();
    jira.admins = new Set(['someone-else']);
    expect(await book.writeBook(admin)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
    jira.admins = undefined;
    const s = await store.getSettings();
    await store.putSettings({ ...s, spaceKey: undefined });
    expect(await book.writeBook(admin)).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: 'Set the Confluence space first.' } });
    await store.putSettings({ ...s, property: undefined });
    expect(await book.writeBook(admin)).toMatchObject({ ok: false, error: { code: 'VALIDATION', message: 'Set up a property first.' } });
  });
});
