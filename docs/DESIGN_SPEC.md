# SmartSnagFix design spec: the drawing sheet (locked 17 Dec 2026)

The owner's pick: the drawing sheet skeleton and its ink on cool paper color system, with the proof strip of step
photos along the bottom and a pinned action bar on small frames. No blue field anywhere. This file and
`static/building/src/styles/tokens.css` are the only sources for looks. `docs/FUNCTIONAL_CONTRACT.md` is the only
source for what a screen does. A builder reads these two and the tokens, not the old layout or its CSS.

## 1. The idea

A punch list is marked up on drawings. The screen is a drawing sheet: the building is the drawing, a title block on
the right says the one thing that matters now, and an ink leader line joins the place on the building to the
sentence about it. Photos are the proof and are shown large. Color means a state and nothing else.

## 2. Tokens (see tokens.css)

- Paper, three tones, and ink, three tones. Cool and neutral. Dark is the negative of the sheet, neutral, never warm.
- The accent is ink. The one filled button on a screen is solid ink. Links are ink and underlined.
- Three state colors, each with solid, edge, text and soft values: held (ochre), refused or open (brick), proven
  (field green). They color units, the square status mark, bars and the hatch. They never decorate.
- The 3D scene reads `--scene-*` at mount and on a theme change. `colors.ts` holds no hex.
- Type: Atkinson Hyperlegible Next, and Atkinson Hyperlegible Mono for money, keys, stamps and dimensions.
  Steps: display 40 (28 on small frames), title 28, 22, 17, body 15, small 14, Mono caption 13, micro 12 for photo
  stamps only, Mono numerals 32. Weights 400 and 800
  (700 for small strong text). The largest text on a screen is at least 2.4 times its body text.
- Corners: 0 for layout, photos, sheets and drawers; 2 px for controls. No shadow anywhere. Depth is a rule or a tone.
- Rules: a hairline for structure, a full ink line for the sheet frame and the leader.

## 3. Avoid, and use instead

| Area | Avoid | Use instead |
|---|---|---|
| Status | Pills, chips, tags, a colored word alone | A 10 px square mark in the state color, then one word in ink. In 3D the unit carries the color |
| Labels | Eyebrows, all caps, a label above a block that names itself | A sentence that says the thing, or nothing |
| Home | A sidebar of links, a tab strip, stat boxes, chart cards, a ticket list at rest | The building on 70 percent of the sheet, the title block with one sentence and one filled button |
| Detail | A modal over the building, a route jump, a third level | The sheet fills around the stage: context left, detail right, proof and time along the bottom. Two levels at most |
| 3D | A small gray model in a wide empty frame; a legend box; another model in its place | The same tower and unit models, framed so the building fills at least half its stage; ghosting to show a selection, a floor or a filter |
| Photos | Thumbnails under text; "No photo" boxes at rest | The photo first and large, with step, time and person stamped in Mono on its lower edge; "AI sample" as plain text in the stamp |
| Numbers | A number alone | The number with its baseline in the same sentence, and it is a button to its records |
| Exceptions | A banner, a toast, a count badge | One block: why, who owes the next move, by when, the one exit |
| The decision | A long disabled primary under a form; equal buttons | One solid ink button named for what it does with the money; the other choice is a text button; a reason is asked after the tap, in the same block |
| Rule line | A badge, quoted code text, a chevron, another step's rule | One line with the scale icon stating a checked finding for this step, or "No checked rule here." The whole line is the button to its detail |
| Type | 12 and 13 px for most text; 400 against 600 | The scale above |
| Color | Any blue field, cream, warm dark, terracotta, purple, indigo, a gradient, glow, glass blur, a hex in a component | Tokens only |
| Buttons | An arrow on a button, an icon alone, "Submit" | A verb and its object: "Record step 6", "Certify $694". Icon buttons carry a word at 1100 px and wider |
| Copy | Two word sentences, "real" for emphasis, long dashes, the raised dot separator, terms from outside US site practice | Short full sentences, commas and periods, US terms: punch item, pay app, retainage, unit |
| Motion | A fade on every block; a tower that turns forever | One move that explains: the camera eases to the unit as the others ghost. Reduced motion gets the end state. The canvas renders on demand |
| Empty, loading, error | A spinner in a blank frame; "No data" | The building in outline with one sentence; the service's own words and "Try again" |
| Demo aid | A dashed floating label | A plain menu button in the title block, demo sites only |

## 4. The sheet at rest (Tower surface)

Frames: wide is 1100 px and up; narrow is below.

| Region | Wide | Narrow |
|---|---|---|
| Stage | Left 70 percent, full height, no box around the canvas. The building fills at least half the stage area | Top 52 percent of the viewport |
| Title block | Right 30 percent, always present, an ink rule on its left edge | A sheet under the stage; the sentence and the filled button are on the first screen |
| Lens row | Plain words along the stage's bottom edge, the current one in weight 800 with an ink rule above it | The same row, scrolls inside itself if it must; never covers text |
| Filter row | Plain words above the lens row, left; "All" first | Behind one "Filter" button that opens a sheet |
| Leader | A 1 px ink line from the unit the sentence is about to the sentence. When the sentence is about no single unit, no leader is drawn | A short tick from the stage's lower edge to the sentence |
| Property line | Property name and "Fictional DemoDev data." at the title block's foot | Under the lens row |

