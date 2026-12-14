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
/** choices: a flat number found in more than one building, each with its building, for the agent to ask which. */
export type BookChoice = { unitId: string; building: string; unitType: string };
export type BookAnswer = { found: boolean; answer: string; citations: { title: string; url: string; version: number }[]; pendingEdits: { title: string; changes: BookChange[] }[]; hidden: number; choices?: BookChoice[] };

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

type BookUnit = Pick<Unit, 'unitId' | 'flat' | 'typeId' | 'tower'>;
type TypeRead = BookRead & { facts: UnitTypeFacts };
/** Units named in one answer before "and N more". */
const MAX_LISTED = 40;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "101, 102 and 204" as three items; a whole value that is itself a name (a room called "Living and dining") stays one. */
function items(v: string | undefined, known: (x: string) => boolean): string[] {
  if (!v?.trim()) return [];
  if (known(v)) return [v.trim()];
  return v.split(/\s*(?:,|;|&|\band\b)\s*/i).map((x) => x.trim()).filter(Boolean);
}

/**
 * The agent's answer from the pages the user could read, cited to each page and version. Never names a room or unit
 * that is not on a readable page. `unit` may list units ("101, 102") or name a unit type ("Type B", for "which units
 * of Type B have a balcony"); `room` may list rooms. A flat number in more than one building is not guessed: both
 * come back with their building names and the agent asks which.
 */
