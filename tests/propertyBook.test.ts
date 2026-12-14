// The property book: pages built from the property, the rooms table read back after a person edits it, and the diff.
import { describe, expect, it } from 'vitest';
import { buildProperty } from '../src/core/property';
import { FLAT_TYPES } from '../src/core/layout';
import { bookAnswer, bookEntries, diffRooms, renderBookPage, roomsOnPage, type BookRead, type UnitTypeFacts } from '../src/core/propertyBook';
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

describe('the agent\'s answer from the book', () => {
  const roomsA = FLAT_TYPES.A.rooms.map((r) => r.room);
  const b = buildProperty({ name: 'Maple Court', kind: 'building', floors: 3, unitsPerFloor: 2, rooms: [], typeOrder: [0, 1], layouts: [{ label: 'Type A', rooms: roomsA }, { label: 'Type B', rooms: FLAT_TYPES.B.rooms.map((r) => r.room) }] });
  if (!b.ok) throw new Error(b.error);
  const typeAUrl = 'https://x/wiki/pages/3';
  const reads: BookRead[] = bookEntries(b.property, b.units, {}, 'T').map((e, i) => ({ page: { pageId: String(i), title: e.title, url: i === 2 ? typeAUrl : `https://x/wiki/pages/${i}`, kind: e.kind, key: e.key }, version: i === 2 ? 3 : 1, facts: e.facts, pending: [] }));
  const units = [{ unitId: 'A-03-304', flat: '304', typeId: 'typea', tower: 'A' }];

  it('unit 304 and Bath: the answer names the unit type and the room, cited to that page and version', () => {
    const a = bookAnswer(reads, { unit: '304', room: 'bath' }, units, 0);
    expect(a.found).toBe(true);
    expect(a.answer).toBe('Unit 304 is Type A. Type A has Bath. Rooms: Balcony, Kitchen, Living, Bath, Bedroom 1, Bedroom 2.');
    expect(a.citations).toEqual([{ title: 'Maple Court: Type A', url: typeAUrl, version: 3 }]);
    expect(bookAnswer(reads, { unit: 'a-03-304' }, units, 0).found).toBe(true);
  });
  it('a unit or room that is not in the book is "not in the property book", with no rooms made up', () => {
    expect(bookAnswer(reads, { unit: '999' }, units, 0)).toMatchObject({ found: false, answer: 'Unit 999 is not in the property book.', citations: [] });
    const g = bookAnswer(reads, { unit: '304', room: 'Garage' }, units, 0);
    expect(g).toMatchObject({ found: false, answer: 'Type A has no room called Garage in the property book.' });
    expect(g.answer).not.toContain('Rooms:');
    expect(bookAnswer(reads.filter((r) => r.page.key !== 'typea'), { unit: '304' }, units, 1)).toMatchObject({ found: false, answer: 'Unit 304 is not in the property book.', hidden: 1 });
  });
  it('a room with no unit: which unit types have it', () => {
    expect(bookAnswer(reads, { room: 'living' }, units, 0)).toMatchObject({ found: true, answer: 'Living is in Type A (unit 304) and Type B.' });
    expect(bookAnswer(reads, { room: 'Master bath' }, units, 0).citations.map((c) => c.title)).toEqual(['Maple Court: Type B']);
    expect(bookAnswer(reads, { room: 'Garage' }, units, 0)).toMatchObject({ found: false, answer: 'No unit type has a room called Garage in the property book.' });
  });
  it('edits people made on the page but nobody accepted yet are reported, so the agent never misses them', () => {
    const edited = reads.map((r) => (r.page.key === 'typea' ? { ...r, pending: [{ kind: 'add' as const, room: 'Study' }] } : r));
    const a = bookAnswer(edited, { unit: '304' }, units, 0);
    expect(a.pendingEdits).toEqual([{ title: 'Maple Court: Type A', changes: [{ kind: 'add', room: 'Study' }] }]);
    expect(bookAnswer(edited, {}, units, 0).pendingEdits).toHaveLength(1);
  });
  it('no question: a summary of the property, cited to the index and building pages', () => {
    const a = bookAnswer(reads, {}, units, 0);
    expect(a.found).toBe(true);
    expect(a.answer).toBe('Maple Court has 1 building, 6 units and 2 unit types: Type A, Type B. Building: 3 floors, 2 units per floor.');
    expect(a.citations.map((c) => c.title)).toEqual(['Maple Court property book', 'Maple Court: Building']);
    expect(bookAnswer([], {}, units, 4)).toMatchObject({ found: false, hidden: 4 });
  });
});

