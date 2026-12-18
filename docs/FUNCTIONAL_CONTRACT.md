# SmartSnagFix functional contract

What every screen must DO, for builders who rebuild the layout without looking at the old one. Facts and controls
only, no looks. Taken from the code at 726f390 (`static/building/src`, `manifest.yml`, `e2e/k6`) and the redesign plan.
Slice numbers are the plan's current ones: 0 foundation, 1 tower frame and unit stage, 2 item panel, 3 Money and
Rules lenses, 4 crew step, 5 Rework lens and gadget, 6 owner home, 7 setup, 8 sweep.

Reading rules:
- A name in code type is a `data-testid` unless it starts with `?` or `&` (a mock URL part) or ends in `()` (a resolver or a k6 helper).
- `<key>` is a punch item key (HL-3), `<unit>` a unit id (A-12-1204), `<n>` a step number, `<ref>` an owner's reference.
- Mock mode is the local preview: the service runs in the page with in-memory Jira and Confluence. Base URL `http://127.0.0.1:5173/`. `&reset` starts from the seed, `&fresh` is an empty site, `&theme=dark|light` sets the color mode, `&as=<id>` plays a second person, `&indexlag=<ms>` delays list reads, `&rovo=off` and `&noconfluence` play a site without Rovo or Confluence.
- `&state=default|loading|empty|error|success` does not exist in `mock.ts` yet. It is a slice 0 deliverable. Until then use the reach column below.
- Seed used below: HL-3 (Unit 1204, AquaSeal Contractors, 2 of 8 steps recorded), HL-10 (Unit 1401, claim 5 crew, seen 3, allowed 2, $960 held), HL-17 (plan waits on the approver), HL-27 (phone capture in triage), HL-4 (no plan), HL-1 (closed), HL-8 (closed, VoltLine Electric, owner in Unit 0504), HL-14 and HL-19 (comeback pair), HL-2 (step 5, the pressure test, is the next step and is critical), HL-21 (back-charge, Finecraft Interiors), WO-113 pay app 1 ($694 certifiable, $2,060 withheld of $2,754), WO-121 (retainage, one acknowledged legal flag).

## 1. Surfaces

| Surface | Forge entry (manifest.yml) | Mock URL | One job | Who sees it |
|---|---|---|---|---|
| S1 Tower | `hl-home` (jira:globalPage), `hl-plan` (jira:projectPage); chunk `PersonaApp` | `?mock&role=qa` (also `approver`, `vp`). Lens and list links: `&tab=site`, `&tab=bills` (Money), `&tab=vp` (Rework), `&tab=overview`, `&tab=agent`, `&list` (Rework numbers open), `&lines` (pay app line table), `&grid` (2D grid), `&tower`, `&hover=<unit>` | Show where the work, the money and the risk are today | Builder persona (`developer`): roles `qa` (Site engineer), `approver`, `vp` (reads only) |
| S2 Unit stage | inside S1 | `?mock&role=qa&floor=12&flat=A-12-1204`; `&plan=1` opens the 2D plan; `&snag=HL-3` opens that item | Show what happened in one unit, with the photos where they were taken | Same as S1 |
| S3 Item panel | `hl-chain` (jira:issuePanel), `hl-context` (jira:issueContext, sets `data-entry="context"`); chunk `Chain`. Also the drawer of S1, S2 and the contractor queue | `?mock&view=panel&issue=HL-10&role=qa`; narrow column `&entry=context` (360 x 573); in the app `?mock&role=qa&snag=HL-10` | Show the next decision on this item and who owes it | Every role; the contractor through the queue; never the owner |
| S4 Crew step | `hl-portal-step` (jiraServiceManagement:portalRequestDetail, customer and unlicensed access); the contractor persona in `hl-home` | Step: `?mock&view=portal&request=DCP-1&snag=HL-3` (add `&role=contractor&company=AquaSeal%20Contractors`). Queue: `?mock&persona=contractor&company=AquaSeal%20Contractors` (`&snag=HL-3` opens the item). Fixer join: `?mock&view=portal&request=DCP-901&fixerjoin`. Fixer job or crew list: `?mock&view=portal&request=<key the service returned>` | Prove the next step | Contractor crew; an independent fixer; the public (portal customer) |
| S5 Owner home | owner persona in `hl-home`; the owner's request in `hl-portal-step` (`owner-portal`) | `?mock&persona=tenant&unit=A-12-1204`; `&report` opens the report sheet | Answer "is it fixed, and when" | Owner persona (`tenant`), one unit only |
| S6 Setup | `hl-admin` (jira:adminPage); Setup (first run) and Settings inside `hl-home` | `?mock&view=admin`; first run `?mock&fresh&reset`; Settings: `open-settings`, then `tab-<id>`. Aids: `&slowsetup=<ms>`, `&slowsetupread=<ms>`, `&oldseed`, `&demogone=<n>`, `&nograph`, `&demotools` | Get a property ready and keep its rules | Jira admin (server checks), builder roles for Settings, a judge on a fresh site |
| Gadget | `hl-vp-gadget` (jira:dashboardGadget); chunk `VpGadget`, no 3D code | `?mock&role=vp&view=gadget`; `&rovo=off` | Show the Rework sentence and rows, read only | VP and builder roles; a contractor is refused (`vp-refused`) |

| Surface | Resolver calls on open (from the code) | Primary action | Secondary actions |
|---|---|---|---|
| S1 | One `getHome()` sent by `main.tsx` before the chunk loads. Its parts answer `whoami`, `getPlanView`, `getDashboard`, `getProcedureChanges`, `musterToday`, `agentActivity`, `contractorScorecard`, `graphStatus` with no further call. Money lens adds `runningBills()`, `runningBillSheet()`, `billStatement()`, `retainage()`. Rework lens adds `getVpSummary()`. After a write on the page: one `getHome()` at 1.5 s and one at 5 s (the second skipped when the first already shows the write) | Open a unit (`key-<unit>` or a tap on `tower-canvas`) | Lens row `lenses`: `lens-items`, `dash-tab-bills`, `dash-tab-vp`, `view-list`; find a unit `find-unit`; raise `raise-open`; headcount `crew-today-open`; open a waiting row `approval-<key>`; Settings `open-settings`; door codes `open-doors`; role switch `demo-pill-open`, `demo-role-<role>`, `persona-<persona>`; Money: `money-certify`, `money-ask`, `bills-lines`; Rework: `vp-write-report`, `vp-ask-<rule>`; send a list `sendlist-open` |
| S2 | None while the `getHome()` answer is fresh. On demand: `getPlanImage()`, `getQaWalk()`, `getItemReplay()`, `getUnitItems()`, `getRoomScan()`, `getPhoto()` | Pick an item pin `unit-pin-<key>`, then open its card `unit-card-open` | Plan toggle `unit-flat-plan`; raise on the plan `plan-raise`, `plan-rooms`, `new-snag`, `raise-done`; QA walk `walk-open`, `walk-start`; Watch the repair `replay-open`; close `drawer-close` or Escape |
| S3 | One `getIssuePanel({ issueKey })`. Its parts answer `whoami`, `getSnagChain`, `getItemTrail`, `waitingFor`, `getMaterials`, `getRoomScan`. Fold content reads on open: `getItemThread()`, `getPhoto()`, `getProcedure()`, `laborEvidence()`, `crewMoney()`, `residentBrief()`, `getClip()` | The one decision the viewer owes: `decide-triage-accept`, `decide-plan`, `decide-witness`, `decide-claim`, `decide-sign`, or `record-form` for the crew. None when someone else owes the step | Fold `rest-toggle`; ask Rovo `gate-ask`; try to close `close-snag`, `gate-go`; re-check `recheck-open`; Watch the repair `replay-open`; damage `damage-open`; dispute `dispute-open`; agent activity `panel-activity`; step detail `step-row-<n>` |
| S4 | Step: `ownerView()` first (decides owner, fixer, list or crew), then `portalView()` and `portalMoney()` side by side; fixer: `fixerPortalView()`; list: `portalListView()`. Queue: `getHome()` (shell) then `contractorQueue()`; a row's money `crewMoney()` | Record the open step `portal-save` (queue: the form in `record-form`) | Take the photo `portal-photo`; door code `door-code`, `door-scan`, `door-demo-use`; open a job `qcard-<key>`; back `back-to-queue`; problem with this item `item-problem`, `need-access`, `not-ours`; crew evidence `labor-send`; dispute `portal-dispute-open`; replay `replay-open`; fixer: `fx-save`, `job-send`, `job-decline`, `job-done` |
| S5 | `getHome()` (shell), then `tenantView()`; `getPlanImage()`, `getPhoto()` per photo | Report a problem `tenant-report-open`, then `tenant-report-submit`. When a repair asks "Is it fixed?": `tfixed-yes-<ref>` or `tfixed-no-<ref>` | What happened `tmore-<ref>`; pin `tpin-<ref>`; slider `tfixed-ba-<ref>`; Watch the repair `replay-open`; sign-off `signoff-submit` |
| S6 | Admin: one `getSetup()` sent by `main.tsx`, then `graphStatus()`, `getMaterialsPolicy()`, `whatsappSetup()`. Settings: `propertySummary()`, then per tab `getRates()`, `listFixers()`, `readPropertyBook()`, `billStatement()`. First run: `getLayoutDraft()` | Admin: `setup-demodev` or `setup-btn`. First run: `try-demo` or `setup-own`. Settings: the open section's save | `reset-btn` then `reset-yes`; `demo-tools-on`, `video-story`; `demo-back-open`, `demo-back-go`; wizard `next`, `create`; CSV import; property book; fixer approval; door sheet `open-doors` |
| Gadget | `getVpSummary()` | Ask `vp-ask-<rule>` (opens Rovo; with Rovo off opens S1 on `&tab=vp&list`) | A discrepancy key `vp-key-<key>` opens the item in Jira |

## 2. States per surface

