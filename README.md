# SmartSnagFix

**Jira refuses to close a punch item until the repair is proven, step by step, by someone who didn't do it.**

A Forge app on Jira, Confluence, Rovo and Jira Service Management, for Atlassian Codegeist 2026 (Apps for Specialized Industries, Best Agents).

**The problem.** On a building site the developer's engineers hand punch items to contractors in a spreadsheet and a chat group. A contractor writes "done", ticks the row, and bills five labourers for a job three did. The leak comes back, and nobody can prove what was done, by whom, or what it cost.

**How SmartSnagFix solves it.** Each punch item goes to the contractor who covers that unit and trade. A leak, a live electrical fault or a structural crack follows the builder's own Confluence repair procedure, step by step: a photo and reading for each step, and the crew and material used, checked against the allowance in the procedure. Someone who did none of the work signs it off. Jira's own Done transition refuses anything less, and Rovo tells you why, citing the procedure.

> **Rovo explains. The gate decides.**

*Why this exists:* SmartSnagFix is built by a former site civil engineer. On those sites, punch lists lived in Excel and chat groups, "done" was a tick, and the labour and material on a bill couldn't be checked.

![The SmartSnagFix panel on HL-10: an amber hold tag on the key, the sentence "Can't close HL-10: 1 of 8 steps left", one photo tile per step (seven proven, one amber for a claim waiting for an engineer), then step 6 with its stamped photo, who recorded it and its claim](docs/screenshots/11-claim-check.png)

| Jira refuses Done | Rovo says why, cited | A claim over the allowance waits for an engineer |
|---|---|---|
| ![Jira's transition fails: Can't close HL-3: 6 of 8 steps left](docs/screenshots/live-jira-refuses-hl3.jpg) | ![The SmartSnagFix agent lists each missing step with a link to the Confluence procedure](docs/screenshots/live-rovo-explains-hl3.jpg) | ![Step 6 claim: claimed 5 crew, procedure allows 2, +3 over, the muster and the count confirmed by QA, with Accept with reason and Send back](docs/screenshots/11b-claim-card.png) |

*The Jira and Rovo screenshots are from a real Jira Cloud site; the SmartSnagFix panel screenshots are the same screens in local preview. All data is fictional demo data; photos are labelled AI samples or illustrations.*

**Reading the panel.** Every punch item carries a **hold tag** on its key: amber with a lock while the gate holds it, green with a check once proven. Under it, the **gate** has one cell per procedure step (amber while held, red for a moment when Jira refuses, green when proven), and the step photos come straight after. Four words cover every state: Open, Being fixed, Ready to sign, Proven. Before signing, the signer sees a green strip of what the chain proves; the Confluence handover record opens with "Hold released. 8 of 8 steps proven. Signed by …".

![The refused moment on HL-3: the band turns red, the hold tag shows a cross, and a list says what the close needs and who acts on it: 6 steps need a photo (AquaSeal Contractors), sign-off by someone who recorded no step (QA or witness)](docs/screenshots/06c-panel-refused.png)

## Try it (about 3 minutes)

Needs an Atlassian Cloud site with Jira, Confluence and Rovo, and a Jira admin. Jira Service Management is optional (without it, contractors and owners need a Jira seat).

1. Install from the install link (in the submission). Open **Apps → SmartSnagFix** and press **Try the demo**: a 20-floor tower in Austin, Texas, with 20 punch items, the gate on Done and a contractor portal. It takes about a minute. A tip on that page says where to start.
2. Open **HL-3** and try to move it to **Done**. Jira refuses: "Can't close HL-3: 6 of 8 steps left." In the **SmartSnagFix** panel press **Ask SmartSnagFix**: Rovo lists each missing step, linked to the Confluence procedure page.
3. Open **HL-10**. Every step has a photo, but step 6 claims **5 crew against an allowance of 2** in the procedure, so Jira refuses Done again. Ask Rovo "Which claims are waiting for a check?", then accept the claim with a reason as the engineer. The item can now be signed.
4. On HL-3, open **Agents**, search "SmartSnagFix Auditor", press **Enable** once: it audits the chain and can't close anything.
5. In **Rovo**, pick **SmartSnagFix**, attach a photo of something in your room and ask "Who fixes this?".
6. **See the video's exact states.** In **SmartSnagFix setup** (Jira settings → Apps), the **Video story** buttons put HL-10 into each state shown in the demo video: just raised, plan approved with 2 steps in, all steps in with the claim waiting, and back to the normal demo.
7. **Set up my own property** (link at the bottom of the demo sidebar): one home, several homes, or a building, in two screens. Have a floor plan? Rovo can read it and propose the unit types and rooms; you check them and create.

