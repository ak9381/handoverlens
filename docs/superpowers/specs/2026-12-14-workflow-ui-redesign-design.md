# Workflow UI redesign, phone and Jira (design, 14 Dec 2026, for owner approval)

Owner's words, 14 Dec: "We need to redesign the UI!", "The phone UI", "the whole workflow needs UI". Asked whether that means the whole workflow on the phone, every Jira screen, or both, he chose "Both". Approved just before: the camera-first Android Capture app (merged at `5b77d35`, server side `235fa37`). This design extends that app; it does not replace it.

How this was written: no interview (a subagent brief). Facts come from the repo at `5b77d35`, the screenshots listed under "Critique", the Forge docs linked under "Architecture", and the design system draft `DESIGN.new.md` (paper and ink, Atkinson Hyperlegible, drawn icons). The repo's `DESIGN.md` still describes the older Atlassian-token look and the impeccable surface brief still says "purple for Rovo"; both are stale and are replaced by `DESIGN.new.md` when this lands (Task J1.0 in the plan).

## Problem

1. Work happens on phones, but every decision lives in a desktop Jira panel. A reviewer told "Approve or reject in the SmartSnagFix panel" taps the notification and lands in the Jira mobile app, which does not show Forge panels at all.
2. The screens read as text: lists of keys, units and role words, with no photo, so a QA cannot tell at a glance which item to open, and the one decision a person must make sits under a band that talks about something else (a triage item says "no root cause or fix plan yet").
3. The phone pieces were built one at a time and do not look like one product: the Capture app uses Jira's old navy ink, a pure white note field, an italic serif title and pill shapes; the portal and the panel use paper and ink.

## How the redesign solves it

- **One decision card, everywhere.** Every role's next act is the first thing on the screen it lands on: the photo (4:3, stamped), one sentence, the reading against its limit as a bar, the citation chip, and at most two buttons (Approve and Reject, or Record step n). Details stay behind a tap. Same component in the issue panel at 390 px and 600 px, in the portal, and in the dashboard drawer.
- **The phone finds the work, Jira web takes the decision.** The Capture app gains a second screen, "Waiting on me": photo rows of the items whose next decision is yours, read from Jira with your own token. Tapping one opens the item in the phone's browser (not the Jira app), where the SmartSnagFix panel shows the decision card first. The contractor crew keeps the JSM portal page (a phone web page with no Jira seat). Nothing that changes a workflow state runs outside Forge, so the server keeps the identity Forge gives it and the no-self-approval check stays where it is.
- **Photos lead the lists.** Every list row gets the same slots: photo thumb, hold tag, place, mini rail, age. Counts stay one ruled strip.
- **One look on the phone.** The Android app takes the same tokens as the web (`DESIGN.new.md`): ground `#EFECE5`, raised `#FCFBF8` for inputs, ink `#1E1F21`, blueprint blue `#1E4E8C` for the one action, 2 dp corners, no serif italic.

It hangs off the 9 core steps: capture (1), assignment and triage (2), the agent's plan and its approval (3, 4), recording steps (5), the gate (6), sign-off (7). Bill check (8) and the VP view only get the list slot and photo rules. Nothing adds a gate or changes a rule.

## Critique of the current screens (14 Dec, preview at `?mock`, 390 px and 1440 px)

Screenshots: `scratchpad/uicrit/*.png` (this session's run) and `e2e/.shots` (the suite's run at 14:34), Android `scratchpad/android2/05-camera.png`, `06-pin.png`, `14-sent.png`, live Jira `docs/screenshots/live-jira-refuses.jpg`, `live-triage-queue.jpg`.

What already works and stays: the band with its one-sentence verdict, the proof rail of photo cells, the photo stamp, the claim bars on HL-10 (claimed, seen, allowed), the contractor's one-step screen, the owner's single card, the 3D room. The redesign builds on these; it is not a restart.

### Top 10, worst first