Shared parts: loading is `Spinner` (`role="status"`, name "Loading"); an error is `ErrorMsg` (`role="alert"`, the server's sentence word for word); a refused write keeps what the person typed and shows the server's sentence beside the button that sent it. A pressed button carries `data-pending` while its call runs.

| Surface | State | Reach in mock mode | Must be on screen |
|---|---|---|---|
| S1 | default | `?mock&reset&role=qa` | `dashboard` with `data-view="tower"`, `tower-canvas`, one sentence `tower-line`, `tone-legend` with four counts, `lenses` with Items pressed, no item list |
| S1 | loading | first paint before `getHome()`; `&state=loading` after slice 0 | The loading status, then the tower with no layout shift over 0.1 |
| S1 | empty | `?mock&fresh&reset` | The first choice: `try-demo` and `setup-own`; no role switch until a building is up |
| S1 | error | a refused `getHome()` (a person with no role); `&state=error` after slice 0 | The server's sentence in an alert, nothing else |
| S1 | success | any write, for example raise | `raise-toast` says where the item went; lists read again without a reload (`&indexlag=1500` proves it) |
| S1 | List | `view-list` | Three lists; `wait-strip` jumps to a group; `approval-<key>` opens the item |
| S1 | no 3D | reduced motion, no WebGL, or `&grid` | `flat-grid` with `cell-<unit>` in the same four tones and the same sentence |
| S1 | hover | pointer on a unit | `hover-card`: one line, for example "Unit 1503: 1 open, 1 waiting on you" |
| S1 | start tip | `?mock&fresh&reset`, then `try-demo` | `start-here` with `start-open`; `start-hide` hides it for good |
| S1 | Money lens | `?mock&reset&role=approver&tab=bills` | `money-tower`, `money-headline` (billed, proven, held), `money-reasons` (four reasons in dollars that add up), `money-certify` only when the server says `canCertify` |
| S1 | held piece open | `money-piece-1401-not_seen` | `money-detail` with what is missing, a photo or the empty slot `money-slot` ("Step 6 photo"), `money-open`, `money-ask` |
| S1 | proof asked | `money-ask` (money.js askProof) | `money-asked` names who asked and the due day; a late ask is marked late; no money moves |
| S1 | pay app lines | `&tab=bills&lines` or `bills-lines` | `ra-lines`, `ra-totals`, `ra-csv`, `ra-certify`; held claims `held-claim-*` with accept and send back in place |
| S1 | certified | `ra-certify` or `money-certify` as approver | `ra-status` or `money-status`; the unproven amount stays withheld; `money-owed` lists what frees each held dollar |
| S1 | retainage | money.js retainage (WO-121) | `retainage` total, `retain-release-<floor>` only on a floor with every item proven, `retain-blockers-<floor>` naming the item that holds it, the source link, "Indicative, not legal advice." |
| S1 | Rules lens, flag open or acknowledged | Not reachable: `LegalLens`, `LegalFlagCard` have no importer at this commit | When wired: `lens-rules`, `legal-sentence`, `legal-flag` with its line and cite, the status sentence ("<who> can acknowledge it." or "Acknowledged by <name>."), `legal-ack` only when the server says `canAck`, `legal-reason`, `legal-save-reason` |
| S1 | Rework lens | `?mock&reset&role=vp&tab=vp` | `vp-headline` (reopen rate with its count, rework dollars per trade), `vp-tower` with the comeback units lit, `vp-cause`, `vp-cause-ask` |
| S1 | Rework numbers | `&tab=vp&list` | `vp-strip`, `vp-discrepancies`, `vp-disc-<rule>` with `vp-key-<key>`, `vp-row-<wo>`, `vp-write-report`, `vp-report-link` after a report |
| S1 | procedure change drafted | features.js procedureStep, procedureTighten | `procedure-change-<id>`, `proposed-step` or `limit-from` and `limit-to`, `approve-procedure-change`; the proposer is refused and offered `demo-override` in demo mode only |
| S1 | agent activity | `?mock&reset&tab=agent` | `agent-activity`, `activity-total`, `activity-row` (item, what the agent did, `activity-outcome`, seconds, `activity-cost`) |
| S1 | headcount | `crew-today-open` | `crew-today`, count per work order, photo, `muster-save`, then `muster-<wo>-saved` |
| S1 | raise | `raise-open` | `raise-card`: unit, room, trade `trade-<trade>`, words, photo, `raise-submit`; with `&scan=plumbing` the draft `scan-draft` and `who-can-fix` |
| S1 | send a list | `?mock&reset&portal&role=qa&tab=overview`, `sendlist-open` | `sendlist-preview`, the exact `sendlist-message`, `sendlist-send`, then `sendlist-done`; the same list twice a day shows `sendlist-blocked` |
| S2 | default | `?mock&reset&role=qa&floor=12&flat=A-12-1204` | `unit-view` with a pin `unit-pin-<key>` for every punch item of the unit except a turned-down owner report |
| S2 | item picked | tap `unit-pin-HL-3` | The camera moves to the pin; `unit-card-<key>` with `unit-card-open` |
| S2 | item open | `unit-card-open` or `&snag=HL-3` | The item panel takes the plan's or the model's place; Back brings it back (never both open) |
| S2 | plan | `&plan=1` or `unit-flat-plan` | `flat-plan`, `plan-image` or the generated plan with `generated-plan-caption`, pins, `plan-raise` |
| S2 | raising on the plan | `plan-raise`, tap inside a room | The tapped room is picked in `plan-rooms`; `new-snag` with photo and words; `raise-done`; `raise-toast` |
| S2 | QA walk | `walk-open`, `walk-start` (QA only) | `qa-walk`: one room per screen, `point-<id>` pass or fail, `walk-fail` with photo and words, `walk-fail-raise`, `walk-next`, `walk-finish`; a reload keeps the marks; then `unit-walked` |
| S2 | Watch the repair | `replay-open` (replay.js) | `replay`, `replay-play`, `replay-slider`, `replay-caption`, `replay-state`; green at the sign-off; a comeback turns red again; `replay-close`; three.js loads only now and the canvas is gone after close |
| S2 | replay without 3D | no WebGL or reduced motion | `replay-list` with the same steps and photos |
| S2 | empty | a unit with no punch item | The model or plan with no pins and the way to raise |
| S2 | phone | 390 x 844 | The unit view is full screen, pins on it, no sideways scroll |
| S3 | default, folded | `?mock&reset&view=panel&issue=HL-10&role=qa` | First `next-step`: one sentence, who owes the next step. Then the one action. `chain` has `data-rest="closed"`; `rest-toggle` (`aria-expanded`) opens photos, steps and history; fits 1440 x 900 |
| S3 | loading | before `getIssuePanel()` | `chain-loading` |
| S3 | error | a deleted or unknown key (feature-edges.js deletedInJira) | `chain-error` with the server's sentence |
| S3 | no issue | `?mock&view=panel` | "Open this panel from a Jira issue." |
| S3 | not a SmartSnagFix item | a Jira issue the app does not track | `bring-in` with `bring-in-go` |
| S3 | triage | HL-27 as `qa` | "You owe the next step."; `triage`, `decide-triage-accept` with the drafted trade, `severity`, the raw words frozen, `look-card` |
| S3 | photo read thread | photo-look.js (`look`, `seededThread`) | `look-card` labelled a suggestion, one `look-question` at a time, `look-thread`; `look-pending`, `look-error` |
| S3 | hazard | calm/panel.js hazard (owner says dangerous) | `decide-hazard`, `triage-urgent` set |
| S3 | resident triage | features.js brief: owner report, then `approval-<key>` | `resident-brief`: `brief-words`, `brief-procedure` with its citation, `triage-draft` rows `draft-<field>` with `draft-accept-<field>`; the person who asked Rovo is refused |
| S3 | quick fix lane | persona-site-qa.js day (Cosmetic at triage) | `quickfix-suggest`, `quickfix-use`, `lane`; the lane QA chose survives Accept |
| S3 | no plan yet | HL-4 as `approver` | "QA owes the next step: propose a fix plan."; `no-steps`; no action for the reader |
| S3 | plan approval | HL-17 as `approver` | `decide-plan`, `decide-plan-steps` by name, Approve and Send back (reason needed) |
| S3 | recording | HL-3 as `contractor` | "You owe the next step: record step 3."; `record-form`; never an Approve |
| S3 | refused close, missing steps named | `?mock&reset&role=qa&snag=HL-3`, press `close-snag`; or `requestClose()` | `gate` with the count ("6 of 8 steps left"), `gate-rules` naming each missing step with its procedure citation, `gate-ask`. The refusal stays on screen across a relayout |
| S3 | hold time running | features.js hold: `toHold()`, then record step 6 | The refusal with the minutes left; `hold-wait` (`role="status"`); after `previewWait()` the same step records |
| S3 | video check | the crew records step 5 and sends its video (inspection.js), then `?mock&as=<id>&role=qa&view=panel&issue=HL-2` | `decide-witness` opens `inspect-5`: `inspect-mark-5` ("AI check: Green." or "Suspicious."), 6 `inspect-frame-<n>`, `inspect-more-5`, Approve step 5, `inspect-visit-5`, `reject-reason-5`; after a visit `inspect-clock-5` and `inspect-findings-form-5`. The crew sees `record-video-5`, then `inspect-wait-5` |
| S3 | self approval refused | redesign-panel.js selfApprove | The server's sentence ("You recorded this step, so another site engineer inspects it."); in demo mode only, `demo-override` |
| S3 | reject needs a reason | redesign-panel.js rejectReasons | `<action>-form`, `<action>-reason-<i>`, `<action>-note`, `<action>-send` disabled until a reason is given; a reload sends nothing |
| S3 | claim over allowance | HL-10 as `qa` | `decide-claim`; three bars: claimed 5, seen 3, allowed 2; "Accept: pays 3 seen, $320 over allowance; $640 stays held until crew evidence"; "Send back: $960 stays held"; Accept off until a reason from `decide-claim-why` or a note; `over-allowance` |
| S3 | claim seen by the crew | HL-10 as `contractor` | "The site engineer owes the next step: check the claim on step 6."; `my-claim-<n>`; no action |
| S3 | crew evidence | personas.js labor; persona-contractor.js day | Crew: `labor-ask-<day>`, `labor-form`, `labor-names`, `labor-photo-file`, `labor-send`, `labor-sent`. Reviewer: `labor-review`, `labor-accept-count`, `labor-review-reason`, `labor-accept`, `labor-reject`, `labor-review-done` |
| S3 | ready to sign | HL-10 as `qa` (a person who recorded no step) after `asRole(page, 'HL-10', 'approver', 'reviewClaim', ...)`; or `completeHl3()` | `decide-sign`; never "proof first" |
| S3 | signed | HL-1 as `qa` | "Proven and signed, so nothing is owed."; `closed-sentence`; the handover record link; `recheck-open` |
| S3 | re-check | HL-8 as `qa`, `recheck-open` (recheck.js `notFixed()`) | `recheck`: the old proof beside a new photo `recheck-file`, then `recheck-notfixed`, `recheck-stillfixed` or `recheck-noaccess`, `recheck-words`, `recheck-step`, `recheck-danger-yes` or `recheck-danger-no`. The contractor and the owner cannot re-check; the re-checker cannot sign |
| S3 | comeback | HL-19 as `qa`; HL-14 for the proven item that came back | `came-back`, `comeback-was`, `comeback-mark`; "AquaSeal Contractors owes the next step: record step 6."; `comeback-correct` lets QA correct the failed step with a reason |
| S3 | duplicate, wrong unit, no access | recheck.js duplicate, wrongUnit, noAccess | `same`, `same-open`, `same-of`, `same-send`; `move`, `move-unit`, `move-room`, `move-send` (refused once steps are recorded); one tap on `recheck-noaccess` |
| S3 | damage and dispute | damage-dispute.js | `damage-open`, `damage-rooms`, `damage-file`, `damage-words`, `damage-trade-<trade>`, `damage-send`; `dispute-open`, `dispute-reason`, `dispute-send`, `dispute-waiting`; decider: `dispute-decide`, `dispute-uphold`, `dispute-change`, `dispute-decided` |
| S3 | who pays and back-charge | HL-21 as `approver`; personas.js ledger | `payer`, `ledger`, `ledger-line` at the rule price, `ledger-notice` (notice to cure), `ledger-draft`, `ledger-issue` refused before the cure date |
| S3 | rule line and legal flag | Not reachable: `LegalLine`, `LegalFlagCard` have no importer | When wired: `legal-line` under the step, `legal-detail` on a tap with the source; `legal-flag` as in S1 |
| S3 | narrow column | `&entry=context` at 360 x 573 | `next-step` and the one action on the first screen; the card's photo behind the fold |
| S3 | phone steps | `?mock&reset&phonestep&view=panel&issue=HL-3&role=qa` | Steps 3 to 6 marked as sent from the phone |
| S3 | Rovo off | `&rovo=off` | Ask says Rovo is not available; nothing breaks |
| S4 | default step | `?mock&reset&view=portal&request=DCP-1&snag=HL-3` | `portal-step`, `portal-stepof`, `portal-rail`, the photo control `portal-photo` first, what the step releases in dollars, the door code field, `portal-save` |
| S4 | loading, error | before `portalView()`; a request with no linked item | The loading status; the server's sentence |
| S4 | recorded (success) | Record with a photo and the door code | `portal-recorded`, `portal-recorded-who` (who was told), `portal-next` |
| S4 | refused close | `requestClose()` on an after photo alone | `portal-refused` with the count; `portal-refused-why` names the next procedure step and the missing ones |
| S4 | over allowance | redesign-portal.js crewStep (HL-19 step 6) | `portal-over` warns before Record; crew and material under `portal-more` |
| S4 | reading step | redesign-portal.js readingStep | `portal-reading` only on a test step; `reading-bar` marks a value past the limit |
| S4 | upload failed | a file that is not a photo | The reason in words; `portal-failed` keeps the photo and numbers for Retry; `portal-kept-photo` |
| S4 | hold running | record too early | The server's sentence with the minutes left |
| S4 | came back, charged | `request=DCP-7&snag=HL-19`; HL-21 as Finecraft Interiors | `portal-cameback`; `portal-charge` with the notice date and "Cure by"; `portal-payer`, `portal-dispute-open` |
| S4 | queue | `?mock&reset&persona=contractor&company=AquaSeal%20Contractors` | `contractor-queue`, groups `queue-<group>`, rows `qcard-<key>` with the next step and `qmoney-<key>`, one lead row `queue-lead`; the tower is one folded line until `contractor-tower-show` |
| S4 | queue loading, empty | before `contractorQueue()`; a company with no item | `contractor-queue-loading`; a sentence that nothing is owed |
| S4 | crew list | persona-contractor.js list (`&portal`, then the list request) | `crew-list`, `crew-list-<key>` per open item with its next step and held money, `crew-list-sent` |
| S4 | problem with this item | `item-problem` | `need-access` (asks the owner), `not-ours` with a reason, `caction-text`, `caction-send` |
| S4 | fixer join | `?mock&reset&view=portal&request=DCP-901&fixerjoin` | `fixer-join`: `fx-name`, `fx-zip`, `fx-miles`, `fx-trade-<trade>`, `fx-licence`, `fx-state`, `fx-contact`, consent `fx-publish`, `fx-save`, then `fixer-join-status`; a bad ZIP is refused in words |
| S4 | fixer job | persona-public.js; personas.js fixer | `fixer-job`: `job-defect`, `job-area` (never who sent it), `job-price`, `job-date`, `job-send`, `job-decline`, `job-status`. After the pick: `job-finished-file`, `job-done`. Done without a photo is refused; Done hands the item to QA once; the fixer never closes it |
| S4 | owner in the portal | an owner's own request | `owner-portal`, `owner-detail`, `owner-yes`, `owner-no`; only the reporter can answer |
| S5 | default | `?mock&reset&persona=tenant&unit=A-05-0504` | `tenant-home`: `tenant-plan` with pins first, then per item `tsnag-<ref>`: before and after photos on a slider, one status sentence, `tstep-<ref>` ("N of 8 steps done"), `tdue-<ref>`; `tenant-warranty` in one line. Roles, never staff names |
| S5 | loading, error | before `tenantView()`; the owner persona on a staff call | The loading status; "The owner view shows your unit only." |
| S5 | empty | a unit with no report | The plan and `tenant-report-open` |
| S5 | report sheet | `&report` or `tenant-report-open` | `tenant-report`: room, words, `tenant-danger-yes` or `tenant-danger-no`, photo, `tenant-report-submit`; words of spaces only or over the limit are refused in words |
| S5 | reported (success) | submit | The new item listed with its reference and status |
| S5 | is it fixed | HL-8 in Unit 0504, HL-18 in `A-20-2004` | `tfixed-<ref>`, slider `tfixed-ba-<ref>`, the AI line as a suggestion, `tfixed-yes-<ref>` (kept with its date in `tfixed-done-<ref>`), `tfixed-no-<ref>`, reason, `tfixed-no-send-<ref>` (reopens as a comeback) |
| S5 | sign-off, visit | not pinned by k6 | `tenant-signoff`, `signoff-submit`, `signoff-done`; `tvisit-<ref>` |
| S6 | default | `?mock&reset&view=admin` | The demo is set up; every setup part ready (`setup-steps`); the Teamwork Graph line and the demo data line count the same items; `connections` |
| S6 | loading | `?mock&reset&view=admin&slowsetupread=4000` | A skeleton in the final layout; no layout shift when the answer lands |
| S6 | empty (fresh site) | `?mock&fresh&reset` | `start` with `try-demo` and `setup-own` |
| S6 | demo loading | `try-demo` with `&slowsetup=600` | `demo-progress` names each part and counts the items; ready is said only at the end |
| S6 | error | a refused setup call | `demo-error` with `setup-retry`; a non admin gets "Only a Jira admin can change SmartSnagFix setup." |
| S6 | reset | `reset-btn`, `reset-ask`, `reset-yes` | The sentence saying what the reset did; HL-3 back to 2 of 8 |
| S6 | own property wizard | `setup-own` | Steps: `prop-name`, `floors`, `per-floor`, `unit-types`, drawings (`sample-drawings` or `upload-drawings`), place the rooms (drag or arrow keys), `create`; then the property book and the CSV import |
| S6 | Settings sections | `open-settings`, `tab-contractors`, `tab-layouts`, `tab-owners`, `tab-rules`, `tab-procedures`, `tab-items`, `tab-fixers` | One section at a time: `contractors` with rates, `layouts`, `owners`, `rules`, `procedures`, `items` (CSV import: good rows added, `punch-bad` lists bad rows with reasons), fixers (approve, license lookup; your own application is refused) |
| S6 | bring the demo back | `demo-back-open`, `demo-back-go` | A progress line; HL-3 is a demo item again and held by 6 of 8 steps |
| S6 | door sheet | `open-doors` | `door-codes`: cards `door-<unit>` in unit order with `door-qr-<code>`, Close in sight |
| S6 | graph, demo tools, older seed | `&nograph`; `&demotools`; `&oldseed` | The line says not connected and how to connect; `video-story` buttons; Reset brings an older seed forward |
| Gadget | default | `?mock&role=vp&view=gadget` | `vp-gadget`: the strip, the discrepancies with keys, the contractor rows; no 3D code loaded |
| Gadget | empty, error | a site with no closed item; a contractor | `vp-empty`; `vp-refused` |
| Gadget | Rovo off | `&rovo=off` | Ask opens S1 on the Rework numbers |

## 3. Server rules the UI must never appear to bypass

These are enforced on the server. A screen shows the server's sentence; it never hides a control to imply a rule, and it never offers a way around one. `demo-override` appears only when the server's refusal carries `demoOverride` (demo mode, one person playing every role).

| Rule | What the server does | Enforced in |
|---|---|---|
| The gate at Done | Jira's transition to Done is refused until the chain is complete and signed; the refusal lists each missing step with its citation. Codes: `RCA_NOT_CONFIRMED`, `PLAN_NOT_APPROVED`, `REQUIRED_STEP_NOT_IN_PLAN`, `STEP_NOT_RECORDED`, `PHOTO_MISSING`, `WRONG_ROOM`, `READING_MISSING`, `READING_OUT_OF_LIMIT`, `ORDER_VIOLATION`, `WITNESS_PENDING`, `HEADCOUNT_PENDING`, `CLAIM_NOT_REVIEWED`, `HELD_TOO_SHORT`, `SIGNER_CONFLICT` | `src/core/gate.ts`; `validateClose()` and `signAndClose()` in `src/service/service.ts`; workflow validator `hl-chain-signed` in `manifest.yml` and `src/index.ts` |
| No self approval | `SOD_VIOLATION` when the same actor confirms a cause, approves a plan, witnesses a stage, confirms a crew, measures, or reviews a claim they recorded; the signer cannot have recorded the cause, approved the plan or recorded a stage (raising the item is not fix work) | `src/core/sod.ts`; `src/core/gate.ts` (`WITNESS_CONFLICT`, `CLAIM_CONFLICT`, `SIGNER_CONFLICT`); `src/service/service.ts` |
| No self approval, other desks | A procedure change, a triage proposal, a dispute, a fixer application, a materials request, a legal flag and a site rule page each need a second person | `src/service/service.ts`, `dispute.ts`, `fixers.ts`, `materialsDesk.ts`, `legalDesk.ts` |
| Reason required | `VALIDATION` with a sentence when a reason is missing or too short: return a plan, reject a critical step, send a claim back, accept a claim above the allowance, remove a stage, correct a failed step (5 to 200 characters), dispute (5 to 500), turn an owner report down, assign across work orders, acknowledge a legal flag (10 to 300) | `src/service/service.ts`, `dispute.ts`, `legalDesk.ts` |
| Role limits | `FORBIDDEN_ROLE`: no role, no screen; the owner persona reads one unit; the contractor reads one company; only a Jira admin changes setup; role switching only in demo mode; the VP reads; only the reporter answers an owner request; the portal never reaches a staff call | `viewer()` and its guards in `src/service/service.ts`; `src/service/surfaces.ts`; `src/core/scope.ts` |
| Hold and cure times | `HELD_TOO_SHORT`: a step before the hold of the step before it has run is refused with the time left | `src/core/gate.ts`, `src/service/service.ts` |
| Money | `GATE_BLOCKED` on certify and on retainage release while something holds it; certify follows the server's `canCertify`; held labor is released only by crew evidence plus a review | `src/service/billing.ts`, `src/core/laborEvidence.ts`, `src/core/retention.ts` |
| Legal hold at close | `GATE_BLOCKED` "Can't close <key>: ..." while a legal hold applies | `src/service/service.ts`, `src/service/legalDesk.ts` |
| State order | `INVALID_STATE` and `CONFLICT` for a step out of order, a second decision, a moved item with steps recorded, a list sent twice in a day | `src/core/state.ts`, `src/service/service.ts`, `src/service/sendList.ts` |
| One call per screen | A tower open is one `getHome()`, a panel open one `getIssuePanel()`; `window.__hlCalls` counts them in mock mode | `static/building/src/api.ts`; pinned by tower-dashboard.js oneCallReads and `tests/kvsBudget.test.ts` |

## 4. Golden path per persona

Steps are clicks unless marked (service): a step another person or channel takes, made by the suite through `asRole()`. Filmed steps carry the demo beat in brackets.

| Persona | Start | Numbered steps | Final state | Source |
|---|---|---|---|---|
| Site engineer or QA | `?mock&reset&role=qa` | 1. The tower is on screen [B1]. 2. Tap Unit 1204 on the tower; the unit opens [B1]. 3. `crew-today-open`, count, photo, `muster-save`. 4. On `&floor=12&flat=A-12-1204&plan=1`: `plan-raise`, a room in `plan-rooms`, photo and words in `new-snag`, `raise-done`; `raise-toast` says where it went. 5. A phone capture lands (service) [B4]; open it; the photo read asks one question. 6. Set `severity`; `triage-accept` puts it on AquaSeal Contractors. 7. On HL-8: `recheck-open`, `recheck-next`, `recheck-notfixed`, `recheck-words`, `recheck-words-next`, `recheck-danger-no`; a comeback is made. 8. On HL-2 as the recorder: `decide-witness` is refused. 9. On HL-10: read the three bars [B6]; pick a reason in `decide-claim-why`; `decide-claim` [B8]. 10. As a site engineer who recorded no step (`&as=<id>&role=qa`): `decide-sign` [B8]. 11. `&tab=overview`: `make-report-<unit>` | HL-10 is closed and its unit turns green; the $320 moved to proven, $640 stays held until crew evidence | personas.js qa, severity, walkDrafts; persona-site-qa.js day, warranty |
| Contractor crew | `?mock&reset&persona=contractor&company=AquaSeal%20Contractors` | 1. `qcard-HL-3`. 2. Take the photo, enter the door code, Record step 3 [B5]. 3. Try to close on an after photo alone: refused, `portal-refused` names the 6 missing steps. 4. Record step 4; step 5 with its reading, then its video (`record-video-5`). 5. The site engineer approves step 5 (service). 6. `back-to-queue`, `qcard-HL-3`; step 6 with crew and material; step 7. 7. Its video, then the site engineer approves (service). 8. Step 8. 9. Crew evidence when asked: `labor-names`, `labor-note`, `labor-send`. 10. `replay-open` in the portal, read only | HL-3 has every step proven and waits on QA to sign; the crew never closes it | personas.js crew, crewPay; persona-contractor.js day, list, phone; journeys.js contractor |
| Costing engineer or approver | `?mock&reset&role=approver&view=panel&issue=HL-17` | 1. `decide-plan` (the proposer is refused; `demo-override` in the demo). 2. `&tab=bills`: read `money-headline` [B7]. 3. `money-piece-1302-proof_missing`, `money-piece-1401-not_seen`: read `money-detail` and the empty slot [B7]. 4. `money-trail`; `money-detail-close`. 5. `bills-lines`, `ra-csv`. 6. `bill-WO-113`, `ra-RA-1`, `ra-certify` (or `money-certify`). 7. On HL-10: `ledger-notice`, `ledger-draft`, later `ledger-issue`. 8. Retainage: `retain-release-20` | Pay app 1 is certified and still holds the unproven amount; the charge is issued only after the cure date | personas.js approver, ledger; persona-costing.js day, retainage; journeys.js billCheck |
| Site engineer, video check | `?mock&reset&role=qa`, then `?mock&as=<id>&role=qa&view=panel&issue=HL-2` | 1. The crew records HL-2 step 5 and sends its video (service). 2. Open HL-2 as a different person: `decide-witness` opens the frames and the AI check. 3. Approve step 5, Visit within 24 hours, or Reject with a reason | Step 5 is proven; "Approved step 5" on the thread; step 6 opens | inspection.js (contractor, green, suspicious, reject, aifail, own, vp, owner, phone) |
| VP | `?mock&reset&role=vp` | 1. The tower is the landing [B13]. 2. `dash-tab-vp`: the sentence with its baseline and the lit units [B9, B13]. 3. `vp-cause-ask`. 4. Tap Unit 1302 on `vp-tower`; the drawer opens. 5. In `trail-block`: HL-14, then `replay-open`; the replay turns red at the comeback [B10]. 6. `drawer-close`. 7. `&tab=vp&list`: `vp-disc-comebacks_at_step`, `vp-ask-comebacks_at_step` [B9]. 8. `dash-tab-bills`: reads the money, no Certify. 9. `&view=gadget` | The VP read every number and changed nothing | personas.js vp; persona-vp.js day, phone |
| Resident (owner) | `?mock&reset&persona=tenant&unit=A-05-0504` | 1. The plan with their pin, then the photos on a slider, then one status sentence. 2. `tmore-HL-8`; `tpin-HL-8`. 3. `tenant-report-open`, a room, words, `tenant-danger-no`, a photo, `tenant-report-submit`. 4. `tfixed-no-HL-8`, a reason, `tfixed-no-send-HL-8`. 5. `replay-open` on HL-8. 6. On `&unit=A-20-2004`: `tfixed-yes-HL-18` | The report is listed with its reference; HL-8 is reopened as a comeback; Yes on HL-18 is kept with its date | personas.js owner; persona-resident.js day, phone, shortScreen; journeys.js owner |
| Public fixer | `?mock&reset&view=portal&request=DCP-901&fixerjoin` | 1. `fx-name`, `fx-zip`, `fx-miles`, `fx-licence`, `fx-state`, `fx-contact`, `fx-save` [B12]. 2. A different person approves in Settings, Fixers (`&as=<id>`). 3. An owner's job is sent to the nearest fixers (service). 4. Open the job request: `job-price`, `job-date`, `job-send`. 5. The owner picks this fixer (service). 6. `job-done` without a photo is refused; add the finished photo; `job-done` | The item is handed to QA once; the fixer never closes it | persona-public.js; personas.js fixer, public; features.js fixer, fixerNetwork |
| Admin | `?mock&reset&view=admin` | 1. The setup page says the demo is set up and every part is ready. 2. The Teamwork Graph line and the demo data line count the same items. 3. `reset-btn`, `reset-yes` | HL-3 is back to steps 1 and 2 recorded | personas.js admin, oldSeed, setupFirstPaint |
| Judge on a fresh site | `?mock&fresh&reset` | 1. `try-demo`; the progress line runs. 2. The tip says where to start; `start-open` opens HL-3. 3. Press Sign and close: Jira refuses and lists what is missing [B1]. | The refused close is on screen in under 3 minutes | personas.js judge; features.js demoLoad |

Beats not on these screens: B2 (Rovo and Confluence), B11 (phone app), B14 and B15 (video cards).

## 5. Pins per slice

How to read this section. Selectors were taken by grep over every file in `e2e/k6` and `e2e/k6/calm` (comment lines left out): 399 class selector uses (117 distinct `.hl-` classes) and 72 positional uses (`.first()`, `.nth()`, `:nth-of-type`). Each use is assigned to the one slice whose gate names its scenario; helper functions follow their file. A scenario marked `*` is in no slice's named groups in the plan and is assigned here by surface. Per slice procedure: add the replacement testids to the OLD screen, switch the suites, run them green, commit, then build.

| Slice | Class uses | Distinct classes | Positional uses | Distinct testids |
|---|---|---|---|---|
| 0 Foundation | 34 | 19 | 9 | 44 |
| 1 Tower frame and unit stage | 128 | 49 | 22 | 270 |
| 2 Item panel | 76 | 32 | 11 | 187 |
| 3 Money and Rules lenses | 26 | 17 | 1 | 100 |
| 4 Crew step | 22 | 10 | 5 | 117 |
| 5 Rework lens and gadget | 46 | 16 | 11 | 91 |
| 6 Owner home | 34 | 14 | 7 | 52 |
| 7 Setup | 33 | 11 | 6 | 128 |
| 8 Sweep | 0 | 0 | 0 | 0 |
| Total | 399 | 117 | 72 | |

### Testids the new compositions must keep

The plan's keep list: `dash-tab-*`, `view-list` (List stays a lens and opens the lists in the drawer), `overview` (see section 7: no element has this exact id today; the pinned ids are `dash-tab-overview`, `mode-overview`, `overview-tower`), `unit-view` (Escape still closes it), `tower-canvas`, `key-<unit>`, `unit-pin-*`, `chain`, `legal-line`, `legal-flag`.

Found pinned in 3 or more suites (count of suites in brackets; `redesign-calm.js` and its `calm/` parts count as one). Each must stay on the control that does the same job:

`chain` (16), `dashboard` (15), `gate` (9), `contractor-queue` (9), `tenant-home` (8), `record-form` (8), `decide` (8), `approvals` (8), `replay-open`
(7), `ra-certify` (7), `photo-stamp` (7), `bill-<wo>` (7), `approval-<key>` (7), `vp-strip` (6), `vp-headline` (6), `vp-disc-comebacks_at_step` (6),
`triage-accept` (6), `triage` (6), `tower-canvas` (6), `replay` (6), `portal-step` (6), `more` (6), `money-tower` (6), `bill-check` (6),
`vp-key-<key>` (5), `view-list` (5), `trail-block` (5), `trade-plumbing` (5), `tenant-report-submit` (5), `replay-slider` (5), `replay-room` (5),
`ra-lines` (5), `ra-fold-<n>` (5), `ra-<bill>` (5), `qcard-<key>` (5), `flat-plan` (5), `flat-grid` (5), `door-demo-use` (5), `demo-override` (5),
`decide-sign` (5), `dash-tab-vp` (5), `vp-write-report` (4), `vp-tower` (4), `vp-discrepancies` (4), `vp-disc-*` (4), `tsnag-*` (4), `thread` (4),
`tenant-report-open` (4), `start` (4), `row-thumb` (4), `replay-list` (4), `replay-caption` (4), `recheck-open` (4), `recheck-next` (4), `recheck-new`
(4), `recheck-file` (4), `recheck` (4), `reading-bar` (4), `raise-open` (4), `ra-totals` (4), `ra-sheet` (4), `ra-page` (4), `plan-rooms` (4),
`new-snag` (4), `money-piece-1302-proof_missing` (4), `money-headline` (4), `money-detail` (4), `money-certify` (4), `job-status` (4), `job-send` (4),
`job-price` (4), `job-date` (4), `fixer-job` (4), `decide-witness` (4), `dash-tab-site` (4), `dash-tab-bills` (4), `came-back` (4), `ba-card` (4),
`ba-after` (4), `agent-activity` (4), `activity-row` (4), `walk-file` (3), `vp-row-*` (3), `vp-list` (3), `vp-gadget` (3), `unit-view` (3),
`tsnag-<key>` (3), `tsnag-` (3), `trail-view-thread` (3), `tfixed-slider-<key>` (3), `tenant-report` (3), `tenant-danger-no` (3), `setup-demodev` (3),
`resident-brief` (3), `reset-yes` (3), `reset-btn` (3), `recheck-words-next` (3), `recheck-words` (3), `recheck-step` (3), `recheck-notfixed` (3),
`recheck-danger-no` (3), `raise-toast` (3), `raise-submit` (3), `ra-status` (3), `ra-ov-open-<n>` (3), `portal-thumb` (3), `portal-refused` (3),
`plan-raise` (3), `open-settings` (3), `muster-save` (3), `muster-<wo>-saved` (3), `muster-<wo>-file` (3), `muster-<wo>-count` (3), `more-trail` (3),
`money-tag-<n>` (3), `money-cell-<n>` (3), `look-card` (3), `lenses` (3), `lens-items` (3), `labor-trail-photo` (3), `labor-sheet-file` (3),
`labor-sent` (3), `labor-send` (3), `labor-reject` (3), `labor-photo-file` (3), `labor-names` (3), `labor-form` (3), `labor-ask-` (3), `labor-accept`
(3), `key-<unit>` (3), `fx-zip` (3), `fx-save` (3), `fx-publish` (3), `fx-licence` (3), `fixer-join-status` (3), `fixer-join` (3), `drawer-close` (3),
`details` (3), `decide-claim-why` (3), `decide-claim` (3), `dash-tab-overview` (3), `dash-tab-agent` (3), `crew-today-open` (3), `crew-today` (3),
`comeback-mark` (3), `closed-sentence` (3), `claim-note` (3), `claim-<n>` (3), `building` (3), `bill-wos-folded` (3), `ba-journey` (3), `ba-ai-line`
(3), `ba-ai` (3), `approvals-mine` (3), `approval-` (3)

Rule for all other ids: a testid listed under a slice below stays on the element that does the same job, or the suite is changed in the selector commit before the slice is built. Never both.

### Pinned copy

Text assertions outnumber class selectors (features.js and personas.js alone hold about 200). Visible words that a suite asserts stay word for word unless the design spec changes them, and then the suite changes in the same commit. Examples that must survive a rebuild: "You owe the next step.", "Proven and signed, so nothing is owed.", "Accept: pays 3 seen, $320 over allowance; $640 stays held until crew evidence", "Send back: $960 stays held", "Release $135 on floor 20", "Indicative, not legal advice.", the legend "Many open N Some open N All fixed N No issues N", button names read by role ("Record step N", "Approve step N", "Close").

### Checks that pin a look the redesign removes on purpose

Rewrite these to the new spec BEFORE the slice is built, in their own commit. "Keep" rows already agree with the new spec and are listed so nobody deletes them.

| Slice | File:line | What it pins | Action |
|---|---|---|---|
| 0 | calm/kit.js:80 | One filled button, counted by `.hl-btn.primary` | Rewrite to `data-variant="primary"`; the rule itself stays |
| 0 | redesign-plain.js:68 | Count of `#dash-panel > .hl-dcard` boxes with a left border | Rewrite before the slice (boxes and the tab panel go) |
| 0 | redesign-plain.js:77-79 | `.hl-jobcard`, hold tag over the head, the decide card's left border width, the band's fill | Rewrite before the slice |
| 0 | redesign-plain.js:95-116 | Titles read through `.hl-qhead`, `.hl-cq-unit`, `.hl-portal-title`, `.hl-portal-head` | Rewrite to testids; the title rule stays |
| 0 | redesign-plain.js:29-37 | No cream ground, no middle dot, banned words | Keep |
| 0 | edges.js:273, lib.js:149 | Sideways scroll, excusing `.hl-tablewrap` (a class no element has) | Rewrite to `data-scroll-x` |
| 1 | tower-dashboard.js:29, 82-104, 219 | Hex colors of the four unit tones, compared with drawn pixels and cell backgrounds | Rewrite: read the tone from `data-tone` and the token value at run time |
| 1 | tower-dashboard.js:71 | Exactly four lens buttons, ending in List | Rewrite to the spec's lens row (`lenses` and `view-list` stay) |
| 1 | tower-dashboard.js:73 | Legend text with four named counts | Rewrite if the spec moves the counts into the sentence; `tone-count-<tone>` stays |
| 1 | tower-dashboard.js:153-168 | List shows a search box and tabs | Rewrite: lists are drawer content, the tab strip is deleted |
| 1 | calm/dashboard.js:17-30, 40, 218 | Control count budgets per screen (`BEFORE`, `BUDGET`, `withinBudget`) for site and dashboard | Rewrite the numbers to the new composition, measured once on the old screen with testids |
| 1 | calm/dashboard.js:103-138 | The side unit list `.hl-flats`, rows `.hl-unit`, `.hl-unit-tone` | Rewrite to `find-unit`, `unit-results` |
| 1 | calm/dashboard.js:168-177, redesign-lists.js:201 | The tab row `.hl-dash-tabs`, its scroll at 390 px | Rewrite: no tab strip; keep the `?tab=` links |
| 1 | calm/dashboard.js:246-249, tower-dashboard.js:416-432 | Unit tags as `.hl-pill`, `.hl-mini`, `.hl-dot` | Rewrite to the status mark with `data-tone` |
| 1 | calm/dashboard.js:305 | No stat boxes on the Overview | Keep (rewrite the selector only) |
| 1 | redesign-lists.js:53 | The lead row's button is filled: background equals the body text color | Rewrite to `data-variant="primary"` |
| 1 | redesign-lists.js:133-139 | Row thumbs 64 by 64, the no-photo slot's border style | Rewrite the size to the spec; keep the no-shift rule |
| 1 | persona-site-qa.js:316-323 | The refused card's background color and heading color | Rewrite to `data-state` on the block |
| 1 | live10.js:253-280 | No all-caps label, no pill shape | Keep |
| 2 | calm/panel.js:48, 79, 108, 135 | Control count budgets for the panel states | Rewrite the numbers to the decision block plus one fold |
| 2 | calm/panel.js:232-235 | Exactly one `.hl-jobcard`, `.hl-facts` folded, `.hl-panel` bottom within 900 px | Rewrite to testids; the one screen rule stays |
| 2 | calm/panel.js:302-326 | `.hl-decide-photo` behind the fold in the narrow column | Rewrite to `decide-photo`; the rule stays |
| 2 | recheck.js:72 | The comeback card's `data-state` and color | Rewrite to `data-state` only |
| 2 | redesign-panel.js:250, 262-275 | Buttons at least 44 px at 390; dark text at 4.5 to 1 | Keep (rewrite the selector only) |
| 2 | features.js:1115-1158 | Photo labels are plain text under the frame; sample tags never touch a ring | Keep (rewrite the selectors) |
| 3 | money.js:55, 81, 307 | Hatched fills per reason, the dashed empty slot, solid against hatched floors | Rewrite to `data-reason`, `data-empty`, `data-retain`; the meaning stays |
| 3 | money.js:141 | The decision bar fixed at the bottom at 390 | Rewrite to the Sheet primitive |
| 3 | money.js:257 | A late ask drawn in the late color | Rewrite to `data-late` |
| 3 | calm/lists.js:84, 106 | Control count budgets for Bills and Settings, Contractors | Rewrite the numbers |
| 3 | features.js:510, 537 | Claim bar widths through `.hl-hb`, the big numbers through `.hl-bignum` | Rewrite to testids; the proportions stay |
| 4 | redesign-portal.js:76 | The step rail's caps read from an inset shadow | Rewrite to `data-state` per cap |
| 4 | tower-dashboard.js:190-197 | The queue before its folded tower | Keep (the plan keeps this order) |
| 5 | calm/lists.js:39, 131 | Control count budgets for the Rework lens and agent activity | Rewrite the numbers |
| 5 | feature-edges.js:475 | At 390 the trail graph is hidden by CSS and the list shows | Rewrite to `trail-view-graph`, `trail-list` |
| 5 | features.js:669-697 | The "How this is counted" fold and notes through `.hl-vp-how`, `.hl-score-note`, `.hl-kpis` | Rewrite to testids |
| 6 | persona-resident.js:135-154, live10.js:139-166 | Step bar, slider frame and head read through `.hl-ps-*`, `.hl-ba-frame`, `.hl-progress` | Rewrite to testids; the first screen rule stays |
| 7 | personas.js:1172-1173 | The setup skeleton `.hl-skel` in the final layout | Rewrite to `skeleton` |

### Slice 0: Foundation

Suites and scenarios: Every suite once. Owned here (in no other slice): `edges.js` (doubleClicks, words, photos, backForwardReload, widths, slowPhone, layoutShift), `redesign-plain.js` (screens, boxes, titles, stamp, keyboard), `redesign-server.js` (captureTriage, waitingProp, edges), helpers `lib.js`, `calm/kit.js`, `calm/measure.js`.

Counts: 34 class selector uses (19 distinct classes), 9 positional selector uses, 44 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`admin`, `approval-`, `approval-<key>`, `bill-<wo>`, `bill-check`, `chain`, `contractor-queue`, `crew-today`, `crew-today-open`,
`dashboard`, `decide`, `door-demo-use`, `gate`, `more`, `muster-<wo>-count`, `muster-<wo>-file`, `muster-<wo>-saved`, `muster-save`,
`open-settings`, `photo-stamp`, `portal-step`, `qcard-<key>`, `ra-<bill>`, `ra-certify`, `ra-msg`, `ra-page`, `raise-card`, `raise-file`,
`raise-open`, `raise-submit`, `record-form`, `rest-toggle`, `start`, `step-detail`, `tab-contractors`, `tenant-home`, `tenant-report-open`,
`tenant-report-submit`, `trade-plumbing`, `triage`, `triage-accept`, `tsnag-`, `tsnag-*`, `view-list`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-app` | 1 | edges.js:275 (widths) | existing `building` |
| `.hl-btn` | 2 | calm/kit.js:80 (onePrimary); redesign-server.js:80 (waitingProp) | no testid: count by new attribute `data-variant="primary"` on the filled button; a named button gets its own id (see the positional table) |
| `.hl-chips` | 1 | edges.js:35 (ownerForm) | existing group id where present (`plan-rooms`, `damage-rooms`, `dispute-causes`, `tenant-danger`); new `report-rooms` in the owner report, `triage-trades` in triage |
| `.hl-cq-unit` | 1 | redesign-plain.js:107 (titles) | no element carries this class today (dead selector): drop |
| `.hl-dcard` | 1 | redesign-plain.js:68 (boxes) | existing testid of the card (`approvals`, `approvals-mine`, `flats`, `crew-today`, `bill-check`, `agent-activity`); the box count at redesign-plain.js:68 is a look check |
| `.hl-drawer` | 3 | edges.js:107 (doubleClicks); edges.js:226,256 (backForwardReload) | new `drawer` (money.js:319 already accepts it) |
| `.hl-holdtag` | 2 | redesign-plain.js:78 (boxes); redesign-plain.js:95 (titles) | existing `hold-tag-<key>` |
| `.hl-jobcard` | 2 | redesign-plain.js:77 (boxes); redesign-plain.js:128 (stamp) | new `jobcard` (keep `data-state`) |
| `.hl-msg` | 10 | edges.js:66,107 (doubleClicks); edges.js:134,155,160,161 (words); edges.js:171,182 (photos); edges.js:314 (slowPhone) | existing where the message has one (`money-msg`, `retain-msg`, `walk-msg`, `raise-toast`, `labor-error`, `over-allowance`, `job-status`); else new `msg` with `data-kind`, scoped under the parent testid |
| `.hl-portal-head` | 1 | redesign-plain.js:116 (titles) | new `portal-head` |
| `.hl-portal-title` | 1 | redesign-plain.js:114 (titles) | new `portal-title` |
| `.hl-qgo` | 1 | redesign-plain.js:108 (titles) | existing `queue-lead` on the lead row only; new `qgo-<key>` on every row |
| `.hl-qhead` | 1 | redesign-plain.js:105 (titles) | new `queue-head-<group>` |
| `.hl-qrow` | 1 | redesign-plain.js:105 (titles) | existing `qcard-<key>` |
| `.hl-sr` | 1 | calm/measure.js:10 (calmCounts) | new attribute `data-sr` on visually hidden text (calm/measure.js excludes it from counts) |
| `.hl-step-detail` | 1 | redesign-server.js:80 (waitingProp) | existing `step-detail` |
| `.hl-step-detail-title` | 1 | redesign-plain.js:131 (stamp) | new `step-detail-title` |
| `.hl-tablewrap` | 2 | edges.js:273 (widths); lib.js:149 (sideways) | no element carries this class (source has `hl-table-wrap`): new attribute `data-scroll-x` on wrappers allowed to scroll |
| `.hl-tile` | 1 | redesign-plain.js:128 (stamp) | existing `step-row-<n>` |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | calm/kit.js:25 (openScreen) | `await a.page.locator(sel).first()` | shared helper: keep `.first()` in the helper, callers pass a unique testid |
| `.first()` | edges.js:171 (photos) | `ok(await o.page.locator('.hl-msg.error, [role="alert"]').first()` | `[role="alert"]` scoped under the form's testid |
| `.first()` | edges.js:225 (backForwardReload) | `await page.getByTestId('approval-HL-10').first()` | scope to one list: `[approvals-mine] approval-<key>` or `[approvals] approval-<key>` |
| `.first()` | lib.js:73 (openPage) | `await page.locator(readySel).first()` | shared helper: keep `.first()` in the helper, callers pass a unique testid |
| `.first()` | lib.js:101 (visible) | ` (page, sel, timeout = 10000) => () => page.locator(sel).first()` | shared helper: keep `.first()` in the helper, callers pass a unique testid |
| `.first()` | lib.js:104 (text) | `return await page.locator(sel).first()` | shared helper: keep `.first()` in the helper, callers pass a unique testid |
| `.first()` | redesign-plain.js:128 (stamp) | `(name, () => page.locator('.hl-jobcard .hl-tile button').first()` | new `step-open-<n>` on the button inside `step-row-<n>` |
| `.first()` | redesign-server.js:47 (captureTriage) | `row-open', () => page.getByTestId('approval-${cap.key}').first()` | scope to one list: `[approvals-mine] approval-<key>` or `[approvals] approval-<key>` |
| `.first()` | redesign-server.js:80 (waitingProp) | `detail button.hl-btn.primary', { hasText: /^Approve step \d+$/ }).first()` | new `step-witness-<n>` on the Approve button in the step detail |


### Slice 1: Tower frame and unit stage

Suites and scenarios: `tower-dashboard.js` (oneCallReads, returnVisitTower, itemReplacesPlan, planTapPicksRoom, opensOnTower, colorsMatchRule, hoverAndOpen, listToggle, rolesFirst, reducedMotionGrid, narrow, keyboard, noShift, openBudget, landingIsTower, sliceOpensUnit3D, itemZooms, unitPhone, dotRule, towerAlone); `redesign-calm.js` through `calm/dashboard.js` (calmSite, oneOpenCount, calmSidebar, lenses, calmWitness, raiseFromTower, raiseSearch, overviewLine); `redesign-lists.js` (triageJourney, queueJourney, billJourney, widths, thumbShift, slowPhone, keyboard, tabRow); `replay.js` (frames, fromPanel, unitModel, playToEnd, comeback, noBlackFrame, afterReset, fromVpTrail, crewPortal, ownerRoles, reducedMotion, keyboard, noWebgl, phone, noShift, timing); `qa-walk.js` (journey, fromPlan, edges); `personas.js` (qa, lists, tipBack, severity, walkDrafts, setupFirstPaint); `persona-site-qa.js` (day, warranty, phone); `journeys.js` siteManager; `features.js` (beforeAfter, beforeAfterGaps*, walk, walkAccepted); `live9.js` (activitySeconds, liveSiteReset, sliderWhole, ownerPair, moneyTags); `live10.js` (towerTags, ownerSteps, rings, eyebrows, askRovo).

Counts: 128 class selector uses (49 distinct classes), 22 positional selector uses, 270 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`activity-cost`, `activity-outcome`, `activity-row`, `admin`, `admin-shell`, `agent-activity`, `approval-*`, `approval-<key>`, `approvals`,
`approvals-mine`, `ask-walk`, `ask-walk-note`, `ba-after`, `ba-ai`, `ba-ai-check`, `ba-ai-line`, `ba-all`, `ba-card`, `ba-ends`,
`ba-journey`, `ba-pair`, `ba-slider`, `ba-slider-handle`, `ba-stop-<n>`, `bill-check`, `bring-in`, `building`, `came-back`, `cell-*`,
`cell-<unit>`, `chain`, `claim-accept-`, `claim-accept-*`, `claim-demo-`, `claim-demo-<key>`, `claim-err-`, `claim-note`, `claim-reason-`,
`claim-reason-<key>`, `claim-send-`, `claim-send-<key>`, `claim-sendback-*`, `close-snag`, `closed-sentence`, `contractor-queue`,
`contractor-tower`, `contractor-tower-show`, `crew-today`, `crew-today-open`, `dash-panel`, `dash-tab-`, `dash-tab-agent`, `dash-tab-bills`,
`dash-tab-overview`, `dash-tab-site`, `dash-tab-vp`, `dashboard`, `decide`, `decide-claim`, `decide-claim-back`, `decide-claim-why`,
`decide-sign`, `decide-witness`, `demo-override`, `details`, `drawer-close`, `find-unit`, `flat-grid`, `flat-plan`, `flat-row-*`, `flats`,
`gate`, `gate-rules`, `graph-counts`, `held-claim-`, `held-claim-*`, `hover-card`, `key-*`, `key-<unit>`, `kpi-open`, `kpis`,
`labor-accept`, `labor-accept-count`, `labor-ask-`, `labor-ev-photo`, `labor-form`, `labor-names`, `labor-photo-file`, `labor-reject`,
`labor-review-<wo>-`, `labor-review-done`, `labor-review-error`, `labor-review-reason`, `labor-send`, `labor-sent`, `labor-sheet-file`,
`lane`, `lens-items`, `lenses`, `look-card`, `look-question`, `look-thread`, `make-report-<key>`, `mode-overview`, `mode-tower`,
`money-board`, `money-detail`, `money-headline`, `money-leader-`, `money-piece-1302-proof_missing`, `money-tag-*`, `money-tags`,
`money-tower`, `more`, `more-walk`, `muster-<wo>-count`, `muster-<wo>-file`, `muster-<wo>-saved`, `muster-<wo>-shot`, `muster-save`,
`new-snag`, `not-item`, `open-unit`, `overview-tower`, `pin-<key>`, `pin-HL-*`, `plan-3d`, `plan-image`, `plan-raise`, `plan-rooms`,
`point-cabinets`, `point-drain`, `point-drain-none`, `point-light-fail`, `point-light-key`, `point-railing`, `point-railing-pass`,
`point-slider-fail`, `point-slider-key`, `portal-step`, `qa-walk`, `qcard-`, `queue-todo`, `quickfix-suggest`, `quickfix-use`, `ra-fold-*`,
`ra-lines`, `raise-done`, `raise-next`, `raise-open`, `raise-submit`, `raise-toast`, `raise-tower`, `reading-bar`, `recheck`,
`recheck-before`, `recheck-danger-no`, `recheck-file`, `recheck-new`, `recheck-next`, `recheck-notfixed`, `recheck-open`, `recheck-step`,
`recheck-words`, `recheck-words-next`, `record-form`, `replay`, `replay-ba`, `replay-ba-open`, `replay-caption`, `replay-close`,
`replay-list`, `replay-open`, `replay-photo-big`, `replay-play`, `replay-room`, `replay-sample`, `replay-slider`, `replay-state`,
`replay-view`, `replay-whole`, `report-link-`, `report-link-<key>`, `reset-ask`, `reset-btn`, `reset-confirm`, `reset-yes`,
`resident-brief`, `reviewed-words`, `row-thumb`, `row-thumb*`, `row-thumb-none`, `running-bill`, `setup-demodev`, `severity`,
`severity-cosmetic`, `severity-filter`, `severity-urgent`, `sevf-cosmetic`, `start-here`, `start-hide`, `start-open`, `tenant-danger-no`,
`tenant-home`, `tenant-report`, `tenant-report-open`, `tenant-report-submit`, `tfixed-<key>`, `tfixed-back-<key>`, `tfixed-no-<key>`,
`tfixed-no-send-<key>`, `tfixed-slider-`, `tfixed-slider-<key>`, `tfixed-yes-*`, `tone-count-`, `tone-legend`, `tower-board`,
`tower-canvas`, `tower-line`, `trade-architectural`, `trade-plumbing`, `trail-block`, `triage`, `triage-accept`, `triage-urgent`, `tsnag-`,
`tsnag-*`, `tsnag-<key>`, `tstep-`, `tstep-<key>`, `unit-card-<key>`, `unit-card-open`, `unit-flat-plan`, `unit-pin-`, `unit-pin-*`,
`unit-pin-<key>`, `unit-view`, `unit-walked`, `view-list`, `vp-cause-ask`, `vp-cause-reply`, `vp-disc-comebacks_at_step`,
`vp-disc-crew_above_headcount`, `vp-headline`, `vp-key-<key>`, `vp-list`, `vp-num-open`, `vp-strip`, `vp-tower`, `wait-group-`,
`wait-group-*`, `wait-group-triage`, `wait-strip`, `wait-strip-*`, `walk-back`, `walk-card`, `walk-close`, `walk-fail-file`,
`walk-fail-raise`, `walk-fail-words`, `walk-file`, `walk-finish`, `walk-last`, `walk-msg`, `walk-next`, `walk-open`, `walk-plan`,
`walk-plan-mini`, `walk-start`, `walk-suggests`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-adm-checks` | 1 | personas.js:1173 (setupFirstPaint) | new `setup-checks` |
| `.hl-ba-clip` | 2 | features.js:997,1018 (beforeAfter) | new `ba-clip` |
| `.hl-ba-frame` | 1 | live10.js:156 (ownerSteps) | new `ba-frame` |
| `.hl-ba-layer` | 1 | live10.js:197 (ringsOn) | existing `ba-before` / `ba-after` |
| `.hl-ba-none` | 1 | features.js:1100 (beforeAfterGaps*) | new `ba-none` |
| `.hl-ba-pair` | 1 | live9.js:77 (sliderWhole) | existing `ba-pair` |
| `.hl-ba-ring` | 3 | live10.js:196 (ringsOn); live10.js:241 (rings); live9.js:91 (ownerPair) | new `ba-ring` |
| `.hl-ba-stop` | 6 | features.js:1031,1081 (beforeAfter); features.js:1095,1097 (beforeAfterGaps*); persona-site-qa.js:276,279 (warranty) | existing `ba-stop-<i>` (add `data-gap` for an empty stop) |
| `.hl-ba-tag` | 8 | features.js:1035,1047 (beforeAfter); live10.js:157 (ownerSteps); live9.js:75,77 (sliderWhole); live9.js:89 (ownerPair) | new `ba-tag-before` / `ba-tag-after` |
| `.hl-btn` | 1 | redesign-lists.js:85 (billJourney) | no testid: count by new attribute `data-variant="primary"` on the filled button; a named button gets its own id (see the positional table) |
| `.hl-chips` | 1 | personas.js:731 (lists) | existing group id where present (`plan-rooms`, `damage-rooms`, `dispute-causes`, `tenant-danger`); new `report-rooms` in the owner report, `triage-trades` in triage |
| `.hl-cq-drawer` | 1 | tower-dashboard.js:197 (rolesFirst) | new `queue-item` |
| `.hl-dash-count` | 1 | calm/dashboard.js:71 (oneOpenCount) | new `tab-count-<tab>` |
| `.hl-dash-tabs` | 4 | calm/dashboard.js:168,172,177 (lenses); redesign-lists.js:201 (tabRow) | existing `lenses` for the lens row; new `list-tabs` for the list row |
| `.hl-dot` | 1 | tower-dashboard.js:424 (dotRule) | new `tone-dot` with `data-tone` |
| `.hl-drawer` | 17 | journeys.js:52,53 (siteManager); personas.js:656 (tipBack); personas.js:705,706,707,720,721,722 (lists); redesign-lists.js:18 (CARD); replay.js:282,283,284 (fromVpTrail); tower-dashboard.js:489,495,503 (itemReplacesPlan) | new `drawer` (money.js:319 already accepts it) |
| `.hl-empty` | 1 | personas.js:1101 (walkDrafts) | existing where present (`no-steps`, `vp-empty`, `vp-refused`, `boq-empty`); new `empty` on the shared empty line |
| `.hl-flats` | 13 | calm/dashboard.js:103,108,110,114,117,121,138 (calmSidebar); tower-dashboard.js:58 (opensOnTower); tower-dashboard.js:335 (landingIsTower); tower-dashboard.js:420,425,426 (dotRule) | existing wrapper `unit-results` (Building.tsx:387); `boq-table` in BoqCards; new `unit-list` elsewhere |
| `.hl-gate-next` | 1 | persona-site-qa.js:318 (phone) | new `gate-next` |
| `.hl-gate-why` | 1 | persona-site-qa.js:318 (phone) | CSS only, no element: use existing `gate-rules` |
| `.hl-jobcard` | 3 | persona-site-qa.js:315,323 (phone) | new `jobcard` (keep `data-state`) |
| `.hl-kpi` | 1 | calm/dashboard.js:305 (overviewLine) | existing `vp-num-<key>`; at calm/dashboard.js:305 assert absence of existing `kpis` |
| `.hl-kpis` | 1 | calm/dashboard.js:305 (overviewLine) | existing `vp-strip` (VpView), `kpis` (Dashboard) |
| `.hl-mini` | 4 | calm/dashboard.js:247,249 (raiseFromTower); tower-dashboard.js:416,424 (dotRule) | new `unit-tag-<unit>` |
| `.hl-msg` | 4 | live9.js:54 (liveSiteReset); persona-site-qa.js:30 (msg); personas.js:735,736 (lists) | existing where the message has one (`money-msg`, `retain-msg`, `walk-msg`, `raise-toast`, `labor-error`, `over-allowance`, `job-status`); else new `msg` with `data-kind`, scoped under the parent testid |
| `.hl-photo` | 2 | persona-site-qa.js:76 (day); personas.js:132 (raiseOnPlan) | existing caller `testId`, `job-finished-preview`; new `photo` on the other 6 |
| `.hl-pill` | 1 | calm/dashboard.js:246 (raiseFromTower) | new `unit-key-label`; a pill shape is removed in slice 0, so the check moves to the status mark |
| `.hl-progress` | 2 | live10.js:139,140 (ownerSteps) | existing caller `testid` prop of the progress part (viz.tsx); on S5 use existing `tstep-<ref>` |
| `.hl-ps-head` | 2 | live10.js:166 (ownerSteps); personas.js:743 (lists) | new `tsnag-head-<ref>` |
| `.hl-ps-more` | 1 | replay.js:315 (ownerRoles) | existing `tmore-<ref>` (the toggle); new `tsnag-more-<ref>` for the opened body |
| `.hl-qgo` | 2 | redesign-lists.js:47,53 (queueJourney) | existing `queue-lead` on the lead row only; new `qgo-<key>` on every row |
| `.hl-qrow` | 4 | redesign-lists.js:47,51,53 (queueJourney); redesign-lists.js:118 (widths) | existing `qcard-<key>` |
| `.hl-ring` | 2 | live10.js:196 (ringsOn); live10.js:241 (rings) | existing `spot-ring` |
| `.hl-roomlabel` | 3 | replay.js:96 (unitModel); tower-dashboard.js:354 (sliceOpensUnit3D); tower-dashboard.js:432 (dotRule) | no element carries this class today (dead selector): use new `room-label-<room>` on the 3D labels |
| `.hl-rowthumb` | 1 | redesign-lists.js:133 (thumbShift) | existing `row-thumb` / `row-thumb-none` |
| `.hl-skel` | 1 | personas.js:1172 (setupFirstPaint) | new `skeleton` |
| `.hl-stat` | 2 | calm/dashboard.js:84,85 (oneOpenCount) | asserts stat boxes are absent: assert absence of existing `kpis` |
| `.hl-tag` | 1 | personas.js:743 (lists) | existing `status-word`, `phone-<key>`, `rates-note`, `activity-checkpoint`; new `tag` on the other 8 |
| `.hl-u3d-pin` | 2 | replay.js:96 (unitModel); tower-dashboard.js:354 (sliceOpensUnit3D) | existing `unit-pin-<key>` |
| `.hl-u3d-tag` | 2 | replay.js:96 (unitModel); tower-dashboard.js:354 (sliceOpensUnit3D) | new `unit-tag-3d` |
| `.hl-unit` | 3 | calm/dashboard.js:108,121 (calmSidebar); tower-dashboard.js:425 (dotRule) | new `unit-row-<unit>` |
| `.hl-unit-tone` | 4 | calm/dashboard.js:110 (calmSidebar); tower-dashboard.js:425,426 (dotRule) | new `unit-tone-<unit>` with `data-tone` |
| `.hl-wait-grp` | 1 | calm/dashboard.js:50 (calmSite) | existing `wait-group-<name>` |
| `.hl-wait-row` | 6 | personas.js:704,719 (lists); redesign-lists.js:118 (widths); redesign-lists.js:133,137 (thumbShift); redesign-lists.js:178 (keyboard) | new `wait-row-<key>` |
| `.hl-walk-title` | 1 | qa-walk.js:29 (journey) | new `walk-title` |
| `.hl-walkfail-shot` | 2 | qa-walk.js:43 (journey); qa-walk.js:125 (edges) | existing `walk-fail-photo` (QaWalk); new `damage-shot` (Damage) |
| `.hl-walkpoint` | 1 | qa-walk.js:36 (journey) | existing `point-<id>` |
| `.hl-walkroom` | 2 | qa-walk.js:30,50 (journey) | new `walk-room-<room>` |
| `.hl-why` | 1 | redesign-lists.js:92 (billJourney) | existing `bill-recalc-msg`, `<prefix>door-scan-note`; new `why` on the shared reason line |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | calm/dashboard.js:260 (raiseFromTower) | ` await page.locator('[data-testid="plan-rooms"] button').first()` | new `plan-room-<room>` |
| `.first()` | features.js:1073 (beforeAfter) | `await page.locator('[data-testid="replay-open"]').first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |
| `.first()` | journeys.js:52 (siteManager) | `approval-open', () => page.getByTestId('approval-HL-10').first()` | scope to one list: `[approvals-mine] approval-<key>` or `[approvals] approval-<key>` |
| `.first()` | live9.js:15 (rows) | `await page.getByTestId('activity-row').first()` | new `data-index` on `activity-row`; newest is `[data-index="0"]` |
| `.first()` | persona-site-qa.js:115 (day) | `await page.locator('[data-testid="details"] summary').first()` | new `details-toggle` on the summary |
| `.first()` | personas.js:704,719 (lists) | `ge.locator('${mine} .hl-wait-row', { hasText: 'HL-10' }).first()` | new `wait-row-<key>`, scoped by `approvals-mine` or `approvals` |
| `.first()` | personas.js:731 (lists) | `ocator('[data-testid="tenant-report"] .hl-chips button').first()` | new `report-room-<room>` on each room choice |
| `.first()` | personas.js:1021 (severity) | `await page.locator('[data-testid="details"] summary').first()` | new `details-toggle` on the summary |
| `.first()` | personas.js:1101 (walkDrafts) | `], [data-testid="not-item"], .hl-empty, [role="alert"]').first()` | wait for each testid by name; new `empty` in place of `.hl-empty` |
| `.first()` | redesign-lists.js:33 (triageJourney) | `await timed(name, () => page.locator(TRIAGE_ROW).first()` | read the first triage key from `getDashboard`, then existing `approval-<key>` inside `wait-group-triage` |
| `.first()` | redesign-lists.js:47 (queueJourney) | `tor('.hl-qrow .hl-qgo', { hasText: /^Record step \d+/ }).first()` | new `qgo-<key>` |
| `.first()` | redesign-lists.js:65 (acceptFirst) | `nst btn = page.locator('[data-testid^="claim-accept-"]').first()` | address by key: existing `claim-accept-<key>-<n>` (full id) |
| `.first()` | redesign-lists.js:80 (billJourney) | `wait page.locator('[data-testid^="ra-fold-"] > summary').first()` | address by bill: existing `ra-fold-<bill>`; new `ra-fold-toggle-<bill>` on its summary |
| `.first()` | redesign-lists.js:82 (billJourney) | `await page.locator('[data-testid^="held-claim-"]').first()` | address by key: existing `held-claim-<key>-<n>` (full id) |
| `.first()` | redesign-lists.js:88 (billJourney) | `st sb = page.locator('[data-testid^="claim-sendback-"]').first()` | address by key: existing `claim-sendback-<key>-<n>` (full id) |
| `.first()` | redesign-lists.js:151 (slowPhone) | `('cpu4x-triage-row-open', () => page.locator(TRIAGE_ROW).first()` | read the first triage key from `getDashboard`, then existing `approval-<key>` inside `wait-group-triage` |
| `.nth(1)` | redesign-lists.js:172 (keyboard) | `const cell = page.locator('[data-testid^="wait-strip-"]').nth(1)` | address by name: existing `wait-strip-<group>` |
| `.first()` | redesign-lists.js:178 (keyboard) | `await page.locator('.hl-wait-row').first()` | new `wait-row-<key>`, scoped by `approvals-mine` or `approvals` |
| `.first()` | redesign-lists.js:187 (keyboard) | `await page.locator(TRIAGE_ROW).first()` | read the first triage key from `getDashboard`, then existing `approval-<key>` inside `wait-group-triage` |
| `.first()` | replay.js:48 (openReplay) | `e.locator('${scope} [data-testid="replay-open"]'.trim()).first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |
| `.first()` | tower-dashboard.js:197 (rolesFirst) | `ge.locator('[data-testid="record-form"], .hl-cq-drawer').first()` | wait for existing `record-form` only |


### Slice 2: Item panel

Suites and scenarios: `redesign-panel.js` (witnessApproves, qaTriages, signsComplete, contractorNoApprove, selfApprove, doubleTap, rejectReasons, screens); `redesign-calm.js` through `calm/panel.js` (claimOnce, moreFolds, planCard, triageWords, hazard, comebacks, oneScreen, narrowColumn) and `calm/lists.js` calmThreadWords; `journeys.js`; `features.js` (hold, loop, procedureStep, checkers, photoLabels); `recheck.js` (proven, readyToSign, duplicate, wrongUnit, noAccess, edges, narrow); `photo-look.js` (look, lookEdges, seededThread); `damage-dispute.js` (damage, dispute, edges); `phone.js` panel; `personas.js` (crew, approver, witness, refusalKept, labor, laborEdges, phone).

Counts: 76 class selector uses (32 distinct classes), 11 positional selector uses, 187 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`added-after-<n>`, `approval-`, `approval-<key>`, `approve-procedure-change`, `ba-card`, `back-to-queue`, `bill-<wo>`, `bill-check`,
`bill-claims`, `bill-wo-totals-show`, `bill-wos-folded`, `building`, `came-back`, `chain`, `checkers`, `claim-<n>`, `claim-note`,
`clip-close-<key>`, `clip-play-`, `clip-play-*`, `clip-play-<key>`, `clip-video-`, `clip-video-<key>`, `close-snag`, `closed-sentence`,
`comeback-correct`, `comeback-correct-pick`, `comeback-correct-save`, `comeback-correct-why`, `comeback-mark`, `comeback-was`,
`contractor-queue`, `damage`, `damage-file`, `damage-from`, `damage-open`, `damage-room-next`, `damage-rooms`, `damage-send`, `damage-to`,
`damage-trade-<key>`, `damage-words`, `dashboard`, `decide`, `decide-claim`, `decide-claim-back`, `decide-claim-why`, `decide-hazard`,
`decide-plan`, `decide-plan-back`, `decide-plan-back-reason-<n>`, `decide-plan-back-send`, `decide-plan-steps`, `decide-reject`,
`decide-reject-form`, `decide-reject-reason-<n>`, `decide-reject-send`, `decide-sign`, `decide-triage-accept`, `decide-witness`,
`demo-override`, `details`, `dispute-cause-material`, `dispute-change`, `dispute-decide`, `dispute-decide-reason`, `dispute-decide-send`,
`dispute-decided`, `dispute-open`, `dispute-reason`, `dispute-send`, `dispute-uphold`, `dispute-waiting`, `door-demo-use`, `door-kept`,
`flat-plan`, `gate`, `gate-ask`, `gate-go`, `gate-rules`, `history-all`, `labor-accept`, `labor-accept-count`, `labor-ask-`,
`labor-ev-photo`, `labor-form`, `labor-names`, `labor-note`, `labor-photo-file`, `labor-reason`, `labor-reject`, `labor-review`,
`labor-review-<wo>-`, `labor-review-done`, `labor-review-error`, `labor-review-reason`, `labor-send`, `labor-sent`, `labor-sheet-file`,
`labor-trail-`, `labor-trail-line`, `labor-trail-photo`, `look-card`, `look-error`, `look-pending`, `look-qa-*`, `look-qa-<n>`,
`look-question`, `look-seen`, `look-thread`, `look-trade`, `more`, `more-cause`, `more-history`, `more-plan`, `more-trail`, `move-open`,
`move-room`, `move-send`, `move-unit`, `next-step`, `no-steps`, `notified`, `payer`, `photo-stamp`, `plan-row-<n>`, `portal-cameback`,
`portal-payer`, `portal-refused`, `portal-step`, `portal-thumb`, `procedure-change-MS-WP-<n>`, `procedure-version`, `proof-<n>`,
`proposed-step`, `qcard-`, `qcard-<key>`, `queue-waiting-show`, `ra-<bill>`, `ra-certify`, `ra-page`, `ra-sheet`, `ra-status`, `ra-totals`,
`reading-bar`, `recheck`, `recheck-ask`, `recheck-before`, `recheck-damage`, `recheck-danger-no`, `recheck-file`, `recheck-new`,
`recheck-next`, `recheck-noaccess`, `recheck-notfixed`, `recheck-open`, `recheck-step`, `recheck-words`, `recheck-words-next`,
`record-form`, `replay-open`, `rest-toggle`, `same-of`, `same-open`, `same-send`, `spot-ring`, `step-detail`, `step-row-<n>`, `steps`,
`tenant-danger-no`, `tenant-danger-yes`, `tenant-report`, `tenant-report-open`, `tenant-report-submit`, `thread`, `thread-recheck-pair`,
`tproof-<key>`, `trail-view-thread`, `triage`, `triage-accept`, `triage-urgent`, `view-list`, `vp-disc-comebacks_at_step`,
`vp-disc-crew_above_headcount`, `vp-gate-split`, `vp-key-<key>`, `vp-list`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-audit` | 3 | calm/panel.js:86,87,92 (moreFolds) | new `history-row` |
| `.hl-ba-frame` | 2 | features.js:1115,1134 (photoLabels) | new `ba-frame` |
| `.hl-ba-tag` | 3 | features.js:1116,1128,1134 (photoLabels) | new `ba-tag-before` / `ba-tag-after` |
| `.hl-btn` | 7 | calm/panel.js:235 (oneScreen); calm/panel.js:303 (narrowColumn); damage-dispute.js:50 (damage); features.js:585 (loop); recheck.js:43 (notFixed); redesign-panel.js:250,274 (screens) | no testid: count by new attribute `data-variant="primary"` on the filled button; a named button gets its own id (see the positional table) |
| `.hl-card-box` | 1 | calm/panel.js:95 (moreFolds) | existing testid of the card itself (`triage`, `payer`, `assign`, `quick-check`, `claim-<n>`, `witness-<n>`); new `card` only for the 3 boxes with none |
| `.hl-chain` | 1 | redesign-panel.js:234 (rejectReasons) | existing `chain` |
| `.hl-chips` | 2 | calm/panel.js:157 (hazard); personas.js:628 (phone) | existing group id where present (`plan-rooms`, `damage-rooms`, `dispute-causes`, `tenant-danger`); new `report-rooms` in the owner report, `triage-trades` in triage |
| `.hl-decide-meta` | 1 | calm/panel.js:302 (narrowColumn) | new `decide-meta` |
| `.hl-decide-photo` | 4 | calm/panel.js:302,316,326 (narrowColumn); features.js:1155 (photoLabels) | new `decide-photo` |
| `.hl-decide-sample` | 2 | features.js:1156,1158 (photoLabels) | new `photo-sample` |
| `.hl-decide-who` | 3 | redesign-panel.js:93 (qaTriages); redesign-panel.js:274 (screens) | new `decide-who` |
| `.hl-demo-pill` | 2 | calm/panel.js:230 (oneScreen); calm/panel.js:298 (narrowColumn) | existing `demo-pill` |
| `.hl-drawer` | 9 | calm/lists.js:171,172 (calmThreadWords); features.js:426,427,429 (hold); personas.js:754,757,764 (refusalKept) | new `drawer` (money.js:319 already accepts it) |
| `.hl-empty` | 1 | calm/panel.js:95 (moreFolds) | existing where present (`no-steps`, `vp-empty`, `vp-refused`, `boq-empty`); new `empty` on the shared empty line |
| `.hl-facts` | 1 | calm/panel.js:234 (oneScreen) | new `facts` |
| `.hl-flag` | 3 | calm/panel.js:84,85 (moreFolds); calm/panel.js:110 (planCard) | existing `added-after`, `tightened`; new `flag` on the other 6 |
| `.hl-handover` | 2 | calm/panel.js:209 (STATES) | new `handover` |
| `.hl-illus` | 1 | features.js:1155 (photoLabels) | existing `illustration` (Chain); new `illustration` in ProcedureChanges |
| `.hl-illus-tag` | 2 | features.js:1156,1158 (photoLabels) | new `sample-tag` |
| `.hl-jobcard` | 2 | calm/panel.js:235 (oneScreen); recheck.js:72 (proven) | new `jobcard` (keep `data-state`) |
| `.hl-msg` | 11 | calm/panel.js:164 (hazard); damage-dispute.js:53 (damage); features.js:429 (hold); personas.js:67 (msgText); personas.js:633,634 (phone); recheck.js:63 (proven); recheck.js:102 (readyToSign); redesign-panel.js:67 (witnessApproves); redesign-panel.js:181 (selfApprove) | existing where the message has one (`money-msg`, `retain-msg`, `walk-msg`, `raise-toast`, `labor-error`, `over-allowance`, `job-status`); else new `msg` with `data-kind`, scoped under the parent testid |
| `.hl-panel` | 2 | calm/panel.js:232,269 (oneScreen) | new `panel` |
| `.hl-pc-cites` | 1 | features.js:285 (procedureStep) | new `change-cites` |
| `.hl-plan-list` | 1 | calm/panel.js:113 (planCard) | new `plan-list` |
| `.hl-proof-more` | 1 | calm/panel.js:55 (claimOnce) | new `proof-more` |
| `.hl-ring` | 1 | features.js:1152 (photoLabels) | existing `spot-ring` |
| `.hl-rowthumb` | 1 | features.js:1155 (photoLabels) | existing `row-thumb` / `row-thumb-none` |
| `.hl-rowthumb-tag` | 2 | features.js:1156,1158 (photoLabels) | new `row-thumb-tag` |
| `.hl-stamp` | 1 | redesign-panel.js:55 (witnessApproves) | existing `photo-stamp` |
| `.hl-step-detail` | 1 | features.js:585 (loop) | existing `step-detail` |
| `.hl-tile` | 1 | personas.js:766 (refusalKept) | existing `step-row-<n>` |
| `.hl-walkfail-shot` | 1 | damage-dispute.js:32 (damageScreens) | existing `walk-fail-photo` (QaWalk); new `damage-shot` (Damage) |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | calm/lists.js:171 (calmThreadWords) | `t page.locator('.hl-drawer [data-testid="thread"] > li').first()` | new `thread-row` with `data-index` |
| `.first()` | calm/panel.js:157 (hazard) | `ocator('[data-testid="tenant-report"] .hl-chips button').first()` | new `report-room-<room>` on each room choice |
| `.first()` | damage-dispute.js:27 (damageScreens) | `[data-testid="damage-rooms"] button', { hasText: room }).first()` | new `damage-room-<room>` (drop hasText) |
| `.first()` | damage-dispute.js:127,132,139 (edges) | `await page.getByTestId('more').locator('summary').first()` | new `more-toggle` on the summary |
| `.first()` | features.js:585 (loop) | `detail button.hl-btn.primary', { hasText: /^Approve step \d+$/ }).first()` | new `step-witness-<n>` on the Approve button in the step detail |
| `.first()` | personas.js:628 (phone) | `ocator('[data-testid="tenant-report"] .hl-chips button').first()` | new `report-room-<room>` on each room choice |
| `.first()` | personas.js:766 (refusalKept) | `it page.locator('[data-testid="steps"] .hl-tile button').first()` | new `step-open-<n>` on the button inside `step-row-<n>` |
| `.first()` | personas.js:868 (labor) | `ims = page.locator('[data-testid="bill-claims"] button').first()` | new `bill-claim-<key>-<n>` |
| `.first()` | recheck.js:76 (proven) | `await page.getByTestId('more').locator('summary').first()` | new `more-toggle` on the summary |


### Slice 3: Money and Rules lenses

Suites and scenarios: `money.js` (lands, heldPiece, lines, phone, fallbacks, certify, askProof, retainage, tags, owed); `persona-costing.js` (day, phone, retainage); `journeys.js` billCheck; `features.js` distilled; `phone.js` bill; `calm/lists.js` (calmBills, calmRates); `personas.js` (approver, crewPay, ledger).

Counts: 26 class selector uses (17 distinct classes), 1 positional selector uses, 100 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`approval-<key>`, `back-to-queue`, `bill-<wo>`, `bill-WO-*`, `bill-check`, `bill-phone-<key>-<n>`, `bill-step-<key>-<n>`, `bill-wo-totals`,
`bill-wos-folded`, `bills-lines`, `chain`, `claim-<n>`, `claim-accept-*`, `contractor-queue`, `dash-tab-bills`, `dash-tab-overview`,
`dash-tab-site`, `dashboard`, `door-code`, `door-today`, `drawer`, `kpi-open`, `labor-trail-line`, `labor-trail-photo`, `ledger`,
`ledger-draft`, `ledger-issue`, `ledger-line`, `ledger-notice`, `money-<bill>`, `money-ask`, `money-asked`, `money-board`, `money-cell-`,
`money-cell-<n>`, `money-certify`, `money-detail`, `money-detail-close`, `money-foot`, `money-grid`, `money-grid-retain-<n>`,
`money-grid-toggle` (removed in slice 3: the Money lens is on the sheet, which has no per-lens Grid switch; `&grid`, reduced motion and a slow canvas still draw the money grid), `money-headline`, `money-msg`, `money-open`, `money-owed`, `money-page`, `money-piece-1302-came_back`,
`money-piece-1302-proof_missing`, `money-piece-1401-not_seen`, `money-piece-1401-over_allowance`, `money-piece-1401-proven`,
`money-reason-over_allowance`, `money-reasons`, `money-review`, `money-slot`, `money-status`, `money-tag-`, `money-tag-<n>`, `money-tags`,
`money-tower`, `money-trail`, `money-unit-*`, `portal-step-money`, `qcard-<key>`, `qmoney-<key>`, `queue-waiting-show`, `ra-<bill>`,
`ra-certify`, `ra-csv`, `ra-fold-<n>`, `ra-line-*`, `ra-line-<n>`, `ra-lines`, `ra-lines-folded`, `ra-ov-*`, `ra-ov-<n>`, `ra-ov-open*`,
`ra-ov-open-<n>`, `ra-page`, `ra-sheet`, `ra-status`, `ra-totals`, `ra-trail-`, `rates`, `rates-edit-<wo>`, `rates-fold-*`,
`rates-fold-<wo>`, `record-form`, `retain-A-<n>`, `retain-blockers-<n>`, `retain-msg`, `retain-open-<key>`, `retain-release-<n>`,
`retain-source`, `retainage`, `row-thumb`, `step-money`, `tower-canvas`, `view-list`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-bignum` | 1 | features.js:537 (distilled) | existing caller testid (`b.testid` in viz.tsx); new `bignum-<label>` where none is passed |
| `.hl-btn` | 2 | money.js:58 (lands); money.js:311 (retainage) | no testid: count by new attribute `data-variant="primary"` on the filled button; a named button gets its own id (see the positional table) |
| `.hl-dash-count` | 1 | journeys.js:92 (billCheck) | new `tab-count-<tab>` |
| `.hl-drawer` | 4 | money.js:103,104 (heldPiece); money.js:319 (retainage) | new `drawer` (money.js:319 already accepts it) |
| `.hl-drawer-body` | 1 | money.js:103 (heldPiece) | new `drawer-body` |
| `.hl-flats` | 1 | money.js:59 (lands) | existing wrapper `unit-results` (Building.tsx:387); `boq-table` in BoqCards; new `unit-list` elsewhere |
| `.hl-hb` | 1 | features.js:510 (barParts) | existing caller `testId` (the bar helper in Chain.tsx:1556), e.g. `proof-bar` |
| `.hl-ledger-steps` | 2 | persona-costing.js:119 (day); personas.js:1116 (ledger) | new `ledger-steps` |
| `.hl-mgrid-band` | 1 | money.js:182 (fallbacks) | new `money-band-<floor>` |
| `.hl-mgrid-cell` | 1 | money.js:184 (fallbacks) | existing `money-cell-<unit>` |
| `.hl-mini` | 1 | money.js:372 (tags) | new `unit-tag-<unit>` |
| `.hl-money` | 2 | money.js:58 (lands); money.js:311 (retainage) | existing `money-tower` |
| `.hl-money-seg` | 2 | money.js:52 (lands); money.js:163 (phone) | existing `money-piece-<unit>-<reason>` |
| `.hl-mtag` | 2 | money.js:368,371 (tags) | existing `money-tag-<unit>` |
| `.hl-ra-line-bar` | 1 | calm/lists.js:86 (calmBills) | new `ra-line-bar-<no>` |
| `.hl-ra-no` | 1 | journeys.js:82 (billCheck) | new `ra-no-<no>` |
| `.hl-rate-sum` | 2 | calm/lists.js:110,111 (calmRates) | new `rate-sum` |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | features.js:523 (distilled) | `'[data-testid="approval-HL-10"]', { hasText: /claim/i }).first()` | scope to one list: `[approvals-mine] approval-<key>` or `[approvals] approval-<key>` |


### Slice 4: Crew step

Suites and scenarios: `redesign-portal.js` (recordStep, crewStep, readingStep, edges, slowPhone); `persona-contractor.js` (day, security, list, phone); `persona-public.js` (fixer at 1440, phone at 390); `journeys.js` contractor; `sendlist.js` (send, edges, phone); `features.js` (fixer, fixerNetwork); `feature-edges.js` (fixerEdges, fixerNetworkEdges); `phone.js` (edges); `personas.js` (fixer*, public*).

Counts: 22 class selector uses (10 distinct classes), 5 positional selector uses, 117 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`ba-after`, `ba-journey`, `back-to-queue`, `bill-check`, `bill-phone-*`, `bill-phone-<key>-<n>`, `bill-step-*`, `bill-step-<key>-*`,
`breakdown`, `building`, `by-contractor`, `contractor-queue`, `crew-list`, `crew-list-<key>`, `crew-list-HL-*`, `crew-list-sent`,
`dashboard`, `decide-*`, `door-demo-use`, `door-kept`, `fixer-approve`, `fixer-demo`, `fixer-f-<request>`, `fixer-job`, `fixer-join`,
`fixer-join-status`, `fixer-licence`, `fixer-lookup`, `fixer-status`, `fixers-fictional`, `fixers-waiting`, `fx-contact`, `fx-licence`,
`fx-miles`, `fx-name`, `fx-publish`, `fx-publish-row`, `fx-save`, `fx-state`, `fx-trade-roofer`, `fx-zip`, `job-area`, `job-date`,
`job-decline`, `job-defect`, `job-done`, `job-finish`, `job-finished-file`, `job-finished-photo`, `job-finished-preview`, `job-photo`,
`job-price`, `job-send`, `job-status`, `labor-accept`, `labor-ask-`, `labor-ask-*`, `labor-form`, `labor-names`, `labor-note`,
`labor-photo-file`, `labor-reason`, `labor-reject`, `labor-send`, `labor-sent`, `labor-sheet-file`, `money-certify`, `open-settings`,
`over-allowance`, `p-door-demo-use`, `photo-stamp`, `portal-charge`, `portal-claim-`, `portal-crew`, `portal-mat`, `portal-more`,
`portal-next`, `portal-over`, `portal-photo`, `portal-rail`, `portal-reading`, `portal-recorded`, `portal-recorded-who`, `portal-refused`,
`portal-save`, `portal-step`, `portal-stepof`, `portal-thumb`, `qcard-*`, `qcard-<key>`, `qmoney-<key>`, `queue-waiting`, `ra-certify`,
`raise-card`, `raise-open`, `reading-bar`, `record-form`, `replay`, `replay-ba`, `replay-ba-open`, `replay-list`, `replay-open`,
`replay-room`, `replay-slider`, `scan-draft`, `sendlist-blocked`, `sendlist-csv`, `sendlist-done`, `sendlist-message`, `sendlist-nolink`,
`sendlist-open`, `sendlist-send`, `sendlist-sent`, `start`, `tab-fixers`, `tenant-home`, `who-can-fix`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-ba-stop` | 1 | persona-contractor.js:232 (day) | existing `ba-stop-<i>` (add `data-gap` for an empty stop) |
| `.hl-bar-pick` | 1 | sendlist.js:24 (openRecord) | existing `score-open` if on the same button, else new `score-pick-<wo>` |
| `.hl-cq-list` | 1 | persona-contractor.js:101 (day) | new `queue-list` |
| `.hl-lab-asks` | 1 | persona-contractor.js:101 (day) | new `labor-asks` |
| `.hl-msg` | 13 | feature-edges.js:604,606,610,626,641,642,647 (fixerNetworkEdges); features.js:946,947 (fixerNetwork); persona-contractor.js:42 (msg); redesign-portal.js:190 (edges); sendlist.js:60,61 (send) | existing where the message has one (`money-msg`, `retain-msg`, `walk-msg`, `raise-toast`, `labor-error`, `over-allowance`, `job-status`); else new `msg` with `data-kind`, scoped under the parent testid |
| `.hl-plist` | 1 | sendlist.js:146 (phone) | new `crew-list-rows` |
| `.hl-portal-title` | 1 | sendlist.js:72 (send) | new `portal-title` |
| `.hl-qgo` | 1 | persona-contractor.js:102 (day) | existing `queue-lead` on the lead row only; new `qgo-<key>` on every row |
| `.hl-readbar` | 1 | redesign-portal.js:140 (readingStep) | existing `reading-bar` |
| `.hl-sendlist-acts` | 1 | sendlist.js:137 (phone) | new `sendlist-acts` |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | feature-edges.js:619 (fixerNetworkEdges) | `await page.getByTestId('open-settings').first()` | make `open-settings` unique on the page, then drop `.first()` |
| `.first()` | features.js:927 (fixerNetwork) | `await page.getByTestId('open-settings').first()` | make `open-settings` unique on the page, then drop `.first()` |
| `.first()` | persona-contractor.js:226 (day) | `data-testid="portal-step"] [data-testid="replay-open"]').first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |
| `.first()` | persona-contractor.js:313 (phone) | `await page.locator('[data-testid^="labor-ask-"]').first()` | address by day: existing `labor-ask-<day>` |
| `.first()` | persona-contractor.js:317 (phone) | `data-testid="portal-step"] [data-testid="replay-open"]').first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |


### Slice 5: Rework lens, procedure changes, agent activity, gadget

Suites and scenarios: `persona-vp.js` (day, phone); `features.js` (vp, procedureTighten, activity); `feature-edges.js` (vpEdges, vpPanelOpen); `graph.js` (journey, notConnected, doubleTap, phone, noShift, batches, demoTools); `calm/lists.js` (calmVp, calmActivity); `personas.js` vp*.

Counts: 46 class selector uses (16 distinct classes), 11 positional selector uses, 91 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`activity-checkpoint`, `activity-cost`, `activity-outcome`, `activity-row`, `activity-total`, `agent-activity`, `approve-procedure-change`,
`chain`, `comeback-mark`, `dash-tab-agent`, `dash-tab-bills`, `dash-tab-site`, `dash-tab-vp`, `dashboard`, `decide-*`, `demo-pill`,
`demo-tools-on`, `drawer-close`, `failed-step`, `failed-step-pick`, `failed-step-why`, `flat-grid`, `graph-counts`, `graph-line`,
`graph-sync`, `lens-items`, `lenses`, `limit-from`, `limit-to`, `money-cell-<n>`, `money-certify`, `money-headline`, `money-tag-<n>`,
`money-tower`, `more`, `more-trail`, `panel-activity`, `procedure-change-MS-EL-<n>`, `procedure-version`, `ra-certify`, `replay`,
`replay-caption`, `replay-list`, `replay-open`, `replay-room`, `replay-slider`, `rollup-WO-*`, `rollup-step-MS-WP-03-<n>`, `thread`,
`tower-canvas`, `trail`, `trail-block`, `trail-list`, `trail-node-<key>`, `trail-view-graph`, `trail-view-thread`, `triage-accept`,
`video-story`, `view-list`, `vp-agent-reply`, `vp-ask-*`, `vp-ask-comebacks_at_step`, `vp-cause`, `vp-cause-ask`, `vp-cause-prompt`,
`vp-cause-proof`, `vp-disc-*`, `vp-disc-comebacks_at_step`, `vp-disc-crew_above_headcount`, `vp-disc-held_grew`, `vp-disc-waiting_review`,
`vp-discrepancies`, `vp-gadget`, `vp-headline`, `vp-key-*`, `vp-key-<key>`, `vp-list`, `vp-num-*`, `vp-num-held`, `vp-num-items`,
`vp-num-provenFirstTime`, `vp-num-retainage`, `vp-project`, `vp-refused`, `vp-report-link`, `vp-row-*`, `vp-src-held_grew`, `vp-strip`,
`vp-tower`, `vp-view`, `vp-write-report`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-activity-body` | 2 | calm/lists.js:151,155 (calmActivity) | new `activity-body` |
| `.hl-btn` | 1 | feature-edges.js:408 (vpEdges) | no testid: count by new attribute `data-variant="primary"` on the filled button; a named button gets its own id (see the positional table) |
| `.hl-cite-tag` | 1 | features.js:456 (activity) | new `cite` |
| `.hl-dash-sub` | 1 | feature-edges.js:679 (vpPanelOpen) | new `lens-sentence` |
| `.hl-dash-tabs` | 1 | feature-edges.js:681 (vpPanelOpen) | existing `lenses` for the lens row; new `list-tabs` for the list row |
| `.hl-drawer` | 26 | feature-edges.js:434,436,439,441 (vpEdges); feature-edges.js:676 (vpPanelOpen); features.js:697,709,710,712 (vp); persona-vp.js:59,61,62,64,65,66,67,70,71,74,78 (day); personas.js:459,460,462 (vp*) | new `drawer` (money.js:319 already accepts it) |
| `.hl-drawer-head` | 2 | feature-edges.js:435 (vpEdges); features.js:711 (vp) | new `drawer-head` |
| `.hl-holdtag` | 1 | features.js:710 (vp) | existing `hold-tag-<key>` |
| `.hl-kpi` | 1 | feature-edges.js:686 (vpPanelOpen) | existing `vp-num-<key>`; at calm/dashboard.js:305 assert absence of existing `kpis` |
| `.hl-kpis` | 1 | features.js:694 (vp) | existing `vp-strip` (VpView), `kpis` (Dashboard) |
| `.hl-mtag` | 1 | features.js:691 (vp) | existing `money-tag-<unit>` |
| `.hl-score-note` | 2 | features.js:669,695 (vp) | new `score-note` |
| `.hl-step-detail` | 1 | feature-edges.js:408 (vpEdges) | existing `step-detail` |
| `.hl-trail-svg` | 2 | feature-edges.js:475 (vpEdges); features.js:736 (vp) | existing `trail-graph` |
| `.hl-vp` | 1 | features.js:676 (vp) | existing `vp-view` / `vp-gadget` |
| `.hl-vp-how` | 2 | features.js:669,695 (vp) | new `vp-how` |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | calm/lists.js:130 (calmActivity) | `await page.locator('[data-testid="activity-row"]').first()` | new `data-index` on `activity-row`; newest is `[data-index="0"]` |
| `:nth-of-type(${withCheck + 1})` | calm/lists.js:153 (calmActivity) | `el = '[data-testid="activity-row"]:nth-of-type(${withCheck + 1})` | new `data-index` on `activity-row`; newest is `[data-index="0"]` |
| `.first()` | feature-edges.js:408 (vpEdges) | `detail button.hl-btn.primary', { hasText: /^Approve step \d+$/ }).first()` | new `step-witness-<n>` on the Approve button in the step detail |
| `.first()` | feature-edges.js:675 (vpPanelOpen) | `="vp-disc-comebacks_at_step"] [data-testid^="vp-key-"]').first()` | address by key: existing `vp-key-<key>` inside `vp-disc-<rule>` |
| `.first()` | features.js:462 (activity) | `await page.getByTestId('activity-row').first()` | new `data-index` on `activity-row`; newest is `[data-index="0"]` |
| `.first()` | features.js:696 (vp) | `ata-testid="vp-tower"] [data-testid="money-cell-1302"]').first()` | pick one by mode: existing `money-tag-1302` (3D) or `money-cell-1302` (grid), read `data-view` on `vp-tower` |
| `.first()` | persona-vp.js:59,61 (day) | `t timed('vp-unit-open-cold', () => page.locator(tag1302).first()` | pick one by mode: existing `money-tag-1302` (3D) or `money-cell-1302` (grid), read `data-view` on `vp-tower` |
| `.first()` | persona-vp.js:74 (day) | `ata-testid="trail-block"] button', { hasText: 'HL-14' }).first()` | existing `trail-key-<key>` |
| `.first()` | persona-vp.js:78 (day) | `data-testid="trail-block"] [data-testid="replay-open"]').first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |
| `.first()` | personas.js:462 (vp*) | `data-testid="trail-block"] [data-testid="replay-open"]').first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |


