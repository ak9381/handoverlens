# k6 browser tests

End-to-end tests with [Grafana k6](https://k6.io) and its browser module, against the local preview in mock mode
(`?mock`: the real service runs in the page, with in-memory Jira and Confluence). Forge resolvers cannot be called from
outside Jira, so these tests measure the UI as a person feels it, not the Forge round trip.

```bash
npm run e2e:k6                                 # every script in run.sh; starts the dev server on :5173 if it is not up
HL_ONLY=owner k6 run e2e/k6/journeys.js        # one journey (siteManager, billCheck, contractor, owner)
HL_ONLY=photos k6 run e2e/k6/edges.js          # one edge group (doubleClicks, words, photos, backForwardReload,
                                               # widths, slowPhone, layoutShift)
HL_ONLY=book k6 run e2e/k6/features.js         # one feature (book, csvRetry, brief, procedureStep, procedureTighten,
                                               # hold, activity, demoBack, distilled, demoLoad, checkers,
                                               # settingsImport, loop, vp, walk, walkAccepted, fixer,
                                               # fixerNetwork)
HL_ONLY=bill k6 run e2e/k6/phone.js           # phone app steps on the panel and the bill (panel, bill, edges)
HL_ONLY=badInput k6 run e2e/k6/feature-edges.js # one edge group (deletedInJira, doubleTaps, badInput, reloadMidFlow, backButton, widths,
                                               # slowPhone, layoutShift, vpEdges, walkEdges, walkDoneEdge, fixerEdges,
                                               # fixerNetworkEdges)
HL_ONLY=look k6 run e2e/k6/photo-look.js       # the photo read (look, lookEdges)
HL_ONLY=qa,crew k6 run e2e/k6/personas.js      # every persona end to end (admin, qa, crew, approver, witness, owner,
                                               # vp, fixer, public, judge, phone, tipBack, lists, refusalKept,
                                               # labor, laborEdges: crew evidence for workers not seen on site);
                                               # HL_SHOTS=<folder> keeps screenshots
HL_ONLY=lands k6 run e2e/k6/money.js           # Bills as the tower with money on it (lands, heldPiece, lines, phone,
                                               # fallbacks, certify). The line table tests open Bills with &lines.
# Wave 2 (15 Dec): personas.js severity (QA sets Cosmetic at triage, the quick-fix suggestion, a hazard stays Urgent,
# the tower filter, 390 px), walkDrafts (a walk draft is out of triage until Send, a withdrawn row disappears), ledger
# (HL-21's charge at the rule price, a notice to cure, refused before the cure date, issued by the billing engineer).
# Live walk fixes (15 Dec): personas.js tipBack (start tip after older runs and a reset), lists (?indexlag=1500 plays
# Forge storage's lagging list indexes: pins, waiting rows, triage and owner cards catch up), refusalKept (red refusal
# kept across relayout); tower-dashboard.js returnVisitTower, itemReplacesPlan, planTapPicksRoom; feature-edges.js
# vpPanelOpen (tabs and VP numbers with the panel open); journeys.js billCheck (line numbers, status comma).
# KVS read budget (15 Dec): tower-dashboard.js oneCallReads counts resolver calls (window.__hlCalls): a tower load is
# one getHome, a write's rereads one getHome each (the 5 s one skipped once the 1.5 s one shows it), a panel one getIssuePanel.
# Wave 2B (15 Dec): photo-look.js look and lookEdges (the question thread under the raise photo, one line each, Enter
# opens it; the pointed-here ring on the raise photo; a long answer at 390 px), recheck.js wrongUnit (Play the clip in
# the panel, on the waiting row at 390 px and on the contractor's queue row), features.js vp (the headline: reopen rate
# with its n and rework dollars per trade, the rework tower, the basis behind How this is counted) and beforeAfter (All
# 9 photos folds the strip), tower-dashboard.js opensOnTower (the red unit turned to the camera, the lens row),
# redesign-calm.js calmSidebar (the unit finder: a search box, results on demand) and lenses (Items, Money, Rework,
# List at 390 and 1440, three lists behind List, every ?tab= link).
# Persona days (16 Dec): one file per persona, a whole day end to end at 1440 px, then a 390 px pass.
HL_ONLY=day k6 run e2e/k6/persona-contractor.js # day, security, list, phone, door (QR door sign, Scan the code, 390 px fit)
HL_ONLY=day k6 run e2e/k6/persona-vp.js         # day, phone
HL_ONLY=day k6 run e2e/k6/persona-costing.js    # day, phone
HL_ONLY=day k6 run e2e/k6/persona-site-qa.js    # day, warranty, phone
HL_ONLY=day k6 run e2e/k6/persona-resident.js   # day, phone, shortScreen
HL_ONLY=fixer k6 run e2e/k6/persona-public.js   # fixer (1440), phone (390)
HL_ONLY=costing k6 run e2e/k6/legal.js          # legal agent: costing, siteQa, contractor, vp, resident, public, edges (each 1440 then 390)
HL_FINDINGS=<folder> ...                       # keeps a screenshot of each FINDING (HL_SHOTS does too)
# Compete pass A (16 Dec): redesign-calm.js oneScreen (every panel state at 1440 x 900 ends inside the screen and leads
# with the next step and who owes it; the fold opens by the keyboard), calmVp (the Rework lens is the sentence and the
# tower, about one screen at 390; the numbers behind Rework list, ?list), calmActivity (one plain line per call: item,
# what the agent did, outcome, seconds, cost); personas.js owner (the plan with pins, then before and after photos on a
# slider, before the status sentence); persona-vp.js runs as the read-only VP role (role=vp). The panel opens folded:
# openPage keeps the fold open for a journey (lib.js REST_OPEN), and { folded: true } opens it as a first visit does.
# Compete pass 2 (17 Dec): personas.js and persona-site-qa.js (Accept reads "Accept 5 crew, releases $320" and waits for a
# reason chip or note above the allowance; the held band is plain, the refused card still red); persona-resident.js
# phone ("Is it fixed?" ends above the Report bar at 390 x 844, "2 of 8 steps done"); persona-vp.js (the
# cause line and Ask Rovo why; "5 of 8 so far"); persona-contractor.js (HL-10's $640 on its own row while Waiting is
# folded, one filled button on HL-2); money.js (the ask names who asked and the due day, PROOF_ASK in rules.ts).
# Compete pass B (17 Dec): personas.js and persona-site-qa.js (Accept reads "Accept: pays 3 seen, $320 over allowance;
# $640 stays held until crew evidence", Send back "Send back: $960 stays held"; the locked close says proof first only
# while a step has no proof); features.js vp (the gate at close split from each item's history, step 8's one-photo
# proof, "as of" in the site's zone) and procedureStep (after the change: "4 closed before MS-WP-03 was tightened");
# recheck.js (a closed card that came back is in the comeback colour); money.js and personas.js crewPay (the seeded
# ask is late and red); persona-resident.js phone (the target date under the step bar, the slider at 50%);
# persona-contractor.js door (QR door sign read by BarcodeDetector, Scan the code, hint above the save bar at 390);
# features.js activity and calm/lists.js calmActivity (one tap from the panel, the period's totals and QA's kept trades).
# Live check 12 (17 Dec): redesign-calm.js overviewLine (the Overview's counts are one sentence, no stat boxes, with
# the way to the tower) and narrowColumn (Jira's right column, &entry=context at 360 x 573: the next step line and the
# one action on the first screen, the card's photo behind the fold); features.js photoLabels (the slider's two names
# are plain text under the photo; "AI sample" never touches a ring) and doorSheet (centred in the app frame at every
# width, Close in sight, cards in unit order); persona-resident.js shortScreen (the step count and the target date on
# the first screen of a short desktop window, the photo beside them).
HL_ONLY=handBack k6 run e2e/k6/handoffs.js     # lane F people hand-offs (jiraKey, handBack, roles, changeCard, planBack,
                                               # lineKeys, costingLands, nextJob, crewRecord, setupChecks, ownerPin,
                                               # stockBar, ownerHours); HL_AFTER=<folder> keeps F-*.png pictures
HL_ONLY=fixerJob k6 run e2e/k6/linkage-h.js   # lane H linkage (fixerJob, visit, bells, money, strip): the fixer job and
                                               # its offers on the item, the visit time on a clock face and the owner's
                                               # answer, a bell per owner notice, the back-charge cut and the disputed
                                               # mark, the waiting strip's decisions; HL_AFTER=<folder> keeps H-*.png
HL_DEBUG=1 ...                                 # print each timed action as it runs
HL_URL=http://127.0.0.1:5180/ ...              # another preview
```

Written against k6 v2.4 (`k6 version`) with its browser module, and Google Chrome. One browser runs at a time. Do not run it while the Playwright
suites run.

## What each script covers

- `journeys.js`: each persona's main journey, clicked as a person would.
  - Site manager: Site tab, crew count with a photo and Save, raise a punch item (unit, room, trade, words), open HL-10
    from "waiting on your team".
  - Bill check: Bills tab, totals line, $960 withheld on WO-113, show the folded work orders, certify Pay app #1 as the
    approver, the Overview counts.
  - Contractor: the queue, open HL-3, door code, step photo, claim, Record step, the form moves to the next step.
  - Owner: report a problem with a room, words and a photo, see it in the list with its reference.
- `edges.js`: what a real user runs into. Double clicks on Send report, Raise, crew Save, Record step and Certify; spaces
  only and over-limit words; emoji and non-Latin words; a file that is not a photo on every photo button; a 6000 x 4000
  photo; back and forward; reload in the middle of a step; 390 px and 2560 px screens (sideways scroll and layout
  shift); a phone CPU 4x slower; layout shift on the Bills tab opened from a link.
- `features.js`: every feature built after this suite was first written (13 Dec). A feature counts as done once it is
  checked here.
  - Property book: sample drawings, place the rooms (mouse drag, arrow key nudge), Run writes the book (4 pages), the
    book card, Ask Rovo (local preview) answers with the Type A page and version cited; a person edits the Type A page
    in Confluence, Check page changes lists the edits, one accepted and one rejected, Apply.
  - CSV punch import: 3 good rows added, the bad row listed with its reason, the same file again raises nothing new;
    "Try the rest again" after the service refused the first try (the preview acting as the approver, not QA).
  - Resident brief: the owner's report in the triage queue, the brief's rows and citation, Rovo's proposed change,
    accept refused for the person who asked, accepted by another QA (the labelled demo override, as in e2e/shots.mjs).
  - Procedure learns: the add-step draft, the proposer refused, a different approver (`?as=`) approves; a new item's
    plan without the new step is refused and Done waits for it; HL-3 keeps its 8 steps. QA corrects HL-25's failed
    step. Tighten a limit: QA marks step 5 on a comeback, 5 lb to 3 lb approved by a different approver, a new item
    holds 4 lb, HL-7 keeps its version.
  - Hold and cure times: HL-3 step 6 before step 5's 15 min pressure test is refused with the time left; after the
    preview clock runs on (`previewWait`) it records.
  - Agent activity: the sample rows, a refusal, citation and checkpoint chips; a new agent call lands on top.
  - Bring the demo back after your own property: HL-3 says it is a demo item, then is held by 6 of 8 steps again.
  - The distilled screens: the three claim bars' widths (2 of 5 proven, 3 held, 3 seen, 2 allowed), the Bills money
    headline and Override behind a tap, no layout shift on the dashboard or Bills.
  - Review loop: the contractor records HL-3 steps 3 to 5; the witness sees who was notified under the band, the step
    and the notice as the thread's last rows, witnesses it and the thread gains "Witnessed step 5"; an owner's report
    on the triage queue shows "Notified" in its thread. Needs the loop desk (Track B) in the service.
  - VP tab: the project select (DemoDev Skyline, "1 project set up"), the strip ("3 of 8", "$4,340"), the three
    discrepancies on the seed in rule order, a number opening its items, Ask the agent with the question written, a
    discrepancy key opening its drawer on the decision thread, Close back to the tab, AquaSeal's roll-up (step 8: HL-19,
    HL-23, HL-24), Write this week's report (same title on a second press), no layout shift; HL-19's trail graph (HL-14
    and HL-19, "$650 held", one dashed comeback edge, a node tap scrolls the thread); the gadget with no 3D code; with Rovo off (`?rovo=off`) the gadget's Ask opens the VP tab.
  - Site walk: on HL-27, Ask SmartSnagFix opens Rovo with "Walk HL-27 with me" (local preview note), Rovo's
    walk-answers saves once (a second confirm writes nothing), triage shows the photo read and each answer labelled as a
    Rovo suggestion with the trade and urgent flag prefilled, one tap Accept applies them, and the thread shows the read,
    the answers, the confirm and then triage.
  - Site walk on an item QA already accepted (as a QA-raised capture is): Ask still shows, walk-answers saves to the
    trail with "QA already accepted it" (trade and urgency unchanged), a second confirm writes nothing, and the saved
    walk card shows in More. On a closed item walk-answers is refused with nothing saved (feature-edges.js).
  - Try the demo on a slow new site (`?slowsetup=600`: each setup call takes 600 ms): the progress line names each part,
    counts the punch items (10 of 27, 20 of 27) and the fix chains, lands on the dashboard, HL-3 is held by 6 of 8
    steps, and setup calls the demo data ready only then.
  - Who can check it on HL-10 after its claim is accepted: only the person given the QA role, never the preview site's
    bot account or a person with no role.
  - Settings, Punch items, Import a CSV: the import any time, not only on the one-time ready screen.
  - Find a fixer (the find-contractors action Rovo calls after a photo, simulated in the preview): a ZIP near the
    property gets the DemoDev list and no Maps link; a ZIP beyond it adds the Google Maps search link and the note;
    a Texas ZIP gets the TDLR license lookup. A caller with no role is checked in tests/evals (the preview gives
    everyone a demo role). `fixerEdges`: bad ZIPs refused in words, a trade outside the list, a double call.
  - Fixer network: a fixer fills "Join as a fixer" in the portal (390 px), a different person approves them in
    Settings, Fixers (the license number beside the Texas lookup, DemoDev fixers labelled fictional), a resident's job
    (the Rovo action, simulated) goes to the 3 nearest roofers with the new one, the fixer sees the area and never who
    sent it, sends $450 and a date, the resident's replies list it with no ranking words, the pick, "You were chosen".
    `fixerNetworkEdges`: a bad ZIP and a bad price refused in words with nothing saved, double taps on Send, Approve
    and Send my price, a reload of the join form, a decline, 390 px and 2560 px, layout shift on a job from a link.