1. **The reviewer's notification leads nowhere on a phone.** The review loop's comment says "Approve or reject in the SmartSnagFix panel on this item"; on a phone that opens the Jira mobile app, which shows no Forge panel. The whole phone review loop is broken by design today.
2. **The decision is not the first thing on the screen.** HL-10 at 390 px: the band's big blue "Check the claim on step 6" only points down; the real Accept and Send back sit about 900 px lower, under the photo, the bars and the reason chips. The person reads the screen twice.
3. **A witness is shown a job that is not theirs.** HL-3 as witness: the largest control is a disabled "Sign and close" with "Every step needs proof first" under it, and nothing says "nothing waits on you here". On HL-29 the witness sees "Witness step 5" next to a disabled "Sign and close", with Reject only further down.
4. **Lists are text, not photos.** "Waiting on your team" (QA, 390 and 1440), the contractor queue, the triage list and the VP discrepancies show keys, units and role words with no photo. A QA cannot tell a leak from a scratch without opening each item. Breaks the owner's "visual, not text" rule.
5. **Phone captures fall out of triage.** A capture with no trade lands as triage pending, but `triageQueue` keeps only `source === 'tenant'`, so it never shows in the resident requests triage queue, and its waiting line says "QA: triage the owner report" (`service.ts` about line 4119).
6. **The band talks about the wrong decision on triage items.** HL-29 (an owner report to triage) says "Can't close HL-29: no root cause or fix plan yet. Next: record the cause" while the actual job is the triage card further down, which is a 9-row rule table.
7. **The Capture app breaks the bans and does not match the web.** Pure white note field (`box(Color.WHITE, ...)`, line 581), italic serif "HL-0 sent" (lines 206 and 748, and a placeholder key `HL-0` on screen), pill unit bar and 8 dp buttons, Jira's old navy `#172B4D` ink and white button text, an unnumbered red ring as the pin, and a "Loading your property" bar with a dropdown caret on a black screen. The note's only label is its hint.
8. **Too many equal buttons.** The contractor queue has three full-width ink buttons in one view; the VP tab stacks four identical "Ask the agent about this" buttons; HL-10's three reason chips look exactly like default buttons and wrap 2 plus 1, and both Accept and Send back stay grey until a reason is typed.
9. **The phone layout of the dashboard leaks.** At 390 px the tab row cuts "Agent activi" with no scroll cue; the key and sliders icons have no visible label; the VP contractor roll-up wraps "proven first time none closed" across lines; the unit table at 1440 is a column of a dozen red "Open" chips, so state color reads as decoration.
10. **Small wording and number slips.** "Overdue 1 days", "12d overdue" next to "due Jan 4, 2027" (two formats), "Can't close HL-29: 2 of 8 steps left" when all 8 cells hold photos (it means 2 unproven), and the seed's "Ravi K." where the specs use Ray Kim.

### Per screen

| Role | Screen | What is wrong |
|---|---|---|
| QA | Site tab, 390 and 1440 | No photos in rows (4). Role words "QA", "Approver" on every row repeat what the tab already says. "Ask SmartSnagFix for a fix plan · 10 punch items" is fine collapsed. Tab row clipped at 390 (9). Phone captures missing from triage (5). The left demo card "Try to close HL-3. Jira refuses." is good for judges. |
| QA | Panel, triage item | Band names the wrong decision (6); the triage card is a long rule table; the trade, room and urgent answers are buried. |
| QA | Panel, claim (HL-10) | Decision far below the band (2); reason chips look like buttons (8); the bars are the right visual and become the reading bar. |
| QA | Capture app | Bans and mismatch (7). Flow itself (camera, pin, talk, send, Ask or Next) is right and stays. |
| Contractor | Queue (Jira, 390) | Three primaries (8); no defect photo; "12d overdue" format (10). |
| Contractor | Panel HL-3 | Good order: rail, step, Take photo, door code, note, Record. The disabled Record button sits on a rounded sheet inside a square card (two shapes). |
| Contractor | Portal step (JSM, 390) | Good single step. Four inputs (door code, crew, material, note) before Record push it below the fold; proven cells are flat green squares with no photos, so the crew cannot see its own earlier proof. |
| Approver, witness | Panel HL-3, HL-29 | Wrong job shown (3); Reject not beside Approve; "Not checked yet" circle looks like a radio control. |
| Approver | Bills tab | Good: one money strip and hatched bars. Red and green money side by side on each line reads as two state fills next to each other; no step photo on a held line, so "2 not seen" cannot be checked from here. |
| Owner | Home (portal, 390 and 1440) | Clear and calm. No photo of their own problem on the card; "Report a problem" sits on a 12 px sheet (allowed) but floats over empty space at 1440. |
| VP | VP tab, gadget | Strip and rule-found rows are right. Four identical agent buttons (8); source lists like "WO-113 Pay app #1 line 1 · ..." as a text wall; roll-up wraps badly at 390 (9); no photo of any item behind a discrepancy. |
| All | Live Jira (`live-jira-refuses.jpg`) | The SmartSnagFix panel sits below Subtasks, Linked work items and Confluence content, so on a laptop the band starts about 360 px down; Jira's own "Transition failed" toast and our band agree, which is good. |