### Slice 6: Owner home

Suites and scenarios: `persona-resident.js` (day, phone, shortScreen); `personas.js` owner; `journeys.js` owner; `features.js` brief.

Counts: 34 class selector uses (14 distinct classes), 7 positional selector uses, 52 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`approval-`, `approval-<key>`, `approval-group`, `approvals`, `ask-resident`, `ba-after`, `ba-ai`, `brief-procedure`, `brief-room`,
`brief-trade`, `brief-urgent`, `brief-words`, `building`, `dashboard`, `demo-override`, `draft-accept-urgent`, `draft-urgent`, `replay`,
`replay-caption`, `replay-list`, `replay-open`, `replay-room`, `replay-slider`, `resident-brief`, `tdue-`, `tdue-<key>`, `tenant-cover`,
`tenant-danger-no`, `tenant-home`, `tenant-plan`, `tenant-report`, `tenant-report-open`, `tenant-report-submit`, `tfixed-<key>`,
`tfixed-ba-<key>`, `tfixed-back-<key>`, `tfixed-done-<key>`, `tfixed-no-<key>`, `tfixed-no-send-<key>`, `tfixed-slider-`,
`tfixed-slider-<key>`, `tfixed-slider-<key>-handle`, `tfixed-yes-<key>`, `tmore-<key>`, `tpin-<key>`, `tproof-<key>`, `triage`, `tsnag-`,
`tsnag-*`, `tsnag-<key>`, `tstep-`, `tstep-<key>`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-ba-frame` | 2 | persona-resident.js:135,154 (shortScreen) | new `ba-frame` |
| `.hl-ba-ring` | 2 | persona-resident.js:141 (shortScreen); persona-resident.js:217 (phone) | new `ba-ring` |
| `.hl-ba-stop` | 1 | persona-resident.js:68 (day) | existing `ba-stop-<i>` (add `data-gap` for an empty stop) |
| `.hl-ba-tag` | 2 | persona-resident.js:66 (day); personas.js:402 (owner) | new `ba-tag-before` / `ba-tag-after` |
| `.hl-chips` | 4 | journeys.js:130 (owner); persona-resident.js:44 (day); persona-resident.js:189 (phone); personas.js:419 (owner) | existing group id where present (`plan-rooms`, `damage-rooms`, `dispute-causes`, `tenant-danger`); new `report-rooms` in the owner report, `triage-trades` in triage |
| `.hl-drawer` | 3 | features.js:220,221,225 (brief) | new `drawer` (money.js:319 already accepts it) |
| `.hl-home-bar` | 1 | persona-resident.js:184 (phone) | new `tenant-bar` |
| `.hl-msg` | 7 | journeys.js:133,134 (owner); persona-resident.js:48,49 (day); persona-resident.js:195 (phone); personas.js:424,425 (owner) | existing where the message has one (`money-msg`, `retain-msg`, `walk-msg`, `raise-toast`, `labor-error`, `over-allowance`, `job-status`); else new `msg` with `data-kind`, scoped under the parent testid |
| `.hl-ps-head` | 2 | persona-resident.js:99 (day); persona-resident.js:138 (shortScreen) | new `tsnag-head-<ref>` |
| `.hl-ps-meta` | 1 | personas.js:403 (owner) | new `tsnag-meta-<ref>` |
| `.hl-ps-more` | 3 | persona-resident.js:57,106 (day); personas.js:435 (owner) | existing `tmore-<ref>` (the toggle); new `tsnag-more-<ref>` for the opened body |
| `.hl-ps-signed` | 2 | personas.js:398,403 (owner) | new `tsnag-signed-<ref>` |
| `.hl-tag` | 1 | persona-resident.js:99 (day) | existing `status-word`, `phone-<key>`, `rates-note`, `activity-checkpoint`; new `tag` on the other 8 |
| `.hl-timeline` | 3 | persona-resident.js:154 (shortScreen); personas.js:403,414 (owner) | new `tsnag-timeline-<ref>` |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | features.js:199 (showWaiting) | `await g.first()` | address each folded group by existing `wait-group-<name>` |
| `.first()` | features.js:213 (brief) | `'triage-open', () => page.getByTestId('approval-${ref}').first()` | scope to one list: `[approvals-mine] approval-<key>` or `[approvals] approval-<key>` |
| `.first()` | persona-resident.js:44 (day) | `ocator('[data-testid="tenant-report"] .hl-chips button').first()` | new `report-room-<room>` on each room choice |
| `.first()` | persona-resident.js:107 (day) | `[data-testid="tsnag-HL-8"] [data-testid="replay-open"]').first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |
| `.first()` | persona-resident.js:189 (phone) | `ocator('[data-testid="tenant-report"] .hl-chips button').first()` | new `report-room-<room>` on each room choice |
| `.first()` | personas.js:419 (owner) | `ocator('[data-testid="tenant-report"] .hl-chips button').first()` | new `report-room-<room>` on each room choice |
| `.first()` | personas.js:437 (owner) | `[data-testid="tsnag-HL-8"] [data-testid="replay-open"]').first()` | scope to one item (`tsnag-<ref>`, `trail-block`, `portal-step`); where several remain, new `replay-open-<key>` |


