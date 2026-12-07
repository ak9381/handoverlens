# HandoverLens

**Jira refuses to close a punch item until the repair is proven, by someone who didn't do it, inside the deadlines your state's law sets.**

A Forge app on Jira, Confluence, Rovo and Jira Service Management, for Atlassian Codegeist 2026 (Apps for Specialized Industries, Best Agents).

**The problem.** A homeowner reports a leak. The contractor "fixes" it with one after-photo, it comes back, and nobody can prove what was done, by when, or who pays.

**How HandoverLens solves it.** Each punch item is routed to the contractor who covers that unit and trade. Small items need an after photo that someone else checks. Leaks, live electrical faults and structural cracks follow the builder's own Confluence repair procedure, step by step, with photos and readings, witnessed and signed by someone who did none of the work. Jira's own Done transition refuses anything less.

> **The agent can't close it. The procedure does.**

## Try it (about 3 minutes)

Needs an Atlassian Cloud site with Jira, Confluence and Rovo. Jira Service Management is optional (without it, contractors and owners need a Jira seat). Be a Jira admin.

1. Install from the install link. Open **Apps → HandoverLens** and press **Try the demo**: a 20-floor tower in Austin, Texas, with 20 punch items, the gated workflow on Done and a contractor portal.
2. Open **HL-3** and try to move it to **Done**. Jira refuses: "Can't close HL-3: 6 steps not recorded, 4 before closing." The **HandoverLens** panel shows the same list, each step cited to the Confluence procedure, and the Texas deadline: "Repair offer due … · next: inspect the claimed defect by … (Tex. Prop. Code §27.004(a))".
3. In **Rovo**, pick **HandoverLens**, attach a photo of something in your room and ask "Who fixes this?".
4. On HL-3, open **Agents**, search "Chain Auditor", press **Enable** once, and it lists what's missing.
5. **Set up my own property** (link at the bottom of the demo sidebar): one home, several homes, or a building, in two screens. No drawings needed.

## What it does

- **Set up anything, from one flat to a developer's towers.** Pick one home, several homes or a building, type a few numbers (or upload the unit list with owners and handover dates), and HandoverLens creates the units, rooms and common areas, the Jira project with the gate on Done, the contractor portal, and five starter repair procedures in Confluence.
- **Contractors and routing.** A contractor covers trades and an area (the whole property, floors, or units). A new item goes to the narrowest match; if nobody covers it, it waits for QA to pick one.
- **Walk and raise.** Tap a room, take a photo, a few words, trade, **Raise · next**. The room stays picked.
- **Two lanes.** A **quick fix** (paint, trim, a chipped tile) needs one after photo, checked by someone else. A **proven repair** (leaks, live electrical faults, structural cracks, anything reopened) needs every step of the company's procedure. A quick fix sent back becomes a proven repair when a procedure exists.
- **Separation of duties, on the server.** Nobody confirms their own cause, approves their own plan, witnesses their own step or checks their own fix. **Teamwork Graph** suggests teammates who did none of the work; Jira's project members are the fallback. In demo mode one person plays every role: the real refusal shows first, then a labelled, logged "Demo only" button.
- **Deadlines from cited rules, not guesses.** Before handover, items are due by the unit's handover date. After handover, an owner's report gets the builder's own service target. The **state's clocks start only when the formal written notice is recorded** (Texas: inspect within 35 days, written offer within 60, Prop. Code §27.004; California: 14/14/30, Civ. Code §913/916/917; India: RERA s.14(3), 30 days within five years). Other places: Rovo drafts a Local rules page in Confluence with a source for every value, and nothing applies until a person approves it. Information only, not legal advice.
- **Contractors in the portal, no Jira licence.** One step per screen on a phone: photo, reading if it's a test, save. **Not our work** sends it back to QA; **Need access** asks the owner.
- **Owners in the portal, no Jira licence.** "Report a problem in my home" becomes a punch item waiting for QA, matched to the unit by the owner's email or unit number (or the owner is asked). Every status change is posted on their request, so JSM emails them. When it's verified they're asked **Is it fixed?**; "No" opens a linked comeback item as a proven repair.
- **Android capture app** (`android/`). Sign in with your site, email and API token; pick a unit and room from your property; photo, tap where the problem is, say or type what's wrong.
- **Rovo.** The HandoverLens agent explains blocks with citations, proposes fix plans from the procedure, reads a room photo ("Who fixes this?"), and drafts local rules. The **Chain Auditor** (`remote-agent/`, `rovo:agentConnector`) can be assigned a work item and lists what's missing.

## Permissions, and why

- `read/write:jira-work`, `read:jira-user`: punch items, transitions, the gate snapshot.
- Confluence page, space and search scopes: read procedures, write handover records, starter procedures and Local rules pages.
- `manage:jira-configuration`, `write:confluence-space`: used **only** by setup, after a server-side Jira admin check, to create the project, the gated workflow and the procedures space.
- `read/write:servicedesk-request`: the contractor and owner portal requests and their status comments.
- `write:project.property:jira`: publishes the property's units for the Android app.
- `read:graph:user:atlassian`, `read:graph:team:atlassian`: Teamwork Graph (Preview, read-only, as the user) to suggest an independent checker.
- `read:app-user-token`, `read:app-system-token`: so the Chain Auditor reads as the person who asked.
- One outside host: the Chain Auditor's Cloudflare Worker. Because of it, this version is not eligible for Runs on Atlassian.

## Run it locally (no Atlassian site needed)

```bash
npm install && npm --prefix static/building install
npm test           # 116 unit tests: gate, lanes, duties, rules and clocks, property setup, routing, owners, portal, security
npm run dev:ui     # http://127.0.0.1:5173/?mock (add &fresh&reset to start empty)
npm run e2e        # with dev:ui running: the demo journey (70 checks)
node e2e/property.mjs   # your own property: setup, contractor, walk, quick fix, verify (14 checks)
```

Always `npm run build:ui` before `forge deploy`: Forge ships `static/building/dist` as it is. More: [DEPLOY.md](DEPLOY.md).

## Honest notes

- All demo data is fictional: DemoDev, DemoDev Skyline and its contractors are made up. Procedures name public codes only (ANSI A118.10, ASTM D5957, NFPA 70, the International Plumbing Code); no code text is copied, and limits are illustrative.
- Rule numbers come from statute mirrors (texas.public.law, california.public.law); the official legislature pages did not load for us. Information only, not legal advice.
- Rovo's read of a photo is a suggestion, never a diagnosis; a person confirms the trade.
- Setup can't create the owner request type through the API (it needs rights the app doesn't ask for); setup says how to add "Report a problem in my home" by hand in one minute.
- No prices, savings or comeback rates are claimed. Contractor scorecards and comeback rates are on the roadmap.

## Credit

The idea comes from [Punchwalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under the MIT licence. HandoverLens is a fresh TypeScript rebuild for Atlassian Forge and shares no code with it.

## Licence

MIT. See [LICENSE](LICENSE).