Impeccable scores (Nielsen, 0 to 4), honest: status visibility 3, match to the real world 3, control and freedom 2, consistency 2 (phone app versus web), error prevention 3 (server gates), recognition over recall 2 (text rows), flexibility 2, minimal design 2 (too many equal buttons), error recovery 3, help 3. Cognitive load: 4 of 8 checks fail on the panel at 390 px (single focus, one thing at a time, minimal choices, working memory between band and stage).

## Architecture: how the phone takes part in workflow decisions

The question: the contractor records a step (photo and reading), a reviewer approves or rejects, QA signs. Server logic is Forge resolvers. How does the Android app do these?

### What the docs say (fetched 14 Dec 2026)

- Web triggers: "Web trigger URLs are publicly available and are not authenticated by the Forge platform." "Atlassian user information is not attached to invocations, which means `asUser` API calls will not work in web trigger functions." You "should implement your own authentication logic inside the handler." [Forge web trigger module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/web-trigger/)
- Major versions (admin must consent before a site gets them): "Adding a new dynamic web trigger", "Modifying scope permissions", "Modifying external permissions CSP options and URLs", "Adding or modifying the category of an existing egress permission". "By default, a new major version won't be applied to a site until its admin consents to the upgrade." [Forge versions](https://developer.atlassian.com/platform/forge/versions/)
- Egress: "Calls made to any domain that is not defined in the `manifest.yml` file of your app will be rejected." [Forge permissions](https://developer.atlassian.com/platform/forge/manifest-reference/permissions/)
- Jira product events: `avi:jira:updated:issue` carries `atlassianId`, "The ID of the user that has caused the event". Attachment events carry no `atlassianId`. [Forge Jira events](https://developer.atlassian.com/platform/forge/events-reference/jira/)
- Jira mobile app: no Forge support. Atlassian's request JRACLOUD-95236 "Forge app support on Jira mobile app" is open, and developers report the issue context panel does not appear in the mobile app. [JRACLOUD-95236](https://jira.atlassian.com/browse/JRACLOUD-95236), [community thread](https://community.developer.atlassian.com/t/best-practices-for-issue-context-panels-or-other-issue-type-information-in-jira-mobile-app/90481), [Jira Cloud mobile support](https://community.developer.atlassian.com/t/jira-cloud-mobile-support/72379). Our own site walk spec already records "Forge UI in the Jira mobile app (not supported)".
- Entity property index: `jira:entityProperty` "requests that fields of an entity property are indexed by Jira to make the fields available to query in JQL"; value type `user` "indexes as a user and allows for user-based searching" (an account ID). [Jira entity property module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-entity-property/) It is a module, not a scope or egress; it is not on the major version list.
- Full page routing: `view.createHistory()` works in the Jira project page and global page, paths "relative to your app's URL". [UI bridge view](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/view/)

### Options

| | (a) Forge web trigger the phone calls | (b) Phone opens the item's SmartSnagFix panel in the browser | (c) Hybrid: native step photo as an attachment, decisions in Jira web |
|---|---|---|---|
| Who the server thinks you are | Nobody. The trigger must prove identity itself. Calling `/rest/api/3/myself` with the phone's email and API token from inside Forge needs backend egress to `*.atlassian.net` (a major version) and the trigger is new (another major version). | Forge's own context in the Custom UI resolver, as today. | `atlassianId` on the issue updated event, plus the attachment author from Jira REST. |
| Re-consent | Yes, twice over (new dynamic web trigger, new egress). Judges and the dev site must upgrade. | None. | None if it rides the existing `hl-capture-created` trigger. |
| What leaves Atlassian | The user's API token travels to our function on every call. A full-power personal credential in app code and in transit. | Nothing new. Photos go phone to Jira (the token is only ever sent to the user's own site, as today). | Nothing new. |
| Writes as | The app (`asUser` does not work in web triggers), so Jira's own permission checks are skipped. | The user, through the same resolver and the same server checks. | The app, from a trigger, after checking the event's user. |
| New code path into the gate | A second one, outside the resolver. | None. | A second one (trigger), for steps only. |
| Who it serves | Licensed users only (an API token is a Jira user's). | Licensed users in the panel; the contractor crew through the JSM portal page, which already runs Forge UI for customers with no seat. | Licensed users only. Our contractor crews are portal customers with no Jira seat, so they cannot attach to the HL issue. |
| Time | 2 days plus security review. | Hours: the panel already works in a browser; it needs the decision card first at 390 px. | 1.5 days plus tests for a second gate path. |

### Decision: (b), with the native Capture app kept and a native "Waiting on me" list

- **Capture stays native** (already built): the phone creates the issue and attaches the photo with the user's own token, as now. The existing trigger turns it into a punch item.
- **Find the work natively.** When the review loop tells reviewers (spec `2026-12-14-vp-dashboard-trail-design.md`), the service also writes an issue property `handoverlens.waiting` = `{ waitingOn, who: [accountId], since }` as the app, and clears it when the decision lands. A `jira:entityProperty` module indexes `who` as `user` and `waitingOn` as `string`. The Capture app's "Waiting on me" screen runs `GET /rest/api/3/search/jql` with `jql = project = HL AND ssfWaitingWho = currentUser() ORDER BY ssfWaitingSince ASC` as the signed-in user, and shows each row with its raise photo (attachment thumbnail) and one line. No new scope (`write:jira-work` and `read:jira-work` are already granted), no egress, no web trigger.
- **Decide in Jira web.** A row opens `https://<site>/browse/HL-n` in Chrome (the intent names the Chrome package when installed, else the default browser), so the Jira mobile app does not catch the link. The panel cannot read Jira's address bar (it is an iframe), so it does not need to: it always puts the decision that waits on the signed-in person first, from the service's existing waiting role. The review loop's comment text changes from "in the SmartSnagFix panel" to "Open HL-n in a browser to approve or reject. The Jira mobile app does not show SmartSnagFix."
- **Contractor crew records in the portal**, as today, on a phone browser, from the portal request link. The portal page gets the same decision card and the step photo button first.
- **Rejected: (a)**, a second identity system and an API token in app code, two re-consents, for a hackathon with judges installing fresh. **Deferred: (c)** native step photos. It would help only licensed contractor users, adds a second path into the gate four days before freeze, and the portal covers the real crew. Logged as roadmap.

What leaves Atlassian: nothing new. The phone talks only to the user's own `*.atlassian.net` site with the user's own token, as the Capture app does now. Scope change: none. Manifest change: one `jira:entityProperty` module (minor version, no consent). Must verify on day 1 (Task S1): that a Forge issue panel renders in Chrome on Android at 390 px on `one-atlas-armd` (the site walk spec says Jira web on a phone works, verified only for Rovo). If it does not, the fallback is the full page app (`jira:projectPage`, `hl-plan`) with a deep link path `/item/HL-n` read by `view.createHistory()`; the Capture app opens that URL instead. Either way no scope change.

## Screen flows per role

Legend: `[ Button ]` primary (blueprint blue), `( Button )` default, `[x]` a photo, `####----` a mini rail (proven, held, open), `MS-WP-03 · 5` a citation chip. Phone frames are 390 px wide (about 40 characters here); panel frames are the Jira issue panel at about 600 px.

### The decision card (new, shared: `Decide.tsx`)

```
+----------------------------------------+
| (lock) HL-29  Being fixed   Due Dec 18 |   hold tag, chip, due
| Witness step 5: pressure test          |   one sentence, 20 px
| +------------------------------------+ |
| |                                    | |
| |        step photo, 4:3, stamp      | |
| |                                    | |
| | HL-29 · step 5 · 8:14 AM · Ray K.  | |
| +------------------------------------+ |
| 0.5 psi drop   |=====------|  limit 1.5|   reading bar: value vs limit
| MS-WP-03 · 5      Ray Kim recorded it  |
| [ Approve ]   ( Reject )               |   48 px on phone, 32 px desktop
| > Why and what else                    |   details on tap
+----------------------------------------+
```

Reject opens three reason chips from the procedure (photo does not show it, reading out of limit, wrong place) plus a short note; a reason is required. Approve and Reject are disabled with a `WhyDisabled` line when the server says this person did the work ("You recorded this step. Someone else checks it.").

### QA (site engineer)

Phone, native Capture app (built) plus one new screen:

```
CAPTURE (built)            PIN AND NOTE (built)      SENT (built)
+----------------------+   +----------------------+  +----------------------+
| Unit 0101 · Kitchen v|   | Unit 0101 · Kitchen v|  | HL-61 sent           |  sans 24 bold, no italic
|                      |   | +------------------+ |  | Unit 0101 · Kitchen  |
|    live camera       |   | |  photo   (1)     | |  | +------------------+ |
|                      |   | |                  | |  | | photo (1)        | |
|                      |   | +------------------+ |  | +------------------+ |
|                      |   | Tap where it is.     |  | Cracked tile by sink |
|                      |   | +------------------+ |  | ( Ask SmartSnagFix ) |
|        ( O )         |   | | What's wrong?    | |  | [ Next defect      ] |
| Waiting on me  3   > |   | +------------------+ |  +----------------------+
+----------------------+   | ( Hold to talk   ) |
                           | (Retake) [ Send  ] |
                           +----------------------+

WAITING ON ME (new)                      opens in Chrome
+----------------------------------+     +----------------------------------+
| Waiting on me              3     |     | Jira issue view, HL-29           |
| [x] Triage  HL-61                |     | SmartSnagFix panel:              |
|     Unit 0101 · Kitchen    2 h   |     |   decision card first            |
| [x] Sign    HL-3                 |     |   Accept / Reject triage, or     |
|     ########  8 of 8     1 d     |     |   Sign and close                 |
| [x] Check   HL-10 step 6         |     +----------------------------------+
|     #######-  claim       10 d   |
| Pull to refresh · as Paula Nash  |
+----------------------------------+
```

- Camera screen: the unit bar is a square 2 dp bar, not a pill; the loading state reads "Loading units" with the last unit shown, not a dropdown arrow on a loading label. A text link "Waiting on me 3" sits above the home indicator (count from the same JQL, `maxResults=0`).
- Pin screen: the note field is raised paper `#FCFBF8` with a bold rule `#8A857A`, label "What's wrong" above (not only a hint), the pin is a numbered brick ring `#B3261E` with a 2 dp paper outline.
- Sent screen: sans bold title, the key from the server (never a placeholder like `HL-0`), "Ask SmartSnagFix" opens the item in Chrome, where Rovo is one tap away (as the site walk spec says).

Jira (desktop and phone browser):

```
SITE TAB, "Waiting on you" (desktop 1440)                       PANEL (600)
+-------------------------------------------------------------+ +---------------------------------------+
| Waiting on you 16       Triage 3 · Sign 2 · Check 4 · ...   | | decision card (Accept triage)         |
|-------------------------------------------------------------| |  owner or phone photo                 |
| [x] (lock)HL-61  Triage   Unit 0101 · Kitchen  phone   2 h  | |  "Cracked tile by the sink" (raw)     |
| [x] (lock)HL-29  Witness  Unit 1204 · Bath  #####--   1 d   | |  Trade: Tile (draft from the words) v |
| [x] (lock)HL-10  Check    Unit 1401 · Hall bath ######- 10 d| |  [ Accept ]  ( Reject )               |
| ...                                                         | | proof rail (8 cells)                  |
| 11 items need a fix plan · Ask SmartSnagFix for all         | | stage, reported, room in 3D, More     |
+-------------------------------------------------------------+ +---------------------------------------+
```

- Rows grouped by the decision word (Triage, Witness, Check, Sign, Approve plan), each with its photo thumb. "Ask SmartSnagFix for a fix plan · 11 punch items" collapses to one row with a count, not eleven text rows.
- Phone captures with triage pending appear in the triage group (they do not today), labelled "phone" with the capture photo; the waiting line says "QA: triage the phone capture" (today it says "triage the owner report").
- The band sentence follows the waiting decision: triage items say "Triage HL-61: check the trade and room", not "no root cause or fix plan yet".

### Contractor crew

Phone browser, JSM portal request page (no Jira seat):

```
+----------------------------------+
| HL-3 · Unit 1204 · Master bath   |
| Step 3 of 8                      |
| ##--------                       |   mini rail
| Open up and photograph the leak  |
| source                           |
| [ (camera) Take photo          ] |   56 px, first thing
| Reading  [ - ] 0.0 psi [ + ]     |   only when the step asks
| > Door code, note, crew, material|   behind a tap; door code
| [ Record step 3                ] |   required when set, opens itself
| Step photos are AI samples.      |
+----------------------------------+
after Record:
+----------------------------------+
| Step 3 recorded 9:02 AM          |
| Aaron Price was told to check it.|
| [ Next: step 4 ]                 |
+----------------------------------+
refused close (the wow, step 6):
+----------------------------------+
| Can't close HL-3. 5 steps have no|
| proof.                           |
| [x][x][ ][ ][ ][ ][ ][ ]  red caps sweep
| MS-WP-03 · 4  needs a photo      |
| > Ask SmartSnagFix why           |
+----------------------------------+
```

Jira (licensed contractor, or the demo acting as one): the Contractor view keeps its queue; each row gets the photo thumb and the "Record step n" button inline. The panel at 390 px shows the same step card first.

### Approver (costing engineer) and witness

Notification: the review loop's Jira comment mention, with the new browser line. On a phone the person taps the email or bell, chooses the browser (or uses "Waiting on me" in the Capture app), and lands on the panel with the decision card first.

```
PANEL AT 390 (phone browser)              BILLS TAB (desktop)
+----------------------------------+      +---------------------------------------------------+
| decision card                    |      | Pay app #1 · WO-113   $4,340 recommended          |
|  Check the claim on step 6       |      | |=========######-----|  proven  held  not shown    |
|  [x] crew photo, 4 people        |      | [x] line 4  HL-10 step 6  crew 4 of 3 allowed  $960|
|  crew 4   |=======---| allowed 3 |      |     ( Accept )  ( Send back )                     |
|  [ Accept ]  ( Send back )       |      | ...                                               |
| proof rail                       |      | [ Certify pay app #1 ]   machine recommends,      |
| > Why and what else              |      |                          a person certifies       |
+----------------------------------+      +---------------------------------------------------+
```

Witness: "Witness step 5" and "Reject" sit together in the card; "Sign and close" is not shown to a witness at all (today it sits disabled next to the witness button).

### Owner (homeowner, JSM portal)

```
HOME                                  REPORT                          IS IT FIXED?
+----------------------------------+  +---------------------------+  +---------------------------+
| Unit 1204                        |  | Which room?               |  | Master bath               |
| [x] Master bath                  |  | [Bath][Kitchen][Bed][...] |  | before [x]   after [x]    |
|     Being fixed  ##------ 2 of 8 |  | [ (camera) Add a photo ]  |  | Is it fixed?              |
|     We aim to fix it by Jan 4    |  | What's wrong?             |  | [ Yes ]  ( No, it's not ) |
| [x] Kitchen       Fixed Dec 9    |  | [ Send ]                  |  +---------------------------+
| Warranty to Sep 15, 2028       > |  +---------------------------+
| [ + Report a problem ]           |
+----------------------------------+
```

The owner never sees claims, money or procedure detail. Room choice is a row of large tappable chips (from the unit's rooms), not a select.

### VP

Jira dashboard gadget and the VP tab, unchanged in content (spec `2026-12-14-vp-dashboard-trail-design.md`). Changes: each discrepancy row carries the photos of its first three items as a row of 40 px thumbs; the number strip stays one ruled strip; "Ask the agent about this" stays a text button. On a phone browser the VP tab stacks: strip, discrepancies, roll-up.

## Visual system changes (within the bans)

No new colors, fonts or icons on the web. Additions:

| Change | Where | Rule it keeps |
|---|---|---|
| Decision card `.hl-decide` | `Decide.tsx`, `styles.css` | square, paper, 1 px rule, one primary |
| Reading bar `.hl-readbar` (value against limit, hatched over limit) | `Decide.tsx` | state color only when out of limit |
| Photo thumb slot in list rows (56 px desktop, 64 px phone, 1 px photo edge) | `.hl-qrow`, `.hl-cq`, triage rows | photo first; no card inside card |
| Android tokens = web tokens | `MainActivity.java` constants, `res/values/styles.xml` | no `#FFFFFF`, no serif italic, 2 dp corners, 12 dp top corners only on a bottom sheet |
| Android pin = numbered brick ring with paper outline | `PinImageView.java` | status never color alone |
| Android font: Atkinson Hyperlegible Next TTF in `res/font` if the OFL TTF is at hand; else the system sans (Roboto) | `res/font` | Inter, Geist, Space Grotesk stay out |

Bans checked against every wireframe: no gradients, no Lucide icons (drawn set only; Android uses the same SVG paths as vector drawables or text), no pure white, no rainbow, no drop shadows, no three cards in a row (rows and one strip), no emoji, no glass, no em or en dashes, no colored left stripes, no testimonials, no "it's not X, it's Y", no check bullets, no pricing tiers, square corners except controls (2 px) and the phone sheet top (12 px).

## What stays exactly as is

- The 3D building: Room in 3D, the Dollhouse, the tower (`Tower3D.tsx`, `Dollhouse.tsx`, `RoomViewer.tsx`, `RoomBoxes.tsx`, `colors.ts`). No file in this redesign touches them; tests assert their test ids unchanged.
- The panel order after the card: band, proof rail, stage, reported text, room in 3D, More.
- Every gate, validator, server check and test id. Class names stay; looks change in CSS.
- The Capture app's three screens and their flow.

## Cut order (first cut first)

1. Atkinson font in the APK (system sans stays).
2. VP thumbs on discrepancy rows.
3. Owner portal room chips and before and after pair (keep today's screen).
4. Desktop list photo thumbs (keep the phone ones).
5. "Waiting on me" in the Capture app, and with it the entity property module. Fallback: the reviewer uses the Jira email link and picks the browser; the comment line says so.

Never cut: the decision card first in the panel at 390 px and 600 px, Reject with a reason, the contractor portal step card, the Android token fixes (pure white, serif italic, pills), phone captures in the triage queue with the right waiting line, the browser line in the review comment, k6 for each, the 3D untouched.

## What judges see in under 3 minutes

Laptop, Jira, the DemoDev site (Rovo on):
1. (0:00) Open HL-3. The panel's first block is a card: "Can't close HL-3: 6 of 8 steps left", the rail, the next step's empty photo frame. (10 s to understand claimed vs proven.)
2. (0:30) Demo pill: act as the contractor, Record step 3 with a sample photo, try Close in Jira. Jira refuses; the band turns red and names the missing steps with `MS-WP-03 · 4`.
3. (1:15) Act as the witness: the card shows the step 5 photo, the reading bar inside its limit, Approve and Reject. Approve. The thread gains "Witnessed step 5".
4. (2:00) Act as QA: Site tab, "Waiting on you" shows photo rows; Sign HL-29. Room in 3D, unchanged.
5. Optional, phone: the same item in a phone browser shows the same card; the APK's camera, pin, talk and send in 20 s (video only, judges need not install it).

## Not in scope

Native step recording or decisions in the Android app (roadmap, needs a second gate path), iOS, offline queues beyond the Capture app's own, Jira mobile app support (Atlassian does not offer it), any new scope, egress or web trigger.

## Owner decisions (14 Dec 2026)
- Approved: build now, 5 tracks, cut order as written.
- Phone panel check (S1): owner away from phone; main session checks in a phone-sized desktop Chrome first; real phone check when the owner is back.
