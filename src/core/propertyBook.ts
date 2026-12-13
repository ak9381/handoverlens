// The property book: Confluence pages people read and edit, with the same facts in a content property the Rovo
// agent reads. Types and constants shared by the service, the UI and the agent. Pure TypeScript, no Forge imports.
import { parse, type HTMLElement } from 'node-html-parser';
import { parseLayoutTypes, type Property, type PropertyKind } from './property';
import type { Unit } from './types';

export const BOOK_PROPERTY_KEY = 'smartsnagfix.property';
export const BOOK_LABEL = 'smartsnagfix-property-book';

export type IndexFacts = { v: 1; kind: 'index'; property: string; propertyKind: PropertyKind; buildings: number; units: number; unitTypes: string[] };
export type BuildingFacts = { v: 1; kind: 'building'; property: string; buildingId: string; name: string; floors: number; unitsPerFloor: number; units: number; unitTypes: string[]; projectKey?: string; projectUrl?: string };
export type UnitTypeFacts = { v: 1; kind: 'unitType'; property: string; typeId: string; label: string; rooms: string[]; placed: string[]; drawing: boolean; units: number; updatedAt: string; updatedBy?: string };
export type BookFacts = IndexFacts | BuildingFacts | UnitTypeFacts;

/** key: 'index', the building id, or the typeId. */
export type BookPage = { pageId: string; title: string; url: string; kind: BookFacts['kind']; key: string };
export type BookChange = { kind: 'add' | 'remove'; room: string };
export type BookPageChanges = { pageId: string; title: string; url: string; version: number; typeId: string; changes: BookChange[]; problems: string[] };
export type BookAnswer = { found: boolean; answer: string; citations: { title: string; url: string; version: number }[]; pendingEdits: { title: string; changes: BookChange[] }[]; hidden: number };

export type BookEntry = { key: string; kind: BookFacts['kind']; title: string; facts: BookFacts };

const homes = (units: Unit[]) => units.filter((u) => u.typeId !== 'common');

/** The pages of the book: the index, then each building, then each unit type in layout order (common areas are not a type). */
export function bookEntries(p: Property, units: Unit[], plans: Record<string, unknown>, now: string, project?: { key: string; url: string }): BookEntry[] {
  const all = homes(units);
  const labelsOf = (list: Unit[]) => p.layouts.filter((l) => list.some((u) => u.typeId === l.id)).map((l) => l.label);
  const index: IndexFacts = { v: 1, kind: 'index', property: p.name, propertyKind: p.kind, buildings: p.buildings.length, units: all.length, unitTypes: p.layouts.map((l) => l.label) };
  const buildings = p.buildings.map((b): BookEntry => {
    const mine = all.filter((u) => u.tower === b.id);
    const facts: BuildingFacts = { v: 1, kind: 'building', property: p.name, buildingId: b.id, name: b.name, floors: b.floors, unitsPerFloor: b.unitsPerFloor, units: mine.length, unitTypes: labelsOf(mine), ...(project ? { projectKey: project.key, projectUrl: project.url } : {}) };
    // One building shares the property's name, so its title says "Building" rather than the name twice.
    return { key: b.id, kind: 'building', title: `${p.name}: ${p.buildings.length === 1 ? 'Building' : b.name}`, facts };
  });
  const types = p.layouts.map((l): BookEntry => {
    const facts: UnitTypeFacts = { v: 1, kind: 'unitType', property: p.name, typeId: l.id, label: l.label, rooms: l.rooms, placed: l.rooms.filter((r) => l.boxes?.some((b) => b.room === r)), drawing: l.id in plans, units: all.filter((u) => u.typeId === l.id).length, updatedAt: now };
    return { key: l.id, kind: 'unitType', title: `${p.name}: ${l.label}`, facts };
  });
  return [{ key: 'index', kind: 'index', title: `${p.name} property book`, facts: index }, ...buildings, ...types];
}

const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const link = (url: string, text: string) => `<a href="${esc(url)}">${esc(text)}</a>`;
// Cells arrive escaped (a cell may hold a link).
const factsTable = (rows: [string, string][]) => `<table><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</tbody></table>`;
const INTRO = '<p><em>SmartSnagFix and its agent read the facts on this page. Edit the Rooms table if a room is wrong; a Jira admin accepts each change in SmartSnagFix (Settings, Property book).</em></p>';
const HOLDS: Record<BookFacts['kind'], string> = { index: 'The list of pages', building: 'Floors, units and unit types', unitType: 'Rooms of this unit type' };

/** A page of the book in Confluence storage format, every value escaped. children: the index's child pages. */
export function renderBookPage(f: BookFacts, children: { title: string; url: string; kind?: BookFacts['kind'] }[]): string {
  if (f.kind === 'index') {
    const rows = children.map((c) => `<tr><td>${link(c.url, c.title)}</td><td>${HOLDS[c.kind ?? 'unitType']}</td></tr>`).join('');
    return `${INTRO}${factsTable([['Property', esc(f.property)], ['Buildings', String(f.buildings)], ['Units', String(f.units)], ['Unit types', esc(f.unitTypes.join(', '))]])}<h2>Pages</h2><table><tbody><tr><th>Page</th><th>What it holds</th></tr>${rows}</tbody></table>`;
  }
  if (f.kind === 'building') {
    const project = f.projectUrl ? link(f.projectUrl, f.projectKey ?? 'Jira project') : 'Not set';
    return `${INTRO}${factsTable([['Floors', String(f.floors)], ['Units per floor', String(f.unitsPerFloor)], ['Units', String(f.units)], ['Unit types', esc(f.unitTypes.join(', '))], ['Jira project', project]])}`;
  }
  const rooms = f.rooms.map((r) => `<tr><td>${esc(r)}</td><td>${f.placed.includes(r) ? 'Yes' : 'No'}</td></tr>`).join('');
  return `${INTRO}${factsTable([['Units of this type', String(f.units)], ['Drawing', f.drawing ? 'On file in SmartSnagFix' : 'Not added yet']])}<h2>Rooms</h2><table><tbody><tr><th>Room</th><th>On the drawing</th></tr>${rooms}</tbody></table>`;
}

