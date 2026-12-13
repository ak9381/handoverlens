# Property Book Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A judge goes from a fresh install to their own building (sample or uploaded drawings, rooms placed on the plan, punch items from a CSV) in about 3 minutes, and the facts the Rovo agent uses about that building live on Confluence pages people read, edit and a person accepts.

**Architecture:** Room boxes (fractions of the plan image) join the existing `Layout` in `src/core/property.ts`; sample drawings are the existing DemoDev SVG plans rasterized in the browser and saved through the existing `savePlanImage`. A new pure module `src/core/propertyBook.ts` builds, renders and diffs the pages; a new service `src/service/propertyBook.ts` writes the page tree, stores the facts in the `smartsnagfix.property` content property (Confluence v2 API, existing scopes), lets an admin accept or reject table edits, and answers a new read-only Rovo action as the asking user. CSV punch items go through the existing `HandoverService.createSnag`, so routing, lanes, the frozen raw text and the close gate are unchanged.

**Tech Stack:** TypeScript strict, Forge (Custom UI React, resolvers, Rovo `action`), Confluence REST v2, Vitest, Playwright (mock mode e2e), `node-html-parser` (already a dependency).

**Spec:** `docs/superpowers/specs/2026-12-14-property-book-design.md`

## Global Constraints

- TypeScript strict. No `any` without a one-line comment saying why.
- Logic in `src/core` has no Forge imports and has Vitest tests in `tests/`. Forge code in `src/forge` and `index.ts` stays a thin adapter.
- Least privilege. No new scopes. Verified against Confluence's v2 OpenAPI (13 Dec): `GET /pages/{id}/properties` (with a `key` filter) needs `read:page:confluence`; `POST` and `PUT /pages/{id}/properties/{property-id}` need `read:page:confluence` + `write:page:confluence`. Both are already in `manifest.yml`. Use v2 endpoints only (the classic `/rest/api/content/{id}/property` would need `write:confluence-props`, which we do not have). No page attachments (would need `write:confluence-file`).
- Manifest change is one new `action` and one new `function` only: a plain `forge deploy`, no `forge install --upgrade` for judges.
- The Rovo action is `actionVerb: GET`, reads Confluence as the asking user (`ForgeConfluence('user')`), takes the caller only from the action context's `accountId`, and never uses an input for authorization.
- Validate every resolver and action input on the server (type, length, plain words, known unit, known room).
- Raw input is frozen: a CSV description becomes the punch item's `rawText` exactly as the cell reads (after the CSV parser's own trim); nothing rewrites it.
- Page edits change nothing until a Jira admin presses Apply on the change list. Every apply re-checks the page version.
- No new npm dependencies (app or UI).
- The 3D tower look does not change: do not edit `Tower3D.tsx`, `Building.tsx` 3D code, `colors.ts` or `webgl.ts`.
- Fictional data only. Never write the banned builder name listed in `docs/private/banned-names.txt`; run `scripts/check-banned.sh` before every commit. Test data uses "Maple Court" and DemoDev names.
- US English. No em dash or en dash anywhere in UI copy, page text, agent prompt or commit messages.
- Owner's UI ban list: no gradients, no Lucide-style icons (only `static/building/src/icons.tsx`; a new icon follows its 20 px grid, 1.5 px square-end pen), no pure white (`#fff`) surfaces, no shadows, no glass or blur, no emoji, no three cards in a row, no check-mark bullet lists, no soft large radius on everything. Use the existing tokens and classes in `styles.css` (`hl-btn`, `hl-msg`, `hl-field`, `hl-runlist`, `hl-chips`, `hl-onboard-card`).
- Visual first: one short sentence per card, details on tap.
- `forge lint` passes before any deploy. Workers never deploy; the main session does.
- Budget: 2 days (14 and 15 Dec). Production freeze 16 Dec. The DemoDev loader stays as the second path and must keep passing `e2e/shots.mjs` and `e2e/property.mjs`.
- Base commit for every track: `<BASE_SHA>` = the head of `feat/ux-proof-first` after fix round 1 merges (the main session fills it in), plus Task 1 below.

## Review Focus

1. **A person deletes a room on the page that still has punch items.** Expect: Apply refuses, names the items (for example "Bath has 2 punch items: HL-4, HL-7"), and nothing changes. Test in Task 5.
2. **The page changed again between "Check page changes" and Apply** (someone else edited, or the same person twice). Expect: CONFLICT "The page changed. Check again.", nothing applied. Test in Task 5.
3. **A real-world CSV**: Excel BOM, CRLF, quoted commas, columns in another order or case, trade written as "HVAC" or "Finishes", room written "bath" for "Bath", trailing blank lines. Expect: those rows import; unknown unit, unknown room, unknown trade and too-short text are listed by row number with the reason; a file with no good rows creates nothing. Test in Task 12.
4. **Run pressed twice, or Back then Create again.** Expect: no duplicate pages; the same page ids are updated and the property rewritten. Test in Task 4.
5. **The agent is asked about a unit or room that does not exist, or the user cannot read a page.** Expect: `found: false` with "not in the property book", never invented rooms; unreadable pages are left out and counted (`hidden`). Test in Task 6.

---

## Tracks and file ownership

Task 1 runs first on the integration branch (one worker or the main session), then three tracks fork from that commit, each in its own worktree. Task 15 runs in the main session after all three merge.

| Track | Tasks | Owns (create or modify) |
|---|---|---|
| Base | 1 | `src/core/property.ts`, `src/seed/demoPlan.ts`, `src/service/propertySetup.ts` (createProperty return only), `src/core/propertyBook.ts` (types only), `tests/roomBoxes.test.ts` |
| A: book, service, Rovo | 2 to 7 | `src/core/propertyBook.ts` (functions), `src/service/ports.ts`, `src/service/propertySetup.ts` (`summary()` only), `src/service/memory.ts`, `src/forge/confluence.ts`, `src/service/propertyBook.ts` (new), `src/index.ts`, `static/building/src/mock.ts`, `manifest.yml`, `resource/agent/prompts/agent.txt`, `tests/propertyBook.test.ts` (new), `tests/propertyBookService.test.ts` (new), `tests/adapters.test.ts` |
| B: wizard UI | 8 to 11 | `static/building/src/roomBoxMath.ts` (new), `static/building/src/RoomBoxes.tsx` (new), `static/building/src/PropertyBook.tsx` (new), `static/building/src/Setup.tsx`, `static/building/src/Settings.tsx`, `static/building/src/FlatPlan.tsx`, `static/building/src/photo.ts`, `static/building/src/styles.css`, `static/building/src/icons.tsx`, `tests/uiRoomBoxes.test.ts` (new), `e2e/book.mjs` (new) |
| C: CSV import | 12 to 14 | `src/core/punchCsv.ts` (new), `src/service/service.ts` (one new method), `static/building/src/PunchImport.tsx` (new), `tests/punchCsv.test.ts` (new), `tests/punchImport.test.ts` (new) |
| Main | 15 | `src/index.ts` (one resolver line), `static/building/src/Setup.tsx` (mount PunchImport), `e2e/book.mjs` (extend), `README.md`, `docs/planning/progress.md`, `docs/decisions.md` |

Shared interfaces between tracks (all fixed by Task 1 or by the Interfaces blocks below):
- B calls A's resolvers by name: `writePropertyBook`, `checkPropertyBook`, `applyBookChanges`, `readPropertyBook`. B imports only types from `@app/core/propertyBook` (Task 1).
- B calls C's resolver `importPunchItems` only through `PunchImport.tsx`, mounted in Task 15.
- C uses `roomAt`/`boxCenter` from Task 1.
- Merge order: A, then C, then B. B builds against these interfaces from the Task 1 commit, then rebases `feat/book-b` onto the integration branch (A and C merged) before the e2e step of Task 9, because its e2e needs A's resolvers in mock mode. Run `npm test` and `npm run build:ui` after each merge.

Worktrees: `git worktree add ../hl-book-a -b feat/book-a <TASK1_SHA>` (and `-b feat/book-b`, `-b feat/book-c`). Planning docs stay in the `../handoverlens-planning` worktree.

---

### Task 1 (Base): Room boxes on a layout, sample boxes, shared book types

**Files:**
- Modify: `src/core/property.ts` (types near line 6, `PropertySpec.layouts`, `specLayouts`)
- Modify: `src/seed/demoPlan.ts` (next to `demoPlanPoint`)
- Modify: `src/service/propertySetup.ts:89-122` (`createProperty` return value)
- Create: `src/core/propertyBook.ts` (types and constant only)
- Test: `tests/roomBoxes.test.ts`

