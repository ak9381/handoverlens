# Visual and connected pass: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the walls of text a judge sees with pictures and state-change motion, add the Contractors lens, clean
every Confluence page, and make every feature reachable from the 3D tower or a page it opens.

**Architecture:** Pure lens math in `static/building/src/sheetMath.ts` feeds the existing `paint`/`solid` props of
`Tower3D`; 2D pictures reuse `viz.tsx` (MiniRail, StackBar, ProgressBar, IconCount) and `ProofStrip`; motion is CSS
keyframes plus one material colour lerp in `Tower3D`; Confluence pictures use storage-format natives (status
lozenges, expand, children, `ac:image` with the existing Jira attachment URLs). No Forge macro, no new scope, no new
dependency, no three.js outside the chunks that already load it.

**Tech Stack:** Forge (Node 24), TypeScript strict, React 19, three.js 0.180 via @react-three/fiber 9, Vitest, k6
browser suites in `e2e/k6`, Playwright scripts in `e2e/`.

**Spec:** `../design-research/viz-21dec/BRIEF.md` with the four reviews in `../design-research/viz-21dec/reviews/`
(1-design, 2-density, 3-judge, 4-build), `CONNECTED-MAP.md` and `CONFLUENCE-FINDINGS.md` in the same folder. The
screen shots named below (`NN-*.png`) are in `../design-research/viz-21dec/shots/`. (Paths relative to the repo.)

## Global Constraints

- Owner rule (21 Dec): every feature and screen connects to the tower or a page the tower opens; no orphan screens.
- Hue only for state (DESIGN.md): fixed green, some amber, many red, clear white. Identity is position and label.
- Copy: no em or en dashes, no middle dots, no exclamation marks, no two-word sentences, never "witness", "India",
  "real", "snag", "sample", "fictional", "illustration", "HandoverLens", "AI suggestion" in user-visible text.
  `node e2e/copy-lint.mjs` must pass.
- Motion only on a change of state, under 500 ms per beat, nothing loops, and every motion has a
  `prefers-reduced-motion: reduce` path that keeps the end state and drops the travel.
- No new runtime dependency. No three.js import in a chunk that does not load it today. No Forge `macro` module.
- Keep class names, `data-testid`s and accessible names that k6 suites already use; change looks in CSS.
- `src/core/procedure.ts` parses procedure Steps tables by column position (`procedure.ts:51,70`): do not change
  the Steps table of any procedure page.
- Every Forge resolver call stays under 25 s: Confluence page rewrites go in their own Reset batch.
- Seed numbers the film relies on (HL-30 6 of 8, HL-37 claimed 5 seen 3 allowed 2, MS-WP-03 three comebacks) do
  not change.
- Each task: `npm test`, `npm run typecheck`, `node e2e/copy-lint.mjs`, its own k6 group; the main session builds
  the UI (`npm run build:ui`) before `forge deploy` (dist ships as is) and runs `node e2e/perf-budget.mjs
  static/building/dist`.
- Commits: plain message, no Co-Authored-By or Claude-Session lines; never commit `.claude/`, `CLAUDE.md`, `.env*`,
  `docs/planning`, `docs/private`, `DESIGN.md`.

## Review Focus

1. A contractor with no open items, and a floor held by two work orders of the same contractor: the Contractors lens
   must show a quiet "nothing waiting" state and merge the two work orders, never a blank tower (Task 2 tests).
2. A Reset on a site where a page was deleted or renamed by hand: the page refresh must skip or recreate it, never
   throw and stop the Reset (Task 4 test with a missing page id).
3. Reduced motion on: every new animation must land in its end state instantly (Task 5 and 6 k6 checks emulate
   `prefers-reduced-motion`).
4. A step with no photo yet and a step refused: the money row and the proof strip must draw an empty frame and a red
   cell, not collapse (Task 5 tests with HL-30 at 2 of 8).
5. A contractor or owner opening a surface meant for QA (byline, gadget): quiet empty state, no error box (Task 7).

## Order and parallel lanes

Task 1 runs first in the main session (10 min). Then up to three worktree agents at a time (8 GB Mac), lanes chosen
so no two running tasks own the same file:

