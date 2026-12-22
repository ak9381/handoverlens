# Review loop, decision thread and VP view (design, 14 Dec 2026, revised after the owner's answers)

## The owner's words

14 Dec, first: "We also need to build a dashboard for the VP to report? Can we use any of the Atlassian product?" and "I thought we could have a graph of each item and the corresponding contractor, this way we can keep track of why this was opened, bad work, etc. Providing full visibility!"

14 Dec, the aim: "QA or costing engineer should be on the loop, anything that happens [in the] app on phone sends a notification and we approve or reject after reviewing and this thread decision should be recorded, this is like a trail! Then when VP finds the whole project and sees some discrepancy then he can dive in by chatting with an agent. Think from an actual developer company: many QAs and engineers looking after a project but one VP for many projects, and when he needs a report he should be able to see it and clearly understand the issue."

14 Dec, projects: "show only one project with a dropdown to select other projects but let's not have multi projects."

## Intent

A developer company runs each project with many QAs and engineers and one VP over many projects. Work happens on phones (the contractor portal, WhatsApp, the Android capture app, the owner portal). Today a step recorded on a phone waits silently until someone opens the dashboard. The owner wants three things, in this order:

1. **The loop.** Every phone event that needs a decision tells the right reviewer at once, inside Jira, and the reviewer approves or rejects in the SmartSnagFix panel.
2. **The record.** Every event and decision on an item reads as one thread: who, in what role, when, what they looked at (photo, reading against its limit, headcount, the procedure citation) and why. That thread is the trail. The trail graph is the same data drawn by item, contractor, cause and money.
3. **The VP's view.** One project at a time (a dropdown), the numbers, the discrepancies the rules found, each one opening its items and their threads, and "Ask the agent about this" opening Rovo with the question already written.

It hangs off the core flow at steps 5 (contractor records), 6 (the gate), 7 (QA signs), 8 (who pays) and the comebacks behind step 3. It adds no gate and changes no rule. Machine recommends and finds; a person decides.

| Who | Decision | What they get |
|---|---|---|
| QA | witness a step, confirm a headcount, check a claim, triage an owner report or a comeback, sign | a Jira notification that names the item and the step; Approve or Reject in the panel |
| Costing engineer (approver role) | accept or send back a claim, certify a pay app, confirm who pays | the same, for claims and pay app lines |
| VP | keep or stop a contractor, where to push | the VP view, the gadget, the weekly page, and Rovo |

## Goals