const cellText = (el: HTMLElement) => el.text.replace(/\s+/g, ' ').trim();

/** The rooms in a unit type page's Rooms table, read the way a person left it (Confluence may add or strip attributes). */
export function roomsOnPage(html: string): { rooms: string[] } | { error: string } {
  for (const t of parse(html || '').querySelectorAll('table')) {
    const rows = t.querySelectorAll('tr');
    const first = rows[0]?.querySelectorAll('th,td')[0];
    if (!first || cellText(first).toLowerCase() !== 'room') continue;
    const rooms = rows.slice(1).map((r) => r.querySelectorAll('td,th')[0]).filter((c): c is HTMLElement => !!c).map(cellText).filter(Boolean);
    return { rooms };
  }
  return { error: 'The page has no Rooms table.' };
}

/** One page of the book as the asking user read it: its facts, version, and Rooms table edits nobody accepted yet. */
export type BookRead = { page: BookPage; version: number; facts: BookFacts; pending: BookChange[] };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The agent's answer from the pages the user could read, cited to each page and version. Never names a room or unit
 * that is not on a readable page. shortcut: answers one unit and one room per call, enough for the demo questions;
 * add floors or counts when someone asks for them. A flat number shared by two buildings takes the first match.
 */
export function bookAnswer(read: BookRead[], q: { unit?: string; room?: string }, units: Pick<Unit, 'unitId' | 'flat' | 'typeId' | 'tower'>[], hidden: number): BookAnswer {
  const cite = (r: BookRead) => ({ title: r.page.title, url: r.page.url, version: r.version });
  const pendingEdits = read.filter((r) => r.pending.length).map((r) => ({ title: r.page.title, changes: r.pending }));
  const answer = (found: boolean, text: string, cited: BookRead[]): BookAnswer => ({ found, answer: text, citations: cited.map(cite), pendingEdits, hidden });
  const types = read.filter((r): r is BookRead & { facts: UnitTypeFacts } => r.facts.kind === 'unitType');
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (q.unit) {
    const want = q.unit;
    const u = units.find((x) => same(x.unitId, want)) ?? units.find((x) => same(x.flat, want));
    const t = u && types.find((r) => r.facts.typeId === u.typeId);
    if (!u || !t) return answer(false, `Unit ${want} is not in the property book.`, []);
    const label = t.facts.label;
    const room = q.room ? t.facts.rooms.find((r) => same(r, q.room!)) : undefined;
    if (q.room && !room) return answer(false, `${label} has no room called ${q.room} in the property book.`, [t]);
    return answer(true, `Unit ${u.flat} is ${label}. ${room ? `${label} has ${room}. ` : ''}Rooms: ${t.facts.rooms.join(', ')}.`, [t]);
  }
  if (q.room) {
    const want = q.room;
    const has = types.filter((r) => r.facts.rooms.some((x) => same(x, want)));
    if (!has.length) return answer(false, `No unit type has a room called ${want} in the property book.`, []);
    const name = has[0].facts.rooms.find((x) => same(x, want))!;
    return answer(true, `${name} is in ${has.map((r) => r.facts.label).join(' and ')}.`, has);
  }
  const index = read.find((r) => r.facts.kind === 'index');
  if (!index || index.facts.kind !== 'index') return answer(false, 'You cannot read the property book.', []);
  const f = index.facts;
  const buildings = read.filter((r) => r.facts.kind === 'building');
  const lines = buildings.map((r) => {
    const b = r.facts as BuildingFacts;
    return `${f.buildings === 1 ? 'Building' : b.name}: ${plural(b.floors, 'floor')}, ${plural(b.unitsPerFloor, 'unit')} per floor.`;
  });
  const head = `${f.property} has ${plural(f.buildings, 'building')}, ${plural(f.units, 'unit')} and ${plural(f.unitTypes.length, 'unit type')}: ${f.unitTypes.join(', ')}.`;
  return answer(true, [head, ...lines].join(' '), [index, ...buildings]);
}

/** What a person changed in a Rooms table against the accepted rooms. Case and spaces don't count as a change. */
export function diffRooms(accepted: string[], onPage: string[]): { changes: BookChange[]; problems: string[] } {
  if (!onPage.length) return { changes: [], problems: ['A unit type needs at least one room.'] };
  const parsed = parseLayoutTypes([{ name: 'Rooms', rooms: onPage }]);
  if (!parsed.ok) return { changes: [], problems: [parsed.error.replace(' in Rooms', '').replace(/^Rooms has/, 'The page has')] };
  const key = (s: string) => s.toLowerCase().trim();
  const page = parsed.types[0].rooms;
  const had = new Set(accepted.map(key));
  const now = new Set(page.map(key));
  return {
    changes: [...page.filter((r) => !had.has(key(r))).map((room): BookChange => ({ kind: 'add', room })), ...accepted.filter((r) => !now.has(key(r))).map((room): BookChange => ({ kind: 'remove', room }))],
    problems: [],
  };
}