| Lane | Tasks | Files owned |
|---|---|---|
| A | 2 then 8 | `sheetMath.ts`, `Sheet.tsx`, `Building.tsx`, `TowerBoard.tsx`, `VpGadget.tsx`, `VpView.tsx`, `Dashboard.tsx`, `vpMath.ts` |
| B | 3 then 4 | `src/core/report.ts`, `src/core/runningBill.ts`, `src/service/billing.ts`, then `src/service/propertySetup.ts`, `src/service/materialsDesk.ts`, `src/forge/confluence.ts`, `src/service/ports.ts`, `src/service/memory.ts`, `src/service/service.ts` (reset and procedurePage only), `static/building/src/Admin.tsx`, `api.ts` |
| C | 5 then 6 then 7 | `viz.tsx`, `CrewMoney.tsx`, `ContractorQueue.tsx`, then `Chain.tsx`, `ProofStrip.tsx`, `Tower3D.tsx`, `styles.css`, then `WallSection.tsx` (new), `PortalStep.tsx`, `AgentsLens.tsx`, `ProcedureByline.tsx`, `BeforeAfter.tsx`, `ResidentBrief.tsx`, `PlanImage.tsx`, `Inspection.tsx`, `src/core/activity.ts`, `src/core/fixers.ts` |

Task 9 (money figures) is read-only investigation in the main session while lanes run. Task 10 (Fable
connectedness check on the built app) runs after merge. Merge order: A, B, C; full unit suite and the touched k6
suites after each merge; then build, deploy to production, Reset the demo, live check.

---

### Task 1: Make room in the size budget

**Files:** Modify `e2e/perf-budget.mjs` (the shell budget, now 704.5 KB with 702.6 KB used).

- [ ] Raise the shell (entry + PersonaApp + CSS) budget by 8 KB and the Chain budget by 4 KB, with a dated comment:
  `// 21 Dec: +8 KB for the Contractors lens and the rest strip, +4 KB Chain for the money row (viz pass).`
- [ ] Run `npm run build:ui && node e2e/perf-budget.mjs static/building/dist`. Expected: PASS.
- [ ] Commit `perf budget: room for the visual pass`.

### Task 2: Contractors lens, rest strip and the Owners lens fix

**Files:**
- Modify: `static/building/src/sheetMath.ts` (add `contractorsLens`, `restStrip`)
- Modify: `static/building/src/Sheet.tsx` (`SheetLens` gains `'contractors'`; lens row; rail; sentence; Owners paint)
- Modify: `static/building/src/Building.tsx:42` (`SHEET_LENSES`), `:396` (pass `workorders={view.workorders}`)
- Modify: `static/building/src/TowerBoard.tsx` (`FloorRail` optional `counts?: Record<number, number>`)
- Test: `tests/sheetMath.test.ts`, `e2e/k6/feature-edges.js` (new group `contractors`)

**Interfaces:**
- Produces: `contractorsLens(units: Unit[], workorders: Pick<WorkOrder,'woId'|'contractorName'|'trade'|'floorFrom'|'floorTo'>[], picked: string | null): { rows: ContractorRow[]; picked: string | null; paint: Record<string, UnitTone>; solid: Set<string>; counts: Record<number, number>; sentence: string }`
  with `type ContractorRow = { name: string; trade: string; spans: [number, number][]; waiting: number; withSite: number }`.
  `waiting` = open items on that contractor's work orders whose next step is the contractor's; `withSite` = open items
  waiting on the site team. Rows sorted by `waiting` descending; `picked` defaults to the first row's name.
- Produces: `restStrip(units: Unit[]): { key: string; tone: UnitTone; unitId: string }[]` (one square per open punch
  item, ordered many, some, fixed; for the tower at rest).

- [ ] **Step 1: Failing tests** in `tests/sheetMath.test.ts`:
  - `contractorsLens merges split work orders`: AquaSeal WO-114 (1 to 10) and WO-113 (11 to 20) give one row with
    `spans` `[[1,10],[11,20]]`.
  - `contractorsLens counts waiting per floor`: two open AquaSeal items on floor 14 and one on 7 give
    `counts` `{14: 2, 7: 1}` and `paint[unit1401] === 'many'` when both floor-14 items are in unit 1401.
  - `contractorsLens with nothing waiting`: a contractor whose items are all proven gives `waiting 0`, every unit on
    its floors in `solid` painted `'fixed'`, and the sentence `"<Name> has nothing waiting on floors 1 to 20."`.
  - `contractorsLens sentence`: `"AquaSeal holds floors 1 to 20 for plumbing. 7 items wait on it."` (use the seed
    numbers the test builds; one item: "1 item waits on it").
  - `restStrip orders by tone` and has one entry per open item.
- [ ] **Step 2:** `npx vitest run tests/sheetMath.test.ts` fails on the missing exports.
- [ ] **Step 3:** Implement both in `sheetMath.ts`. Item to contractor through `snag.woId`; ignore `snag.pick`
  overrides (`// shortcut: pick overrides ignored, upgrade when reassignment ships`).