1. **Notify the reviewer** for every phone or portal event that waits on a decision, through a Jira issue comment that mentions them. No new scope.
2. **Decision thread** per item from the audit log, chronological, with evidence and reasons. Notifications are thread rows too.
3. **Item trail graph** (inline SVG) and the thread as two views of one read: tap an item node, the thread scrolls to that item's rows.
4. **Contractor roll-up**: items, closed, proven first time, comebacks by failed step, causes, who pays, money held on pay apps.
5. **VP view** (a new "VP" tab on the dashboard): project dropdown, the numbers, discrepancies found by rules, the roll-up per contractor, "Ask the agent about this", "Write this week's report".
6. **Jira dashboard gadget** (`jira:dashboardGadget`): the same numbers and discrepancies, compact.
7. **Weekly VP page** in Confluence through the existing page port, every number followed by its items.
8. **Rovo for the VP**: two read-only actions, `vp-brief` (numbers and discrepancies with sources) and `item-thread` (one item's decisions), plus the existing actions.

## Non-goals

- More than one project's data. App storage holds one set of Settings per site with one `projectKey`; the dropdown lists the projects set up for SmartSnagFix on this site, which is one today (see "Projects").
- A new role, a VP role, or a notification preferences screen.
- Email, Slack, SMS or push outside Jira. Jira's own bell and email carry the mention.
- Approve or Reject inside the comment. Jira comments cannot run app code; the comment links to the panel, where the decision is made and checked by the server.
- A scheduled weekly page. A person presses the button.
- Amounts on who pays; changes to the bill check, the scorecard, the gate or the who-pays table.
- Trends over time beyond what two stored pay apps or two stored periods show.
- A graph or chart library.

## Anti-goals (a failure even if it works)

- A number or a discrepancy with no items behind it, or one the stored data cannot show. "Owner damage" is not a stored cause, so it is never counted.
- A ranking, a score, a "best contractor", a percentage under five closed items, or any sentence telling the VP to keep or stop a contractor.
- A notification to the person who did the work (they cannot review it), or a notification for an event that needs no decision (noise teaches people to ignore the bell).
- A phone event that fails or slows because the notification failed. Notifying is after the commit and never undoes it.
- A thread row that rewrites what happened: the owner's words stay frozen, a corrected step shows both marks, a demo override says so.
- Rovo stating an amount, a count, a cause or a decision the action result does not give.
- A screen that looks generated: gradients, Lucide-like icons, pure white, shadows, glass, emoji, dashes, three boxed cards in a row, check-mark bullets, soft radius everywhere.
- A new Forge scope, or anything that forces site admins to consent again.

## Constraints

- **No new scopes.** Checked against `manifest.yml` (21 scopes) and the `@forge/manifest` schema:
  - `jira:dashboardGadget` needs `key`, `title`, `description`, `thumbnail`, `resource` (optional `resolver`, `edit`, `refreshable`) and declares no scope.
  - Issue comments with mentions: `POST /rest/api/3/issue/{key}/comment` with an ADF `mention` node, under `write:jira-work` (granted). A mention puts the item in the person's Jira bell and email, and the comment stays on the issue.
  - Jira's notify endpoint (`POST /rest/api/3/issue/{key}/notify`) is documented under `write:jira-work` as well, but it sends email only and leaves nothing on the issue, so it is not used. The builder confirms both with the Forge MCP before writing the call.
  - Confluence page: `write:page:confluence`, `read:page:confluence` (granted). Teams: `read:graph:user:atlassian`, `read:graph:team:atlassian` (granted).
  - Rovo actions need no scope. A module with no scope change is a minor version.
  - **If `forge lint` or the docs ask for any scope, stop and tell the owner.**
- **Rules, not models.** Who gets notified, every number and every discrepancy come from fixed rules in `src/core/` with tests. Money held is `holdAmount` on stored pay app lines (recommended until certified).
- **Cite or say nothing.** Every number and discrepancy carries `sources` (issue keys, or `WO-113 Pay app #1 line 4`).
- **Separation of duties.** The notified reviewer is never the person who did the event; the server still checks it on Approve.
- **Small numbers stay counts** (`comebackRate`, `SMALL_N = 5`).
- **Fictional data.** DemoDev only; "Fictional demo rates". Examples use the fictional people **Paula Nash** (QA), **Ray Kim** (contractor crew lead), **Morgan Shaw** (approver and costing engineer) and **Aaron Price** (witness). A separate builder renames the seed (`SEED_NAMES` in `src/seed/demodev.ts`); nothing here depends on the old names.
- **Copy.** Sentence case, no em or en dashes, middle dot separator, "punch item" not "snag", US words.
- **Design system.** `DESIGN.md`: paper and ink, state color at item level only, aggregates in ink, square cards, 2 px controls, one ruled KPI strip, drawn icons from `icons.tsx` (`warning`, `repeat`, `witness`, `crew`, `scale`, `doc`, `chat`, `spark`), no new font.
- **Time.** Resolver 25 s, Rovo action 55 s. Summary for 500 items under 10 s in the fake store.
- **Dates.** Build 15 to 16 Dec, k6 17 Dec, feature freeze 18 Dec.
- **k6 before merge** for every surface: journeys in `e2e/k6/features.js`, edges in `e2e/k6/feature-edges.js`.

## The loop: who is notified, and how

### Events and reviewers (rule table in `src/core/notify.ts`)

Only events that wait on a decision notify. The table is keyed by the audit action the service already writes (`stage_verified`, `stage_witness_pending`, `stage_headcount_pending`, `stage_rejected` for steps), plus the item's state after the commit.

| Audit action (existing) | Comes from | Waits on | Reviewer role | Panel action |
|---|---|---|---|---|
| `stage_witness_pending` | a step with a witness hold point recorded on a phone | witness | witness | Witness or Reject (existing `witnessStage`) |
| `stage_headcount_pending` | a crew claim picked for the 1 in 5 check, or over allowance | headcount | qa | Confirm crew (`confirmCrew`) |
| `stage_*` with `claimFlag: over` | a crew or material claim over the procedure allowance | claim | approver (costing) | Accept or Send back (`reviewClaim`) |
| the `stage_*` entry whose commit moves the item to state `chain_complete` | the last step recorded | sign | qa | Sign and close (`signAndClose`) |
| `raised` with `source: tenant` or `field`, triage pending | an owner report or a phone capture | triage | qa | Accept or Reject (`triageSnag`) |
| `owner_not_fixed`, then `raised` with `comebackOf` | the owner said it is not fixed | triage and mark the failed step | qa | Accept with the failed step (`triageSnag`) |
| `quick_fix_recorded` | a quick fix after photo | check | qa | Accept or Reject (`rejectQuickFix`) |

Every other action notifies nobody: a step with nothing to check, a plan approved in Jira, a photo added, and desk work such as importing a pay app (the costing engineer does that on the Bills tab, where the badge already counts what waits).

### Who exactly, among many QAs and engineers

1. People with that role in `Settings.roleMap`.
2. Never the person who did the event (the actor's account), and never anyone who did work on this item that the decision would review.
3. If someone with that role already acted on this item (for example the QA who triaged it), mention only them: the person who knows the item.
4. Otherwise mention everyone with the role, at most 5, in roleMap order. More than 5: the first 5, and the comment says "and n more QA".
5. Nobody left after rule 2 (demo mode, where one person plays every role): the comment is still posted, names the waiting role in words, mentions no one, and the thread says "no one else to notify".

### How (Jira, existing scope)

- After the event's commit, the service posts one issue comment as the app: an ADF document with the mention nodes, one sentence, and a link to the item (the panel is on the item). It never blocks or undoes the event; a failure is written to the audit as `reviewer_notify_failed` and retried by the daily nudge.
- The same commit path writes `reviewer_notified { role, accountIds, waitingOn, seq? }` to the audit, so the thread shows who was told and when.
- Portal events run with the app's rights already (the portal path); the comment uses `asApp`.

Notification as it lands in the reviewer's Jira bell and on the item:

```
SmartSnagFix  · comment on HL-50 · 10:02 AM
@Aaron Price  Ray Kim (AquaSeal) recorded step 5 on HL-50, Unit 1302 · Bath:
Pressure test at 100 psi, held 15 min. Reading 0 psi drop, limit <= 1.5 (MS-WP-03 · step 5).
It waits on your witness check. Approve or reject in the SmartSnagFix panel on this item.
```

In the panel, the band already shows the waiting role's action (Witness or Reject, with the photo and reading). Nothing new is needed there except a line under the band: "Aaron Price was notified 10:02 AM".

## The decision thread (the trail, in time order)

Built by `src/core/thread.ts` from the item's audit entries (`listAudit(issueKey)`, by-issue index), joined with the stage records for evidence. One row per entry, oldest first. Each row: when (site time zone), who (name via `nameOf`) and role, what happened in plain words, what they looked at, and the reason when one was given.

| Audit action | Row words | Evidence shown |
|---|---|---|
| `raised` | "Raised by Paula Nash (QA) on a walk" / "Owner reported" / "Captured on the phone" / "Came back after HL-14" | owner's words (frozen), photo |
| `comeback_step_marked`, `comeback_step_corrected` | "Marked step 8 as failed" / "Changed failed step from 8 to 3" | step citation, reason, the old mark kept |
| `rca_recorded`, `rca_confirmed`, `rca_returned` | "Recorded cause: workmanship" / "Confirmed" / "Returned" | method, evidence photo, reason |
| `plan_proposed`, `plan_proposed_by_agent`, `plan_approved`, `plan_returned` | "Rovo drafted the plan" / "Approved the plan" | procedure and version, step count, removals with reasons |
| `stage_verified`, `stage_witness_pending`, `stage_headcount_pending`, `stage_rejected` | "Recorded step 5" | photo with its stamp, reading against the limit, crew and material claimed, capture source (app, EXIF, WhatsApp) |
| `reviewer_notified` | "Notified Aaron Price (witness)" | the waiting decision |
| `stage_witnessed`, `stage_witness_rejected`, `crew_confirmed`, `quantity_measured` | "Witnessed step 5" / "Rejected" | the witness's own reading or headcount |
| `claim_accepted`, `claim_sent_back` | "Accepted the claim" / "Sent it back" | claimed against allowance, headcount seen, reason |
| `close_refused` | "Close refused: 3 steps missing" | the gate's list |
| `signed`, `closed` | "Signed and closed" | |
| `payer_drafted`, `payer_confirmed` | "Rovo drafted who pays: contractor's own cost" / "Confirmed" | the rule's basis |
| `demo_override` | "Demo: one person played both roles" | what was overridden |
| any other action | the action name in words, no evidence | |

Seeded items carry their stage records but only a `raised` audit entry today. The seed's chain builder (`buildSeedChain` in `service.ts`) writes the audit entries its records imply (same actors and times), so a fresh demo reads as a full thread. No thread row is made up from anything but a stored entry.

One item's thread, HL-50 (the seeded HL-19, a comeback of HL-14), after the seed writes its audit rows:

```
HL-50 · Unit 1302 · Bath · AquaSeal Contractors (WO-113)        [Graph] [Thread]
Nov 25  9:00 AM  Paula Nash · QA        Came back after HL-14
                 "Seepage at the shower wall joint again, baseboard outside the bath swelling"
Nov 25  9:04 AM  Paula Nash · QA        Marked step 8 as failed  MS-WP-03 v1 · step 8
                 Why: Grout at the shower wall joint cracked again; water behind the tile
Nov 25  2:10 PM  Ray Kim · contractor   Recorded cause: workmanship · moisture reading and opening up
Nov 25  2:30 PM  Paula Nash · QA        Confirmed the cause
Nov 26  8:15 AM  Paula Nash · QA        Proposed the plan  MS-WP-03 v1 · 8 steps
Nov 26  9:40 AM  Morgan Shaw · approver  Approved the plan
Nov 27  ...      Ray Kim · contractor   Recorded steps 1 to 4  [photo][photo][photo][photo]
                                        step 2: 2 crew, allowance 2
Nov 28 10:01 AM  Ray Kim · contractor   Recorded step 5  [photo]  0 psi drop, limit <= 1.5  MS-WP-03 · step 5
Nov 28 10:02 AM  SmartSnagFix           Notified Aaron Price · witness
Nov 28 11:30 AM  Aaron Price · witness  Witnessed step 5  read 0 psi drop on site
                 Waiting: step 6 (contractor)
```

The times in this sketch show the shape; the builder takes the real ones from the seeded records (`recordedAt`, `witnessAt`, `confirmedAt`, `approvedAt`).

## The trail graph (the same read, by item and money)

`getItemTrail` returns `{ trail, thread }` from one read. The graph shows the chain (first visit to every comeback), and per item: why opened, cause, failed step, procedure version, contractor, crew, checker, teams when Teamwork Graph answers for both, pay app lines and money held, who pays. Tapping an item node scrolls the thread to that item's rows; tapping a thread row highlights its node.

```
 Why opened          Item                    What happened                         Money and who pays
 +-------------+     +-------------------+   cause: workmanship, confirmed by QA   Pay app #1 line 3
 | QA walk     |---->| HL-14  [check]    |---procedure MS-WP-03 v1 · 8 of 8 -----  $450 held
 | Nov 6       |     | Unit 1302 · Bath  |   crew: Ray Kim (AquaSeal) · 2 crew      came back as HL-50
 +-------------+     | proven Nov 11     |   checker: Aaron Price (witness)         who pays: contractor's
                     +---------+---------+                                          own cost, confirmed
                               |
                               | came back (dashed, repeat icon)
                               v
 +-------------+     +-------------------+   failed: MS-WP-03 v1 step 8           Pay app #1 line 4
 | comeback of |---->| HL-50  [half ring]|   "Grout at the shower wall joint      $650 held
 | HL-14       |     | Unit 1302 · Bath  |    cracked again; water behind tile"   step not verified
 | Nov 25      |     | 5 of 8 recorded   |   cause: workmanship, confirmed        who pays: not drafted
 +-------------+     +-------------------+   crew: Ray Kim · checker: Aaron Price
                                                                     Total held on this chain: $1,100
```

How it is drawn: one `<svg>` with a `viewBox` sized from the item count; four fixed columns, one row band per item, first visit on top. Nodes are square `rect`s, 1 px `--hl-border` on `--hl-surface`; the item node carries the status glyph (`ringOpen`, `ringHalf`, check) and the only state color. Edges are 1.5 px ink, square caps, straight or one 90 degree elbow; the comeback edge is dashed with the `repeat` icon. SVG `text` in `--hl-font` 13 px; keys and money in `--hl-mono`. Colors are CSS variables, so dark mode follows. No layout engine: x is a column constant, y is the row index times the row height. Under 480 px it renders as a stacked list. `role="img"` with an `aria-label`, a visually hidden list with the same facts, every key a focusable link.

The demo's people are fake ids, so Teamwork Graph has no teams for them and the teams line is left out. On a real site: "checker: Aaron Price · Site QA; crew: Ray Kim · AquaSeal crew (different teams)".

Values checked on a seeded fake store on 14 Dec: HL-19 is the comeback of HL-14 on WO-113, failed at MS-WP-03 step 8, cause workmanship confirmed; Pay app #1 holds $450 on HL-14 ("came back as HL-19, held until it is proven") and $650 on HL-19 ("step not verified"). The owner's HL-50 is the same story on the dev site.

## The VP view

### Projects

The dropdown lists every Jira project on this site that SmartSnagFix is set up for, read from `Settings.projectKey` with the project's name from Jira (`jira.project`, existing). App storage holds one Settings per site, so the list has one entry today (DemoDev Skyline, HL). No fake entries. A second project would appear when setup stores more than one project and the punch items carry their project key; that is not built (noted as the way to grow, not a task). With one entry the dropdown is still shown, as the owner asked, and says "1 project set up".

### Discrepancies (rules in `src/core/discrepancy.ts`)

Each rule returns `{ rule, text, sources, ask }` or nothing. `ask` is the question prefilled for Rovo. Thresholds are constants with tests.

| Rule | Fires when (stored data only) | Example text | Sources |
|---|---|---|---|
| Comebacks at one step | a `groupComebacks` group is common (3 or more on one failed step in 90 days) | MS-WP-03 step 8 came back 3 times in 90 days | the comeback keys |
| Held money grew | a work order's latest pay app holds more than its previous pay app | WO-113 Pay app #2 holds $2,280, up from $2,060 on Pay app #1 | the two pay apps' held lines |
| Proven first time dropped | a contractor with 5 or more closed in the last 30 days and 5 or more before has a lower share proven first time in the last 30 days | VoltLine: 3 of 6 in the last 30 days, 5 of 6 before | the closed keys of both periods |
| Crew claimed above headcount | a step's crew claim is above the headcount seen that day, or labor days were not seen on site | HL-10 step 6: claimed 5 crew, 3 seen on site | the item keys and pay app line |
| Waiting on a reviewer | a decision has waited over 2 days since `reviewer_notified` (or since the event before notifications existed) | HL-10 claim on step 6 waits on the costing engineer | the item keys |

None fire: "Nothing out of line by the rules this week." Nothing is ranked; rules are listed in the table's order.

### Wireframe (dashboard tab "VP"; the gadget is the top half of it)

```
SmartSnagFix · VP                    Project [ DemoDev Skyline (HL) v ]  1 project set up   as of Dec 14
+----------+----------+-------------------+-------------+-------------------------------+
|    18    |    n     |     3 of 8        |      5      |   $4,340                      |
| open     | overdue  | proven first time | comebacks   |   held on pay apps · recommended |
+----------+----------+-------------------+-------------+-------------------------------+
Out of line, found by rules (4)
 [warning] Comebacks at one step     MS-WP-03 step 8 came back 3 times in 90 days
           HL-19 HL-23 HL-24                                            [chat] Ask the agent about this
 [warning] Held money grew           WO-113 Pay app #2 holds $2,280, up from $2,060 on Pay app #1
           WO-113 Pay app #1, Pay app #2                                [chat] Ask the agent about this
 [warning] Crew above headcount      HL-10 step 6: claimed 5 crew, 3 seen on site
           HL-10                                                        [chat] Ask the agent about this
 [warning] Waiting on a reviewer     HL-10 claim on step 6 waits on the costing engineer
           HL-10                                                        [chat] Ask the agent about this
By contractor                     items  proven first   comebacks          held
 AquaSeal Contractors · Plumbing     15   1 of 5         4 · step 8 x3      $4,340   >
 VoltLine Electric · Electrical       8   2 of 3         1                  $0       >
 Finecraft Interiors · Finishes       1   none closed    0                  no pay app
 ...
[Write this week's report]   Weekly page: week of Dec 14 (link)
Counted from stored punch items, decisions and pay app lines · Fictional demo rates · How this is counted
```

Every number and key opens a list of items; each item opens its drawer on the thread view. "Ask the agent about this" opens Rovo (`askAgent` in `api.ts`, existing) with the rule's `ask`, for example: "Why did MS-WP-03 step 8 come back on HL-19, HL-23 and HL-24, and who decided what on each? Cite the decisions." The `>` on a contractor row opens the roll-up. The "waiting on a reviewer" example depends on the day and is shown if the rule fires; the other three were checked on the seeded store (the held totals and HL-10's claim of 5 against 3 seen).

The overdue cell turns brick red only when it is not zero; every other aggregate is ink. Discrepancies are rows on paper with the drawn `warning` icon in held ochre edge, not red boxes.

### Contractor roll-up (opened from a contractor row)

```
AquaSeal Contractors · Plumbing · WO-113, WO-114
| 15 items | 5 closed | 1 of 5 proven first time | 4 comebacks | $4,340 held on pay apps |
Comebacks by failed step
  MS-WP-03 step 8  Lay the mortar bed, retile, grout   ###  HL-19 HL-23 HL-24
  MS-WP-03 step 3  Open up and photograph the source  #    HL-25
Cause   workmanship 10 · waiting for QA 1 (HL-6) · not recorded 4
Who pays   contractor's own cost, confirmed  HL-1 HL-14 HL-16 HL-21 HL-22
Held   WO-113 Pay app #1 $2,060 recommended · Pay app #2 $2,280 recommended
```

### Gadget

`jira:dashboardGadget` `hl-vp-gadget`: the strip, the discrepancy rows (text and items, the Ask button) and the contractor rows of the VP view, for the project in Settings. It loads the same `ui` resource; `main.tsx` must not load the 3D code for it. A person without the VP reading rights sees one sentence: "The VP view is for the site team. Ask a Jira admin to add you in SmartSnagFix setup."

### Weekly page

`SmartSnagFix weekly report · week of Dec 14, 2026` in `Settings.spaceKey`, label `smartsnagfix-vp-report`, written or updated by the person who pressed the button: the numbers table with an Items column, the discrepancies with their items, the contractor table, the note and the rates note.

### The VP's chat (Rovo)

The VP chats with the existing SmartSnagFix agent. Two new read-only actions:

- `vp-brief` (GET, input `contractor` optional): the numbers and discrepancies as lines, each with sources.
- `item-thread` (GET, input `issueKey`): the item's thread rows (who, role, when, what, evidence words, reason) and its trail facts.

With the existing `contractor-scorecard`, `bill-statement`, `list-claims`, `comeback-patterns` and `explain-block`, Rovo can answer "why did this come back and who signed it". Prompt job O: quote lines and rows unchanged with their keys and citations, name who decided what from the thread only, never rank or recommend, never state a number, cause or decision the result does not give, end with "A person decides about each contractor."

## Data contract (all types in `src/core/vpTypes.ts`, written first)

- `Cited = { n: number; text: string; sources: string[] }`.
- `HeldLine = { woId, billNo, label, lineNo, issueKey?, amount, hold, reasons: string[], certified }`.
- `TrailItem`, `Trail`, `Rollup`, `VpNumbers`, `VpSummary` as in the plan (Task 1).
- `ThreadRow = { key: string; at: string; actor: string; role?: Role | 'owner' | 'app'; action: string; words: string; evidence: { photoKey?: string; reading?: string; crew?: string; cite?: string; ownerWords?: string }; reason?: string; seq?: number; demo?: boolean }`.
- `Discrepancy = { rule: 'comebacks_at_step' | 'held_grew' | 'first_time_dropped' | 'crew_above_headcount' | 'waiting_review'; text: string; sources: string[]; ask: string }`.
- `NotifyPlan = { role: Role; waitingOn: 'witness' | 'headcount' | 'claim' | 'sign' | 'triage' | 'check'; mention: string[]; more: number; text: string }`.

What each fact comes from:

| Fact | Stored in |
|---|---|
| Why opened | `Snag.source`, `comebackOf`, `raisedBy`, `raisedAt` |
| Cause | `Rca.causeClass`, `status`, `causedByWo` (only `confirmed` counts in roll-ups) |
| Failed step | `meta:comebackSteps[key]` and the pinned procedure version |
| Procedure, version, steps | `FixPlan.procedureId`, `pageVersion`, `stageStatuses` |
| Crew, checker | `StageRecord.recordedBy`, `crew`, `witnessBy`, `Snag.signedBy` |
| Thread | `listAudit(issueKey)` joined with `listRecords(issueKey)` by `seq` |
| Money held | running bills' lines with `issueKey`, sheet `holdAmount`, `reasons` |
| Who pays | `PayerDraft.payerKind`, `status` |
| Reviewers | `Settings.roleMap`, the actor of the event, the item's earlier actors |
| Project | `Settings.projectKey`, `jira.project(key)` name |

## Approaches considered

1. **One read, rule functions in core, five surfaces (picked).** Notifications from a rule table on the existing audit actions; the thread from the existing audit log; numbers, discrepancies, trail and roll-up from pure functions; the VP tab, gadget, page and Rovo all read the same service result. Small new surface, every rule testable, no new scope.
2. **Jira automation for notifications.** Rules like "when an issue property changes, email QA". No code, but it needs the site admin to build rules on every install, it cannot see claims or headcounts, and judges installing the app would not get it. Rejected.
3. **Jira-native reporting** (issue properties plus JQL gadgets). JQL cannot see pay app money, failed steps or proven first time, and counts would differ from the app. Rejected.
4. **A separate notifications store and inbox screen.** A new list to keep in sync with the audit, and a second trail. Rejected: the audit log already is the trail.
5. **A graph library for the trail.** A dependency, a licence check, moving nodes. Rejected.

## Left to the builder

- SVG sizes and paddings within the tokens.
- The comment's exact ADF (a paragraph with mention nodes and a link), checked with the Forge MCP.
- Teamwork Graph team name field; if not available, compare team ids and say "same team" or "different teams".
- The gadget thumbnail (`resource:ui;hl-icon.svg` if lint accepts it, never an outside URL).
- Whether "Ask the agent" works inside the gadget iframe; if `rovo.open` is not available there, the button opens the VP tab instead.

## Calls made, approved by the owner on 14 Dec (by silence unless the aim changed them)

- Money on VP surfaces is the hold on pay app lines, labelled recommended until certified.
- No owner damage cause.
- The VP reads as QA, approver or Jira admin.
- The weekly page is written by a button.
- The VP's chat is the Rovo agent with read-only actions.
- Projects: a dropdown of the projects set up on this site (one today); no multi-project data.

## Open for the owner

- In demo mode one person plays every role, so the notification mentions no one (a person is never told about their own work). The comment still lands on the item and the thread shows it. Is that right for the video, or should demo mode mention the signed-in person anyway, labelled "Demo"?
- "Waiting on a reviewer" fires after 2 days. Is 2 days the right line for a QA or costing decision?

## Owner decisions (14 Dec 2026)
- Approved as written; build now. Cut order if short: the gadget first, then the "proven first time dropped" rule.
- Demo mode mentions the signed-in person anyway, labelled "Demo", so the bell and the comment show on camera. A real project never mentions the person who did the work.
- "Waiting on a reviewer" fires after 2 days.
- One real project with a project dropdown; no multi-property model.