**Interfaces:**
- Produces (`src/core/property.ts`):
  - `export type RoomBox = { room: string; x: number; y: number; w: number; h: number }` (fractions of the plan image, 0 to 1, top-left origin)
  - `Layout` becomes `{ id: string; label: string; rooms: string[]; boxes?: RoomBox[] }`
  - `PropertySpec.layouts?: { label: string; rooms: string[]; boxes?: RoomBox[] }[]`
  - `export function cleanRoomBoxes(boxes: unknown, rooms: string[]): RoomBox[] | string` (string is the reason)
  - `export function roomAt(boxes: RoomBox[] | undefined, x: number, y: number): string | undefined` (smallest box holding the point)
  - `export function boxCenter(b: RoomBox): { x: number; y: number }`
- Produces (`src/seed/demoPlan.ts`): `export function demoPlanBoxes(typeId: 'A' | 'B'): RoomBox[]`
- Produces (`src/service/propertySetup.ts`): `createProperty` result adds `layouts: Layout[]` (the saved layouts with their ids).
- Produces (`src/core/propertyBook.ts`):
  - `export const BOOK_PROPERTY_KEY = 'smartsnagfix.property'`
  - `export const BOOK_LABEL = 'smartsnagfix-property-book'`
  - `export type IndexFacts = { v: 1; kind: 'index'; property: string; propertyKind: PropertyKind; buildings: number; units: number; unitTypes: string[] }`
  - `export type BuildingFacts = { v: 1; kind: 'building'; property: string; buildingId: string; name: string; floors: number; unitsPerFloor: number; units: number; unitTypes: string[]; projectKey?: string; projectUrl?: string }`
  - `export type UnitTypeFacts = { v: 1; kind: 'unitType'; property: string; typeId: string; label: string; rooms: string[]; placed: string[]; drawing: boolean; units: number; updatedAt: string; updatedBy?: string }`
  - `export type BookFacts = IndexFacts | BuildingFacts | UnitTypeFacts`
  - `export type BookPage = { pageId: string; title: string; url: string; kind: BookFacts['kind']; key: string }` (key: `'index'`, the building id, or the typeId)
  - `export type BookChange = { kind: 'add' | 'remove'; room: string }`
  - `export type BookPageChanges = { pageId: string; title: string; url: string; version: number; typeId: string; changes: BookChange[]; problems: string[] }`
  - `export type BookAnswer = { found: boolean; answer: string; citations: { title: string; url: string; version: number }[]; pendingEdits: { title: string; changes: BookChange[] }[]; hidden: number }`

- [ ] **Step 1: Write the failing tests** in `tests/roomBoxes.test.ts`

```ts
it('cleanRoomBoxes keeps boxes inside the drawing and on a known room', () => {
  const rooms = ['Living', 'Bath'];
  const ok = [{ room: 'Living', x: 0.1, y: 0.1, w: 0.5, h: 0.4 }];
  expect(cleanRoomBoxes(ok, rooms)).toEqual(ok);
  expect(cleanRoomBoxes([{ room: 'Living', x: 0.7, y: 0.1, w: 0.5, h: 0.4 }], rooms)).toMatch(/inside the drawing/);
  expect(cleanRoomBoxes([{ room: 'Garage', x: 0, y: 0, w: 0.2, h: 0.2 }], rooms)).toMatch(/Garage is not a room of this type/);
  expect(cleanRoomBoxes([ok[0], ok[0]], rooms)).toMatch(/Living is placed twice/);
  expect(cleanRoomBoxes([{ room: 'Bath', x: 0, y: 0, w: 0.01, h: 0.2 }], rooms)).toMatch(/too small/);
  expect(cleanRoomBoxes([{ room: 'Bath', x: 'a', y: 0, w: 0.2, h: 0.2 }], rooms)).toMatch(/numbers/);
  expect(cleanRoomBoxes(undefined, rooms)).toEqual([]);
});
it('roomAt picks the smallest box that holds the point, and nothing outside every box', () => {
  const boxes = [{ room: 'Living', x: 0, y: 0, w: 1, h: 1 }, { room: 'Bath', x: 0.6, y: 0.6, w: 0.3, h: 0.3 }];
  expect(roomAt(boxes, 0.7, 0.7)).toBe('Bath');
  expect(roomAt(boxes, 0.2, 0.2)).toBe('Living');
  expect(roomAt([boxes[1]], 0.1, 0.1)).toBeUndefined();
  expect(roomAt(undefined, 0.5, 0.5)).toBeUndefined();
});
it('the sample boxes sit exactly on the drawn rooms of Type A and Type B', () => {
  for (const t of ['A', 'B'] as const) {
    const boxes = demoPlanBoxes(t);
    expect(boxes.map((b) => b.room)).toEqual(FLAT_TYPES[t].rooms.map((r) => r.room));
    for (const b of boxes) {
      const c = boxCenter(b);
      const p = demoPlanPoint(b.room, 0.5, 0.5, t)!;
      expect(c.x).toBeCloseTo(p.x, 9);
      expect(c.y).toBeCloseTo(p.y, 9);
      expect(cleanRoomBoxes(boxes, FLAT_TYPES[t].rooms.map((r) => r.room))).toEqual(boxes);
    }
  }
});
it('createProperty keeps each type\'s boxes and returns the saved layouts', async () => {
  const { ps, store } = setup(); // same helper as tests/property.test.ts
  const rooms = FLAT_TYPES.A.rooms.map((r) => r.room);
  const r = await ps.createProperty(admin, { spec: { name: 'Maple Court', kind: 'building', floors: 2, unitsPerFloor: 2, rooms, layouts: [{ label: 'Type A', rooms, boxes: demoPlanBoxes('A') }] } });
  expect(r.ok && r.data.layouts.map((l) => l.id)).toEqual(['typea']);
  expect((await store.getSettings()).property?.layouts[0].boxes).toEqual(demoPlanBoxes('A'));
  const bad = await ps.createProperty(admin, { spec: { name: 'X', kind: 'home', rooms, layouts: [{ label: 'Type A', rooms, boxes: [{ room: 'Nope', x: 0, y: 0, w: 0.2, h: 0.2 }] }] } });
  expect(!bad.ok && bad.error.message).toMatch(/Nope is not a room of Type A/);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/roomBoxes.test.ts`
Expected: FAIL, `cleanRoomBoxes is not a function` (or not exported).

- [ ] **Step 3: Implement** the Interfaces above. `cleanRoomBoxes` rules: list of at most 30; each `x, y, w, h` finite numbers; `w, h >= 0.02`; `x, y >= 0`; `x + w <= 1.0001` and `y + h <= 1.0001`; `room` must equal one of `rooms` (case-sensitive after `plain` trim); one box per room. Reasons (exact copy): `"<room> is not a room of this type."`, `"<room> is placed twice."`, `"Keep <room> inside the drawing."`, `"<room> is too small to tap."`, `"Room boxes must be numbers."`. In `specLayouts`, call it per layout and turn `"of this type"` into `"of <label>"`; store `boxes` only when the list is not empty. `demoPlanBoxes` uses the same `M`, `S`, `sizeOf` math as `demoPlanPoint`: `x = (M + r.x * S) / W`, `w = (r.w * S) / W`, same for y and h. `createProperty` returns `layouts: built.property.layouts`. In `src/core/propertyBook.ts` write only the constants and types listed (import `PropertyKind` as a type).

- [ ] **Step 4: Run to verify they pass, and nothing else broke**