- [ ] **Step 4:** Wire the lens in `Sheet.tsx`: tab "Contractors" after "Crew"; side column lists `rows` (trade icon,
  name, a 20-notch riser bar with spans filled, `waiting` as a numeral, `withSite` as hollow squares); tap a row
  picks; `paint`, `solid` and `FloorRail counts` come from the lens; primary button "Open Unit NNNN" for the oldest
  waiting unit; the leader ends at that unit's floor (existing `calloutUnit`). Units on other floors go to glass
  through the existing `solid` set. On pick, the riser bar of the picked row draws bottom to top (300 ms CSS
  `scaleY`); reduced motion: no draw.
- [ ] **Step 5:** Owners lens (shot 13 paints nothing): find why `ownersLens(units).paint` reaches `Tower3D` empty
  (`Sheet.tsx:301-305`, `matchKey`) and fix; add a vitest for `ownersLens` with the seeded owner report on 0704.
- [ ] **Step 6:** Tower at rest (shot 01): replace the "7 proven, 17 still open, 1 needs a look." sentence and the
  three-word legend with `restStrip` squares (tap a square opens its unit); keep the single headline sentence.
- [ ] **Step 7:** k6 group `contractors` in `e2e/k6/feature-edges.js`: open lens; the default pick is the row with
  the most waiting; painted unit count equals the sentence's number; pick VoltLine and the rail counts change; reduced
  motion shows the bar at full height at once. Run `HL_ONLY=contractors bash e2e/k6/run.sh feature-edges` (see
  `e2e/k6/README.md` for the exact runner). Expected: 0 fails.
- [ ] **Step 8:** Commit `Tower: Contractors lens, rest strip, Owners lens paints its units`.

### Task 3: Handover record and pay app pages as pictures

**Files:** Modify `src/core/report.ts`, `src/core/runningBill.ts` (`certPage`, line ~674), `src/service/billing.ts`
(~1111 `writePage`); Test `tests/report.test.ts`, `tests/runningBill.test.ts`.

**Interfaces:** Produces nothing new for other tasks. Uses the existing `fullWidth(pageId)` behaviour: move it to the
Confluence port as `setFullWidth?(pageId: string): Promise<void>` in `src/service/ports.ts` only if Task 4 has not;
coordinate by name: Task 4 owns the port method, this task calls `confluence.setFullWidth?.(id)`.

- [ ] **Step 1: Failing tests.** `report.test.ts`: the record body (a) has no "witness" and names the signer's role
  ("site engineer"), (b) leads with the before and after `ac:image` pair when URLs exist, (c) has one row of step
  photos with a green `status` lozenge "Proven" per proven step, (d) puts hashes and readings inside an
  `ac:structured-macro ac:name="expand"`, (e) links back to the item on the tower (the app page URL with
  `?unit=<unitId>&item=<key>` the Confluence byline already uses). `runningBill.test.ts`: `certPage` (a) has no
  "Fictional" or "sample", (b) has a `status` lozenge per line, green "Pay" or yellow "Hold", (c) has no table wider
  than 6 columns, (d) leads with a one-row table whose cell widths are the certified and withheld shares.
- [ ] **Step 2:** Run both; expected FAIL.
- [ ] **Step 3:** Implement in `report.ts` and `runningBill.ts`; `billing.ts` calls `setFullWidth` after writing.
- [ ] **Step 4:** Tests pass; `npm test` green.
- [ ] **Step 5:** Commit `Confluence: handover record and pay app lead with photos and status`.

### Task 4: Refresh stale Confluence pages and write the space home

**Files:** Modify `src/service/propertySetup.ts` (~323 `createStarterProcedures`), `src/service/materialsDesk.ts`
(~827 `demoPolicy`), `src/service/service.ts` (Reset batches and `draftLocalRules` ~2691; record page refresh
~4350), `src/forge/confluence.ts`, `src/service/ports.ts`, `src/service/memory.ts`, `static/building/src/api.ts`
(Reset batch list), `static/building/src/Admin.tsx` (only if the batch needs a line); Test new
`tests/pagesWords.test.ts`, `tests/resetTake.test.ts`.

**Interfaces:**
- Produces on the Confluence port: `setFullWidth?(pageId: string): Promise<void>` and
  `spaceHomeId?(spaceKey: string): Promise<string | undefined>`; memory fakes for both.
- Produces service method `refreshPages(caller): Promise<{ updated: number; skipped: number }>` run as its own Reset
  batch after the existing ones.

- [ ] **Step 1: Failing test** `tests/pagesWords.test.ts`: render every page body the app writes (starter
  procedures, materials policy, rules page approved, handover record, cert page, property book, space home) and fail
  on `/witness|HandoverLens|fictional|sample|India|\bsnag|illustrat|Welcome to your new space|!/i`.
