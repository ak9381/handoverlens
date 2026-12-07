# HandoverLens

**Jira refuses to close a punch item until the repair is proven, step by step, against the builder's own procedure, and signed off by someone who didn't do the work.**

A Forge app for Atlassian Codegeist 2026 (Apps for Specialized Industries, Best Agents).

A buyer finds a damp patch in the master bath of Unit 1204. It was punched and marked fixed three weeks ago, on one "after" photo. There's no record of what was done under the new tiles, the repair clock is running again, and the builder and contractor argue about who pays. HandoverLens makes the fix chain the proof: root cause confirmed, the company's repair procedure followed step by step with a photo and a reading, hold points witnessed, and Jira's own Done transition refused until all of it holds.

> **The agent can't close it. The procedure does.**

## What's real today (8 Dec 2026, development site)

Proven live on a real Atlassian site, not in mock mode:
- Jira's own **Done** transition refused by the HandoverLens workflow validator: "Can't close HL-3: 6 steps not recorded, 4 before closing."
- The **Rovo agent** explaining the block with every step cited to the live Confluence procedure, and refusing "just close it".
- **Room scan:** a photo attached in Rovo chat, Rovo's read of it (labelled a suggestion), the matching procedure and contractors, and a one-tap raise.
- **Chain Auditor** (a remote agent, `rovo:agentConnector`) answering in Rovo chat from the gate snapshot.
- **Set up DemoDev / Reset DemoDev**, the contractor **portal step** in Jira Service Management, **phone captures** becoming punch items, and a **Local rules** page drafted into Confluence.

Not yet: the public install link, a cold install on a second site (timing not measured yet), Teamwork Graph, and the phone app's screens checked on a device.

## Review in 3 minutes

Requirements: an Atlassian Cloud site with **Jira** and **Confluence**, and **Rovo** on. **Jira Service Management** is optional: without it, contractors need a licensed Jira seat. You need to be a **Jira admin** for step 1.

1. Install from the install link, then open **Jira settings → Apps → HandoverLens setup** and press **Set up DemoDev**. It creates the HL project and the DD procedures space if they're missing, attaches the validator to Done, and loads the fictional DemoDev Skyline data. Each step says what it did, or how to do it by hand.
2. Open **HL-3** and try to move it to **Done**. Jira refuses and lists the missing steps. Open the **Snag chain** panel to see the same list with citations.
3. Open **Rovo**, pick **HandoverLens**, attach a photo of something in your room and ask "Who fixes this?". Follow its link to raise it.
4. On **HL-3**, open **Agents**, search "Chain Auditor" and press **Enable** (once per site). It starts a session on the work item and lists what's missing, cited. You can also @mention it in Rovo chat.
5. **Reset DemoDev** on the setup page puts everything back.

## What it does

- **One gate** (`src/core/gate.ts`). A pure function decides whether a punch item can close. The issue panel, the Jira workflow validator and both agents use it, so they can't disagree.
- **Separation of duties** (`src/core/sod.ts`), checked on the server. Nobody confirms their own cause, approves their own plan, witnesses their own step or signs their own work. In demo mode one judge plays all four roles, so the real refusal shows first, then a labelled **"Demo only: continue"** button that is written to the audit log and the handover record.
- **Photo proof.** Each step needs a photo. The server fingerprints the stored image bytes (it never trusts the browser's hash), so the same photo can't prove two steps.
- **Procedures from Confluence**, only from the space set in admin. The agent cites page, version and step; a malformed page is refused.
- **Local rules as cited data.** The default is **California** (Cal. Civ. Code §913, §916, §917 claim timelines; a typical 1-year workmanship warranty, FTC). **India** (RERA s.14(3): five years, 30 days) ships too. For any other country the agent drafts a **Local rules** page in Confluence with a source for every value; nothing applies until the approving engineer approves it. Information only, not legal advice.
- **Contractor portal.** Contractors record their steps from the JSM customer portal on a phone, one step at a time, without a Jira licence. They can't witness, approve or sign.
- **Android capture app** (`android/`). Walk a unit, take a photo, tap where the problem is, say or type what's wrong. It lands in Jira and becomes a routed punch item.
- **Chain Auditor** (`remote-agent/`). Assign or @mention it and it lists what's missing, cited. It reads a read-only snapshot as the asking user; the gate never reads that snapshot back. An optional model only rewords the answer, under a hard daily cap, and its text is used only if it keeps every citation.

## Permissions, and why

- `read/write:jira-work`, `read:jira-user`: punch items, transitions, the gate snapshot.
- Confluence page, space and search scopes: read procedures, write handover records and Local rules pages.
- `manage:jira-configuration`, `write:confluence-space`: used **only** by Set up DemoDev, after a server-side Jira admin check, to create the project, the gated workflow and the procedures space.
- `read:app-user-token`, `read:app-system-token`: so the Chain Auditor reads as the person who asked.
- One outside host: the Chain Auditor's Cloudflare Worker. Because of it, this version is not eligible for Runs on Atlassian. Everything else runs on Atlassian.

## Run it locally (no Atlassian site needed)

```bash
npm install && npm --prefix static/building install
npm test          # 84 unit tests: gate, duties, security fixes, rules, portal, capture, setup
npm run dev:ui    # http://127.0.0.1:5173/?mock runs the real service in the browser on mock data
npm run e2e       # with dev:ui running: the Playwright journey (70 checks)
```

Mock mode is for development and tests; the product runs on a real site. Deploying: [DEPLOY.md](DEPLOY.md).

## Honest notes

- All data is fictional: DemoDev, DemoDev Skyline (a California condo tower) and its contractors are made up. Procedures name public codes only (ANSI A118.10, ASTM D5957, NFPA 70, California Plumbing and Electrical Codes); no code text is copied, and the limits are illustrative.
- Rovo's read of a photo is a suggestion, never a diagnosis. A person confirms the trade before anything is raised.
- No prices, savings or comeback rates are claimed. Contractor scorecards and comeback rates per repair method are on the roadmap, not built.

## Credit

The idea comes from [Punchwalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under the MIT licence. HandoverLens is a fresh TypeScript rebuild for Atlassian Forge and shares no code with it.

## Licence

MIT. See [LICENSE](LICENSE).
