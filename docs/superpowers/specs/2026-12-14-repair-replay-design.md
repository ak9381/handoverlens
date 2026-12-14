# Watch the repair: design

Owner, 14 Dec: "We show a 3D model of the unit, then the affected part in red and a date slider which will show labor and what was done at what time and day and labors like a live playback!"

## Problem

A punch item's history today is a list of rows (the thread) and a drawing of the chain (the trail). Both are correct and both take reading. An owner, a VP or a contractor asking "what happened to this leak, and when" wants to see it happen in the room, in order, in under a minute.

## How it works

One button, "Watch the repair", opens the replay in place, full width. The room is the existing Room in 3D dollhouse, unchanged. On top of it:

- the spot: a marker at the item's pin with a steady ring on the floor, red while open, amber while being fixed, green once proven. Color always comes with words ("HL-14 proven").
- the crew: small low-poly figures in ink, one per person the contractor recorded on that step (one when the step names no crew, up to six).
- the step photo, top right of the room, when the event has one. Tap opens it large.

Under the room: one caption ("Nov 9, 8:31 AM. Ray Kim recorded step 5: 0 psi drop, limit 1.5."), Play or Pause, and a slider with one tick per event. Play moves event to event, 1.2 s each. With reduced motion there is no playback: the button steps one event per press. Keyboard: arrows on the slider move one event, Space plays or pauses, Escape closes. The caption is aria-live.

A comeback plays the whole chain: HL-14 to green, then "Came back as HL-19, so the spot is open again." in red, then HL-19's steps in amber.

No WebGL, or a screen under 320 px: the same events as a list (the thread list's look), the current one highlighted.

## Data

`src/core/replay.ts`, pure: `chainKeys(snags, focus)` and `buildReplay(focus, items, { owner, nameOf, timeZone })`.

```
Replay = { focus, unitId, room, timeZone?, spots: { issueKey, room, x, y }[], events: ReplayEvent[] }
ReplayEvent = { at, issueKey, kind, stepNo?, name?, label, crew?, photoKey?, reading?, limit?, state }
kind  = reported | triaged | cause | plan_approved | step_recorded | witnessed | claim | rejected | signed | came_back
state = open | fixing | proven
```

Every event is a stored audit row; its evidence comes from the stage record it names. Notices, drafts and who pays are left out. x and y are the pin as fractions of the room's box, mapped onto the floor of the 3D room; an item whose own scan has a 3D pin uses that pin.

Service: `getItemReplay` (panel, VP trail, owner home) and `portalReplay` (crew portal, by the request linked to the item). Site staff read names. A contractor reads items on its own work orders only, each item on the chain checked on its own. An owner reads their own unit only, by role: no names, step names, readings, crew claims or money.

## The unit model (15 Dec)

Owner, 15 Dec: "overlay the images on the 3D model", "show the entire unit first and then zoom into the snag when selected", and the model must look like the tower.

When the unit has a plan (the demo types in `src/core/layout.ts`, the plan FlatPlan draws), the stage is `UnitModel3D.tsx`: the plan as the tower's unit pulled out and opened up. Floors per room in the tower's room colors, walls in the tower's slab white with its mullion edge lines, glass with mullion fins at the plan's windows, door gaps from the plan, a balcony rail. Inner walls stand at the tower's cut height (1.25 m); edge walls stand full height until they face the camera, then are cut low (dollhouse cutaway). Soft rounded boxes for what each room holds, in the tower's quiet tones. The tower's light rig, ground and fog.

- Opens on the whole unit (three-quarter view, fitted to the stage), every item in the unit as a marker as it is today. A marker is an HTML button on the model: a small disc in the state color in a thin ink ring, the key beside it in ink, and an ink stem down to a disc on the floor.
- A beat after the first frame, or on Play, the camera flies (0.8 s ease, a cut with reduced motion) to the replayed item: square to the photo's wall, the pin and the photo in view. From then on the chain's markers show the moment being replayed (a comeback not raised yet has no marker). "Whole unit" flies back.
- Tapping a marker flies to it. An item on the chain jumps the replay to where that item starts; any other item is replayed in its place (not in the crew portal).
- The photo of the latest event with one (the raise photo, each step photo, a re-check photo) stands on the model: a 4:3 board in a thin ink frame on the nearest wall within 1.5 m, facing into the room, or upright behind the pin. A new photo fades in over 200 ms (a cut with reduced motion). A tap opens it full size; for the keyboard the same button shows on focus. Textures load lazily, at most 1024 px, freed on close.
- The crew stand either side of the pin, a step out from the photo's wall.

Data: `Replay.items` (every item in the unit the viewer may read, with its pin as fractions of its room, a drawing pin put back into its room) and `getUnitItems({ unitId })` for a unit opened with no item (the tower's entry, `UnitView.tsx`: `{ unitId, focusIssueKey?, role, onClose }`).

## The room (a unit with no plan)

The item's own scan when it has a layout; else the demo's sample room, labelled "Sample room layout, drawn for the demo. It is not a scan of this home."

## Entry points

The item panel (under the job card), the Trail block the VP view opens, the crew portal (read only), and the owner's item history.

## Performance

`Replay.tsx` holds controls and caption only. `UnitModel3D.tsx` and `Replay3D.tsx` (three.js) are lazy chunks; the unit model starts loading when a replay opens, alongside the timeline. Walls, glass, fins and shade are merged into a few meshes so the first frame is quick (budget: 1.5 s to the drawn frame at 1440, 3 s at 4x CPU). The stage, caption and slider keep their size from the first frame, so nothing moves while it loads. Closing unmounts the canvas and frees the WebGL context.

## Checks

`tests/replay.test.ts` (core and service), `tests/uiUnitModel.test.ts` (walls, cutaway, furniture, photo placement), `e2e/k6/replay.js` (journeys and edges).