describe('several units and rooms in one call, and a flat number in two buildings', () => {
  const book = (spec: Parameters<typeof buildProperty>[0]) => {
    const b = buildProperty(spec);
    if (!b.ok) throw new Error(b.error);
    const reads: BookRead[] = bookEntries(b.property, b.units, {}, 'T').map((e, i) => ({ page: { pageId: String(i), title: e.title, url: `https://x/wiki/pages/${i}`, kind: e.kind, key: e.key }, version: 1, facts: e.facts, pending: [] }));
    return { reads, units: b.units };
  };
  const layouts = [{ label: 'Type A', rooms: ['Living', 'Bath'] }, { label: 'Type B', rooms: ['Living', 'Kitchen', 'Balcony'] }];
  const one = book({ name: 'Maple Court', kind: 'building', floors: 3, unitsPerFloor: 2, rooms: [], typeOrder: [0, 1], layouts });
  const two = book({ name: 'Cedar Park', kind: 'building', buildings: 2, floors: 2, unitsPerFloor: 2, rooms: [], typeOrder: [0, 1], layouts });

  it('a list of units: each unit answered, each type page cited once', () => {
    const a = bookAnswer(one.reads, { unit: '101, 102 and 999' }, one.units, 0);
    expect(a.found).toBe(true);
    expect(a.answer).toBe('Unit 101 is Type A. Rooms: Living, Bath. Unit 102 is Type B. Rooms: Living, Kitchen, Balcony. Unit 999 is not in the property book.');
    expect(a.citations.map((c) => c.title)).toEqual(['Maple Court: Type A', 'Maple Court: Type B']);
  });

  it('which units of Type B have a balcony: the type has it, and its units are listed', () => {
    const a = bookAnswer(one.reads, { unit: 'Type B', room: 'balcony' }, one.units, 0);
    expect(a).toMatchObject({ found: true, answer: 'Type B has Balcony. Units of Type B: 102, 202, 302.' });
    expect(a.citations.map((c) => c.title)).toEqual(['Maple Court: Type B']);
    expect(bookAnswer(one.reads, { unit: 'type a', room: 'Balcony' }, one.units, 0)).toMatchObject({ found: false, answer: 'Type A has no room called Balcony in the property book.' });
  });

  it('which units have a balcony: the types that have it, with their units', () => {
    expect(bookAnswer(one.reads, { room: 'Balcony' }, one.units, 0).answer).toBe('Balcony is in Type B (units 102, 202, 302).');
  });

  it('several rooms for several units: each room answered for each unit', () => {
    const a = bookAnswer(one.reads, { unit: '101, 102', room: 'Bath, Balcony' }, one.units, 0);
    expect(a.found).toBe(true);
    expect(a.answer).toBe('Unit 101 is Type A. Type A has Bath. Type A has no room called Balcony. Rooms: Living, Bath. Unit 102 is Type B. Type B has no room called Bath. Type B has Balcony. Rooms: Living, Kitchen, Balcony.');
  });

  it('a flat number in two buildings: both are returned with their building names, and the agent asks which', () => {
    const a = bookAnswer(two.reads, { unit: '101' }, two.units, 0);
    expect(a.found).toBe(true);
    expect(a.answer).toBe('Unit 101 is in 2 buildings: Building A (Type A) and Building B (Type A). Which building do you mean?');
    expect(a.choices).toEqual([{ unitId: 'A-01-101', building: 'Building A', unitType: 'Type A' }, { unitId: 'B-01-101', building: 'Building B', unitType: 'Type A' }]);
    expect(a.citations.map((c) => c.title)).toEqual(['Cedar Park: Building A', 'Cedar Park: Building B', 'Cedar Park: Type A']);
    expect(bookAnswer(two.reads, { unit: 'B-01-101' }, two.units, 0)).toMatchObject({ found: true, answer: 'Unit 101 in Building B is Type A. Rooms: Living, Bath.' });
    expect(bookAnswer(two.reads, { unit: 'B-01-101' }, two.units, 0).choices).toBeUndefined();
  });

  it('a unit type list across buildings names the building of each unit', () => {
    expect(bookAnswer(two.reads, { unit: 'Type B' }, two.units, 0).answer).toBe('Type B rooms: Living, Kitchen, Balcony. Units of Type B: Building A: 102, 202; Building B: 102, 202.');
  });

  it('a long list is cut with a count, never silently', () => {
    const big = book({ name: 'Tall', kind: 'building', floors: 60, unitsPerFloor: 2, rooms: [], typeOrder: [0, 1], layouts });
    expect(bookAnswer(big.reads, { room: 'Balcony' }, big.units, 0).answer).toMatch(/^Balcony is in Type B \(units 102, 202, .*, 4002 and 20 more\)\.$/);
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