export function bookAnswer(read: BookRead[], q: { unit?: string; room?: string }, units: BookUnit[], hidden: number): BookAnswer {
  const pendingEdits = read.filter((r) => r.pending.length).map((r) => ({ title: r.page.title, changes: r.pending }));
  const answer = (found: boolean, text: string, cited: BookRead[], choices?: BookChoice[]): BookAnswer => ({
    found,
    answer: text,
    // Each page once, in book order (index, buildings, unit types).
    citations: read.filter((r) => cited.includes(r)).map((r) => ({ title: r.page.title, url: r.page.url, version: r.version })),
    pendingEdits,
    hidden,
    ...(choices ? { choices } : {}),
  });
  const types = read.filter((r): r is TypeRead => r.facts.kind === 'unitType');
  const buildingReads = read.filter((r): r is BookRead & { facts: BuildingFacts } => r.facts.kind === 'building');
  const multi = new Set(units.map((u) => u.tower)).size > 1;
  const buildingOf = (u: BookUnit) => buildingReads.find((r) => r.facts.buildingId === u.tower);
  const buildingName = (u: BookUnit) => buildingOf(u)?.facts.name ?? `Building ${u.tower}`;
  const typeOfUnit = (u: BookUnit) => types.find((r) => r.facts.typeId === u.typeId);
  const typeByLabel = (x: string) => types.find((r) => same(r.facts.label, x));
  // Units of a type, by building when there are several, cut with a count past MAX_LISTED.
  const unitList = (list: BookUnit[]) => {
    const shown = list.slice(0, MAX_LISTED);
    const more = list.length > MAX_LISTED ? ` and ${list.length - MAX_LISTED} more` : '';
    if (!multi) return `${shown.map((u) => u.flat).join(', ')}${more}`;
    const towers = [...new Set(shown.map((u) => u.tower))];
    return `${towers.map((t) => `${buildingName(shown.find((u) => u.tower === t)!)}: ${shown.filter((u) => u.tower === t).map((u) => u.flat).join(', ')}`).join('; ')}${more}`;
  };
  const unitsOfType = (t: TypeRead) => units.filter((u) => u.typeId === t.facts.typeId);
  const knownRoom = (x: string) => types.some((t) => t.facts.rooms.some((r) => same(r, x)));
  const rooms = items(q.room, knownRoom);
  // What each room is for one unit type: "Type A has Bath." or "Type A has no room called Garage."
  const roomLines = (t: TypeRead, solo: boolean) =>
    rooms.map((want) => {
      const room = t.facts.rooms.find((r) => same(r, want));
      return { ok: !!room, text: room ? `${t.facts.label} has ${room}.` : `${t.facts.label} has no room called ${want}${solo ? ' in the property book' : ''}.` };
    });

  if (q.unit?.trim()) {
    const knownUnit = (x: string) => units.some((u) => same(u.unitId, x) || same(u.flat, x)) || !!typeByLabel(x);
    const wanted = items(q.unit, knownUnit);
    const solo = wanted.length === 1 && rooms.length <= 1;
    const parts: { found: boolean; text: string; cited: BookRead[]; choices?: BookChoice[] }[] = wanted.map((want) => {
      const byType = typeByLabel(want);
      if (byType) {
        const lines = roomLines(byType, solo);
        const list = unitsOfType(byType);
        const listed = list.length ? ` Units of ${byType.facts.label}: ${unitList(list)}.` : ` No unit is ${byType.facts.label}.`;
        if (lines.length && !lines.some((l) => l.ok)) return { found: false, text: lines.map((l) => l.text).join(' '), cited: [byType] };
        const head = lines.length ? lines.map((l) => l.text).join(' ') : `${byType.facts.label} rooms: ${byType.facts.rooms.join(', ')}.`;
        return { found: true, text: `${head}${listed}`, cited: [byType] };
      }
      const byId = units.find((u) => same(u.unitId, want));
      const matches = byId ? [byId] : units.filter((u) => same(u.flat, want));
      const known = matches.filter((u) => typeOfUnit(u));
      if (!known.length) return { found: false, text: `Unit ${want} is not in the property book.`, cited: [] };
      if (known.length > 1) {
        const choices = known.map((u) => ({ unitId: u.unitId, building: buildingName(u), unitType: typeOfUnit(u)!.facts.label }));
        const where = choices.map((c) => `${c.building} (${c.unitType})`);
        const joined = where.length === 2 ? where.join(' and ') : `${where.slice(0, -1).join(', ')} and ${where.at(-1)}`;
        return {
          found: true,
          text: `Unit ${want} is in ${known.length} buildings: ${joined}. Which building do you mean?`,
          cited: [...known.flatMap((u) => buildingOf(u) ?? []), ...known.map((u) => typeOfUnit(u)!)],
          choices,
        };
      }
      const u = known[0];
      const t = typeOfUnit(u)!;
      const lines = roomLines(t, solo);
      if (lines.length && !lines.some((l) => l.ok)) return { found: false, text: lines.map((l) => l.text).join(' '), cited: [t] };
      const name = multi && byId ? `Unit ${u.flat} in ${buildingName(u)}` : `Unit ${u.flat}`;
      return { found: true, text: `${name} is ${t.facts.label}. ${lines.map((l) => `${l.text} `).join('')}Rooms: ${t.facts.rooms.join(', ')}.`, cited: [t] };
    });
    const choices = parts.flatMap((p) => p.choices ?? []);
    return answer(parts.some((p) => p.found), parts.map((p) => p.text).join(' '), parts.flatMap((p) => p.cited), choices.length ? choices : undefined);
  }
  if (rooms.length) {
    const parts = rooms.map((want) => {
      const has = types.filter((r) => r.facts.rooms.some((x) => same(x, want)));
      if (!has.length) return { found: false, text: `No unit type has a room called ${want} in the property book.`, cited: [] as BookRead[] };
      const name = has[0].facts.rooms.find((x) => same(x, want))!;
      const where = has.map((t) => {
        const list = unitsOfType(t);
        return list.length ? `${t.facts.label} (${list.length === 1 ? 'unit' : 'units'} ${unitList(list)})` : t.facts.label;
      });
      return { found: true, text: `${name} is in ${where.join(' and ')}.`, cited: has as BookRead[] };
    });
    return answer(parts.some((p) => p.found), parts.map((p) => p.text).join(' '), parts.flatMap((p) => p.cited));
  }
  const index = read.find((r) => r.facts.kind === 'index');
  if (!index || index.facts.kind !== 'index') return answer(false, 'You cannot read the property book.', []);
  const f = index.facts;
  const lines = buildingReads.map((r) => `${f.buildings === 1 ? 'Building' : r.facts.name}: ${plural(r.facts.floors, 'floor')}, ${plural(r.facts.unitsPerFloor, 'unit')} per floor.`);
  const head = `${f.property} has ${plural(f.buildings, 'building')}, ${plural(f.units, 'unit')} and ${plural(f.unitTypes.length, 'unit type')}: ${f.unitTypes.join(', ')}.`;
  return answer(true, [head, ...lines].join(' '), [index, ...buildingReads]);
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
