# SmartSnagFix

**Jira refuses to close a punch item until the repair is proven, step by step, by someone who didn't do it.**

A Forge app for Atlassian Codegeist 2026 (Apps for Specialized Industries, Rovo bonus prize). Its modules are in Jira, Rovo, Jira Service Management and Confluence (a byline on each procedure page). Teamwork Graph holds each punch item's record through a Forge connector, and the agents read it back as their memory. **Needs Jira, Confluence and Rovo** (Jira Service Management is optional).

**The problem.** Before a building is handed over, every defect on the punch list has to be fixed. A leak behind the shower wall gets retiled, and the contractor closes it with one photo of new tile. Nobody saw the pipe, the membrane or the water test behind it. The bill is paid and the retainage released. Six months into the warranty, the stain is back on the ceiling below, and the engineer, the contractor and the owner argue about what was done and who pays. Those repairs add up: US new home builders paid [$955 million in warranty claims in 2022](https://warrantyweek.com/archive/ww20230504.html).

**Where it comes in.** The last stretch of a building, where work is proven, paid and handed over:

```
Structure -> Finishes -> Substantial completion -> PUNCH WALK -> REPAIRS -> FINAL PAY APP -> HANDOVER -> WARRANTY YEAR
                                                   |<------------------------ SmartSnagFix ------------------------>|
```

**Who it is for.** The QA engineer and the costing engineer at a US multifamily developer or general contractor.

**What is different.** Punch list tools such as Procore and Fieldwire record who signed an item off. In our reading of their public docs, they do not stop the system of record from closing the item until the company's own procedure is proven, and they do not check a crew claim against a counted headcount before the bill is paid. SmartSnagFix puts the claimed crew next to the headcount counted on site that day and the allowance in the procedure, and an engineer accepts or rejects the claim with a reason before the item can close or the bill is paid.

**How SmartSnagFix solves it.** Each punch item goes to the contractor who covers that unit and trade. A leak, a live electrical fault or a structural crack follows the builder's own Confluence repair procedure, step by step: a photo and reading for each step, and the crew and material used, checked against the allowance in the procedure. Someone who did none of the work signs it off. Jira's own Done transition refuses anything less, and Rovo tells you why, citing the procedure.

**What changes.** The QA engineer signs only what was proven. The costing engineer pays only for proven work, and holds the rest. The owner gets a repair that stays fixed. When it does come back, the company's own procedure gets better: the comeback counts against the contractor who fixed it, and the procedure page in Confluence says which step keeps failing.

> **Rovo explains, the gate holds, and a person signs.**

*Why this exists:* SmartSnagFix is built by a former costing engineer at a large residential builder, now a software engineer. Contractor bills arrived with a crew count and a "done", the punch list lived in Excel and chat groups, and the labor and material on a bill couldn't be checked against what was proven.

![Live on a Jira Cloud site, production install: the SmartSnagFix panel on HL-37 (the HL-10 demo item) says "Can't close HL-37: 1 claim to check." above one AI sample photo per step, then step 6 with its stamped photo and three bars: Claimed 5 crew (3 over), Seen on site 3 crew (confirmed by QA), Allowed 2 crew](docs/screenshots/live-claim-bars.jpg)

| Jira refuses Done | Rovo says why, cited | Every agent call is logged |
|---|---|---|
| ![Live on a Jira Cloud site, production install: Jira's transition fails on HL-30 (the HL-3 demo item) with "Can't close HL-30: 6 of 8 steps left", next to the SmartSnagFix panel showing two proven steps and six locked](docs/screenshots/live-jira-refuses.jpg) | ![Live on a Jira Cloud site, production install: asked "Why can't HL-30 close?", the SmartSnagFix agent in Rovo lists each missing step with a link to the Confluence procedure and ends "Waiting on AquaSeal Contractors: record step 3."](docs/screenshots/live-rovo-explains.jpg) | ![Live on a Jira Cloud site, production install: the Agent activity tab on the SmartSnagFix app page lists each Rovo call, here explain-block on HL-30 with the procedure step it cited](docs/screenshots/live-agent-activity.jpg) |

*The four screenshots above are from a live Jira Cloud site with the production install. Demo keys there start at HL-30, so HL-30 is the HL-3 item and HL-37 is the HL-10 item in the steps below. The refused panel just below is the same screen in local preview. All data is fictional demo data, and demo photos are AI-generated (the app shows no labels for this; drawings say "Illustration").*

**Reading the panel.** Every punch item carries a **hold tag** on its key: amber with a lock while the gate holds it, green with a check once proven. Under it, the **gate** has one cell per procedure step (amber while held, red for a moment when Jira refuses, green when proven), and the step photos come straight after. A punch item is always in one of four states: Open, Being fixed, Ready to sign or Proven (a report that turns out not to be a defect says No defect). Before signing, the signer sees a Ready to sign card listing what the chain proves; the Confluence handover record opens with "Proven and closed, <date>. 8 of 8 steps proven. Signed by …".

![The refused moment on HL-3: the band turns red, the hold tag shows a cross, and a list says what the close needs and who acts on it: 6 steps need a photo (AquaSeal Contractors), sign-off by someone who recorded no step (site engineer)](docs/screenshots/06c-panel-refused.png)

## Try it (about 15 minutes)

Needs an Atlassian Cloud site with Jira, Confluence and Rovo, installed by an organization admin, because of the Teamwork Graph scopes (Codegeist judge sites have Rovo). Step 1 and the refusals in steps 2 and 3 work on Jira alone; every Rovo answer needs Rovo, and the Confluence parts (procedure links, property book) need Confluence. Without them the panel says so: "Rule check, no AI" and "not linked". Jira Service Management is optional (without it, contractors and owners need a Jira seat).

1. Install from the install link (in the submission). In the install dialog, **tick Confluence** as well as Jira. A brand new site first shows Atlassian's own welcome screens (a welcome dialog, a cookie banner, "What kind of work do you do?"); they are Jira's, not the app's, so answer or close them. Open **Apps**, then **SmartSnagFix**, and press **Try the demo**: a 20-floor tower in Austin, Texas, with 27 punch items, the gate on Done and a contractor portal. While it loads, the line under the button says what it is doing ("Creating the Jira project", "Creating 27 punch items: 10 of 27", "Building the fix chains: 12 of 27"); on a brand new site that takes a few minutes. If anything fails, press **Try the demo** again: it carries on where it stopped and never makes an item twice. You can also open **Jira settings → Apps → SmartSnagFix setup** and press **Run setup again**.
2. Open the Jira work item **HL-3** (search HL-3, or open it from the HL board), not the side panel in the app, and try to move it to **Done**. Jira refuses: "Can't close HL-3: 6 of 8 steps left." To see why, open **SmartSnagFix** in the right column under Details: it is on every punch item, with the item's status beside it. For a wider view, press the apps icon under the work item title and pick **SmartSnagFix**. Press **Ask SmartSnagFix**. Rovo lists each missing step, linked to the Confluence procedure page.
3. Open **HL-10**. Every step has a photo, but step 6 claims **5 crew against an allowance of 2** in the procedure, so Jira refuses Done again. In **Ask Rovo**, pick **SmartSnagFix Penn** from the agent list and ask "Which claims are waiting for a check?", then accept the claim with a reason in the panel. On the demo you act as QA from the start, and QA may check a claim. (The "Demo: acting as" label at the top of the panel is a demo aid so one person can play every role; you do not need it here, and on your own property each person acts in their own role.) The item can now be signed.
4. On HL-3, press the **Agents** button on the work item, search "SmartSnagFix Tally", press **Enable** if Jira asks: it lists what the chain is missing, built by fixed rules with no AI model, and can't close anything. (Agents in Jira needs a paid Jira plan with Rovo.)
5. In **Rovo**, pick **SmartSnagFix Penn**, attach a photo of something in your room and ask "Who fixes this?".
6. **Set up my own property** (link at the bottom of the demo sidebar). This puts the demo away: HL-3 and the other demo items keep refusing Done, with a note to press **Bring the demo back** in **Settings**, which forgets your property and loads the demo again on the same items. Pick **A building**, type a name, **Next**, **Use sample drawings**, **Next** to see the rooms placed, and **Create**. Your property gets its own Confluence space. Open the **Property book** pages in a new tab (so the ready screen stays), then in **Rovo** pick **SmartSnagFix Penn** and ask "What rooms does unit 101 have?". To import a punch list, press **Import a CSV** on the ready screen, or any time open **Settings → Punch items**; press **Download a sample file**, then **Pick a CSV file**, choose it and press **Import**. Try to move one of the new items to **Done**.
7. **The owner's view.** On the demo, open the **Demo: acting as** menu and pick the owner of **Unit 0504** (on a fresh site and on one an older seed loaded). Its proven repair shows before and after photos, the steps done, and **Is it fixed?**; units still being fixed (such as 1204) show the steps done instead, so the question waits until the repair is proven.
8. **The VP's Rework lens.** As the VP, the line under the headline names the step most comebacks fail at. **Ask Rovo now: why does step 8 come back?** opens the SmartSnagFix agent in Rovo and sends the question at once (Forge's `rovo.open` has no draft mode), so one Rovo call runs when you press it.
9. **The phone pages.** A homeowner's page needs no account: open https://handoverlens-auditor.told-you-so.workers.dev on a phone, point at a problem, hold the button and say what is wrong, then type a ZIP code to see fixers near it. The crew's Android app (SmartSnagFix Capture) is in `android/` and signs in with the person's Atlassian account. The VP's numbers also come as a Jira dashboard gadget, **SmartSnagFix for the VP**.
10. **The agents by name.** In Rovo's agent list: **SmartSnagFix** (Penn: plans, claims, who fixes this), **SmartSnagFix Janus** (why an item can't close), **SmartSnagFix Iris** (what the photo and video check saw), **SmartSnagFix Portia** (compares contract terms with the rule they cite; information only), **SmartSnagFix Vera** (keeps each procedure page's status in Confluence), and **SmartSnagFix Tally** (assigned to a work item in Jira). Each can open the matching screen on the SmartSnagFix page you have open.

## What it does

**The agents, and what makes each possible.** Agents explain, plan and move your screen; people approve, sign and pay.

| Agent (in Rovo) | What it does | Built on |
|---|---|---|
| SmartSnagFix Penn | Plans a repair from the procedure, citing each step; lists claims; finds who can fix it | Rovo, Confluence |
| SmartSnagFix Janus | Says why Jira refused Done and moves your screen to the item | Rovo, Jira, Forge Realtime |
| SmartSnagFix Iris | Says what the AI photo and video check saw (Gemma 4 on Cloudflare Workers AI) | Rovo |
| SmartSnagFix Portia | Compares contract terms and settings with the rule they cite, for a person to review (information only) | Rovo, Confluence rule pages |
| SmartSnagFix Vera | Keeps each procedure page's status in Confluence true to the field, by fixed rules | Rovo, Confluence |
| SmartSnagFix Tally | Assigned to a work item in Jira, lists what the chain still needs | Rovo agent connector, Jira |

Each item's record, its decisions and what each agent last said go into Teamwork Graph through a Forge connector, and the agents read it back as their memory.
Every step of the company's Confluence procedure needs its proof (a stamped photo, a reading, and a video check on the critical steps), and Jira's own Done transition refuses anything less. On a critical step the contractor sends a 30 second video and says what he did; the AI check marks it Green or Suspicious, and the site engineer approves, visits within 24 hours or rejects. Crew and material claims are checked against the procedure's allowance and the daily headcount, and the contractor's pay application is checked line by line against what was proven, priced only at your rates. Nobody approves or signs their own work, and the server enforces that. In a repair, Jira moves twice: to In Progress when an engineer approves the plan, and to Done when someone who did none of the work signs; the steps in between show in the SmartSnagFix panel. Rovo finds the procedure, explains, drafts and suggests who can fix an item, but never decides, and never sees the step photos: rules check those (the in-app time stamp, the capture time, a reuse fingerprint and the door code). Contractors and owners use a phone portal with no Jira license: one step per screen, and "Is it fixed?" at the end. Rules read each owner report (the unit, the trade, urgent words) and a QA person accepts or rejects it; no agent sorts them. When the same step keeps failing (3 comebacks at one step in 90 days, grouped by rules), Rovo drafts a stricter step for the company's Confluence procedure, citing each comeback; a different approver accepts it, a new page version is written, and Jira then refuses Done on new items without that step. Each procedure page in Confluence shows the items fixed with it and which came back, and its status says whether the field proves it: Proven in the field, Needs review (3 comebacks at one step), or Edited, unapproved when someone changes it outside that approval. A daily check sets that status by the same fixed rules; SmartSnagFix Vera runs it on request and explains it, and never edits a step.

Details, including Room in 3D, the iPhone scan app, routing and legal clocks: [docs/FEATURES.md](docs/FEATURES.md).

## Permissions, and why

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
- Outside hosts, as listed on the [privacy page](https://smartsnagfix.told-you-so.workers.dev): the SmartSnagFix Worker on Cloudflare (the Auditor; it keeps reply text for 24 hours). The Auditor's reply is built by fixed rules; no AI model words it. The photo read goes through the same Worker (see below). Room in 3D sends video frames to fal only with `ROOM_SCAN_VIDEO=on` and a fal key; it is off by default. WhatsApp (Meta, through a second Worker) is off unless set up. Because of the Worker, this version is not eligible for Runs on Atlassian.

### What leaves Atlassian

| Service | What is sent | Why | Kept | When |
|---|---|---|---|---|
| Cloudflare Workers AI (Google's open Gemma 4 model; Mistral Small 3.1 if Gemma is busy), through our Worker "SmartSnagFix Auditor" | A cropped photo around the spot you pointed at, a small copy of the full frame, your spoken words, the room name. Later rounds: your answers as text, no photo | Says what it sees, which trade, any hazard, and asks one question | Nothing about the photo is kept by the Worker; Cloudflare states zero data retention for this model; the answer is saved on the Jira item (`handoverlens.look`) | On every phone capture with a photo (turn it off with the Forge variable `PHOTO_LOOK=off`) |
| The same Worker (the Auditor) | The issue key; it reads `handoverlens.gate` or `handoverlens.look` with the asking user's token | Answers "what is missing" or "read the photo" | Reply text for 24 hours | When someone assigns or mentions the Auditor |
| fal.ai (Meta's VGGT), through the same Worker | 8 to 32 still frames from a room video | Builds a rough 3D room | A job ID for 24 hours | Off unless `ROOM_SCAN_VIDEO=on` and a fal key |

The photo read needs nothing from a site admin: the Worker uses the app owner's own Workers AI and Images bindings, with no key. It uses no new Forge scope: the capture trigger calls the existing remote with `invokeRemote`, and the answer comes back on the comment trigger (`avi:jira:commented:issue`, read with `read:jira-work`). The phone contract is in [docs/photo-look-contract.md](docs/photo-look-contract.md).

## Run it locally (no Atlassian site needed)

```bash
npm install && npm --prefix static/building install
npm test           # 1,885 unit tests, action evals included: gate, claims, proof, rates, schedule of values and labor, daily headcounts, pay applications, materials, who can fix this, contractor records, scale (500 items), lanes, duties, rules and clocks, property setup, routing, owners, portal, security
npm run dev:ui     # http://127.0.0.1:5173/?mock (add &fresh&reset to start empty)
npm run e2e        # with dev:ui running: the demo journey, light and dark (322 checks)
npm run e2e:room3d      # Room in 3D: sample room, pin, upload, a filmed scan, contractor view (29 checks)
node e2e/book.mjs       # your own building from sample drawings: place rooms, property book, Rovo answer, CSV import, gate, the demo put away and brought back (42 checks)
node e2e/property.mjs   # your own property: setup, a drawing, contractor, walk, rates, quick fix, verify, assign with records, no demo aids on your own property, a site without Confluence (60 checks)
npm run e2e:k6          # k6 browser journeys and edge cases on the local preview (331 checks: journeys 17, edges 43, features 157, feature edges 114)
```

`npm run evals` runs fixed inputs through all 34 Rovo actions (refusals, citations, caller from context); what they check and the results: [docs/EVALS.md](docs/EVALS.md).

Always `npm run build:ui` before `forge deploy`: Forge ships `static/building/dist` as it is. More: [DEPLOY.md](DEPLOY.md).

## Honest notes

- All demo data is made up: the DemoDev property, people, contractors, fixers, bills, rates and numbers. Demo photos are AI-generated. The app carries no labels for this; this README is where it is said. Procedures name public codes only (ANSI A118.10, ASTM D5957, NFPA 70, the International Plumbing Code); no code text is copied, and limits are illustrative.
- Rule numbers come from statute mirrors (texas.public.law, california.public.law); the official legislature pages did not load for us. Information only, not legal advice.
- Rovo's read of a photo is a suggestion, never a diagnosis; a person confirms the trade.
- Photo reading uses Google's open Gemma 4 vision model (Apache 2.0) on Cloudflare Workers AI, called from our Forge remote; Mistral Small 3.1 (Apache 2.0) answers if Gemma is busy. No Claude or OpenAI model runs in the product. Rovo agents use the reading with Jira history; Rovo itself does not see the image.
- Setup can't create the owner request type through the API (it needs rights the app doesn't ask for); setup says how to add "Report a problem in my home" by hand in one minute.
- Crew and material allowances in the demo procedures are illustrative, not industry figures.
- Scale: the bill check reads one precomputed snapshot per work order, kept current on every write, with a Recalculate fallback. A load test on fictional data (500 punch items, 300 schedule of values lines, a 150-line pay application, 90 days of headcounts) keeps each bill request under 20 store reads (8 for the bill check in the last run of `tests/scale.test.ts`); a full recalculation, the fallback that reads everything, takes 3,025.
- SmartSnagFix claims no savings. Amounts come only from rates the customer enters; withheld is the amount an engineer has not accepted yet, and SmartSnagFix does not count it as a saving. Contractor records are counts from stored items. "Who can fix this" orders contractors by those counts and by distance; a person picks.

## Credit

The idea comes from [Punchwalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under the MIT license. SmartSnagFix is a fresh TypeScript rebuild for Atlassian Forge and shares no code with it.

ZIP code locations for "Who can fix this" come from the [US Census Bureau ZCTA Gazetteer](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html) (2026), a public domain work of the US government.

## License

MIT. See [LICENSE](LICENSE).