- [ ] **Step 2:** `tests/resetTake.test.ts`: after Reset, the in-memory Confluence holds the space home with a
  `children` macro and one sentence, the starter pages' bodies equal `renderProcedurePage(def)`, the rules page says
  Approved when Setup's rules are approved, and a page id that no longer exists is skipped with no throw.
- [ ] **Step 3:** Run both; expected FAIL.
- [ ] **Step 4:** Implement `refreshPages`: update a page only when its body differs (no new version otherwise);
  home body: one sentence "Repair procedures, handover records and pay apps for DemoDev Skyline, kept by
  SmartSnagFix." then a `children` macro; set full width on every page it writes. Add the batch to the Reset sequence
  in `api.ts` so it runs in its own resolver call.
- [ ] **Step 5:** Tests pass; `npm test` green.
- [ ] **Step 6:** Commit `Confluence: Reset refreshes old pages and writes the space home`.

### Task 5: Dollars on the proof rail

**Files:** Modify `static/building/src/viz.tsx` (MiniRail ~90), `CrewMoney.tsx`, `ContractorQueue.tsx`,
`styles.css` (money row rules only, in a new block at the end); Test k6 `e2e/k6/money.js` (new group `rail-money`).

**Interfaces:**
- Produces: `MoneyRow({ cells }: { cells: { step: number; amount: number; state: 'proven' | 'held' | 'refused' | 'open' }[] }): JSX.Element`
  exported from `viz.tsx`, the same width and cell count as `MiniRail`, `data-testid="money-row"`, each cell
  `data-state`.

- [ ] **Step 1:** k6 group `rail-money` fails first: on HL-37 the panel shows `money-row` with 8 cells, held cells
  carry their dollars, and the old sentence "$960 held on Pay app #1..." is gone (it moves behind a tap on the cell);
  on the contractor queue (shot 59) the amber cell carries "$650".
- [ ] **Step 2:** Implement `MoneyRow`; `CrewMoney` renders it under the rail in place of its sentence; proven cells
  solid green, held hatched amber (reuse the Money lens hatch), refused red, the total as one numeral at the right.
  When a cell's state changes to proven, its fill wipes left to right in 300 ms; reduced motion: no wipe.
- [ ] **Step 3:** Run the group and `redesign-panel.js`; expected 0 fails. `npm test` green.
- [ ] **Step 4:** Commit `Panel: dollars sit on the proof rail`.

### Task 6: The chain closes on camera, and the panel links to the tower

**Files:** Modify `static/building/src/Chain.tsx`, `ProofStrip.tsx`, `Tower3D.tsx` (unit material colour only),
`styles.css` (rail motion block); Test k6 `e2e/k6/redesign-panel.js` (new group `chain-motion`).

**Interfaces:** Consumes `MoneyRow` from Task 5 (do not edit `viz.tsx`). Produces CSS classes `hl-rail--refused`,
`hl-rail--proving`, `hl-rail--closed` on the existing rail element.

- [ ] **Step 1:** k6 group `chain-motion` fails first: (a) pressing Done on HL-30 adds `hl-rail--refused` and every
  empty cell gets `data-stamp="refused"`; (b) after sign on a ready item the rail gets `hl-rail--closed`; (c) the panel
  has a "See it on the tower" link that opens the project page at the item's unit; (d) with reduced motion the end
  classes are present and no animation runs (`getAnimations().length === 0`).
- [ ] **Step 2:** Implement: refused = empty cells stamp red 60 ms apart (CSS `animation-delay` by index), total
  under 500 ms; proven = photo drops in (150 ms scale 0.96 to 1 and fade); closed = a line draws through the cells
  (400 ms) and the hold tag flips to the green check. Step text under the rail folds behind "Steps" (shots 35, 36,
  50): the rail and `ProofStrip` carry the steps; the sentences open on tap.
- [ ] **Step 3:** In `Tower3D.tsx`, when a unit's tone changes, lerp its material colour over 400 ms (no new
  geometry; reduced motion: set at once).
- [ ] **Step 4:** Remove the "AI suggestion" eyebrow at `Chain.tsx:791` (lead with the verdict word).
- [ ] **Step 5:** Run the group and `redesign-panel.js`, `demo-beats.js`; expected 0 fails. `npm test` green.
- [ ] **Step 6:** Commit `Panel: the chain stamps, proves and closes; unit fades to its new tone`.

### Task 7: Wall section, byline steps, Agents card, label clean-up

**Files:** Create `static/building/src/WallSection.tsx`; Modify `PortalStep.tsx`, `AgentsLens.tsx`,
`ProcedureByline.tsx`, `BeforeAfter.tsx:147`, `ResidentBrief.tsx:76`, `PlanImage.tsx:56`, `Inspection.tsx`,
`src/core/activity.ts:116`, `src/core/fixers.ts:6`, `src/service/service.ts` (`procedurePage` only: add per-step
counts); Test `tests/procedurePage.test.ts`, new `tests/wallSection.test.ts`, k6 `e2e/k6/inspection.js`,
`e2e/k6/agents.js`.

