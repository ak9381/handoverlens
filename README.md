# Holdpoint

**Jira refuses to close a punch item until the repair is proven, by someone who didn't do it, inside the deadlines your state's law sets.**

A Forge app on Jira, Confluence, Rovo and Jira Service Management, for Atlassian Codegeist 2026 (Apps for Specialized Industries, Best Agents).

**The problem.** On a building site the developer's engineers hand punch items to contractors in a spreadsheet and a chat group. A contractor writes "done", ticks the row, and bills five labourers for a job three did. The leak comes back, and nobody can prove what was done, by whom, or what it cost.

**How Holdpoint solves it.** Each punch item goes to the contractor who covers that unit and trade. A leak, a live electrical fault or a structural crack follows the builder's own Confluence repair procedure, step by step: a photo and reading for each step, and the crew and material used, checked against the allowance in the procedure. Someone who did none of the work signs it off. Jira's own Done transition refuses anything less.

> **Rovo explains. The gate decides.**

*Why this exists:* Holdpoint is built by a former site civil engineer. On those sites, punch lists lived in Excel and chat groups, "done" was a tick, and the labour and material on a bill couldn't be checked.

## Try it (about 3 minutes)

Needs an Atlassian Cloud site with Jira, Confluence and Rovo. Jira Service Management is optional (without it, contractors and owners need a Jira seat). Be a Jira admin.

1. Install from the install link. Open **Apps → Holdpoint** and press **Try the demo**: a 20-floor tower in Austin, Texas, with 20 punch items, the gated workflow on Done and a contractor portal.
2. Open **HL-3** and try to move it to **Done**. Jira refuses: "Can't close HL-3: 6 of 8 steps left." The **Holdpoint** panel shows the same list, each step cited to the Confluence procedure, and the Texas deadline: "Repair offer due … · next: inspect the claimed defect by … (Tex. Prop. Code §27.004(a))".
3. Open **HL-10**. Every step has a photo, but step 6 claims **5 crew against an allowance of 2** from the procedure. Jira refuses Done until an engineer (not the contractor) accepts the claim with a reason or sends it back. Accept it and the item can be signed.
4. In **Rovo**, pick **Holdpoint**, attach a photo of something in your room and ask "Who fixes this?".
5. On HL-3, open **Agents**, search "Holdpoint Auditor", press **Enable** once, and it lists what's missing.
6. **Set up my own property** (link at the bottom of the demo sidebar): one home, several homes, or a building, in two screens. No drawings needed.

## What it does

- **Set up anything, from one flat to a developer's towers.** Pick one home, several homes or a building, type a few numbers (or upload the unit list with owners and handover dates), and Holdpoint creates the units, rooms and common areas, the Jira project with the gate on Done, the contractor portal, and five starter repair procedures in Confluence.
- **Contractors and routing.** A contractor covers trades and an area (the whole property, floors, or units). A new item goes to the narrowest match; if nobody covers it, it waits for QA to pick one.
- **Walk and raise.** Tap a room, take a photo, a few words, trade, **Raise · next**. The room stays picked.
- **Two lanes.** A **quick fix** (paint, trim, a chipped tile) needs one after photo, checked by someone else. A **proven repair** (leaks, live electrical faults, structural cracks, anything reopened) needs every step of the company's procedure. A quick fix sent back becomes a proven repair when a procedure exists.
- **Separation of duties, on the server.** Nobody confirms their own cause, approves their own plan, witnesses their own step or checks their own fix. **Teamwork Graph** suggests teammates who did none of the work; Jira's project members are the fallback. In demo mode one person plays every role: the real refusal shows first, then a labelled, logged "Demo only" button.
- **Deadlines from cited rules, not guesses.** Before handover, items are due by the unit's handover date. After handover, an owner's report gets the builder's own service target. The **state's clocks start only when the formal written notice is recorded** (Texas: inspect within 35 days, written offer within 60, Prop. Code §27.004; California: 14/14/30, Civ. Code §913/916/917; India: RERA s.14(3), 30 days within five years). Other places: Rovo drafts a Local rules page in Confluence with a source for every value, and nothing applies until a person approves it. Information only, not legal advice.
- **Claimed vs proven.** A procedure step can carry a crew allowance and a material allowance (e.g. "Membrane <= 1.5 gal"). The contractor can't save that step without saying how many people and how much material it took. Over the allowance, the photo still counts but the step waits for an engineer, never the person who recorded it, to accept with a reason or send it back. Plain arithmetic, no AI guessing from photos. Owners never see claims.
- **Contractors in the portal, no Jira licence.** One step per screen on a phone: photo, reading if it's a test, crew and material if the procedure asks, save. **Not our work** sends it back to QA; **Need access** asks the owner.
- **Owners in the portal, no Jira licence.** "Report a problem in my home" becomes a punch item waiting for QA, matched to the unit by the owner's email or unit number (or the owner is asked). Every status change is posted on their request, so JSM emails them. When it's verified they're asked **Is it fixed?**; "No" opens a linked comeback item as a proven repair.
- **Android capture app** (`android/`). Sign in with your site, email and API token; pick a unit and room from your property; photo, tap where the problem is, say or type what's wrong.
- **Rovo.** The Holdpoint agent explains blocks with citations, proposes fix plans from the procedure, lists claims waiting for an engineer ("Which claims are waiting for a check?"), reads a room photo ("Who fixes this?"), and drafts local rules. It can't accept a claim or close anything. The **Holdpoint Auditor** (`remote-agent/`, `rovo:agentConnector`) can be assigned a work item and lists what's missing, claims included.