Title block at rest, top to bottom: the role menu; the lens's one sentence at display size; one supporting sentence
at body size; one solid ink button that opens the place the sentence is about; a text button "See all N that wait
on you" (it carries the `view-list` testid and opens the lists in the title block). No rows of items at rest.

The legend is not a box. The sentence's supporting line carries the counts with their square marks ("1 many open,
18 some open, 3 all fixed"), each a button that applies that filter.

## 5. Lenses

One tap each, the same building, a different coloring and a different sentence. A lens is shown only to roles the
contract allows and only when the page has its data from the one opening call.

| Lens | Colors the units by | The sentence (a baseline in every one) | Testid |
|---|---|---|---|
| Items | open, some open, all fixed, none | "$960 is held on Unit 1401 until you check the crew claim on step 6." for the role's top item, else "13 punch items wait on you, 1 more than yesterday." when a prior count exists, else the count against the total | `lens-items` |
| Money | billed, proven, held on the open pay app | "$2,060 is withheld of $2,754 billed on pay app 1." | `dash-tab-bills` |
| Rework | units where a repair came back | "5 of 8 closed items came back. Rework cost $1,100 in Plumbing." | `dash-tab-vp` |
| Rules | open legal flag (brick), acknowledged (ochre) | the legal lens sentence the page already computes. A work order flag colors the floors that work order covers; other flags show in the sentence only | `lens-rules` |
| Schedule | items past their due day, by days late | "4 items are late, the oldest by 6 days." Builder roles only (the late list is theirs) | `lens-schedule` |
| Crew | units with a crew claim over what was seen or allowed (brick), and units whose crew evidence waits on review (ochre) | "3 crew were seen where 5 were claimed on Unit 1401." | `lens-crew` |
| Owners | units with an owner report open | "2 owner reports are open, 1 says a fix did not hold." | `lens-owners` |

