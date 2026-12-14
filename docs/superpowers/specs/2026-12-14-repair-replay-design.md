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

## The room

The item's own scan when it has a layout; else the demo's sample room, labelled "Sample room layout, drawn for the demo. It is not a scan of this home."

## Entry points

The item panel (under the job card), the Trail block the VP view opens, the crew portal (read only), and the owner's item history.

## Performance

`Replay.tsx` holds controls and caption only. `Replay3D.tsx` (three.js, the dollhouse) is its own lazy chunk, loaded when a replay opens. The stage, caption and slider keep their size from the first frame, so nothing moves while it loads. Closing unmounts the canvas and frees the WebGL context.

## Checks

`tests/replay.test.ts` (core and service), `e2e/k6/replay.js` (journeys and edges).