- `feature-edges.js`: the same features under double taps (Run, Ask Rovo, Import, Ask SmartSnagFix, Accept, Approve,
  marking a failed step), bad files and words (empty, header only, wrong columns, a photo named .csv, every row bad, a
  duplicate or blank room name, a page with its Rooms table removed, a reason too short), a reload while placing rooms,
  before Apply, mid-triage and after an agent call, the back button, 390 px and 2560 px, a phone CPU 4x slower, and
  layout shift from a link. `vpEdges`: double taps on Write report and Witness, Close and Back from the drawer, a
  reload with the thread open, the keyboard reaching every discrepancy key, Ask button and trail key, 390 px (trail as
  a list) and 2560 px, a phone CPU 4x slower, a contractor on the gadget, the gadget from a link. `walkEdges`: a double
  tap on Ask, bad walk answers refused with nothing saved, and the walk card at 390 px and 2560 px from a link (no
  sideways scroll, no layout shift).
- `replay.js`: "Watch the repair". Journeys: open from the item panel, play to the end (green at the sign-off), the
  HL-14 to HL-19 comeback turning red again, open from the VP trail, the crew portal read only, the owner reading roles
  and never names. Edges: reduced motion, the keyboard alone, no WebGL (the list), 390 px, no layout shift, opening in
  1.5 s at 1440 px and 3 s at 4x CPU, three.js loaded only once a replay opens, the canvas gone after Close.
