# SmartSnagFix

**SmartSnagFix makes Jira refuse to close a defect until every step of its repair is proven against the company's own
procedure in Confluence and signed by someone who did none of the work, so the bill pays only for proven work and the
VP can see what rework cost against the estimate.**

*Rovo explains, the gate holds, and a person signs.*

My family is in construction. My dad is a civil engineer and a developer, and before I became a software engineer I
worked as a site engineer on a twenty-floor tower. Near the end of a building, every defect (a leak, a cracked tile, a
socket in the wrong place) goes on the punch list, the list of repairs that must be done before owners move in. On my
site that list lived on a clipboard, in my camera roll and in a spreadsheet I typed up back at the office. I couldn't
be at every repair, so when a contractor sent one photo of fresh tile over a leaking shower wall, we marked it done and
paid the bill. When the leak came back after the family had moved in, nobody could show what had been done behind that
tile, and when we tallied actual costs against the estimate, all that rework sat in one big line called miscellaneous.

It wasn't only my site. In a survey of 599 construction leaders, PlanGrid and FMI found that each person on a project
loses about 14 hours a week to looking for information, settling disputes and redoing work, and they put the cost of
rework caused by poor project data and miscommunication at more than $31 billion for the US industry in 2018
([PlanGrid and FMI, 1 Aug 2018](https://www.prnewswire.com/news-releases/new-research-from-plangrid-and-fmi-identifies-factors-costing-the-construction-industry-more-than-177-billion-annually-300689826.html)).
The fixes that happen after handover are the expensive ones: in one contractor's project records, rework came to 0.38%
of contract value before completion and about 0.76% once the corrections after completion were added
([ASCE Civil Engineering Source, 22 Jan 2026](https://www.asce.org/publications-and-news/civil-engineering-source/article/2026/01/22/how-much-does-field-rework-in-construction-actually-cost)).
The people who carry this are the site engineers and approvers who sign repairs off, the costing engineer who pays the
contractor's bill, the VP who answers for the budget, and the family living with the repair.

## Try it first

**No install, on a phone.** Open https://handoverlens-auditor.told-you-so.workers.dev as a homeowner would. Point the
camera at something in your room, hold the button and say what is wrong, then type a US ZIP code. The page says how to
stay safe, what the state's rules give you (Texas and California), which fixers are near, and which repair steps to
ask the fixer for, so nobody pays for work that wasn't done. It needs no account and keeps nothing you send.

**With the install link (in the submission).** Install on a site with Jira, Confluence and Rovo, open **Apps**, then
**SmartSnagFix**, and press **Set up Skyline**. Setup runs once and takes a few minutes on a new site, and after that
the next two steps take about a minute. Open the Jira work item **HL-3** and move it to **Done**: Jira refuses with
"Can't close HL-3: 6 of 8 steps left". If your keys differ, open the item for the bathroom leak in Unit 1204. Then
press **Ask SmartSnagFix** in the panel and Rovo lists each missing step with a link to the Confluence procedure. The full
walk through every role is in [Try it](#try-it-about-15-minutes).

## How it uses Atlassian

The core runs in one Forge app (Node 24 runtime), and each part sits where the work already happens. Two parts sit outside Forge: a Cloudflare Worker that runs the photo and video check (Google's open Gemma model) and serves the homeowner phone page, plus an Android capture app.

- **Jira.** A Forge workflow validator on Done is the gate, so nothing that moves an item through this project's workflow can close an
  unproven repair.
  An issue panel and issue context show the steps; a project page and global page hold the 3D tower; a dashboard
  gadget, **SmartSnagFix for the VP**, shows cost and days against the estimate.
- **Confluence.** Each repair procedure is a Confluence page, and every planned step quotes it. A content byline on the
  page lists the items fixed with it and which came back, the page status says whether the field proves it, and
  handover records are written back as pages.
- **Rovo agents.** Penn plans a repair from the procedure and cites each step. Janus explains why Jira refused Done and
  moves your open SmartSnagFix page to the item. Iris says what the photo and video check saw. Portia compares
  contract terms with the rule they cite, for a person to review. Vera checks a procedure page on request and explains its
  status, and never edits a step; a daily rule sets that status. Tally is a Rovo agent connector: assign it to a Jira work item and it lists what the repair still needs.
- **Rovo skills and actions.** Three `rovo:skill` modules (closure playbook, procedure change from comebacks, site
  walk) and 34 actions any agent can call as tools.
- **Jira Service Management.** Contractors and homeowners use a portal with no Jira seat to record steps and report
  problems.
- **Teamwork Graph.** A Forge connector writes each item's record and what each agent said into Teamwork Graph, and
  the agents read it back as their memory.
- **Forge Realtime.** When an agent answers, a cursor carrying its name moves the person's open page to the item.

- **Built for:** Atlassian Codegeist 2026, Apps for Specialized Industries, Best Agents bonus.
- **Run it locally:** `npm install && npm --prefix static/building install && npm run dev:ui`, then open
  http://127.0.0.1:5173/?mock. See [Run it](#run-it-locally-no-atlassian-site-needed).

| Jira refuses Done | Rovo says why, cited | Every agent call is logged |
|---|---|---|
| ![Live on a Jira Cloud site, production install: Jira's transition fails on HL-30 (the HL-3 Skyline item) with "Can't close HL-30: 6 of 8 steps left", next to the SmartSnagFix panel showing two proven steps and six locked](docs/screenshots/live-jira-refuses.jpg) | ![Live on a Jira Cloud site, production install: asked "Why can't HL-30 close?", the SmartSnagFix agent in Rovo lists each missing step with a link to the Confluence procedure and ends "Waiting on AquaSeal Contractors: record step 3."](docs/screenshots/live-rovo-explains.jpg) | ![Live on a Jira Cloud site, production install: the Agent activity tab on the SmartSnagFix app page lists each Rovo call, here explain-block on HL-30 with the procedure step it cited](docs/screenshots/live-agent-activity.jpg) |

![Live on a Jira Cloud site, production install: the SmartSnagFix panel on HL-37 (the HL-10 Skyline item) says "Can't close HL-37: 1 claim to check." above one photo per step, then step 6 with its stamped photo and three bars: Claimed 5 crew (3 over), Seen on site 3 crew (confirmed by QA), Allowed 2 crew](docs/screenshots/live-claim-bars.jpg)

<sub>From a live Jira Cloud site with the production install. Skyline's keys there start at HL-30, so HL-30 is the HL-3
item and HL-37 is the HL-10 item in the steps below.</sub>

### What to look at in Skyline

- **HL-3** (bathroom leak, Unit 1204): move it to Done. Jira refuses: "Can't close HL-3: 6 of 8 steps left."
- **SmartSnagFix Janus** in Rovo, with the SmartSnagFix page open beside it: ask why HL-3 can't close. The answer cites
  each step of MS-WP-03 (the company's waterproofing repair procedure), and a cursor named Janus moves the page to the unit.
- **HL-10** (Unit 1401): every step has a photo, but step 6 claims 5 crew against 3 seen on site and 2 allowed.
- **MS-WP-03 in Confluence**: the SmartSnagFix byline lists the items fixed with it and which came back, and the
  page status says "Needs review" because 3 comebacks failed the same step.
- **The tower**: every unit colored by what is left to prove, with lenses for money, rework, rules and agents.
- **The VP gadget**: add **SmartSnagFix for the VP** to a Jira dashboard, then tap Plumbing to see its contractors and
  a contractor to see its work orders.
- **Unit 0504, the owner's view**: before and after photos, the steps done, and "Is it fixed?".
- **The Agents lens**: every agent hop on the tower, its input and output, with a person at the end.

## Where it comes in

SmartSnagFix covers the last stretch of a building, where work is proven, paid and handed over, and the warranty year
after it:

```
Structure -> Finishes -> Substantial completion -> FINAL WALK-THROUGH -> REPAIRS -> FINAL PAY APP -> HANDOVER -> WARRANTY YEAR
                                                   |<---------------------------- SmartSnagFix ---------------------------->|
```

The site engineer signs only what was proven. The costing engineer pays only for proven work and holds the rest,
including the retainage, which is the share of every payment held back until the job is finished. The owner gets a
repair that stays fixed, and when one does come back, the company's own procedure gets better.

**What is different.** Punch list tools such as Procore and Fieldwire record who signed an item off. In my reading of
their public docs, they do not stop the system of record from closing the item until the company's own procedure is
proven, they do not check a crew claim against a counted headcount before the bill is paid, and they do not price
rework by trade against the defect allowance in the estimate.

## How it works

```mermaid
flowchart TD
    A["Site engineer or crew phone: point at the defect, say what is wrong<br/>(SmartSnagFix Capture) or the owner's page, no account"] --> B["Jira punch item<br/>words kept as said, photo, unit, room"]
    B --> C["Rules sort it: unit, trade, severity, due date<br/>the site engineer accepts it"]
    C --> D["Routed to the contractor who covers that floor and trade<br/>Jira Service Management portal, no Jira seat"]
    D --> E["Penn in Rovo plans the repair from the Confluence procedure<br/>every step cited; an engineer approves"]
    E --> F["Contractor records each step: photo, reading, crew, material<br/>critical steps: a 30 s video; a vision model reads six of its frames<br/>together with the contractor's spoken explanation"]
    F --> G["Site engineer approves, visits within 24 h, or rejects"]
    G --> H{"Jira Done<br/>(Forge workflow validator)"}
    H -- "a step unproven, a claim unchecked,<br/>or the signer did part of the work" --> I["Jira refuses, Janus in Rovo explains<br/>and moves your screen to the item"]
    H -- "every step proven, signed by<br/>someone who did none of it" --> J["Jira closes it, the handover record goes to Confluence<br/>and the pay app pays proven work only"]
    J --> K["Warranty year: owner reports, re-check"]
    K -- "came back" --> L["Failed step reopens, counts against the contractor.<br/>3 at one step in 90 days: the procedure page says Needs review,<br/>a person approves the change, Confluence writes the next version"]
    L --> E
```

### The agents, and what makes each possible

Agents explain, plan and move your screen. People approve, sign and pay.

| Agent (in Rovo) | What it does | Built on |
|---|---|---|
| SmartSnagFix Penn | Plans a repair from the procedure, citing each step; lists claims; finds who can fix it | Rovo, Confluence |
| SmartSnagFix Janus | Says why Jira refused Done and moves your screen to the item | Rovo, Jira, Forge Realtime |
| SmartSnagFix Iris | Says what the photo and video check saw (Gemma 4 on Cloudflare Workers AI) | Rovo |
| SmartSnagFix Portia | Compares contract terms and settings with the rule they cite, for a person to review (information only) | Rovo, Confluence rule pages |
| SmartSnagFix Vera | Runs the procedure page check on request and explains it; never edits a step, and a daily rule sets the status | Rovo, Confluence |
| SmartSnagFix Tally | Assigned to a work item in Jira, lists what the repair still needs, by fixed rules | Rovo agent connector, Jira |

Each item's record, its decisions and what each agent last said go into Teamwork Graph through a Forge connector, and
the agents read it back as their memory.

### The gate

Every step of the company's Confluence procedure needs its proof: a stamped photo, a reading for tests, and a video
check on the critical steps. Jira's own Done transition refuses anything less. Small cosmetic items, which is anything that is not a leak, an
electrical fault, a structural crack or a comeback, take a shorter lane: one after photo from the contractor, verified
by someone who did not take it, and a site engineer can move any item to the full procedure before work starts. Nobody approves or signs their own work,
and the server enforces that. In a repair, Jira moves twice: to In Progress when an engineer approves the plan, and to
Done when someone who did none of the work signs. Rovo never decides and never sees the step photos: rules check those
(the in-app time stamp, the capture time, a reuse fingerprint and the door code).

### Claimed vs proven

Crew and material claims are checked against the procedure's allowance and the headcount counted on site that day. An
engineer accepts or rejects a claim with a reason before the item can close or the bill is paid. The contractor's pay
application (the pay app, a contractor's monthly bill) is checked line by line against what was proven, priced only at the customer's own rates. Retainage is
compared with the contract terms and the rule they cite, for a person to review.

### What the VP sees

The Jira dashboard gadget **SmartSnagFix for the VP** answers the question I could never answer from the spreadsheet:
where did the rework money go. The estimate comes from the BOQ (bill of quantities, the priced list of every work item
in each contract), and the defect allowance is a share of it, 5% unless an admin changes it in Settings. Each trade's
estimate is its part of that allowance, in proportion to its BOQ total. The actual cost is the rework on its items plus
the money its pay apps hold. The gadget shows how much of the allowance is used, the money at stake, the items left and
the ones that came back, then three charts by trade: cost estimated against actual, where the cost is, and days to fix,
where the estimate comes from each procedure's planned step days and the actual is the median per item. Tap a trade to
see the same charts for its contractors, then tap a contractor to see its work orders and open them on the tower.

### The procedure learns

When the same step keeps failing (3 comebacks at one step in 90 days, grouped by rules), a stricter step is drafted for
the company's Confluence procedure, citing each comeback. A different approver accepts it, a new page version is
written, and Jira then refuses Done on new items without that step. Plans already approved keep their version. Each
procedure page shows the items fixed with it and which came back, and its status says whether the field proves it:
Proven in the field, Needs review, or Edited, unapproved when someone changes it outside that approval. A daily check
sets that status by fixed rules.

**Reading the panel.** Every punch item carries a hold tag on its key: amber with a lock while the gate holds it, green
with a check once proven. Under it, the gate has one cell per procedure step, and the step photos come straight after.
A punch item is always in one of four states: Open, Being fixed, Ready to sign or Proven.

More detail, including Room in 3D, the iPhone scan app, routing and legal clocks: [docs/FEATURES.md](docs/FEATURES.md).

## Try it (about 15 minutes)

Needs an Atlassian Cloud site with Jira, Confluence and Rovo, installed by an organization admin, because of the
Teamwork Graph scopes (Codegeist judge sites have Rovo). Step 1 and the refusals in steps 2 and 3 work on Jira alone;
every Rovo answer needs Rovo, and the Confluence parts (procedure links, property book) need Confluence. Jira Service
Management is optional (without it, contractors and owners need a Jira seat).

1. Install from the install link (in the submission). In the install dialog, **tick Confluence** as well as Jira. A brand new site first shows Atlassian's own welcome screens (a welcome dialog, a cookie banner, "What kind of work do you do?"); they are Jira's, not the app's, so answer or close them. Open **Apps**, then **SmartSnagFix**, and press **Set up Skyline**: a 20-floor tower in Austin, Texas, with 27 punch items, the gate on Done and a contractor portal. While it loads, the line under the button says what it is doing; on a brand new site that takes a few minutes. If anything fails, press **Set up Skyline** again: it carries on where it stopped and never makes an item twice. You can also open **Jira settings**, then **Apps**, then **SmartSnagFix setup**, and press **Run setup again**.
2. Open the Jira work item **HL-3** and try to move it to **Done**. Jira refuses: "Can't close HL-3: 6 of 8 steps left." If your keys differ, open the item for the bathroom leak in Unit 1204. To see why, open **SmartSnagFix** in the right column under Details, then press **Ask SmartSnagFix**: Rovo lists each missing step, linked to the Confluence procedure page.
3. Open the work item **HL-10**. Every step has a photo, but step 6 claims **5 crew against an allowance of 2**, so Jira refuses Done again. In **Ask Rovo**, pick **SmartSnagFix Penn** and ask "Which claims are waiting for a check?", then accept the claim with a reason in the panel. On Skyline you act as the site engineer from the start. (The "Acting as" menu lets one person play every role; on your own property each person acts in their own role.) The item can now be signed.
4. On HL-3, press the **Agents** button on the work item, search "SmartSnagFix Tally", press **Enable** if Jira asks: it lists what the repair is missing, by fixed rules with no AI model, and can't close anything. (Agents in Jira needs a paid Jira plan with Rovo.)
5. In **Rovo**, pick **SmartSnagFix Penn**, attach a photo of something in your room and ask "Who fixes this?". This photo Rovo does read, unlike the step photos, which only rules check.
6. **Set up my own property** (link at the bottom of the Skyline sidebar). Pick **A building**, type a name, **Next**, **Use the Skyline drawings**, **Next** to see the rooms placed, and **Create**. Your property gets its own Confluence space. In **Rovo** pick **SmartSnagFix Penn** and ask "What rooms does unit 101 have?". To import a punch list, open **Settings**, then **Punch items**,, press **Download an example file**, then **Pick a CSV file** and **Import**. **Bring Skyline back** in **Settings** loads Skyline again.
7. **The owner's view.** On Skyline, open the **Acting as** menu and pick the owner of **Unit 0504**: before and after photos, the steps done, and **Is it fixed?**.
8. **The VP's view.** In Jira, open **Dashboards**, add the gadget **SmartSnagFix for the VP**, and read cost and days against the estimate by trade. Tap a trade, then a contractor, to drill down to its work orders. As the VP inside the app, the Rework lens on the tower names the step most comebacks fail at.
9. **The phone pages.** A homeowner's page needs no account: open https://handoverlens-auditor.told-you-so.workers.dev on a phone, point at a problem, hold the button and say what is wrong, then type a ZIP code to see fixers near it. For Texas and California ZIP codes it also shows the rules that give owners rights (information, not legal advice); other ZIP codes get fixers and repair steps only. The crew's Android app (SmartSnagFix Capture) is in `android/` and signs in with the person's Atlassian account.
10. **The agents by name.** In Rovo's agent list: **SmartSnagFix Penn**, **SmartSnagFix Janus**, **SmartSnagFix Iris**, **SmartSnagFix Portia**, **SmartSnagFix Vera** and **SmartSnagFix Tally** (see the table above). Each can open the matching screen on the SmartSnagFix page you have open.
11. **Teamwork Graph memory.** A site admin opens **Atlassian Administration**, then **Connected apps**, then **Connections**, and connects **SmartSnagFix**. Until then the agents read the same record from the app and say so.

## Evaluation

- `npm test` runs 2,050 unit tests: the gate, claims, proof, rates, pay applications, materials, who can fix this,
  contractor records, the VP's estimate and allowance by trade, scale (500 items), duties, rules and clocks, property
  setup, routing, owners, portal, security, the agents' memory and the procedure keeper.
- `npm run evals` runs fixed inputs through all 34 Rovo actions (refusals, citations, caller from context). What they
  check and the results: [docs/EVALS.md](docs/EVALS.md).
- `npm run e2e:k6` runs the k6 browser journeys and edge cases against the local preview, one suite per persona and
  feature.

**What these numbers are not.** They test the app's own rules on made-up data. They do not measure time or money
saved on a building site, and SmartSnagFix claims none.

## Permissions, trust and privacy

- `read/write:jira-work`, `read:jira-user`: punch items, transitions, the gate snapshot.
- Confluence page, space and search scopes: read procedures, write handover records, starter procedures and Local rules pages, and set each procedure page's status and a comment on the failing step. The byline on procedure pages is a Confluence module.
- `manage:jira-configuration`, `write:confluence-space`: used **only** by setup, after a server-side Jira admin check, to create the project, the gated workflow and the procedures space.
- `read/write:servicedesk-request`: the contractor and owner portal requests and their status comments.
- `manage:servicedesk-customer`: crews and homeowners whose emails are saved in Settings become portal customers, with no Jira seat.
- `write:project.property:jira`: publishes the property's units for the Android app.
- `read:graph:user:atlassian`, `read:graph:team:atlassian`: Teamwork Graph (Preview, as the user) to suggest an independent checker.
- `write:object:jira`, `read:object:jira`, `delete:object:jira` (the Teamwork Graph connector): each punch item's record, its decisions and what each agent last said about it; `graph-memory` reads that record back for the agents.
- `read:app-user-token`, `read:app-system-token`: so SmartSnagFix Tally reads as the person who asked.
- A daily scheduled trigger (`hl-daily-nudge`): overdue items get a comment on their contractor's portal request, and each procedure page's status is checked against the field.
- A web trigger (`hl-whatsapp`) for WhatsApp updates from contractors. Off unless a Jira admin sets it up; every call must carry a signature made with the shared secret from Settings.
- Outside hosts, as listed on the [privacy page](https://smartsnagfix.told-you-so.workers.dev): the SmartSnagFix Worker on Cloudflare (it also answers for Tally and keeps reply text for 24 hours). Tally's reply is built by fixed rules; no AI model words it. The photo read goes through the same Worker (below). Room in 3D sends video frames to fal only with `ROOM_SCAN_VIDEO=on` and a fal key; it is off by default. WhatsApp (Meta, through a second Worker) is off unless set up. Because of the Worker, this version is not eligible for Runs on Atlassian.

### What leaves Atlassian

| Service | What is sent | Why | Kept | When |
|---|---|---|---|---|
| Cloudflare Workers AI (Google's open Gemma 4 model; Mistral Small 3.1 if Gemma is busy), through my Cloudflare Worker | A cropped photo around the spot you pointed at, a small copy of the full frame, your spoken words, the room name. Later rounds: your answers as text, no photo | Says what it sees, which trade, any hazard, and asks one question | Nothing about the photo is kept by the Worker; Cloudflare states zero data retention for this model; the answer is saved on the Jira item (`handoverlens.look`) | On every phone capture with a photo (turn it off with the Forge variable `PHOTO_LOOK=off`) |
| The same Worker, answering for Tally | The issue key; it reads `handoverlens.gate` or `handoverlens.look` with the asking user's token | Answers "what is missing" or "read the photo" | Reply text for 24 hours | When someone assigns or mentions Tally |
| fal.ai (Meta's VGGT), through the same Worker | 8 to 32 still frames from a room video | Builds a rough 3D room | A job ID for 24 hours | Off unless `ROOM_SCAN_VIDEO=on` and a fal key |

The photo read needs nothing from a site admin: the Worker uses the app owner's own Workers AI and Images bindings, with no key. It uses no new Forge scope: the capture trigger calls the existing remote with `invokeRemote`, and the answer comes back on the comment trigger (`avi:jira:commented:issue`, read with `read:jira-work`). The phone contract is in [docs/photo-look-contract.md](docs/photo-look-contract.md).

## Run it locally (no Atlassian site needed)

```bash
npm install && npm --prefix static/building install
npm test           # 2,050 unit tests, action evals included
npm run dev:ui     # http://127.0.0.1:5173/?mock (add &fresh&reset to start empty)
npm run e2e        # with dev:ui running: the Skyline journey, light and dark
npm run e2e:room3d      # Room in 3D: a starter room, pin, upload, a filmed scan, contractor view
node e2e/book.mjs       # your own building from the Skyline drawings, property book, CSV import, the gate
node e2e/property.mjs   # your own property: setup, a drawing, contractor, walk, rates, quick fix, verify
npm run e2e:k6          # k6 browser journeys and edge cases on the local preview
```

Always `npm run build:ui` before `forge deploy`: Forge ships `static/building/dist` as it is. More is in [DEPLOY.md](DEPLOY.md).

## Limitations

- All data is made up: the Skyline property, people, contractors, fixers, bills, rates and numbers. Repair prices are set at typical US levels so every screen agrees, but they are invented, and so is each BOQ. The photos in the app and in the video, and the voice in the video, are AI-generated. Procedures name public codes only (ANSI A118.10, ASTM D5957, NFPA 70, the International Plumbing Code); no code text is copied, and limits are illustrative.
- The 5% defect allowance is a default setting that each company changes to its own figure, not an industry number.
- Rule numbers come from statute mirrors (texas.public.law, california.public.law); the official legislature pages did not load for me. Information only, not legal advice.
- The photo read is a first read, never a diagnosis; a person confirms the trade. It uses Google's open Gemma 4 vision model (Apache 2.0) on Cloudflare Workers AI, with Mistral Small 3.1 (Apache 2.0) if Gemma is busy. No Claude or OpenAI model runs in the product. Rovo agents use the reading with Jira history; Rovo itself does not see the image.
- Setup can't create the owner request type through the API (it needs rights the app doesn't ask for); setup says how to add "Report a problem in my home" by hand in one minute.
- Crew and material allowances in the Skyline procedures are illustrative, not industry figures.
- Scale: the bill check reads one precomputed snapshot per work order, kept current on every write. A load test on made-up data (500 punch items, 300 schedule of values lines (the contract's priced list of work that each bill is measured against), a 150-line pay application, 90 days of headcounts) keeps each bill request under 20 store reads.
- SmartSnagFix claims no savings. Amounts come only from rates the customer enters; withheld is the amount an engineer has not accepted yet. Contractor records are counts from stored items. "Who can fix this" orders contractors by those counts and by distance; a person picks.
- The VP gadget shows one project today (Skyline, or your own property); more projects would show as more rows.
- Two people acting on the same step of the same item in the same second: the last write wins, both are kept in the audit trail, and the gate still checks the full chain before anything closes.

## Roadmap

- A pilot with one developer's site and costing team on a live handover.
- More procedure packs and states.
- Contractor records that follow a company across projects, and every project on the VP gadget at once.
- Procore and Fieldwire sync for teams that already track punch lists there.

## Credit

SmartSnagFix is inspired by [PunchWalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under
the MIT license. The idea of pointing a phone at a defect and saying what is wrong comes from PunchWalk. PunchWalk turns
a walk-through into a list and waits for a person; SmartSnagFix takes over from there inside Jira, with the gate, the
proven steps, the held money, the sign-off by someone else and the warranty year. It shares no code with PunchWalk.

ZIP code locations for "Who can fix this" come from the [US Census Bureau ZCTA Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html) (2026), a public domain work of the US government.

## License

Released under the MIT license, see [LICENSE](LICENSE).