### Slice 7: Setup

Suites and scenarios: `features.js` (book, csvRetry, settingsImport, demoLoad, demoBack, doorSheet); `feature-edges.js` (deletedInJira, doubleTaps, badInput, reloadMidFlow, backButton, widths, slowPhone, layoutShift, walkEdges, walkDoneEdge); `personas.js` (admin, judge, oldSeed); `persona-contractor.js` door.

Counts: 33 class selector uses (11 distinct classes), 6 positional selector uses, 128 distinct testids.

Testids relied on (`*` marks a prefix match; `<key>` is a punch item key, `<unit>` a unit id, `<n>` a number):

`activity-row`, `admin`, `agent-activity`, `approval-<key>`, `approvals`, `approve-procedure-change`, `ask-resident`, `ask-walk`,
`ask-walk-note`, `bill-<wo>`, `bill-wos-folded`, `book-answer`, `book-apply`, `book-ask`, `book-change`, `book-check`, `book-diff`,
`book-page`, `brief-urgent`, `chain`, `claim-<n>`, `close-snag`, `comeback-correct`, `comeback-correct-pick`, `comeback-correct-save`,
`comeback-correct-why`, `comeback-mark`, `create`, `crew-today`, `dash-tab-agent`, `dashboard`, `demo-back-go`, `demo-back-open`,
`demo-pill-open`, `demo-progress`, `demo-role-note`, `demo-role-qa`, `door-<unit>`, `door-codes`, `door-demo-use`, `door-qr-`,
`draft-accept-urgent`, `draft-urgent`, `failed-step`, `failed-step-pick`, `failed-step-why`, `floors`, `fx-contact`, `fx-licence`,
`fx-miles`, `fx-name`, `fx-state`, `fx-trade-roofer`, `fx-zip`, `gate-rules`, `graph-counts`, `graph-line`, `kind-building`, `kind-home`,
`labor-review`, `labor-review-<wo>-`, `labor-trail-line`, `labor-trail-photo`, `more`, `more-trail`, `more-walk`, `next`, `next-rooms`,
`open-doors`, `open-settings`, `own-from-demo`, `p-door-code`, `p-door-demo-use`, `p-door-scan`, `p-door-scan-file`, `p-door-scan-note`,
`per-floor`, `portal-photo`, `procedure-change-MS-WP-<n>`, `procedure-version`, `prop-name`, `property-book`, `punch-bad`, `punch-csv`,
`punch-import`, `punch-import-go`, `punch-import-open`, `punch-import-retry`, `punch-result`, `qcard-<key>`, `ra-<bill>`, `ra-fold-<n>`,
`ra-lines`, `ra-ov-<n>`, `ra-ov-open-<n>`, `ra-sheet`, `ra-trail-`, `raise-card`, `raise-open`, `record-form`, `reset-btn`, `reset-confirm`,
`reset-yes`, `resident-brief`, `room-box-`, `room-box-*`, `room-box-Balcony`, `room-boxes`, `room-place-*`, `sample-drawings`, `scan-draft`,
`setup-demodev`, `setup-done`, `setup-own`, `setup-units`, `start`, `start-here`, `start-open`, `step-row-*`, `tab-items`, `tab-layouts`,
`thread`, `trail-block`, `triage-accept`, `try-demo`, `unit-types`, `view-list`, `walk-card`