Where the data comes from: Items, Owners and Schedule are computed from the opening call. Money, Rework and Crew
each make one read the first time the lens is opened (the bill statement and retainage, the rework summary, the
bill's crew pieces) and keep it; their sentences, their filters and any dollars show only after that read. At rest
the Items sentence names the role's top waiting item from the opening call ("Check the crew claim on step 6 in
Unit 1401.") and gains its dollars only if they are already in hand.

Also kept from today's markup: `lenses`, `rules-lens`, `legal-sentence`, `overdue`, `replay-open`, `replay-ba`.

Numbers in this table are examples; every number on screen comes from the data. If a lens has nothing, its sentence
says so ("No item is late.") and the building stays in outline.

## 6. Filters and ghosting

A filter narrows what is solid on the building inside the current lens. Units that match stay solid in their
color; every other unit is ghosted (`--scene-ghost-opacity`), still there as glass so the building keeps its shape.
The existing severity filter and its `severityKeep` logic are kept and extended, not rebuilt.

Filters (plain words, one active at a time plus a trade): All; Critical (an item marked urgent); Late (builder
roles); Legal flag; Money held (after the Money read); Came back; Owner reports; and Trade (a menu of the trades
present). Precedence: a picked unit beats a picked floor beats a filter. A count in the sentence's supporting line
sets a state filter, which replaces the active one. The sentence gains the filter's count
("3 units have a critical item."). The `severity-filter` testid stays on the group; Cosmetic, Standard and Urgent
stay reachable inside it.

Ghosting is one rule used three ways: a unit selected (only that unit solid), a floor selected (that floor's units
solid), a filter on (matching units solid). Ghosted units cannot be picked by the pointer but stay reachable by the
keyboard through the unit keys. The canvas keeps its identity through all of this; only opacities and the camera
target change.

## 7. A unit selected (Unit stage)

The sheet fills on three sides around the stage. First the tower, in the same canvas: the picked unit is solid,
every other unit is ghosted, the camera eases to it. The stage then has two views, switched by two text buttons at
its top left, "Building" (the ghosted tower with the one solid unit) and "Inside the unit" (the unit model with its
photos). After the ease the stage moves to Inside the unit by itself when the unit has an item, and stays on
Building when it has none. Selecting a unit makes one read for its items and events.

| Region | Wide | Narrow |
|---|---|---|
| Left context (`--hl-context`) | The tower elevation as a small 2D drawing, the picked unit filled and every other unit in outline, the unit's name, its items as square marks with one word each, and "Plan" and "Walk" as text buttons | A line above the stage: unit name, marks, "Tower" to go back |
| Stage | The unit model, camera pulled back so the whole unit reads, the photo of the step being decided standing where it was taken | The same, top 44 percent |
| Right detail (title block) | The item: the sentence, the decision block of section 9 in short form, "Open punch item" | Under the stage; the action bar is pinned to the bottom edge |
| Bottom band (`--hl-strip`) | The proof strip and the timeline, section 8 | The strip scrolls sideways inside itself; the page never does |

The leader runs from the unit on the elevation, along the top of the stage, to the sentence. Escape, "Close" and
the elevation's "Tower" return to the sheet at rest with focus on the unit's key. The `unit-view` testid is on the
unit stage's root.

A floor selected: the floor's units are solid, the rest ghosted, the camera eases to the floor. The title block
aggregates the floor: one sentence ("Floor 14 has 3 open items and $960 held."), then one line each, only when not
zero, for items by state, dollars held, legal flags, items that came back and items late, then the floor's units as
square marks with their numbers, each a button to that unit. A floor is picked from the floor numbers on the
stage's right edge, or from the elevation.

## 8. The proof strip and the timeline (bottom band)

One band, two rows, fixed height: the strip row is 112 px and the timeline row 56 px. Opening it moves nothing
(layout shift is 0: the band overlays the stage's lower edge, and the stage's camera, not its box, makes room). On
narrow frames the band shows the 56 px timeline row only until tapped.

- Proof strip: the item's step photos in step order, each at the band's height, square corners, with a square mark
  and one word under it (Proven, Check, Missing). A missing step is an empty frame in outline with the step's
  number. Photos are 112 px high at their own aspect. The photo of the step being decided has an ink frame. A photo and its pin on the model light together on
  hover and focus. A tap puts that photo on the model and moves the time handle to it.
- Before and after: the existing drag slider (two photos of one spot, a handle moved by drag or arrow keys) opens in
  the stage's place from the strip's "Before and after" text button, with its two names as plain text under it.
- Timeline: under the strip, a date scrubber across the item's life. Ticks are events; the handle drags and steps
  with arrow keys; Play runs it. As it moves, the model shows the photos up to that time, the strip's marks fill,
  and the picked unit on the tower takes the color it had on that date. Reduced motion: no Play, the handle steps.
  Existing testids stay: `replay`, `replay-slider`, `replay-play`, `replay-state`, `replay-caption`, `ba-pair`.
- The whole tower recoloring by date needs one read of every item's events. It is built only if the opening call
  already carries them; otherwise the scrubber drives the picked unit and the spec's request is passed on.

## 9. The item panel (Jira issue panel and the right column)

One decision block, then one fold. Nothing else at rest.

Wide (720 px and up): two columns. Left, the proof photo of the step being decided, large, stamped. Right, top to
bottom: a Mono line with the key, the unit and room and "7 of 8 steps proven."; the sentence at display size; the
evidence for this decision (for a crew claim, three bars, Claimed, Seen on site, Allowed, the part over the
allowance hatched in brick); the money line with its baseline ("$960 held on pay app 1: $320 over the allowance,
$640 for crew not seen."); the rule line; the one solid ink button and one text button; one sentence saying what
the button leaves undone. Then the fold, "Steps and history", which opens the step rail, the thread, materials,
who pays and the rest.

Narrow and Jira's right column (360 by 573): the sentence, the rule line and the pinned action bar are on the first
screen. The photo and the bars follow. The bar is pinned to the bottom edge with the filled button and the text
button.

A refused close: the sentence is the refusal ("Jira will not close HL-3: 6 of 8 steps have no proof."), the
evidence is the step rail with the missing steps as empty outlined frames, and the block names who owes the next
step. Brick appears on the refusal and the missing marks only.

Every decision state in the contract uses this block: sentence, evidence, money if any, rule line, one action.
Pinned words in tests stay word for word on their controls.

## 10. Small frames and themes

- 390 by 844 and 360 by 573: no sideways scroll; the sentence and the filled button on the first screen; nothing
  under the lens row; the building at least 60 percent of the stage's height.
- Dark is designed, not inverted: the unit model's walls keep at least 3 to 1 against the stage and floors are
  separated by the wall line, state colors use their dark values, photos keep their own color.
- Text contrast 4.5 to 1. State marks, bars and the ink rule 3 to 1 (marks and bars on paper use the state's edge
  value). The hairline is structure only and is exempt. A ghosted unit must still read as glass: its edge line
  stays at 3 to 1 while its face goes to the ghost opacity.

## 11. Performance and access

- The canvas renders on demand and stops when hidden. Pixel ratio capped at 1.75 wide and 1.5 narrow. Opening the
  title block, a lens, a filter or the band never remounts the canvas.
- One opening call per screen. Lenses and filters are computed in the page from that answer, with the three
  first-open reads named in section 5 and one read when a unit is selected.
- Layout shift is 0 when the band, the title block, a lens or a filter opens, and under 0.1 everywhere else. The
  band and the title block have reserved sizes. Photos have set sizes.
- Every action is reachable by keyboard with a visible ink focus ring; the leader, the ghosting and the marks all
  have a text equivalent (the sentence, the unit key's label, the word beside the mark).