**Interfaces:**
- Produces: `WallSection({ procedureId, current, proven }: { procedureId: string; current: number; proven: number[] }): JSX.Element | null`
  (inline SVG; returns null for any procedure but MS-WP-03).
- Produces: `layerOf(procedureId: string, step: number): 'pipe' | 'board' | 'coat1' | 'coat2' | 'bed' | 'tile' | null`
  exported from `WallSection.tsx`.
- `procedurePage` result gains `steps: { n: number; name: string; atStep: number; cameBack: number }[]`.

- [ ] **Step 1: Failing tests.** `wallSection.test.ts`: `layerOf('MS-WP-03', n)` maps the eight steps (read the step
  names from `src/seed/demodev.ts`) and `layerOf('MS-EL-02', 1) === null`. `procedurePage.test.ts`: MS-WP-03 returns
  `steps[7].cameBack === 3`.
- [ ] **Step 2:** Run; expected FAIL. Implement both.
- [ ] **Step 3:** `WallSection`: isometric cutaway of a shower wall and floor corner, layers pulled apart (stud and
  pipe, backer board, membrane coat 1, coat 2 with a 4 in upturn dimension line, mortar bed, tile); proven layers ink,
  the current layer amber, later layers outline; when a layer proves it slides into place (300 ms; reduced motion:
  none). Mount it on the portal step screen above "Take photo" for MS-WP-03 steps (shots 60, 63, 64).
- [ ] **Step 4:** `ProcedureByline`: the eight-cell rail with a count per cell (items at that step) and the comeback
  count on its step in red; the key list moves behind "See items". Contractors and owners get the quiet line "No
  punch item uses this page yet." (no error box).
- [ ] **Step 5:** `AgentsLens`: the job card opens on its first stamp so the stage is never empty (shot 08).
- [ ] **Step 6:** Labels (review 2): "AI suggestion" `BeforeAfter.tsx:147` and "Rule check, no AI"
  `ResidentBrief.tsx:76` go; "samples" `activity.ts:116`, "SAMPLE-" `fixers.ts:6`, "(illustration)"
  `PlanImage.tsx:56` go. Keep the video check verdict words Green and Suspicious; the label reads "Video check".
- [ ] **Step 7:** `npm test`, k6 `inspection.js`, `agents.js`, `phone.js`; expected 0 fails.
- [ ] **Step 8:** Commit `Wall section on the step, byline as a rail, Agents card opens on its first stamp, labels out`.

### Task 8: VP gadget and Rework numbers as pictures

**Files:** Modify `static/building/src/VpGadget.tsx`, `VpView.tsx`, `Dashboard.tsx` (rework numbers only),
`src/core/vpMath.ts` if a helper is needed; Test `tests/vpReport.test.ts`, k6 `e2e/k6/persona-vp.js`.

- [ ] **Step 1:** k6 `persona-vp.js` fails first: the gadget shows the 2D tower grid with comeback units red, no stat
  tile grid (no element with class `hl-stat`), a contractor row is a `StackBar`, and the grey wrap block from shots 05
  and 53 is gone.
- [ ] **Step 2:** Implement: lead with the 2D unit grid (`UnitGrid` from `TowerBoard.tsx`, read only, do not edit it);
  three numerals in one line; each "out of line" row as its picture (rail with cell 8 red and "x3", two bars for held
  money, crew figures via `IconCount`); "By contractor" as the riser bars from Task 2's `ContractorRow` (import the
  type and `contractorsLens` from `sheetMath.ts`); every row opens the tower at that unit or lens.
- [ ] **Step 3:** `npm test`, k6 `persona-vp.js`, `tower-dashboard.js`; 0 fails.
- [ ] **Step 4:** Commit `VP gadget: the building and bars, not tiles`.

### Task 9: Why the money figures differ (main session, read only first)