| Class selector | Uses | Where (file:line, scenario) | Replacement |
|---|---|---|---|
| `.hl-adm-checks` | 2 | personas.js:85 (admin); personas.js:1159 (demoDataLine) | new `setup-checks` |
| `.hl-adm-wait` | 1 | personas.js:958 (oldSeed) | new `setup-wait` |
| `.hl-cite-tag` | 2 | feature-edges.js:36 (doubleTaps); features.js:120 (book) | new `cite` |
| `.hl-door-card` | 4 | features.js:1179,1193 (doorSheet); persona-contractor.js:337 (door) | existing `door-<unit>`; add new `door-card` on the same element for counting |
| `.hl-door-qr` | 1 | persona-contractor.js:337 (door) | existing `door-qr-<code>` |
| `.hl-drawer` | 6 | feature-edges.js:60,89 (doubleTaps); personas.js:583,585,586 (judge); personas.js:966 (oldSeed) | new `drawer` (money.js:319 already accepts it) |
| `.hl-homebar` | 2 | features.js:493,497 (demoBack) | new `home-bar` |
| `.hl-msg` | 10 | feature-edges.js:60,73,89 (doubleTaps); feature-edges.js:100 (importSays); features.js:173,177 (csvRetry); personas.js:99 (admin); personas.js:955 (oldSeed) | existing where the message has one (`money-msg`, `retain-msg`, `walk-msg`, `raise-toast`, `labor-error`, `over-allowance`, `job-status`); else new `msg` with `data-kind`, scoped under the parent testid |
| `.hl-psave` | 1 | persona-contractor.js:358 (door) | new `portal-save-bar` |
| `.hl-runlist` | 3 | feature-edges.js:32 (doubleTaps); features.js:115,116 (book) | existing `punch-bad` (PunchImport); new `run-list` in Setup |
| `.hl-scrim` | 1 | features.js:496 (demoBack) | new `scrim` |