## Permissions, and why

- `read/write:jira-work`, `read:jira-user`: punch items, transitions, the gate snapshot.
- Confluence page, space and search scopes: read procedures, write handover records, starter procedures and Local rules pages.
- `manage:jira-configuration`, `write:confluence-space`: used **only** by setup, after a server-side Jira admin check, to create the project, the gated workflow and the procedures space.
- `read/write:servicedesk-request`: the contractor and owner portal requests and their status comments.
- `write:project.property:jira`: publishes the property's units for the Android app.
- `read:graph:user:atlassian`, `read:graph:team:atlassian`: Teamwork Graph (Preview, read-only, as the user) to suggest an independent checker.
- `read:app-user-token`, `read:app-system-token`: so the Holdpoint Auditor reads as the person who asked.
- One outside host: the Holdpoint Auditor's Cloudflare Worker. Because of it, this version is not eligible for Runs on Atlassian.

## Run it locally (no Atlassian site needed)

```bash
npm install && npm --prefix static/building install
npm test           # 165 unit tests: gate, claims, lanes, duties, rules and clocks, property setup, routing, owners, portal, security
npm run dev:ui     # http://127.0.0.1:5173/?mock (add &fresh&reset to start empty)
npm run e2e        # with dev:ui running: the demo journey (77 checks)
node e2e/property.mjs   # your own property: setup, contractor, walk, quick fix, verify (14 checks)
```

Always `npm run build:ui` before `forge deploy`: Forge ships `static/building/dist` as it is. More: [DEPLOY.md](DEPLOY.md).

## Honest notes

- All demo data is fictional: DemoDev, DemoDev Skyline and its contractors are made up. Procedures name public codes only (ANSI A118.10, ASTM D5957, NFPA 70, the International Plumbing Code); no code text is copied, and limits are illustrative.
- Rule numbers come from statute mirrors (texas.public.law, california.public.law); the official legislature pages did not load for us. Information only, not legal advice.
- Rovo's read of a photo is a suggestion, never a diagnosis; a person confirms the trade.
- Setup can't create the owner request type through the API (it needs rights the app doesn't ask for); setup says how to add "Report a problem in my home" by hand in one minute.
- Crew and material allowances in the demo procedures are illustrative, not industry figures.
- No prices, savings or comeback rates are claimed. Contractor scorecards and comeback rates are on the roadmap.

## Credit

The idea comes from [Punchwalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under the MIT licence. Holdpoint is a fresh TypeScript rebuild for Atlassian Forge and shares no code with it.

## Licence

MIT. See [LICENSE](LICENSE).