- `personas.js`: every persona end to end, each to its final state (docs/planning USER-JOURNEYS-15DEC.md), from deep
  links and data-testid only, so it holds whichever tab the app lands on.
  - Admin: the setup page, the demo set up, the Teamwork Graph line, Reset the demo puts HL-3 back.
  - QA: tower, Unit 1204, raise from a photo on the plan; a phone capture's photo read with its follow-up round, triage,
    both items in AquaSeal's queue; a re-check Not fixed makes a comeback; approving a step you recorded is refused;
    the claim check and the sign-off close HL-10.
  - Crew: queue, HL-3, an after photo alone is refused with the missing steps named, steps 3 to 8 with photos, readings,
    crew and material, then HL-3 waits on QA to sign.
  - Approver: approve HL-17's plan on its card; Bills, certify Pay app #1, the unproven amount stays withheld.
  - Witness: a different person witnesses HL-2's pressure test on its card, the reading against its limit.
  - Owner: report with a room, words and a photo; its status; Not fixed reopens HL-8; Watch the repair; Yes on HL-18.
  - VP: the numbers, HL-19's trail back to HL-14, Watch the repair of the comeback, the 2 day waiting rule.
  - Fixer: a job request, price and date sent. Public: the Rovo scan draft and who can fix it.
  - Judge: fresh site, Try the demo, the tip, HL-3, the refused close, under 3 minutes. Then 390 px: QA raise, crew
    step, owner report, with no sideways scroll.
  Every journey ends with no console errors and no dash or middle dot in the visible words. Steps another channel
  takes (the phone app's capture, Rovo's send-fixer-request, the witness of the crew's hold points) are service calls.
- `lib.js`: opening a page, the timed action helper, in-page error and layout shift capture, the budgets.
- `run.sh`: what `npm run e2e:k6` runs.

## Persona days (`persona-*.js`)

One file per persona, each a whole day from the first screen to the final state, clicked as that person would, with
the click to result budget of `journeys.js` on every timed action (1 s; 1.5 s to open Watch the repair; 3 s for a first
load). Every screen ends with no console errors, no en or em dash or middle dot in the visible words and no sideways
scroll; the main screens also hold layout shift under 0.1. Each file has a 390 px pass. Steps another person or another
channel takes (the witness, QA's review, the phone app's capture, Rovo's actions) are service calls as that person,
said so in the code. A check named `FINDING <who>: ...` is a bug the journey met and could not get past without
changing app code; it fails until the app is fixed, and leaves a screenshot.

| Persona (file) | What the day proves | Which competitor it beats, and why (research/PUNCHWALK-COMPARE.md, INDUSTRY.md) |
|---|---|---|
| Contractor crew (`persona-contractor.js`) | The queue and the job; each step on a camera photo, with door code, reading, crew and material; a close on an after photo alone refused with the 6 missing steps named; a crew count over the allowance waits on the witness, then the engineer; "show the workers" after a headcount gap: QA's rejection reason on the portal, new gallery photos, names and gate log sent again, $640 held until accepted; Watch the repair on the portal with its before and after strip, photos through `portalPhoto` only; the server's surface rule refuses every staff resolver from the portal. | **PunchWalk**: the trade fixes off the app, nothing records the steps. **Procore**: only the Final Approver closes, with no step-level evidence required, and subs find it hard to onboard; here the crew works from one portal link with no Jira seat. |
| VP (`persona-vp.js`) | The tower as the landing; the Rework lens: "63% of closed items came back (5 of 8). Rework cost $1,100 in Plumbing." with the units lit on the building; HL-19's trail back to HL-14 with the money held per visit; Watch the repair turning red at the comeback; Ask the agent; Rovo's vp-brief lines match the screen, each with sources; the 2 day waiting rule; the gadget read only with no 3D code. | **Autodesk Build**: root cause reaches cost only through exports; here the rework dollars sit on the building per trade. **Fieldwire** and **PlanRadar**: reviewers call the reports thin. **PunchWalk**: no portfolio view and no 3D building. |
| Costing engineer, approver and billing (`persona-costing.js`) | The Money lens: billed, proven and held in one sentence, four reasons in dollars that add up; a tap on each held piece down to the missing proof (an empty "Step 6 photo" slot); the crew evidence trail; Lines and a CSV whose amounts add up to the screen; the $640 releases only after QA accepts both the crew evidence and the claim; Certify takes the proven amount only, once; the back-charge ledger: no charge without a notice, none before the cure deadline, drafted after, issued by the billing role, the contractor refused. | **Procore**: back-charges are a "Notification of Backcharge" correspondence with no native tie to the punch item, and Procore Pay ties waivers to payment, not to punch proof. **PunchWalk**: no who-pays at all. |
| Site engineer and QA (`persona-site-qa.js`) | Tower, unit, daily headcount with a photo; raise from a photo pinned on the unit's plan; phone walk rows kept out of triage until Send, a withdrawn row gone; severity at triage (Cosmetic suggests the quick fix and stays picked after Details and a reload; a hazard stays Urgent, the server refuses lowering it); crew evidence rejected (a reason required) and accepted; approving your own step refused; the sign-off closes HL-10; the handover record in Confluence; a re-check Not fixed with the AI line labelled "AI suggestion" that never undoes QA's call; the before and after slider dragged, the phase strip stepped, an empty "No photo for step 6" stop. | **PunchWalk**: its AI re-walk has no rule that the signer is a different person, and no step proof to step through. **Fieldwire** and **PlanRadar**: a fast pin on a plan, but nothing proves the fix before it closes. |
| Resident (`persona-resident.js`) | Home with the warranty in one line; a report with a room, words, "dangerous now" and a photo, then its status and what happened; "Is it fixed?" as a simple raise against final slider with the AI line a suggestion, then Yes kept with its date; Not fixed on another repair reopens it as a comeback the site team sees; Watch the repair with roles and never names; another home's repair refused; the unit's door code never on the owner's screen or in their data. | **PunchWalk**: a PDF report and a share page per item, but no owner answer that reopens the repair. |
| The public: an independent fixer (`persona-public.js`) | Join as a fixer with the consent to be shown nearby; a person checks the license; a homeowner's job with the photo of the problem and no name or unit; price and date; the pick; Done refused without a photo of the finished work, then Done hands the item to QA, once, and the fixer never closes it; every call the fixer's screens make is a portal call. The no sign-in public mode is phone only, so it is a note, not a check. | **Procore** and **Buildertrend**: subs and trades "won't adopt it" and a no-login link is now sold as a feature; here the fixer never needs an account. **PunchWalk**: routes items by Slack, email or a link, and nothing comes back after the fix. |

## What is measured, and the budgets

- `action_ms{action:...}`: from the click to the result on screen, per key action. Budget **1 s** each. The service runs
  in the page, so anything slower is the UI itself (render, photo re-encode, IndexedDB save). A real Forge invoke adds
  about 300 to 800 ms, so 1 s here keeps the real site under the 2 s point where a person on site taps again.
- Bringing the demo back (`demo-back`) reloads 27 seeded punch items behind a progress line: a batch job held to the
  3 s first-screen budget, not the 1 s tap budget.
- `cpu4x-*`: the same actions with the CPU 4x slower (a mid-range phone). Budget **2 s**.
- `ready_ms`: from navigation to the persona's first screen being usable. Budget **3 s** (the dev server serves
  unbundled modules, slower than the built app).
- Web vitals from k6: LCP p75 under 2.5 s and CLS p75 under 0.1 (Google's "good"); INP is reported.
- `checks`: every check must pass. A failed check in `edges.js` names a bug.

## Found by k6

Bugs the k6 scripts found, left for the app's builders to fix (these checks fail until then). Each was seen on every
run on the local preview (Chrome, k6 v2.4).

1. **The CSV import offers "Try the rest again" for a file that can never import.**
   Steps: set up a property, open Import a CSV, pick an empty file (or a header with no rows, the wrong columns, or a
   photo named .csv), press Import.
   Expected: the reason in words and a way to pick another file; nothing to retry.
   Actual: the reason shows, and the Import button is replaced by "Try the rest again", which sends the same bad file
   and fails the same way. (`PunchImport.tsx` treats every refused call as a failed batch.) Check:
   `feature-edges.js` badInput, "no Try the rest again for a file that can never import".
2. **The resident brief jumps on a phone.** Steps: an owner reports "Water drips from the ceiling light by the
   shower" in the Hall bath; QA opens that punch item's panel at 390 px wide.
   Expected: layout shift under 0.1. Actual: 0.26, all of it on the item's facts (`.hl-facts`) about 180 ms in, most
   likely as the brief loads above them. At 2560 px it is 0.03. Check: `feature-edges.js` widths, "390px resident brief".
3. **The Site tab moves while it loads.** Steps: open the dashboard (`?mock&reset`, Site tab).
   Expected: no layout shift (0), as on Bills. Actual: 0.021, on Crew today (`crew-today`) between 450 and 750 ms,
   when the cards above it fill. Under Google's 0.1, but not the 0 the distilled screens hold to. Check:
   `features.js` distilled, "the dashboard does not move while it loads".
4. **Back in the setup wizard leaves the app.** Steps: Set up my own property, a building, the units step, Use sample
   drawings, Next to Place the rooms, then the browser's Back.
   Expected: the step before, or at least still in SmartSnagFix. Actual: the browser leaves the app (to about:blank in a
   fresh tab) and the wizard's answers are gone: the wizard's steps push no history entry, while an open punch item
   does (back from it stays in the app). Check: `feature-edges.js` backButton.
5. **Local preview only: an agent call on Agent activity is gone after a reload.** Steps: on `?mock`, make an agent
   call that only reads (explain-block on HL-3, or Ask Rovo about a room in the property book), see its row on Agent
   activity, reload. Expected: the row stays. Actual: it is gone; the mock saves its state only after calls that
   write (`READS` in `mock.ts`), and the row is written during a read. Jira is not affected (the row is stored in the
   same call). Check: `feature-edges.js` reloadMidFlow, "an agent call ... is still in Agent activity after a reload".
6. **The judge's tip opens HL-3 with no way to close it.** Steps: `?mock&fresh&reset`, Try the demo, Open HL-3 on the
   tip "Try to close HL-3 and watch Jira refuse it". Expected: a Sign and close button that refuses. Actual: the demo
   acts as QA, and QA's panel has no close button; the judge must open the demo pill and pick Witness first.
   Check: `personas.js` judge, "FINDING judge: the item the tip opens offers Sign and close".
7. **A fixer job has no photo, and no photo or done after the work.** Steps: a homeowner sends a plumber job (Rovo's
   send-fixer-request), the fixer opens it in the portal (`?mock&view=portal&request=FJ-1-1`). Expected: the defect
   photo on the job; after the price, a photo of the finished work and Done. Actual: the photo read in words only, and
   the job ends at the price (roadmap gap G15). Checks: `personas.js` fixer, three FINDING checks.
8. **No public door in the preview.** The no sign-in "Get help with a problem at home" (photo, read, fixers near the
   ZIP) lives only in the phone app and the Worker's `/public/` routes, so the web preview cannot walk it. Check:
   `personas.js` public, "FINDING public".

9. **The contractor never sees the back-charge notice or the cure deadline.** Steps: open HL-21's portal request as
   Finecraft Interiors (`?mock&view=portal&request=DCP-21&snag=HL-21&role=contractor&company=Finecraft%20Interiors`).
   Expected: the notice date and "Cure by" on their record (the service has them: `contractorScorecard` returns
   noticeDay 2026-11-10 and cureBy 2026-11-17). Actual: the portal says only who pays ("back-charged to the work order
   that caused the damage"). Fixed 16 Dec (compete-money-b): the portal says "Notice to cure Nov 10. Cure by Nov 17."
   with the charge status, naming the charged company when it is not the crew's own; now a normal check in
   `persona-contractor.js` day ("contractor record: the back-charge notice date and cure deadline are on the portal").
10. **The VP is offered Certify on the Money lens.** The preview has no VP role: the VP reads as QA, and the preview's
   person is a Jira admin, whom the server lets certify. Expected: the VP reads the money and has no Certify. Actual:
   "Certify $694" (the button follows the server's `canCertify`, which is true). A VP role, or no Certify for anyone
   not acting as the approver, would settle it. Check: `persona-vp.js` day, "FINDING vp".
11. **The Money lens loses WO-113 once its step claims are clear.** Steps: QA accepts HL-10's crew evidence and its
   claim on step 6, then the approver opens Money. Expected: WO-113's Pay app #1, which still holds $1,100 (came back
   $450, proof missing $650), with Certify $1,654. Actual: "No pay application imported for WO-114 yet." and no work
   order switch (`MoneyTower.tsx`: `billOrder` puts WO-114 first and `woClear` hides WO-113 from the switch). Seen on
   every run after both are accepted, on some runs after the evidence alone. Lines still reaches it. Fixed 16 Dec
   (compete-money-b): the lens skips a work order with no pay app and keeps every one with a pay app on the switch;
   now a normal check in `persona-costing.js` day ("costing release: ... still opens WO-113").
12. **Accept at triage undoes the quick fix QA just chose.** Steps: a phone capture "Old water stain on the ceiling,
   dry, paint only"; QA sets Cosmetic, the panel suggests the quick fix, QA presses Use the quick fix, then Accept.
   Expected: the item stays on the quick fix, or the suggestion is not offered. Actual: it goes back to the full
   procedure with no word to QA (`triageSnag` re-runs `laneFor`, and "water stain" is a full procedure sign). Fixed on
   live8-fixes: a lane QA chose (its `lane_set` audit row) survives Accept; `laneFor` only suggests when nobody chose.
   Check: `persona-site-qa.js` day, "qa triage: the quick fix QA confirmed survives Accept".

## Not included

- **Network throttling.** In mock mode nothing goes over the network after the first load, and the first load comes from
  the Vite dev server (hundreds of unbundled modules), which says nothing about the built app inside Jira. The slow
  phone is simulated with CPU throttling instead.
- **An HTTP load script.** There is no backend in mock mode: the only server is Vite serving static files to one
  developer. Loading it would measure Vite, not SmartSnagFix. Load on the real app belongs to Forge's own limits.
# Live 17 Dec, f05e856 (live10.js; also ?mock&oldseed&demogone=2, the live site's shape): towerTags (VP Rework and Money,
# overview and zoomed: no tag over a lit unit or its red pixels, a leader from every tag to its unit, every lit unit in the
# frame tagged, the camera fits the lit units), ownerSteps ("N of 8 steps done" = the bars, one count on the page, slider
# labels clear of the handle, Unit 0504 asks "Is it fixed?", the reset message names it), rings (each seeded ring inside
# the defect measured on its photo, HL-21 and the live site's re-created phone capture), eyebrows (no all-caps label, lens
# heading or honesty pill), askRovo ("Ask Vera now: why does step 8 come back?").
HL_ONLY=towerTags k6 run e2e/k6/live10.js       # towerTags, ownerSteps, rings, eyebrows, askRovo
# Send a contractor their list (17 Dec): sendlist.js send (the Overview record's "Send AquaSeal their list (4 items)",
# the exact message, the send, each item's thread, the crew's list in the portal and every item's link), edges (the same
# list twice a day is blocked, a changed list goes, a stale preview is refused) and phone (390 px); persona-contractor.js
# list (the list arrives in the portal). The preview runs with ?portal (the site has the DCP portal).
# Lane J (21 Dec, linkage round 2): agents.js screens plays every open-screen (openScreen pushes the move; the preview's
# pushScreen plays window.__hlScreen) from the tower and from the list, a change link (?tab=site&change=MS-WP-03) opening
# its card over the Rework lens with the failed step as a red rail cell, and Archie's Teamwork Graph picture on the
# Agents lens; handoffs.js setupChecks (the checks as one row of marks); persona-vp.js day (the gadget's small tower and
# record bars); sendlist.js (the crew's portal list as job tiles with their record on top).
HL_ONLY=screens k6 run e2e/k6/agents.js         # screens (all 18 open-screens from tower and list, change card, Archie)
# Lane K (21 Dec, linkage round 3): persona-resident.js portal (the owner card in the portal shows its stored photo by
# ownerCardPhoto, portal calls only; ?ownerof=HL-14: "We reopened it as HL-19" scrolls to HL-19's own card);
# persona-public.js fixer (QA's Not done shows the fixer both photos, theirs marked, Done open again; Looks done becomes
# a Sign tile; the owner chip reads Ready to sign; the Owners lens draws the faces row with the $450 quote);
# linkage-h.js fixerJob (the ring pick is sent the job by name and the rings draw its fixers numbered; the ask, price
# and pick are trail marks; the Money lens tags the unit with the quote); handoffs.js changeCard (only the change's
# comeback units stay red); persona-vp.js day (no witness in the out of line rows); agents.js linkage (Ask Penn for a
# fix plan, Vera's reading). The mock now refuses non-portal calls on ?view=portal, as the resolver does.