| Positional selector | Where (file:line, scenario) | On | Replacement |
|---|---|---|---|
| `.first()` | feature-edges.js:232 (reloadMidFlow) | `await a.page.getByTestId('activity-row').first()` | new `data-index` on `activity-row`; newest is `[data-index="0"]` |
| `.first()` | feature-edges.js:254 (backButton) | `await b.page.getByTestId('approval-${ref}').first()` | scope to one list: `[approvals-mine] approval-<key>` or `[approvals] approval-<key>` |
| `.first()` | feature-edges.js:299 (widths) | `await p.page.locator(sel).first()` | shared helper: keep `.first()` in the helper, callers pass a unique testid |
| `.first()` | features.js:852,853 (settingsImport) | `await page.getByTestId('open-settings').first()` | make `open-settings` unique on the page, then drop `.first()` |
| `.first()` | features.js:1179 (doorSheet) | `page.locator('[data-testid="door-codes"] .hl-door-card').first()` | new `door-card` with `data-index`, or the first unit id from `doorCodes` |


### Slice 8: Sweep

Suites and scenarios: The full gate: `npm run e2e:k6` (the 20 suites in `e2e/k6/run.sh`) plus `tower-dashboard.js`, `replay.js`, `recheck.js`, `redesign-calm.js`, `redesign-lists.js`, `redesign-panel.js`, `redesign-plain.js`, `redesign-portal.js`, `redesign-server.js`. No selectors of its own.