- [ ] Trace the three figures (app $694 certifiable and $2,060 withheld, shots 02 and 03; Confluence pay app $1,014
  and $1,740; gadget $4,340 held, shot 53) to their functions. If they are different moments (pay app 1 certified vs
  pay app 2 running vs all held money), make each label say which ("Pay app #1, certified Dec 15", "Pay app #2 so
  far", "Held across all pay apps"). If one is a bug, fix it with a test. Report in the morning note.

### Task 10: Connectedness check (after merge, fresh Fable reviewer)

- [ ] With the built app in mock mode, a fresh Fable subagent walks from the tower to every screen in
  `CONNECTED-MAP.md` and back, and lists any screen with no path from the tower or no way back. Fix each with a link
  (no new screens).

---

## Self-review notes

- Spec coverage: Contractors lens (2), walls of text: panel (5, 6), portal (5, 7), lenses (2), gadget and rework
  numbers (8), Confluence pages (3, 4), byline (7); 3D and motion (2 rail draw, 6 chain and unit fade, 7 wall
  section); connectedness (6 tower link, 3 record link, 8 rows open the tower, 10 audit); defects: Owners blank (2),
  KPI grid (8), labels (6, 7), money mismatch (9), "failedCorrect" and the run-together row 19 (fold into 6 where the
  text lives in Chain.tsx; else note in 9's report).
- Cut, with reasons: Forge macro (judge: invisible on mute; build: med-high risk), new 3D meshes (load risk),
  Settings visuals E2 to E5 (low demo value), raise-by-plan E7 (M, medium, touches FlatPlan the demo films).
- Budget: lane A 3.5 h + 1.5 h, lane B 1.5 h + 2 h, lane C 2 h + 2.5 h + 2.5 h. Wall clock about 7 h with three lanes.

---

# Revision 1 after the Fable plan review (reviews/5-plan-review.md). This section wins over the tasks above.

Read `../design-research/viz-21dec/reviews/5-plan-review.md` in full before starting: its blockers B1 to B6, changes
C1 to C14 and the connectedness table (#1 to #16) are part of this plan unless struck below.

## Done in the main session
- Task 1 (budget) done, 512e409. `openTowerAt(query: string)` added to `static/building/src/api.ts` (ec7e689):
  `flat=<unitId>&snag=<key>`, `tab=<lens>` (+ `pick=<name>` for Contractors), or `''`. No lane edits `api.ts`.

## Global changes
- k6 runs in mock mode: use HL-3 (gate), HL-10 (claim over allowance), HL-19 (comeback); HL-30/HL-37 are live only.
  Run one group with `HL_ONLY=<group> k6 run e2e/k6/<suite>.js`; one k6 run at a time per lane (8 GB Mac).
- Each lane updates every suite its change breaks (B6 table) in the same commit as the change.
- CSS ownership (C6): lane A `styles/sheet.css`, `styles/tower.css`, `styles/vp.css`; lane B none in the UI except
  `styles/procedure.css`; lane C `styles/item.css`, `styles/phone.css`, and the new `styles/wall.css` imported by
  `WallSection.tsx` only. Nobody edits `styles.css`. Run `node e2e/perf-budget.mjs static/building/dist` before each commit.
- Honest numbers (B1, C13): no dollar figure is computed in the page; Task 9 changes labels only.
- No manifest change.

## Lane A (owns Sheet.tsx, sheetMath.ts, Building.tsx, TowerBoard.tsx, VpGadget.tsx, VpView.tsx, Rollup.tsx, Dashboard.tsx, AgentsLens.tsx, Admin.tsx, DoorCodes.tsx, Ledger.tsx, RunningBill.tsx, src/core/hops.ts openScreen list)
1. Task 2 as written plus: `UnitGrid` takes `paint` and floor `counts` (B5), so lenses colour the 2D tower too, and
   `FloorRail` shows `counts` even when `paint` is set; a DOM hook `data-painted="<n>"` on the sheet root (B2);
   no-work units paint `clear`, not `fixed` (C4); counts defined as in C4 (`withSite` = the `rewalkLine` predicate,
   owner reports with `triage: 'pending'` left out); `woId` added to the local `Snag` type; `pick=<name>` query read;
   `contractors` added to the Rovo `openScreen` list (connectedness #15). Rest strip per C5: keep `rewalk-line` as
   screen-reader text with its test id and keep the legend's filter; squares grouped by tone, tap a group filters.
   Fix why the Owners lens paints nothing (check B5 first).
2. Task 8 per C8: three numerals in one line, one `StackBar` per contractor from the summary already loaded, one
   "Open the tower" link at the top, contractor row opens `tab=contractors&pick=<name>`, a key opens
   `flat=..&snag=..` (connectedness #3). No grid in the gadget. Same change on the Rework numbers (shot 05).
3. Connectedness #1 (Admin "Open the tower" button), #9 (Scorecards and Settings Contractors rows open
   `tab=contractors&pick=`), #10 (CrewToday row to `tab=crew`), #11 (Door codes unit number opens `flat=`).
4. Task 7 step 5 (Agents card opens on its first stamp).
5. If time remains: Ledger (shot 45) as one `StackBar` per party with one sentence; bill lines drawer (shot 03) as a
   `ProgressBar` per line. Both read amounts the page already has; compute nothing.

## Lane B (owns src/service/*, src/core/report.ts, src/core/runningBill.ts, src/core/procedure.ts, src/forge/confluence.ts, src/seed/*, src/core/compare.ts, src/core/activity.ts, demoLoad.ts, ProcedureByline.tsx, BeforeAfter.tsx, ResidentBrief.tsx, PlanImage.tsx, Inspection.tsx, tests for these)
1. Task 4 per B4, C3, C10, C11: the refresh is a phase of `resetDemo` (`from === keys.length + 1`, then
   `next: keys.length + 2` runs the keeper), with the item batches' time budget and resume, writes in groups of 4;
   no new port methods (use `setPageProperty` and `spaceId()`'s response for `homepageId`); fix
   `service.ts:4354` so an existing record page is updated with the fresh body; starter pages get keeper baselines
   after rewrite; materials policy rewrite re-pins; seed "Sample" strings go (C10); `pagesWords.test.ts` strips markup
   before matching and adds `\breal\b` and "AI suggestion". Update `tests/demoLoad.test.ts`, `kvsBudget.test.ts`,
   `olderSite.test.ts` as needed.
2. Task 3 per B3, B4, C12: the tower link comes in from the caller via `deps.towerUrl(`flat=..&snag=..`)`; the
   no-photo layout (a lozenge per step, no empty image table) is the tested default; pay app gets two lozenges with the
   amounts (no width-share table); links back on every page the app writes (connectedness #5 to #8: pay app to
   `tab=bills`, home "Open the tower in Jira", rules pages to `tab=rules`, policy and property book to the root).
3. MS-WP-03 on camera (walls list): `renderProcedurePage` wraps the Steps table in a native `expand` and appends a
   one-row eight-cell strip after it (step number, short name, a lozenge on video-check steps); round-trip vitest
   `parseProcedurePage(renderProcedurePage(def))` unchanged. Nothing above the Steps table.
4. From Task 7: `procedurePage` gains `steps` (per-step `atStep` and `cameBack`); `ProcedureByline` draws the eight-cell
   rail, each cell a link to the first item at that step, the red comeback cell opens `tab=vp` (connectedness #4);
   contractors and owners get nothing rendered (C14); `PortalView` gains `procedureId` and `proven: number[]` (C9) for
   lane C's `WallSection`.
5. From Task 7 step 6 with C7: labels out ("AI suggestion" in `BeforeAfter.tsx:147` and `src/core/compare.ts:107`
   with `tests/compare.test.ts`; "Rule check, no AI"; "samples" `src/core/activity.ts:116`; "SAMPLE-"
   `src/seed/fixers.ts:6`; "(illustration)" `PlanImage.tsx:56`; "AI check" becomes "Video check" in `Inspection.tsx`),
   updating the suites in the B6 table.

## Lane C (owns Chain.tsx, ProofStrip.tsx, CrewMoney.tsx, ContractorQueue.tsx, PortalStep.tsx, viz.tsx, Tower3D.tsx, Replay.tsx, Replay3D.tsx, UnitView.tsx, WallSection.tsx new, styles/item.css, styles/phone.css, styles/wall.css new)
1. Task 5 per B1 option (a): the money row shows held pieces only, a tag on the cell where a held piece has a `seq`,
   hatched amber, total = `job.held`; QA's panel uses `claimRelease` (`Chain.tsx:1110 MoneyLine`), the phone uses
   `PortalStep.tsx:451`; the sentence moves behind a tap. Update `personas.js` and `persona-contractor.js`.
2. Task 6 plus: the gate refusal (shot 21) keeps one sentence of its four (review 2); "failedCorrect" at
   `Chain.tsx:1183` fixed; "See it on the tower" in the panel header, shown folded and in the narrow column, hidden
   when the panel is the drawer over the tower (connectedness #2, #13), and on the error screen 49 (#12); the
   `Tower3D` lerp calls `invalidate()` each frame for its 400 ms (C14).
3. `WallSection` (Task 7 steps 1 to 3, using `procedureId` and `proven` from lane B's `PortalView`; until lane B lands,
   read them as optional and render nothing) mounted in three places (C1, C9): the Jira panel step detail, the inset in
   Watch the repair, and on the phone under "Take photo" in place of the duplicate procedure line.
4. 3D (C1): in `Replay3D.tsx`, for MS-WP-03, the wall's layers as thin planes pulled apart, hollow (outline) until
   their step is proven, sliding into place as Watch the repair plays each step. Lazy chunk only; no new dependency.
   This is the hero image (review 3, 2A). Do it after 1 to 3.

## Merge and finish (main session)
Merge A, then B, then C into `feat/ux-proof-first`; after each: `npm test`, `npm run typecheck`, `node
e2e/copy-lint.mjs`, the lane's k6 suites, `npm run build:ui`, perf budget. Then the full k6 run, `forge deploy -e
production`, Reset the demo, live check of the tower lenses and all 22 Confluence pages, Task 9 live comparison,
then Task 10 (a fresh Fable reviewer, given the 80 INVENTORY rows with path-in and path-back columns) before telling
the owner.

# Revision 2: Lane D (after the screen-map review, reviews/6-ia-review.md). Owner, 21 Dec: "Completely redesign if needed, also visualize everything. No wall of text or rows of text or items."

Lane D starts when the first of lanes A to C finishes (8 GB Mac: three builders at most). Read
`../design-research/viz-21dec/reviews/6-ia-review.md` in full; its Lane D table is the task list, with these changes:
- D1 without the photo crop: the small sparkle mark on generated photos stays (Google's terms; the README discloses).
  Keep the FlatPlan item tile, Recheck frames and the "sample" word in the import link.
- D3 waiting strip: photo tiles on the tower are the default; the old list stays reachable only behind "Open as a
  list" so Raise, Crew today, Procedure changes and Send list keep a path (review 6 gap 1).
- Then in order: D2 Teamwork Graph status picture, D6 Teamwork Graph memory on the job card, D5 Rules flag card
  (two bars, floor column, signed stamp), D4 plan approval as a large rail.
- Stretch in this order if hours remain: owner "What happened" as a dated rail with photos (TenantHome.tsx), the
  contractor step screen (ContractorActions.tsx, shot 60) with text cut and the wall section, reading gauge and crew
  figures, agent activity as a tape of stamps.
- Files: only those in review 6's Lane D table plus TenantHome.tsx and ContractorActions.tsx; mounts into files
  other lanes own (Sheet.tsx, Decide.tsx) are done by the main session at merge.
Same global constraints, test and commit rules as the other lanes.

# Revision 3: Lane E, the homeowner path judges try (owner, 21 Dec 20:30 IST)

Owner: "show every feature for one punch list, and then for judges ... a normal user where they can point and mention
the issue and that creates a Jira issue, and the entire flow: find a suitable vendor near him and send a list of things
the user has to be aware of, like switching off power, what this state's laws provide, and recommend what kind of
procedure he should ask the vendors so he does not get cheated."

What exists: the owner home "Report a problem" (TenantHome.tsx) files an owner report that lands in Jira for triage;
the public phone page (remote-agent: ZIP, point and speak, Gemma photo read, fixed-rule safety line, fixers near);
in the app, WhoCanFix.tsx (ranked fixers with distance rings, src/core/nearby.ts), the state rules pack (warranty years,
response days, cited), the procedure library (steps per defect, src/core/procedure.ts and the seed).

Build: after the owner sends a report, one screen "What happens next" (new OwnerNext.tsx, pure core in new
src/core/ownerNext.ts with vitest), drawn, not rows of text:
1. Safe now: the fixed-rule safety line for the hazard (switch off the power at the breaker, shut the water valve), as
   one icon and one sentence; same rules as public.ts SAFETY (move the table to src/core so both use it).
2. Your rights here: the state's rules as a line of years and days (builder fixes within N days, systems covered to a
   date), each with its citation on tap. Information only, not legal advice.
3. Who can fix it near you: WhoCanFix with the rings; covered by warranty means the builder's contractor is assigned
   and shown first; outside warranty shows the nearby fixers.
4. Ask the fixer for these: the matched procedure's critical steps as a rail of icons with a few words each (photo of
   the moisture reading, pressure test held 15 minutes, membrane 4 in up the wall), "so you are not charged for a step
   nobody did". Steps come from the procedure, never a model.
5. The Jira item it created, as a link for staff; the owner sees its state on the owner home rail.
Also on the public phone page (remote-agent/web/app.ts, src/public.ts): add 2 and 4 after the fixers (no Jira item
there; it stores nothing by design).
Judge path: README Try it and Start here gain "As a homeowner: open the portal as the owner of Unit 0504, Report a
problem, point the camera, see what happens next" (README edit by the main session).
Files: TenantHome.tsx, OwnerNext.tsx (new), styles/owner.css (new), src/core/ownerNext.ts (new), src/core/safety.ts
(new, moved from public.ts), remote-agent/src/public.ts, remote-agent/web/app.ts, the owner report resolver in
src/service (only the function that files the owner report, to return the hazard, trade, state and matched procedure),
tests, k6 persona-resident.js and persona-public.js.

# Rule for every gap from the linkage audit (owner, 21 Dec 21:00)
Every gap found is fixed linked AND visualized: what the eye sees, never a new list, table or paragraph. Audit rounds repeat until a fresh round finds no new gap (design-research/viz-21dec/linkage/).