Run: `npx vitest run tests/roomBoxes.test.ts tests/property.test.ts && npm run typecheck`
Expected: all PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
bash scripts/check-banned.sh && bash scripts/check-secrets.sh
git add src/core/property.ts src/seed/demoPlan.ts src/service/propertySetup.ts src/core/propertyBook.ts tests/roomBoxes.test.ts
git commit -m "Room boxes on a unit type's plan, sample boxes for the drawn Type A and B, book types"
```

---

### Task 2 (Track A): Property book pages: facts, page text, rooms table read-back, diff

**Files:**
- Modify: `src/core/propertyBook.ts`
- Test: `tests/propertyBook.test.ts`

**Interfaces:**
- Consumes: Task 1 types; `Property`, `Layout`, `parseLayoutTypes`, `unitLabel` from `src/core/property.ts`; `Unit` from `src/core/types.ts`.
- Produces:
  - `export type BookEntry = { key: string; kind: BookFacts['kind']; title: string; facts: BookFacts }`
  - `export function bookEntries(p: Property, units: Unit[], plans: Record<string, unknown>, now: string, project?: { key: string; url: string }): BookEntry[]` (index first, then buildings in order, then unit types in layout order; common areas are not a unit type page)
  - `export function renderBookPage(f: BookFacts, children: { title: string; url: string }[]): string` (Confluence storage XHTML, every value escaped)
  - `export function roomsOnPage(html: string): { rooms: string[] } | { error: string }`
  - `export function diffRooms(accepted: string[], onPage: string[]): { changes: BookChange[]; problems: string[] }`

- [ ] **Step 1: Write the failing tests**

```ts
const maple = buildProperty({ name: 'Maple Court', kind: 'building', floors: 3, unitsPerFloor: 2, rooms: [], layouts: [{ label: 'Type A', rooms: ['Living', 'Bath'], boxes: [{ room: 'Bath', x: 0.5, y: 0.5, w: 0.3, h: 0.3 }] }, { label: 'Type B', rooms: ['Living', 'Kitchen'] }], typeOrder: [0, 1] });
it('one page per building and per unit type, plus an index, with titles that carry the property name', () => {
  const e = bookEntries(maple.property, maple.units, { typea: {} }, '2026-12-14T10:00:00.000Z', { key: 'HL', url: 'https://x/browse/HL' });
  expect(e.map((x) => x.title)).toEqual(['Maple Court property book', 'Maple Court: Building', 'Maple Court: Type A', 'Maple Court: Type B']);
  expect(e[2].facts).toEqual({ v: 1, kind: 'unitType', property: 'Maple Court', typeId: 'typea', label: 'Type A', rooms: ['Living', 'Bath'], placed: ['Bath'], drawing: true, units: 3, updatedAt: '2026-12-14T10:00:00.000Z' });
  expect(e[1].facts).toMatchObject({ kind: 'building', floors: 3, unitsPerFloor: 2, units: 6, unitTypes: ['Type A', 'Type B'], projectKey: 'HL' });
});
it('the rooms table round-trips, and markup in a name is escaped', () => {
  const f = { ...bookEntries(maple.property, maple.units, {}, 'T')[2].facts, rooms: ['Living', 'Bath <b>'] } as UnitTypeFacts;
  const html = renderBookPage(f, []);
  expect(html).not.toContain('<b>');
  expect(roomsOnPage(html)).toEqual({ rooms: ['Living', 'Bath <b>'] });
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
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/propertyBook.test.ts`
Expected: FAIL, `bookEntries is not a function`.

- [ ] **Step 3: Implement** in `src/core/propertyBook.ts`. Titles: index `"<property> property book"`, building `"<property>: <building name>"` (with one building, `"<property>: Building"`, so the title never repeats the name), unit type `"<property>: <layout label>"`. `units` per type counts units with that `typeId`. `placed` = rooms that have a box; `drawing` = `typeId in plans`. Page text, short and plain: index lists child links in a table (Page, What it holds); building page has a facts table (Floors, Units per floor, Units, Unit types, Jira project as a link when `projectUrl` is set); unit type page has a facts table (Units of this type, Drawing: "On file in SmartSnagFix" or "Not added yet") then `<h2>Rooms</h2>` and a table whose header row is `Room | On the drawing` (Yes or No). Every page starts with one italic line: "SmartSnagFix and its agent read the facts on this page. Edit the Rooms table if a room is wrong; a Jira admin accepts each change in SmartSnagFix (Settings, Property book)." `roomsOnPage`: parse with `node-html-parser`; take the first `table` whose first row's first cell text (trimmed, case-insensitive) is `room`; each later row's first `td` text trimmed is a room; skip empty. Do not rely on custom attributes (Confluence may strip them). `diffRooms`: validate `onPage` by calling `parseLayoutTypes([{ name: 'Rooms', rooms: onPage }])` and copy its error into `problems` (rename "in Rooms" out of the message); compare by `toLowerCase().trim()`; `add` keeps the page's spelling, `remove` keeps the accepted spelling; empty page list gives the problem `"A unit type needs at least one room."` and no changes.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/propertyBook.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/core/propertyBook.ts tests/propertyBook.test.ts
git commit -m "Property book pages: facts, page text, rooms table read-back and diff"
```

---

### Task 3 (Track A): Confluence content properties and child pages

**Files:**
- Modify: `src/service/ports.ts` (`Confluence` interface)
- Modify: `src/forge/confluence.ts`
- Modify: `src/service/memory.ts` (`FakeConfluence`, including `snapshot`/`restore`)
- Test: `tests/adapters.test.ts`, `tests/propertyBook.test.ts`

**Interfaces:**
- Produces on `Confluence`:
  - `createPage(spaceKey: string, title: string, body: string, label: string, parentId?: string): Promise<{ pageId: string; url: string; title: string } | { conflict: true }>` (new optional last parameter; existing callers unchanged)
  - `getPageProperty<T = unknown>(pageId: string, key: string): Promise<{ id: string; version: number; value: T } | undefined>`
  - `setPageProperty(pageId: string, key: string, value: unknown): Promise<void>` (creates, or updates with version + 1)
- `FakeConfluence` gains `props = new Map<string, { id: string; version: number; value: unknown }>()` keyed `${pageId}/${key}`, `parents = new Map<string, string>()`, both in `snapshot()`/`restore()` (restore must accept an older snapshot without them).

- [ ] **Step 1: Write the failing tests**

In `tests/adapters.test.ts`:
```ts
it('Confluence page properties use the v2 page endpoints as the user, never the classic property API or the app', async () => {
  userStatus = 200;
  const wiki = new ForgeConfluence('user');
  await wiki.getPageProperty('123', 'smartsnagfix.property');
  await wiki.setPageProperty('123', 'smartsnagfix.property', { v: 1 });
  expect(calls.every((c) => c.startsWith('user wiki /wiki/api/v2/pages/123/properties'))).toBe(true);
  expect(calls[0]).toContain('key=smartsnagfix.property');
  expect(calls.some((c) => c.includes('/rest/api/content/123/property'))).toBe(false);
});
```
In `tests/propertyBook.test.ts`:
```ts
it('the fake keeps one property per page and key, versioned, and remembers the parent', async () => {
  const c = new FakeConfluence();
  const parent = await c.createPage('DD', 'Index', '<p/>', 'l');
  const child = await c.createPage('DD', 'Child', '<p/>', 'l', 'pageId' in parent ? parent.pageId : '');
  const id = 'pageId' in child ? child.pageId : '';
  expect(await c.getPageProperty(id, 'k')).toBeUndefined();
  await c.setPageProperty(id, 'k', { a: 1 });
  await c.setPageProperty(id, 'k', { a: 2 });
  expect(await c.getPageProperty(id, 'k')).toMatchObject({ version: 2, value: { a: 2 } });
  expect(c.parents.get(id)).toBe('pageId' in parent ? parent.pageId : '');
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/adapters.test.ts tests/propertyBook.test.ts`
Expected: FAIL, `wiki.getPageProperty is not a function`.

- [ ] **Step 3: Implement.** Forge: `GET route\`/wiki/api/v2/pages/${pageId}/properties?key=${key}\`` returns `{ results: [{ id, key, value, version: { number } }] }`; set = get, then `PUT .../properties/${id}` with `{ key, value, version: { number: v + 1 } }` or `POST .../properties` with `{ key, value }`. Non-ok throws `Confluence property write failed (<status>)`; a 404 on get returns undefined. `createPage` adds `parentId` to the v2 POST body when given. Keep the existing user-first rule (no app retry).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/adapters.test.ts tests/propertyBook.test.ts && npm run typecheck`
Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add src/service/ports.ts src/forge/confluence.ts src/service/memory.ts tests/adapters.test.ts tests/propertyBook.test.ts
git commit -m "Confluence: page content properties (v2, existing scopes) and child pages"
```

---

### Task 4 (Track A): Write the property book on Run

**Files:**
- Create: `src/service/propertyBook.ts`
- Modify: `src/service/ports.ts` (`Settings.book`), `src/service/propertySetup.ts` (`summary()` adds `book`)
- Test: `tests/propertyBookService.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3.
- Produces:
  - `Settings.book?: { pages: BookPage[]; writtenAt: string }`
  - `export class PropertyBook { publish?: () => Promise<unknown>; constructor(deps: Deps) }`
  - `writeBook(caller: Caller): Promise<Result<{ pages: BookPage[]; created: number; updated: number }>>`
  - `PropertySummary.book: BookPage[]` (in `src/service/propertySetup.ts`, `s.book?.pages ?? []`; Track A owns this file after Task 1)

- [ ] **Step 1: Write the failing tests**

```ts
// setup(): makeService(), PropertySetup creates Maple Court (Type A with sample boxes, Type B), settings spaceKey 'DD', projectKey 'HL'.
it('writes an index, one building page and one page per unit type, each with its facts in smartsnagfix.property', async () => {
  const { book, confluence, store } = await setup();
  const r = await book.writeBook(admin);
  expect(r.ok && r.data.created).toBe(4);
  const pages = (await store.getSettings()).book!.pages;
  expect(pages.map((p) => p.kind)).toEqual(['index', 'building', 'unitType', 'unitType']);
  const typeA = pages.find((p) => p.key === 'typea')!;
  expect((await confluence.getPageProperty(typeA.pageId, 'smartsnagfix.property'))?.value).toMatchObject({ kind: 'unitType', label: 'Type A' });
  expect(confluence.parents.get(typeA.pageId)).toBe(pages[0].pageId);
  expect(confluence.pages.get(typeA.pageId)!.label).toBe('smartsnagfix-property-book');
  expect((await ps.summary(admin)).ok && (await ps.summary(admin) as any).data.book).toHaveLength(4);
});
it('Run twice: the same pages are updated, none are added', async () => {
  const { book, confluence } = await setup();
  await book.writeBook(admin);
  const before = confluence.pages.size;
  const again = await book.writeBook(admin);
  expect(again.ok && again.data).toMatchObject({ created: 0, updated: 4 });
  expect(confluence.pages.size).toBe(before);
});
it('a page deleted in Confluence is written again; a title taken by someone else gets " (2)"', async () => { /* delete one page from the fake, writeBook, expect created 1; pre-create "Maple Court: Type B" by hand, fresh settings, expect title "Maple Court: Type B (2)" */ });
it('only a Jira admin writes the book, and it needs a property and a space', async () => {
  const { book, jira } = await setup();
  jira.admins = new Set(['someone-else']);
  expect(await book.writeBook(admin)).toMatchObject({ ok: false, error: { code: 'FORBIDDEN_ROLE' } });
  // no property: VALIDATION "Set up a property first."; no spaceKey: VALIDATION "Set the Confluence space first."
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/propertyBookService.test.ts`
Expected: FAIL, cannot find module `../src/service/propertyBook`.

- [ ] **Step 3: Implement `writeBook`.** Same `admin()` and `safe()` pattern as `PropertySetup`. Entries from `bookEntries(s.property, units, s.plans ?? {}, now, project)` where `project = { key: s.projectKey, url: \`${await jira.siteUrl()}/browse/${s.projectKey}\` }` when set. For each entry: reuse `s.book.pages` by key if `getPage` still finds it, else `findPageByTitle`, else `createPage(space, title, body, BOOK_LABEL, indexPageId)` (index has no parent; on `{ conflict }` retry once with `" (2)"`). Update existing pages with `updatePage`. Write the index last so its body links to the children's urls (create it first with a placeholder body to get its id). Then `setPageProperty(pageId, BOOK_PROPERTY_KEY, facts)` for every page. Save `s.book`. Writes run as the calling admin (the resolver builds it with `ForgeConfluence('user')`).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/propertyBookService.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/service/propertyBook.ts src/service/ports.ts src/service/propertySetup.ts tests/propertyBookService.test.ts
git commit -m "Property book: write the page tree and its facts on Run"
```

---

### Task 5 (Track A): Check page changes, a person accepts or rejects each

**Files:**
- Modify: `src/service/propertyBook.ts`
- Test: `tests/propertyBookService.test.ts`

**Interfaces:**
- Produces:
  - `checkBook(caller: Caller): Promise<Result<{ pages: BookPageChanges[] }>>` (unit type pages only; pages with no changes and no problems are left out)
  - `applyBookChanges(caller: Caller, p: { pageId: string; version: number; decisions: { kind: 'add' | 'remove'; room: string; accept: boolean }[] }): Promise<Result<{ rooms: string[]; pages: BookPageChanges[] }>>`

- [ ] **Step 1: Write the failing tests**

```ts
it('a room a person adds on the page shows as a change; nothing changes until a person applies it', async () => {
  const { book, confluence, store, typeA } = await written(); // setup + writeBook
  editRooms(confluence, typeA.pageId, ['Balcony', 'Kitchen', 'Living', 'Bath', 'Bedroom 1', 'Bedroom 2', 'Study']); // rewrites the fake page body table, bumps version
  const c = await book.checkBook(admin);
  expect(c.ok && c.data.pages[0].changes).toEqual([{ kind: 'add', room: 'Study' }]);
  expect((await store.getSettings()).property!.layouts[0].rooms).not.toContain('Study');
  const v = c.ok ? c.data.pages[0].version : 0;
  const a = await book.applyBookChanges(admin, { pageId: typeA.pageId, version: v, decisions: [{ kind: 'add', room: 'Study', accept: true }] });
  expect(a.ok && a.data.rooms).toContain('Study');
  expect((await store.listUnits()).filter((u) => u.typeId === 'typea').every((u) => u.rooms.includes('Study'))).toBe(true);
  expect((await confluence.getPageProperty(typeA.pageId, 'smartsnagfix.property'))?.value).toMatchObject({ updatedBy: 'akash' });
  expect((await book.checkBook(admin)).ok && (await book.checkBook(admin) as any).data.pages).toEqual([]);
});
it('a rejected change puts the page back to the accepted rooms', async () => { /* edit page removes Bath; apply accept:false; page body roomsOnPage equals accepted rooms again; layout unchanged */ });
it('removing a room that has punch items is refused, naming them, and nothing changes', async () => {
  // raise one punch item in Bath of a Type A unit (svc.createSnag as qa), edit the page to drop Bath, apply accept:true
  // expect error message /Bath has 1 punch item: HL-\d+/ and layout rooms still include Bath and page property unchanged
});
it('the page changed again after Check: Apply refuses and asks to check again', async () => {
  // check, then edit again (version bump), then apply with the old version: CONFLICT "The page changed. Check again."
});
it('decisions must match the page\'s changes exactly, and only a Jira admin applies', async () => {
  // a decision for a room not in the diff: VALIDATION "The page changed. Check again."; non-admin: FORBIDDEN_ROLE
});
it('a page with a problem (markup in a room, or no rooms) shows the problem and cannot be applied', async () => { /* problems non-empty, apply returns VALIDATION with the problem text */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/propertyBookService.test.ts`
Expected: FAIL, `book.checkBook is not a function`.

- [ ] **Step 3: Implement.** Accepted rooms come from `s.property.layouts` (the stored truth), not from the content property. `checkBook`: for each `unitType` page in `s.book.pages`, `getPage`, `roomsOnPage`, `diffRooms(layout.rooms, onPage)`. `applyBookChanges`: admin; read the page again; `version` must equal the page's current version and the decisions must equal the current diff (same kind and room, ignoring order), else `fail('CONFLICT', 'The page changed. Check again.')`; refuse if `problems` is not empty. For each accepted `remove`, refuse when `listSnags()` has any item on a unit of this type in that room: `"<room> has <n> punch item(s): <keys>. Keep the room, or move them first."` (no change on refusal). Then: new rooms = accepted rooms + accepted adds - accepted removes; drop boxes of removed rooms; save the layout in `s.property`; `putUnits` for every unit of that type with the new rooms; rewrite the page body with `renderBookPage` and the property with `updatedBy: caller.accountId, updatedAt: now` (so rejected edits leave the page and Confluence history shows both); call `this.publish?.()` when `s.projectKey` is set.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/propertyBookService.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/service/propertyBook.ts tests/propertyBookService.test.ts
git commit -m "Property book: check page changes, a person accepts or rejects each"
```

---

### Task 6 (Track A): The agent reads the book as the asking user, and cites it

**Files:**
- Modify: `src/core/propertyBook.ts` (`bookAnswer`)
- Modify: `src/service/propertyBook.ts` (`readBook`)
- Test: `tests/propertyBook.test.ts`, `tests/propertyBookService.test.ts`

**Interfaces:**
- Produces:
  - `export type BookRead = { page: BookPage; version: number; facts: BookFacts; pending: BookChange[] }`
  - `export function bookAnswer(read: BookRead[], q: { unit?: string; room?: string }, units: Pick<Unit, 'unitId' | 'flat' | 'typeId' | 'tower'>[], hidden: number): BookAnswer`
  - `readBook(caller: Caller, q: { unit?: unknown; room?: unknown }): Promise<Result<BookAnswer>>`

- [ ] **Step 1: Write the failing tests**

```ts
// Fixture: reads = the four BookRead entries of the Task 2 Maple Court (Type A page at version 3, url typeAUrl, Type A rooms =
// FLAT_TYPES.A rooms); units = [{ unitId: 'A-03-304', flat: '304', typeId: 'typea', tower: 'A' }].
it('unit 304 and Bath: the answer names the unit type and the room, cited to that page and version', () => {
  const a = bookAnswer(reads, { unit: '304', room: 'bath' }, units, 0);
  expect(a.found).toBe(true);
  expect(a.answer).toBe('Unit 304 is Type A. Type A has Bath. Rooms: Balcony, Kitchen, Living, Bath, Bedroom 1, Bedroom 2.');
  expect(a.citations).toEqual([{ title: 'Maple Court: Type A', url: typeAUrl, version: 3 }]);
});
it('a unit or room that is not in the book is "not in the property book", with no rooms made up', () => {
  expect(bookAnswer(reads, { unit: '999' }, units, 0)).toMatchObject({ found: false, answer: 'Unit 999 is not in the property book.', citations: [] });
  expect(bookAnswer(reads, { unit: '304', room: 'Garage' }, units, 0)).toMatchObject({ found: false, answer: 'Type A has no room called Garage in the property book.' });
});
it('edits people made on the page but nobody accepted yet are reported, so the agent never misses them', () => {
  const a = bookAnswer([{ ...reads[2], pending: [{ kind: 'add', room: 'Study' }] }, ...rest], { unit: '304' }, units, 0);
  expect(a.pendingEdits).toEqual([{ title: 'Maple Court: Type A', changes: [{ kind: 'add', room: 'Study' }] }]);
});
it('no question: a summary of the property, cited to the index and building pages', () => { /* found true, citations include the index page */ });
// service:
it('readBook reads each page as the caller; pages the caller cannot read are left out and counted', async () => {
  // In the test, override confluence.getPageProperty to throw 'Confluence property read failed (403)' for the Type B page id.
  const r = await book.readBook(admin, { unit: '302' }); // 302 is Type B in the 3 x 2 fixture
  expect(r.ok && r.data).toMatchObject({ found: false, answer: 'Unit 302 is not in the property book.', hidden: 1 });
  expect(JSON.stringify(r)).not.toContain('Master bath');
});
it('readBook validates its inputs and needs a caller from the context', async () => {
  expect((await book.readBook({ accountId: '' }, {})).ok).toBe(false);
  expect(await book.readBook(admin, { room: '<b>x</b>' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  expect(await book.readBook(admin, { unit: 'x'.repeat(41) })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
  expect(await book.readBook(admin, { unit: 42 })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } });
});
it('no book yet: the answer says so and points to setup', async () => { /* found false, answer 'No property book yet. A Jira admin writes it in SmartSnagFix setup.' */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/propertyBook.test.ts tests/propertyBookService.test.ts`
Expected: FAIL, `bookAnswer is not a function`.

- [ ] **Step 3: Implement.** Input check: each of `unit`, `room` is undefined, or a string of 1 to 40 characters without markup, links or code (reuse the `parseLayoutTypes` plain-words rule); else `VALIDATION`. Caller: `caller.accountId` required (`FORBIDDEN_ROLE`); no input decides access. For each page in `s.book.pages`: `getPageProperty` and `getPage` as the caller (the resolver and action pass `ForgeConfluence('user')`); a throw or `undefined` counts as `hidden` and the page is skipped; `pending = diffRooms(facts.rooms, roomsOnPage(body).rooms).changes` for unit type pages. Unit match in `bookAnswer`: `flat` or `unitId`, case-insensitive; the unit's type page must be among the readable pages, else not found. Room match case-insensitive against `facts.rooms`, answering with the stored spelling. The answer never includes owner emails or handover dates. `shortcut: answers one unit and one room per call, enough for the demo questions; add floors or counts when someone asks for them`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/propertyBook.test.ts tests/propertyBookService.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/propertyBook.ts src/service/propertyBook.ts tests/propertyBook.test.ts tests/propertyBookService.test.ts
git commit -m "Property book: the agent's read, as the asking user, with citations and pending edits"
```

---

### Task 7 (Track A): Rovo action, resolvers, mock wiring, agent rule

**Files:**
- Modify: `manifest.yml` (new `action`, `function`, agent `actions` list)
- Modify: `src/index.ts`
- Modify: `static/building/src/mock.ts` (map entries)
- Modify: `resource/agent/prompts/agent.txt` (new rule J)
- Test: `tests/manifest.test.ts` (already checks every action is on the agent), `tests/security.test.ts`

**Interfaces:**
- Produces resolvers (Custom UI): `writePropertyBook` -> `writeBook`, `checkPropertyBook` -> `checkBook`, `applyBookChanges` -> `applyBookChanges`, `readPropertyBook` -> `readBook`. All built with `new PropertyBook({ store: new KvsStore(), jira: new ForgeJira('user'), confluence: new ForgeConfluence('user') })` and `publish = () => service().publishUnits()`.
- Produces Rovo action: key `read-property-book`, name `Read the property book`, function `act-read-property-book`, handler `index.actReadPropertyBook`, `actionVerb: GET`, inputs `unit` (string, optional, "A unit number as people say it, for example 304.") and `room` (string, optional, "A room name, for example Bath."). Description: "Read only. The building's units, unit types and rooms from the property book pages in Confluence, as the asking user, with the page and version to cite, and any edits on the page nobody accepted yet. Changes nothing."
- `export const actReadPropertyBook = async (p: ActionPayload, ctx: ActionContext) => out(await book().readBook(actionCaller(ctx), { unit: p.unit, room: p.room }))`

- [ ] **Step 1: Write the failing test** in `tests/security.test.ts`

```ts
it('read-property-book is a GET action, and its caller comes from the context, never from an input', async () => {
  const m = parse(readFileSync('manifest.yml', 'utf8'));
  expect(m.modules.action.find((a: { key: string }) => a.key === 'read-property-book').actionVerb).toBe('GET');
  expect(m.modules['rovo:agent'][0].actions).toContain('read-property-book');
  expect(readFileSync('src/index.ts', 'utf8')).toMatch(/actReadPropertyBook = async \(p: ActionPayload, ctx: ActionContext\) => out\(await book\(\)\.readBook\(actionCaller\(ctx\)/);
  expect(m.permissions.scopes).not.toContain('write:confluence-props');
  expect(m.permissions.scopes).not.toContain('write:confluence-file');
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/security.test.ts tests/manifest.test.ts`
Expected: FAIL on the new test.

- [ ] **Step 3: Implement** the manifest entries, the four resolvers and the action in `src/index.ts`, and the mock map entries (`writePropertyBook: () => book.writeBook(me)`, and the other three) with a `PropertyBook` built on the mock's `store`, `jira`, `confluence`, `now`. Add `readPropertyBook` and `checkPropertyBook` to the mock's `READS` set. Agent prompt rule J (exact text): "J. The building: when asked about units, unit types, rooms or drawings of the property, call read-property-book with the unit and room the user named. Answer only from its answer and facts, and cite each fact as [page title, version N](url). If pendingEdits is not empty, say people changed the page and a Jira admin has not accepted it yet, and list the changes. If found is false, quote its answer; never guess a room. You cannot change the property book; a Jira admin accepts page changes in SmartSnagFix."

- [ ] **Step 4: Verify**

Run: `npx vitest run && npm run typecheck && forge lint`
Expected: all tests PASS; `forge lint` prints "No issues found".

- [ ] **Step 5: Commit**

```bash
git add manifest.yml src/index.ts static/building/src/mock.ts resource/agent/prompts/agent.txt tests/security.test.ts
git commit -m "Rovo reads the property book (GET, as the user); resolvers and local preview wiring"
```

---

### Task 8 (Track B): Room box editor on the plan image

**Files:**
- Create: `static/building/src/roomBoxMath.ts`, `static/building/src/RoomBoxes.tsx`
- Modify: `static/building/src/photo.ts` (`planFromUrl`), `static/building/src/styles.css`
- Test: `tests/uiRoomBoxes.test.ts`

**Interfaces:**
- Consumes: `RoomBox` from `@app/core/property`.
- Produces:
  - `export function moveBox(b: RoomBox, dx: number, dy: number): RoomBox` (stays inside 0..1)
  - `export function resizeBox(b: RoomBox, dw: number, dh: number): RoomBox` (bottom-right handle; min 0.04, stays inside)
  - `export function newBox(room: string, taken: RoomBox[]): RoomBox` (0.2 x 0.2, first free spot on a 4 x 4 grid, else center)
  - `export function RoomBoxEditor(props: { src: string; alt: string; rooms: string[]; boxes: RoomBox[]; onChange: (boxes: RoomBox[], rooms: string[]) => void }): JSX.Element`
  - `export async function planFromUrl(url: string): Promise<string>` (draws an image URL, such as `demoPlanUrl('A')`, on a canvas with a `#fbfaf7` background and returns a JPEG data URL through the same size loop as `preparePlan`)

- [ ] **Step 1: Write the failing tests** (`tests/uiRoomBoxes.test.ts`, pure math only)

```ts
it('a dragged box stays inside the drawing', () => {
  expect(moveBox({ room: 'Bath', x: 0.7, y: 0.1, w: 0.2, h: 0.2 }, 0.5, -0.5)).toEqual({ room: 'Bath', x: 0.8, y: 0, w: 0.2, h: 0.2 });
});
it('a resized box keeps a tappable size and stays inside', () => {
  expect(resizeBox({ room: 'Bath', x: 0.5, y: 0.5, w: 0.2, h: 0.2 }, -0.5, 0.9)).toEqual({ room: 'Bath', x: 0.5, y: 0.5, w: 0.04, h: 0.5 });
});
it('a new box takes the first free spot', () => {
  expect(newBox('Study', [])).toEqual({ room: 'Study', x: 0.05, y: 0.05, w: 0.2, h: 0.2 });
  expect(newBox('Study', [{ room: 'Living', x: 0.05, y: 0.05, w: 0.2, h: 0.2 }]).x).toBe(0.3);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/uiRoomBoxes.test.ts`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Implement.** Editor: the plan `<img>` with absolutely placed boxes (`left/top/width/height` in %), a 1.5 px ink outline, the room name inside, a small square handle bottom right. Pointer events with `setPointerCapture`; deltas are pixels divided by the image's client size. Keyboard (a box is a `button`): arrows move 1%, Shift+arrows resize 1%, Delete removes the box (not the room). A side list shows every room: placed rooms show "Placed", unplaced ones a "Place" button (`newBox`), each with a text input to rename (rename updates the room in both lists; empty or duplicate names are refused inline: "Use a name no other room has."). An "Add a room" input adds a room and its box. Test ids: `room-box-<room>`, `room-place-<room>`, `room-boxes`. CSS: reuse tokens; square corners; no shadows.

- [ ] **Step 4: Verify**

Run: `npx vitest run tests/uiRoomBoxes.test.ts && npm run build:ui`
Expected: PASS; UI build succeeds.

- [ ] **Step 5: Commit**

```bash
git add static/building/src/roomBoxMath.ts static/building/src/RoomBoxes.tsx static/building/src/photo.ts static/building/src/styles.css tests/uiRoomBoxes.test.ts
git commit -m "Setup: drag and resize room boxes on a plan image"
```

---

### Task 9 (Track B): Wizard: sample or uploaded drawings, Place rooms, Run writes the book

**Files:**
- Modify: `static/building/src/Setup.tsx`
- Create: `e2e/book.mjs`

**Interfaces:**
- Consumes: Task 1 (`demoPlanBoxes`, `createProperty` returning `layouts`), Task 8 (`RoomBoxEditor`, `planFromUrl`), `preparePlan`, resolvers `savePlanImage`, `writePropertyBook`.
- Produces: `Step` becomes `'start' | 'what' | 'units' | 'rooms' | 'run' | 'done'`; `UnitType` becomes `{ label: string; rooms: string[]; boxes?: RoomBox[]; drawing?: string /* data URL */ }`.

- [ ] **Step 1: Create `e2e/book.mjs`** with the harness of `e2e/property.mjs` (`check`, `open`, screenshots to `e2e/.shots/b*.png`) and these checks: `open('?mock&fresh&reset')`, then after `setup-own`, `kind-building`, name "Maple Court", Next: click `sample-drawings`; expect `unit-types` to show "Type A" and "Type B"; click `next-rooms`; expect `room-boxes` with 6 boxes for Type A; click `create`; expect `setup-done` and a run line "Property book" in state ok.

- [ ] **Step 2: Run to verify they fail**

Run: `npm run dev:ui` (background), then `CHROME_PATH=... node e2e/book.mjs`
Expected: FAIL, `sample-drawings` not found.

- [ ] **Step 3: Implement.**
  - Units step, under the unit types: a "Drawings" row with two buttons. "Use sample drawings" (`sample-drawings`): sets `types` to Type A and Type B from `FLAT_TYPES` rooms, `boxes: demoPlanBoxes(id)`, `drawing: await planFromUrl(demoPlanUrl(id))`, and the order A, B. Help line: "Our drawn sample plans, labelled Illustration. Swap in your own any time in Settings." "Upload your drawings" (`upload-drawings`): one file input per type (`drawing-file-<i>`), through `preparePlan`; a PDF gets the same message Settings uses.
  - When any type has a drawing, the main button is "Next" (`next-rooms`) to the `rooms` step; without drawings it stays "Create" (`create`) and runs as today (keeps `e2e/property.mjs` green).
  - Rooms step: title "Place the rooms"; one sentence: "Drag each box onto its room. Pins land in the right room." Type picker (same `hl-pick`), `RoomBoxEditor` for the active type's drawing, Back, and "Create" (`create`). Types without a drawing show their room chips only.
  - `run()`: send `layouts: types.map(({ label, rooms, boxes }) => ({ label, rooms, boxes }))`. Run lines become: Units and rooms; Drawings (only when any); Jira: closing needs proof; Repair procedures; Property book. Drawings: for each type with a drawing, `savePlanImage({ typeId: made.data.layouts.find((l) => l.label === t.label)!.id, dataUrl: t.drawing })`. Property book: `writePropertyBook`, detail `"<n> pages in Confluence"`.
  - Done screen: keep "Raise your first punch item"; add `<PropertyBookCard />` (Task 10) above it. Leave a clearly marked spot for `<PunchImport />` (mounted in Task 15).

- [ ] **Step 4: Verify**

Run: `npm run build:ui && CHROME_PATH=... node e2e/property.mjs && CHROME_PATH=... node e2e/book.mjs`
Expected: `e2e/property.mjs` all ok (no regression); the book checks above ok.

- [ ] **Step 5: Commit**

```bash
git add static/building/src/Setup.tsx e2e/book.mjs
git commit -m "Setup: sample or uploaded drawings, place the rooms, Run writes the property book"
```

---

### Task 10 (Track B): Property book card: pages, Check page changes, Ask Rovo

**Files:**
- Create: `static/building/src/PropertyBook.tsx`
- Modify: `static/building/src/Settings.tsx` (mount the card in the Layouts section), `static/building/src/styles.css`, `static/building/src/icons.tsx` (only if a new icon is needed)

**Interfaces:**
- Consumes: resolvers `propertySummary` (already returns `property`), `checkPropertyBook`, `applyBookChanges`, `readPropertyBook`, `writePropertyBook`; `askAgent` from `./api`; types `BookPage`, `BookPageChanges`, `BookAnswer`.
- Produces: `export function PropertyBookCard(): JSX.Element` (reads the pages from `propertySummary().book`, added in Task 4).

- [ ] **Step 1: Add the e2e checks** to `e2e/book.mjs`: on `setup-done`, `book-page` links count is 4 and one reads "Maple Court: Type A"; click `book-ask`; `book-answer` shows text matching `/Unit 301 is Type A/` and a link whose text is "Maple Court: Type A, version 1"; click `book-check`; `book-nochange` reads "No changes on the pages.".

- [ ] **Step 2: Run to verify they fail**

Run: `CHROME_PATH=... node e2e/book.mjs`
Expected: FAIL, `book-page` not found.

- [ ] **Step 3: Implement.** Card title "Property book" with `doc` icon; one sentence: "Your building on Confluence pages. People edit them; you accept each change." Page links (`book-page`) open in a new tab. "Check page changes" (`book-check`): per page, each change as a row (`book-change`) with "Added Study" or "Removed Bath" and an Accept and a Reject toggle (default unset); "Apply" (`book-apply`) is enabled when every row has a choice; the server's message shows in an `hl-msg` (refusal names the items). Problems show as `hl-msg warning`. "Ask Rovo about a room" (`book-ask`): `askAgent("What rooms does unit <first unit> have? Cite the property book page.")` where the first unit is the lowest non-common unit (301 in the e2e); on `'mock'` call `readPropertyBook({ unit: <that flat> })` and show the reply (`book-answer`) labelled "Rovo (local preview)" with each citation as `<title>, version <n>`; on `'unavailable'` show "Rovo is not on for this site." No three cards in a row; one card.

- [ ] **Step 4: Verify**

Run: `npm run build:ui && CHROME_PATH=... node e2e/book.mjs`
Expected: the checks above ok.

- [ ] **Step 5: Commit**

```bash
git add static/building/src/PropertyBook.tsx static/building/src/Settings.tsx static/building/src/styles.css static/building/src/icons.tsx e2e/book.mjs
git commit -m "Property book card: page links, check and apply page changes, ask Rovo"
```

---

### Task 11 (Track B): A tap on the plan picks the room under it

**Files:**
- Modify: `static/building/src/FlatPlan.tsx:276-281`

**Interfaces:**
- Consumes: `roomAt` from `@app/core/property`; `view.property?.layouts`.

- [ ] **Step 1: Add the e2e check** to `e2e/book.mjs`: open unit 301 (Type A) on the new property; click the plan image at the center of the Bath box; the raise card's room chip "Bath" has `aria-pressed="true"`.

- [ ] **Step 2: Run to verify it fails**

Run: `CHROME_PATH=... node e2e/book.mjs`
Expected: FAIL on that check.

- [ ] **Step 3: Implement.** In the plan image `onClick`, set `room` to `roomAt(layout?.boxes, x, y) ?? (draft?.onPlan ? draft.room : '')`. Nothing else in FlatPlan changes.

- [ ] **Step 4: Verify**

Run: `npm run build:ui && CHROME_PATH=... node e2e/book.mjs && npm run e2e`
Expected: ok; `e2e/shots.mjs` unchanged results (demo path untouched).

- [ ] **Step 5: Commit**

```bash
git add static/building/src/FlatPlan.tsx e2e/book.mjs
git commit -m "Walk: a tap on the plan picks the room under it"
```

---

### Task 12 (Track C): Punch items CSV parser

**Files:**
- Create: `src/core/punchCsv.ts`
- Test: `tests/punchCsv.test.ts`

**Interfaces:**
- Consumes: `parseCsv` from `src/core/runningBill.ts`; `DISCIPLINES`, `Discipline`, `Unit` from `src/core/types.ts`; `TRADE_NAMES` from `src/core/scope.ts`.
- Produces:
  - `export const PUNCH_CSV_COLUMNS = ['unit', 'room', 'trade', 'description'] as const`
  - `export const MAX_PUNCH_ROWS = 200`
  - `export type PunchRow = { row: number; unitId: string; room: string; discipline: Discipline; rawText: string }`
  - `export function parsePunchCsv(csv: string, units: Pick<Unit, 'unitId' | 'flat' | 'rooms' | 'typeId'>[]): { rows: PunchRow[]; bad: { row: number; reason: string }[] } | { error: string }`

- [ ] **Step 1: Write the failing tests**

```ts
const units = [{ unitId: 'A-03-304', flat: '304', typeId: 'typea', rooms: ['Living', 'Bath'] }, { unitId: 'A-03-302', flat: '302', typeId: 'typeb', rooms: ['Living', 'Kitchen'] }];
it('reads an Excel CSV: BOM, CRLF, columns in any order and case, quoted commas', () => {
  const csv = '\uFEFFDescription,Unit,TRADE,room\r\n"Grout cracked, two tiles loose",304,Finishes,bath\r\nOutlet dead in kitchen,302,electrical,Kitchen\r\nNo air from vent,Unit 304,HVAC,Living\r\n\r\n';
  expect(parsePunchCsv(csv, units)).toEqual({ rows: [
    { row: 2, unitId: 'A-03-304', room: 'Bath', discipline: 'architectural', rawText: 'Grout cracked, two tiles loose' },
    { row: 3, unitId: 'A-03-302', room: 'Kitchen', discipline: 'electrical', rawText: 'Outlet dead in kitchen' },
    { row: 4, unitId: 'A-03-304', room: 'Living', discipline: 'mechanical', rawText: 'No air from vent' },
  ], bad: [] });
});
it('lists every bad row with its reason, never drops one silently', () => {
  const csv = 'unit,room,trade,description\n999,Bath,plumbing,Leak under sink\n304,Garage,plumbing,Leak under sink\n304,Bath,painting,Leak under sink\n304,Bath,plumbing,Leak\n,Bath,plumbing,Leak under sink';
  expect(parsePunchCsv(csv, units)).toEqual({ rows: [], bad: [
    { row: 2, reason: 'Unit 999 is not in this property.' },
    { row: 3, reason: 'Unit 304 has no room called Garage.' },
    { row: 4, reason: 'Trade must be plumbing, electrical, finishes, structure or HVAC.' },
    { row: 5, reason: 'Describe the problem in 5 to 2000 characters.' },
    { row: 6, reason: 'Unit is empty.' },
  ] });
});
it('refuses a file without the four columns, or with too many rows', () => {
  expect(parsePunchCsv('unit,room,description\n304,Bath,x', units)).toEqual({ error: 'The header needs these columns: unit, room, trade, description. Missing: trade.' });
  expect(parsePunchCsv('unit,room,trade,description\n', units)).toEqual({ error: 'The file has a header but no punch items.' });
  const big = 'unit,room,trade,description\n' + '304,Bath,plumbing,Leak under sink\n'.repeat(201);
  expect(parsePunchCsv(big, units)).toEqual({ error: 'Up to 200 punch items per file.' });
});
it('the description is kept exactly as the cell reads', () => {
  const r = parsePunchCsv('unit,room,trade,description\n304,Bath,plumbing,"He said ""leak"" <b>now</b>"', units);
  expect('rows' in r && r.rows[0].rawText).toBe('He said "leak" <b>now</b>');
});
it('a unit number in two buildings asks for the unit id', () => { /* two units flat 101 in towers A and B: reason 'Unit 101 is in more than one building. Use its id, for example A-01-101.' ; 'A-01-101' then matches */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/punchCsv.test.ts`
Expected: FAIL, cannot find module.

- [ ] **Step 3: Implement.** Header match is case-insensitive after trim. Unit match: `unitId` exact (case-insensitive), else `flat` with an optional leading "Unit " removed; common areas (`typeId === 'common'`) match by their `flat` too. Trade: a discipline key or a `TRADE_NAMES` label, case-insensitive. Room: case-insensitive, stored spelling. Description length rule is the one `createSnag` enforces (5 to 2000).

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/punchCsv.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/punchCsv.ts tests/punchCsv.test.ts
git commit -m "Punch items from a CSV: parser that names every bad row"
```

---

### Task 13 (Track C): Import punch items through the normal raise path

**Files:**
- Modify: `src/service/service.ts` (one new public method next to `createSnag`)
- Test: `tests/punchImport.test.ts`

**Interfaces:**
- Consumes: Task 12; `roomAt`/`boxCenter`, `Layout.boxes` from Task 1; `HandoverService.createSnag`.
- Produces:
  - `export const IMPORT_BATCH = 5` (in `src/core/punchCsv.ts` is fine, owned by Track C)
  - `HandoverService.importPunchItems(caller: Caller, p: { csv: string; from?: number }): Promise<Result<{ created: { row: number; issueKey: string; contractor?: string }[]; bad: { row: number; reason: string }[]; next?: number; total: number }>>`

- [ ] **Step 1: Write the failing tests**

```ts
// THREE_ROWS = 'unit,room,trade,description\n301,Bath,plumbing,"Grout cracked, two tiles loose"\n302,Kitchen,electrical,Outlet dead by the sink\n301,Living,HVAC,No air from the vent'
// Maple Court: 3 floors x 2 units, Type A (sample boxes, plan saved) at position 1, Type B at position 2; so 301 is Type A.
it('three good rows become three punch items, routed by the scope map, pinned to their room on the plan', async () => {
  // makeService; PropertySetup creates Maple Court with Type A boxes (demoPlanBoxes('A')), savePlanImage for typea, a plumbing contractor for all units
  const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
  expect(r.ok && r.data.created.length).toBe(3);
  const sn = await store.getSnag(r.ok ? r.data.created[0].issueKey : '');
  expect(sn).toMatchObject({ room: 'Bath', rawText: 'Grout cracked, two tiles loose', pinOnPlan: true, state: 'raised' });
  const bath = demoPlanBoxes('A').find((b) => b.room === 'Bath')!;
  expect(sn!.pinX).toBeCloseTo(boxCenter(bath).x, 9);
  expect(r.ok && r.data.created[0].contractor).toBe('Maple Plumbing Co'); // the plumbing contractor the test saved with ps.saveContractor
});
it('an imported item is refused at Done until its fix chain is proven', async () => {
  const r = await svc.importPunchItems(qa, { csv: THREE_ROWS });
  const key = r.ok ? r.data.created[0].issueKey : '';
  expect(await svc.validateClose(key)).toMatchObject({ result: false });
  expect(await jira.transition(key, 'done')).toBe(false);
});
it('bad rows are listed and good rows still import; a file with no good rows creates nothing', async () => { /* 2 good + 1 bad: created 2, bad [{row:3,...}]; all bad: created [], jira.createIssues not called */ });
it('large files import in batches of 5 so no call nears the 25-second limit', async () => {
  // 12 good rows: from 0 -> created 5, next 5; from 5 -> next 10; from 10 -> 2 created, next undefined; total 12
});
it('only someone who may raise punch items can import, and the first refusal stops the batch', async () => {
  // role contractor: FORBIDDEN_ROLE "Only QA raises punch items. Switch to QA.", no issues created
});
it('a room without a box, or a unit type without a plan, gets the room pin (no plan pin)', async () => { /* pinOnPlan undefined, pinX 0.5 */ });
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx vitest run tests/punchImport.test.ts`
Expected: FAIL, `svc.importPunchItems is not a function`.

- [ ] **Step 3: Implement.** Parse the whole file each call (cheap) with the stored units; `bad` is returned on every call (the UI shows it once). Rows `[from, from + IMPORT_BATCH)` of the good rows go one by one through `this.createSnag(caller, { unitId, room, discipline, rawText, pinX, pinY, onPlan })`, where the pin is `boxCenter` of the room's box when the unit's layout has one and `planRefs(settings)[typeId]` exists (`onPlan: true`), else `0.5, 0.5`. The first failed `createSnag` stops the batch and returns its error (nothing after it is tried). `shortcut: a retry after a failed batch can raise a row twice; the UI disables Import after any created row, upgrade with a per-row import id if builders re-run files`.

- [ ] **Step 4: Run to verify they pass**

Run: `npx vitest run tests/punchImport.test.ts && npx vitest run`
Expected: PASS, full suite green.

- [ ] **Step 5: Commit**

```bash
git add src/service/service.ts src/core/punchCsv.ts tests/punchImport.test.ts
git commit -m "Import punch items from a CSV through the normal raise path, in batches"
```

---

### Task 14 (Track C): Import screen

**Files:**
- Create: `static/building/src/PunchImport.tsx`

**Interfaces:**
- Consumes: resolver `importPunchItems` (wired for Forge in Task 15; mock mode already reaches it through the `HandoverService` fallback in `mock.ts`).
- Produces: `export function PunchImport({ onDone }: { onDone?: (created: number) => void }): JSX.Element`

- [ ] **Step 1: Write down the e2e checks** for Task 15 to add to `e2e/book.mjs` (C does not own that file): upload a 4-row CSV with one bad row via `punch-csv`; `punch-result` reads "3 punch items added."; `punch-bad` has one row "Row 5: Unit 999 is not in this property."; the import button is disabled afterwards.

- [ ] **Step 2: Verify the component builds**

Run: `npm run build:ui`
Expected: build succeeds (the e2e runs in Task 15).

- [ ] **Step 3: Implement.** Title "Punch items you already have (optional)"; one sentence: "A CSV with unit, room, trade and description. Each row is raised and sent to its contractor." A "Download a sample file" link (`download.ts` helper) with 3 fictional rows for Maple Court. File input `punch-csv` (`accept=".csv,text/csv"`). Import loops `importPunchItems({ csv, from })` while `next` is set, showing "Adding 5 of 12" in an `hl-runlist` line. Result `punch-result`; bad rows in a list `punch-bad`, each "Row <n>: <reason>". After any created row, the button is disabled and reads "Added".

- [ ] **Step 4: Verify**

Run: `npm run build:ui`
Expected: succeeds.

- [ ] **Step 5: Commit**

```bash
git add static/building/src/PunchImport.tsx
git commit -m "Setup: import punch items from a CSV, with each bad row and its reason"
```

---

### Task 15 (Main session, after A, C, B merge): Wire-up, judge e2e, README, deploy check

**Files:**
- Modify: `src/index.ts` (one resolver line), `static/building/src/Setup.tsx` (mount `<PunchImport />` on the done screen under the property book card), `README.md` (judge steps)
- Create: `e2e/book.mjs`

- [ ] **Step 1: Wire.** `resolver.define('importPunchItems', async (req: Req) => service().importPunchItems(caller(req), req.payload ?? {}));`. Mount `PunchImport` on the done screen.

- [ ] **Step 2: Write `e2e/book.mjs`** (same harness as `e2e/property.mjs`: `check`, `open`, screenshots to `e2e/.shots/b*.png`), the judge path in order:
  1. `open('?mock&fresh&reset')`, `setup-own`, `kind-building`, name "Maple Court", floors 3, units per floor 2, `next`.
  2. `sample-drawings`; types show Type A and Type B; `next-rooms`.
  3. `room-boxes` shows 6 boxes for Type A; drag `room-box-Bath` by 10 px (it moves, stays inside); `create`.
  4. `setup-done`; run lines all ok, "Property book" detail "4 pages in Confluence"; `book-page` count 4.
  5. `book-ask`; `book-answer` matches `/Type A/` and cites "Maple Court: Type A, version 1".
  6. `punch-csv` upload (THREE_ROWS from Task 13 plus `999,Bath,plumbing,Leak under the sink` as row 5); `punch-result` "3 punch items added."; `punch-bad` one row "Row 5: Unit 999 is not in this property.".
  7. `first-raise`; open unit 301; the plan shows 2 pins on the image (`plan-walk` pin buttons); tap on Bath picks Bath (Task 11).
  8. `open('?mock&view=panel&issue=<first imported key>&role=witness')` (state persists in IndexedDB): `close-snag` has `aria-disabled="true"`; click it; `gate-rules` appears.
  9. `noDemo` check from `e2e/property.mjs` on the done screen (no demo pill or overrides).
  10. No page errors.

- [ ] **Step 3: Run everything**

Run: `npx vitest run && npm run typecheck && npm run build:ui && CHROME_PATH=... node e2e/book.mjs && CHROME_PATH=... node e2e/property.mjs && npm run e2e && forge lint && bash scripts/check-secrets.sh && bash scripts/check-banned.sh`
Expected: every test PASS; all three e2e scripts end with 0 FAIL; "No issues found" from `forge lint`; both checks clean.

- [ ] **Step 4: README.** Under the judge testing steps add one short block: "Your own building in 3 minutes: Apps > SmartSnagFix > Set up my own property > A building > Use sample drawings > Next > Create. Open the Property book pages, ask Rovo 'What rooms does unit 301 have?', then import the sample punch items CSV and try to move one to Done." No em or en dashes.

- [ ] **Step 5: Dev deploy and the live check (main session only).** `npm run build:ui && forge deploy` (development; no `--upgrade` needed: no scope change). On the dev site: run the judge path; confirm the four pages exist with the content property (`GET /wiki/api/v2/pages/<id>/properties?key=smartsnagfix.property` in the browser); edit the Type A rooms table on Confluence, add "Study", then Check page changes shows it; ask Rovo "What rooms does unit 301 have?" and confirm it calls read-property-book and cites the page with its version and the unaccepted Study edit. Log the result in `docs/planning/progress.md` and one line in `docs/decisions.md` ("Property book facts live in Confluence page properties via the v2 API; layout in KVS stays the accepted truth; page edits apply only on an admin's Apply").

- [ ] **Step 6: Commit**

```bash
git add src/index.ts static/building/src/Setup.tsx e2e/book.mjs README.md docs/planning/progress.md docs/decisions.md
git commit -m "Property book: wire the CSV import, judge e2e path, README steps"
```