## 6. Gaps: surfaces and states no k6 scenario pins

Only states with no check at all. "Add to" names the suite and group that should hold the new check.

| Surface | State or control with no pin | Check to add | Add to |
|---|---|---|---|
| S1 | Rules lens: `lens-rules`, `legal-sentence` | The lens is reachable by keyboard and named; the sentence reads the flag count; an open flag shades its floors | `legal.js` (does not exist yet), group lens |
| S1, S3 | Legal flag card: `legal-flag`, `legal-ack`, `legal-reason`, `legal-save-reason` | Acknowledge shows only for a person the server allows; the author is refused with the server's sentence; a reason under 10 characters keeps Save off; the acknowledged card names who acknowledged | `legal.js`, group flag |
| S3, S4 | Rule line: `legal-line`, `legal-detail` | The line sits under its step; a tap opens the source; "Indicative, not legal advice." is present | `legal.js`, group line |
| S1 | Loading and error of the tower | `role="status"` then `tower-canvas`; a refused `getHome()` shows one `role="alert"` and no tower | tower-dashboard.js, new group states (uses `&state=`) |
| S1 | `unit-results` (the unit finder's results) | Rows by testid, not `.hl-flats` | calm/dashboard.js calmSidebar |
| S1 | Contractor record: `score-open`, `score-ledger` | The record opens by testid and lists the ledger | sendlist.js openRecord |
| S1 | Pay app import: `ra-import`, `ra-file`, `ra-mapping`, `ra-preview`, `ra-import-go` | Import a sample file, map columns, the preview totals match | money.js, new group import |
| S1 | Schedule of values cards: `boq-cards`, `boq-editor`, `boq-save`, `boq-empty` | Empty state, add a line, save, the tolerance | money.js, new group values |
| S1 | Work order statement: `bill-table-<wo>`, `bill-held-<wo>`, `bill-recovery-<wo>`, `bill-csv` | The table totals and the recovery rows | persona-costing.js day |
| S2 | Empty unit (no punch item) | No pins, the way to raise is on screen | tower-dashboard.js sliceOpensUnit3D |
| S2 | Voice and photo on a walk: `walk-voice`, `walk-photo`, `plan-walk`, `walk-fail-photo` | Each control named and reachable | qa-walk.js journey |
| S2 | `replay-pick` (choose among a unit's items) | The picker lists the unit's items and switches the replay | replay.js unitModel |
| S3 | `chain-loading`, `chain-error` | Loading has `role="status"`; a missing key shows the error and no action | calm/panel.js oneScreen (uses `&state=`) |
| S3 | `hold-wait` | The waiting line with `role="status"` and the minutes left (features.js hold reads the drawer's text only) | features.js hold |
| S3 | Materials card: 24 ids, among them `materials-summary`, `send-materials`, `approve-materials`, `issue-materials`, `confirm-receipt`, `return-materials`, `materials-recon` | The request, approval by a second person, issue, receipt, return, and the reconciliation line | new `materials.js`, or features.js new group materials |
| S3 | Room in 3D card: `room3d`, `room3d-open`, `room3d-upload`, `room3d-scan`, `room3d-canvas`, `room3d-pin`, `room3d-mode-<mode>` | The card opens, the sample room draws, the pin can be set, the viewer closes | replay.js, new group room3d |
| S3 | Assign and who can fix: `assign-none`, `assign-record`, `nearby-row-<name>`, `nearby-assign`, `nearby-reason`, `nearby-empty`, `nearby-map` | A cross work order assign needs a reason; an empty list says so | features.js fixer |
| S3 | Measure a step: `measure-<n>`, `measure-area-<n>`, `measure-qty-<n>`, `measure-save-<n>` | A second person measures; the recorder is refused | redesign-panel.js, new group measure |
| S3 | `comeback-correct-form`, `claim-note-save`, `lane-switch`, `demo-caveat`, `no-photo`, `kept-photo` | One check each by testid | calm/panel.js comebacks; features.js demoBack for `demo-caveat` |
| S3 | Triage draft rejected: `draft-reject-<field>`, `brief-duplicates`, `brief-uncertain` | Reject keeps QA's value; duplicates listed | features.js brief |
| S3 | Re-check branches: `recheck-stillfixed`, `recheck-danger-yes`, `recheck-take` | Still fixed keeps the item closed; dangerous marks the comeback urgent | recheck.js proven |
| S4 | Problem with this item: `item-problem`, `need-access`, `not-ours`, `caction-text`, `caction-send` (0 of 5 pinned) | Need access asks the owner; not ours needs a reason and goes to QA | persona-contractor.js day |
| S4 | `portal-failed` (failed upload kept for Retry), `portal-kept-photo` | After a failed upload the photo and numbers are kept and Retry sends the same step | redesign-portal.js edges |
| S4 | Receipts: `portal-receipts`, `portal-receipt-<id>` | Confirm a receipt; a refusal shows under its own button | persona-contractor.js day |
| S4 | Dispute in the portal: `portal-dispute-open`, `portal-dispute-reason`, `portal-dispute-send`, `portal-dispute-decided` | The crew disputes from the portal with a reason of 5 or more characters and sees the decision | damage-dispute.js dispute |
| S4 | Owner in the portal: `owner-portal`, `owner-detail` (`owner-yes`, `owner-no` are pinned by name only) | The owner's request shows the item, answers once, and a person who is not the reporter is refused | persona-resident.js, new group portal |
| S4 | `contractor-queue-loading`, an empty queue, `danger-mark` | Loading status; the empty sentence; the urgent mark on a hazard row | persona-contractor.js day |
| S4 | `company-picker`, `flat-picker` in the role menu | Switching company or unit reloads the right queue or home | personas.js phone |
| S5 | `tenant-warranty` | The one line by testid | persona-resident.js day |
| S5 | Sign-off: `tenant-signoff`, `signoff-submit`, `signoff-done`; visit ask `tvisit-<ref>` | The owner signs off a fixed unit once; the done line keeps the date | persona-resident.js day |
| S5 | Loading, error and empty unit | Status, alert, and a unit with no report | persona-resident.js shortScreen (uses `&state=`) |
| S6 | WhatsApp connect: `whatsapp`, `whatsapp-generate`, `whatsapp-summary`, `whatsapp-dev` (0 of 4) | Generate shows the secret once; the summary names the connection state | features.js, new group whatsapp |
| S6 | Site rules: `site-rules`, `site-rules-pin` (no importer today) | A page is pinned by a second person; the drafter is refused | `legal.js`, group pin |
| S6 | Materials policy: `materials-policy-card`, `draft-materials-policy`, `approve-materials-policy` | Draft, then approval by a second person | features.js, new group policy |
| S6 | Own property wizard after the first step: `upload-drawings`, `read-drawing`, `layout-draft`, `draft-use`, `draft-edit`, `draft-discard`, `room-types`, `type-rename`, `setup-retry`, `demo-error`, `replaces-demo`, `first-raise` | Upload path, the draft kept across a reload, discard, the retry after a refused call | features.js book; feature-edges.js reloadMidFlow |
| S6 | Contractors section: `add-contractor`, `c-company`, `c-trade-<trade>`, `c-save`, `rate-save`, `muster-on`, `bill-recalc` | Add a contractor, save a rate, turn headcount on, recalculate | calm/lists.js calmRates |
| S6 | Admin: `connections`, `local-rules`, `setup-btn`, `setup-steps`, `video-story-<id>` | Each named and reachable; a video story button runs with `&demotools` only | personas.js admin; graph.js demoTools |
| S6 | Fixers: `fixer-decline`, `fixers-none-waiting`, `fixers-checked` | Decline with a reason; the empty line | features.js fixerNetwork |
| Gadget | `vp-empty` | A site with no closed item shows the empty sentence | feature-edges.js vpEdges |
| All | `status-word`, `hold-tag-<key>` (ui.tsx; read today only through `.hl-tag`, `.hl-holdtag`) | The status mark is a mark plus a word, by testid | redesign-plain.js titles |

## 7. Where the code contradicts the plan

| # | Plan says | Code says | Effect |
|---|---|---|---|
| 1 | S3's Forge entries are `hl-chain`, `hl-context`, `hl-chain-signed` | `hl-chain-signed` is a `jira:workflowValidator` (function `validate-close`). It has no resource and draws nothing | S3 has two entries. The validator is the gate in section 3, not a screen |
| 2 | The keep list names the testid `overview` | No element has `data-testid="overview"` and no suite asks for it. The ids are `dash-tab-overview`, `mode-overview`, `overview-tower` | Keep those three instead |
| 3 | The keep list names `legal-line` and `legal-flag`; slice 3 builds the Rules lens | `LegalLine`, `LegalFlagCard`, `LegalLens` and `SiteRules` exist with testids but nothing imports them, no suite references them, and `legal.js` is not in `e2e/k6` | The legal states in section 2 cannot be reached or gated until the legal wiring and its suite land (the plan lists both as prerequisites) |
| 4 | Inventory: ContractorQueue is "merged: the queue is the sheet of the same flow" as PortalStep | The queue is rendered by `PersonaApp` in `hl-home`; `PortalStep` is its own lazy entry for `hl-portal-step`, with a different first call | They cannot be one composition. Only the step part can be shared, as the plan's slice 4 line says |
| 5 | `sendlist.js` gates slice 4 | Its entry point is the Overview's contractor record in `Dashboard.tsx` (slice 1, `.hl-bar-pick`), and `SendList.tsx` and `Scorecards.tsx` are slice 5 files | Slice 1 and slice 5 must also run `sendlist.js` |
| 6 | `redesign-lists.js` gates slice 1 | queueJourney pins `ContractorQueue` rows (slice 4) and billJourney pins `RunningBill` claims (slice 3) | Slices 3 and 4 must also run it; its selectors are listed under slice 1 |
| 7 | Slice 7 owns `CrewToday` and `RaiseCard` | Their checks are in journeys.js siteManager, calm/dashboard.js raiseFromTower and raiseSearch, persona-site-qa.js day: all slice 1 gates | Slice 7 must run those groups; slice 1 must keep both parts working inside the new drawer |
| 8 | Every scenario is in a slice | personas.js `vp`, `fixer`, `public` and features.js `beforeAfterGaps` are in no slice's named groups | Assigned here to slices 5, 4, 4 and 1 (marked `*`); name them in the gates |
| 9 | Gates run named groups | `journeys.js`, `edges.js`, `features.js`, `feature-edges.js`, `money.js` and others compare `HL_ONLY` to one name; only `lib.js runGroups()`, `personas.js` and `tower-dashboard.js` split a comma list | A gate that passes two names to those suites runs nothing. Run one name per call until the runner fails on zero groups |
| 10 | `&state=`, `e2e/perf-budget.mjs`, `e2e/copy-lint.mjs`, `e2e/redesign-shots.mjs`, `e2e/k6/demo-beats.js` | None exists yet; `mock.ts` reads no `state` parameter | All are slice 0 deliverables. Section 2's reach column is the only way to a state until then |
| 11 | Inventory: VpGadget "renders S1's Rework parts" | True, and by import: `VpGadget.tsx` takes `ContractorRows`, `Discrepancies`, `VpStrip`, `useVpSummary`, `REFUSED`, `EMPTY` from `VpView.tsx` | A new Rework composition must keep those exports or the gadget breaks; the gadget must still load no 3D code |
| 12 | Suites pin live elements | Four class selectors match no element: `.hl-cq-unit`, `.hl-roomlabel`, `.hl-tablewrap` (the source class is `hl-table-wrap`), `.hl-gate-why` (CSS only) | Those checks pass without testing anything today. Fix or drop them in the selector commit |
| 13 | Inventory: UnitView is "rebuilt as the Unit stage" | `UnitView.tsx` carries no testid; `unit-view`, `unit-card-open`, `unit-flat-plan` and Escape handling live in `Building.tsx` | The unit stage's pinned ids move with Building's rebuild, in the same slice (the plan already joins them) |