## What it does

- **Proof before close.** A full procedure repair (leaks, live electrical faults, structural cracks, anything reopened) needs every step of the company's Confluence procedure: a photo, a reading for tests, a witness where the procedure says so. Jira's own Done transition runs the same check through a workflow validator, so nobody can skip it from the board, even on an issue created straight in Jira (the panel brings it into SmartSnagFix first). Step photos are taken in SmartSnagFix's camera, which stamps when they were taken: no time, a time ahead of the server, one before the item was raised or over 48 hours old is refused, and a photo can be used once on any item. With door codes on (on in the demo), the contractor enters the code inside the unit's door, so the step shows "door ✓". On a crew claim over the allowance, or one step in five picked at random, someone who did not record it confirms the crew they saw. Each step shows its proof, with the crew kept apart by source: "photo in app · time from the phone · 2:14 PM · door ✓ · claimed 5 · muster 3 · confirmed by QA 3" (or "time from the photo" when the server reads the photo's own EXIF time). The contractor's number is only ever "claimed".
- **Claimed vs proven.** A procedure step can carry a crew allowance and a material allowance (e.g. "Membrane <= 1.5 gal"). The contractor can't save that step without saying how many people and how much material it took. Over the allowance, the photo still counts but the step waits for an engineer, never the person who recorded it, to accept with a reason or send it back. Plain arithmetic against the procedure, nothing guessed from photos. Owners never see claims. The **Bill check** (dashboard **Bills** tab, where the approver opens) lists, per contractor work order, the crew and material claimed, allowed and accepted, priced with **your own rates** on the work order: labour per person-day, material per unit (Membrane per gal). Every step records its date, and the developer's site engineer counts each contractor's crew on site once a day (**crew muster**, one card per contractor on the **Site** tab, big minus and plus, one Save, an optional crew photo shown on the bill check day; names typed once become the work order's roster, so the next day each name is one tap and the bill says "3 named"): labour for a day is the lower of the crew claimed on that day's steps and the crew counted, and within the allowance unless an engineer accepted the extra. A day with steps but no muster is not certified, and says so. In the demo, HL-10 step 6 reads: claimed 5 · seen on site 3 · procedure allows 2. Totals first (Claimed, Certified, Withheld), then only the rows withheld or waiting; rows certified in full fold into one line ("7 rows certified in full · Show"), with a CSV. The billing engineer then imports the contractor's own **running bill** (CSV, with a column mapping; save as CSV from Excel) and SmartSnagFix reconciles every line: labour against person-days certified from the muster, material against accepted quantities, punch item lines against the item's state. Each line shows billed, proven, certifiable and why the rest is held ("2 not seen on site", "step not verified"). The engineer certifies the sheet (an approver or Jira admin, never the contractor); a line certified above the recommendation needs a reason, and the certified sheet is read only, with a CSV and a Confluence page ("RA-1 certification · AquaSeal Contractors WO-113"). The demo's RA-1 is a fictional sample: Billed $2,754 · Certifiable $1,144 · Hold $1,610. A claim with no rate says "no rate" and stays out of the totals; the demo's rates are fictional and labelled.
- **The running bill, as a costing engineer checks it.** A contractor's bill has two parts: BOQ quantities and labour. A BOQ line is certifiable only up to the quantity whose inspection steps are signed in SmartSnagFix (the site engineer's measured quantity wins over the contractor's). A labour line, tied to its BOQ item, is certifiable only up to the lowest of: person-days billed, crew the site engineer counted on site that day, and what the quantity done justifies at your own productivity norm. Each held amount says why ("80 sq ft not inspected", "3 person-days not seen on site"). A measure can name the plan area it covers, and the same unit, room, BOQ item and area is counted once, across punch items and bills ("40 sq ft already counted on RA-2"). Each sheet is a running account: previous certified, this bill and to date per BOQ item, the BOQ balance, and your retention % held from this bill. The costing engineer certifies; the sheet freezes and is written to Confluence. Rates and norms are yours; the demo's are fictional.
- **Contractor records.** Per contractor and trade, counted from stored items: closed, comebacks (counted against whoever fixed the original), claims over allowance and what the engineer decided, withheld amount, median days to close. Under five closed items it shows counts ("1 of 3"), not percentages. On the dashboard's Overview tab, when QA picks a contractor, on the bill check, and from Rovo.
- **Separation of duties, on the server.** Nobody confirms their own cause, approves their own plan, witnesses their own step, checks their own fix or reviews their own claim. In demo mode one person plays every role: the real refusal shows first, then a labelled, logged "Demo only" button.
- **Rovo explains, never decides.** The SmartSnagFix agent explains blocks with citations, proposes fix plans from the procedure (an engineer approves), lists claims waiting for a check, reads a room photo ("Who fixes this?"), and drafts who pays from the confirmed cause. The **SmartSnagFix Auditor** (`remote-agent/`, `rovo:agentConnector`) can be assigned a work item and audits its chain, claims included. Neither can accept, sign or close anything.
- **Contractors and owners in the portal, no Jira licence.** Contractors get one step per screen on a phone: photo, reading, crew and material if the procedure asks, save. Owners report a problem in their home, get a comment at each change, and are asked **Is it fixed?** at the end; "No" opens a linked comeback item.
- **Routing and deadlines.** A contractor covers trades and an area; a new item goes to the narrowest match. Before handover, items are due by the unit's handover date. After handover the **state's clocks start only when the formal written notice is recorded** (Texas Prop. Code §27.004; California Civ. Code §913/916/917). Information only, not legal advice.
- **Set up anything, from one flat to a developer's towers,** in two screens: units, rooms and common areas, the Jira project with the gate on Done, the contractor portal, and five starter repair procedures in Confluence.

