// The property book: pages built from the property, the rooms table read back after a person edits it, and the diff.
import { describe, expect, it } from 'vitest';
import { buildProperty } from '../src/core/property';
import { bookEntries, diffRooms, renderBookPage, roomsOnPage, type UnitTypeFacts } from '../src/core/propertyBook';
import { FakeConfluence } from '../src/service/memory';

function built() {
  const b = buildProperty({ name: 'Maple Court', kind: 'building', floors: 3, unitsPerFloor: 2, rooms: [], layouts: [{ label: 'Type A', rooms: ['Living', 'Bath'], boxes: [{ room: 'Bath', x: 0.5, y: 0.5, w: 0.3, h: 0.3 }] }, { label: 'Type B', rooms: ['Living', 'Kitchen'] }], typeOrder: [0, 1] });
  if (!b.ok) throw new Error(b.error);
  return b;
}
const maple = built();

describe('property book pages', () => {
  it('one page per building and per unit type, plus an index, with titles that carry the property name', () => {
    const e = bookEntries(maple.property, maple.units, { typea: {} }, '2026-12-14T10:00:00.000Z', { key: 'HL', url: 'https://x/browse/HL' });
    expect(e.map((x) => x.title)).toEqual(['Maple Court property book', 'Maple Court: Building', 'Maple Court: Type A', 'Maple Court: Type B']);
    expect(e[2].facts).toEqual({ v: 1, kind: 'unitType', property: 'Maple Court', typeId: 'typea', label: 'Type A', rooms: ['Living', 'Bath'], placed: ['Bath'], drawing: true, units: 3, updatedAt: '2026-12-14T10:00:00.000Z' });
    expect(e[1].facts).toMatchObject({ kind: 'building', floors: 3, unitsPerFloor: 2, units: 6, unitTypes: ['Type A', 'Type B'], projectKey: 'HL' });
    expect(e[0].facts).toMatchObject({ kind: 'index', buildings: 1, units: 6, unitTypes: ['Type A', 'Type B'] });
  });
  it('the rooms table round-trips, and markup in a name is escaped', () => {
    const f = { ...bookEntries(maple.property, maple.units, {}, 'T')[2].facts, rooms: ['Living', 'Bath <b>'] } as UnitTypeFacts;
    const html = renderBookPage(f, []);
    expect(html).not.toContain('<b>');
    expect(html).toContain('Not added yet');
    expect(roomsOnPage(html)).toEqual({ rooms: ['Living', 'Bath <b>'] });
  });
  it('the index links its children and the building page links the Jira project', () => {
    const e = bookEntries(maple.property, maple.units, {}, 'T', { key: 'HL', url: 'https://x/browse/HL?a=1&b=2' });
    expect(renderBookPage(e[0].facts, [{ title: 'Maple Court: Type A', url: 'https://x/wiki/1' }])).toContain('<a href="https://x/wiki/1">Maple Court: Type A</a>');
    expect(renderBookPage(e[1].facts, [])).toContain('<a href="https://x/browse/HL?a=1&amp;b=2">HL</a>');
  });
  it('reads the rooms table after a person edits it in Confluence (extra attributes, a <p> in the cell, an empty row)', () => {
    const edited = '<h2>Rooms</h2><table class="x"><tbody><tr><th><p>Room</p></th><th>On the drawing</th></tr><tr><td><p>Living</p></td><td>No</td></tr><tr><td></td><td></td></tr><tr><td>Study</td><td></td></tr></tbody></table>';
    expect(roomsOnPage(edited)).toEqual({ rooms: ['Living', 'Study'] });
    expect(roomsOnPage('<p>no table</p>')).toEqual({ error: 'The page has no Rooms table.' });
  });
  it('diffRooms lists adds and removes, ignores case and spaces, and refuses markup', () => {
    expect(diffRooms(['Living', 'Bath'], ['living ', 'Bath', 'Study'])).toEqual({ changes: [{ kind: 'add', room: 'Study' }], problems: [] });
    expect(diffRooms(['Living', 'Bath'], ['Living'])).toEqual({ changes: [{ kind: 'remove', room: 'Bath' }], problems: [] });
    expect(diffRooms(['Living'], ['Living', '<script>x</script>']).problems[0]).toMatch(/plain words/);
    expect(diffRooms(['Living'], []).problems).toEqual(['A unit type needs at least one room.']);
  });
});

describe('the fake Confluence', () => {
  it('keeps one property per page and key, versioned, and remembers the parent', async () => {
    const c = new FakeConfluence();
    const parentId = ((await c.createPage('DD', 'Index', '<p/>', 'l')) as { pageId: string }).pageId;
    const id = ((await c.createPage('DD', 'Child', '<p/>', 'l', parentId)) as { pageId: string }).pageId;
    expect(await c.getPageProperty(id, 'k')).toBeUndefined();
    await c.setPageProperty(id, 'k', { a: 1 });
    await c.setPageProperty(id, 'k', { a: 2 });
    expect(await c.getPageProperty(id, 'k')).toMatchObject({ version: 2, value: { a: 2 } });
    expect(c.parents.get(id)).toBe(parentId);
    const copy = new FakeConfluence();
    copy.restore(JSON.parse(JSON.stringify(c.snapshot())));
    expect(await copy.getPageProperty(id, 'k')).toMatchObject({ version: 2 });
    expect(copy.parents.get(id)).toBe(parentId);
    copy.restore({ counter: 1, pages: [] });
    expect(copy.props.size).toBe(0);
  });
});