**Also built:** a quick-fix lane (one after photo, checked by someone else) for paint and trim; **Teamwork Graph** suggestions for an independent checker; Rovo drafting a cited Local rules page for another state or country (India's RERA s.14(3) is the worked example), applied only after a person approves it; a handover record page in Confluence; an **Android capture app** (`android/`): unit and room from your property, photo, tap the spot, say what's wrong.

**Room in 3D (step 1):** the punch item gets a 3D room with a red pin where the problem is. Upload a .glb or .ply from a free scanner app such as Scaniverse (up to 3.5 MB), or send it from the SmartSnagFix Scan iPhone app below. Every file's header is checked before anything draws it. An optional video route is off by default because it uses a paid outside model: with the Forge variable `ROOM_SCAN_VIDEO=on`, the browser reads about 24 still frames (518 px JPEG) from a 10 second video; only those frames leave Atlassian, never the video. They go through the SmartSnagFix Worker to Meta's VGGT model on fal (a daily cap), which keeps its result at an unlisted link; the 3D file comes back as an attachment on the Jira work item, so Jira's permissions apply. VGGT has no true scale, so SmartSnagFix makes no measurements from it. With a LiDAR iPhone, the **SmartSnagFix Scan** app (built on Wes Bos's MIT-licensed [3D Model Anything](https://github.com/wesbos/3d-model-anything)) attaches the room's mesh and its Apple RoomPlan layout to the punch item and sets the `handoverlens.roomscan` issue property; the panel adopts it only if both files are on that item, sent by QA or the approver, within the size cap, really glTF and a valid layout, and labels it "iPhone LiDAR scan". A room with a layout opens as a **Dollhouse** (walls from RoomPlan, the walls facing you cut low, doors and windows as gaps, furniture as soft boxes), with **Scan** one tap away; the pin sits in the same spot in both. The demo's HL-10 shows a generated room with a matching layout, labelled "Sample 3D room". To switch the video route on: `forge variables set ROOM_SCAN_VIDEO on`, and the owner of the Worker sets the fal key once with `cd remote-agent && npx wrangler secret put FAL_KEY`. Without them, "Scan the room" is not shown; uploads and the iPhone app still work.

## Permissions, and why

- `read/write:jira-work`, `read:jira-user`: punch items, transitions, the gate snapshot.
- Confluence page, space and search scopes: read procedures, write handover records, starter procedures and Local rules pages.
- `manage:jira-configuration`, `write:confluence-space`: used **only** by setup, after a server-side Jira admin check, to create the project, the gated workflow and the procedures space.
- `read/write:servicedesk-request`: the contractor and owner portal requests and their status comments.
- `write:project.property:jira`: publishes the property's units for the Android app.
- `read:graph:user:atlassian`, `read:graph:team:atlassian`: Teamwork Graph (Preview, read-only, as the user) to suggest an independent checker.
- `read:app-user-token`, `read:app-system-token`: so the SmartSnagFix Auditor reads as the person who asked.
- One outside host: the SmartSnagFix Worker (the Auditor, and Room in 3D, which passes video frames on to fal). Because of it, this version is not eligible for Runs on Atlassian.

## Run it locally (no Atlassian site needed)

```bash
npm install && npm --prefix static/building install
npm test           # 438 unit tests: gate, claims, proof, rates, BOQ and labour, crew musters, running bills, contractor records, scale (500 items), lanes, duties, rules and clocks, property setup, drawings, routing, owners, portal, security
npm run dev:ui     # http://127.0.0.1:5173/?mock (add &fresh&reset to start empty)
npm run e2e        # with dev:ui running: the demo journey (153 checks)
npm run e2e:room3d      # Room in 3D: sample room, pin, upload, a filmed scan, contractor view
node e2e/property.mjs   # your own property: setup, a drawing, contractor, walk, rates, quick fix, verify, assign with records, no demo aids on a real property (46 checks)
```

Always `npm run build:ui` before `forge deploy`: Forge ships `static/building/dist` as it is. More: [DEPLOY.md](DEPLOY.md).

## Honest notes

- All demo data is fictional: DemoDev, DemoDev Skyline and its contractors are made up. Procedures name public codes only (ANSI A118.10, ASTM D5957, NFPA 70, the International Plumbing Code); no code text is copied, and limits are illustrative.
- Rule numbers come from statute mirrors (texas.public.law, california.public.law); the official legislature pages did not load for us. Information only, not legal advice.
- Rovo's read of a photo is a suggestion, never a diagnosis; a person confirms the trade.
- Setup can't create the owner request type through the API (it needs rights the app doesn't ask for); setup says how to add "Report a problem in my home" by hand in one minute.
- Crew and material allowances in the demo procedures are illustrative, not industry figures.
- Scale: the bill check reads one precomputed snapshot per work order, kept current on every write, with a Recalculate fallback. A load test on fictional data (500 punch items, 300 BOQ lines, a 150-line bill, 90 days of musters) keeps each bill request under 20 store reads; it ran about 9,000 before.
- SmartSnagFix claims no savings. Amounts come only from rates the customer enters; withheld is what an engineer has not accepted yet, not a saving. Contractor records are counts from stored items, never a ranking.

## Credit

The idea comes from [Punchwalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under the MIT licence. SmartSnagFix is a fresh TypeScript rebuild for Atlassian Forge and shares no code with it.

## Licence

MIT. See [LICENSE](LICENSE).
