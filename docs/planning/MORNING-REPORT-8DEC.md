# Morning report, 8 Dec 2026 (overnight build)

Everything below was run on your dev site (`one-atlas-armd.atlassian.net`), not mock mode, unless marked. Screenshots: `docs/planning/live/01` to `14`. 84 unit tests and 70 e2e checks pass on the tip.

## Proven live tonight
1. **Jira's own Done is refused** on HL-3 by the validator: "Transition failed: Can't close HL-3: 6 steps not recorded, 4 before closing." (`live/07`). The wow moment is real.
2. **Rovo agent** explains the block with steps linked to the live Confluence procedure, and refuses "just close HL-3" (`live/04`, `live/05`).
3. **Room scan:** a photo in Rovo chat → "My read of the photo (a suggestion)" → MS-WP-03 cited → AquaSeal (fictional) → link → prefilled form → HL-21 raised and routed (`live/09` to `11`). Test image was synthetic.
4. **Set up DemoDev / Reset DemoDev** work (`live/08`); reset rewrote 20 items and the procedure pages with US code names.
5. **Contractor portal:** DCP service project, DCP-1 linked to HL-3, the "Repair steps" panel shows "Step 3: Open up and photograph the leak source" (`live/12`).
6. **Phone capture path:** an issue made with the Android app's exact REST calls (HL-22, with photo) became a punch item.
7. **Chain Auditor** (remote agent on Cloudflare) answers in Rovo chat with the cited HL-3 list (`live/13`).
8. **Local rules:** India draft page written to Confluence from the admin page (`live/14`). Not approved on purpose (demo stays California).
9. **Contractor portal on approval:** Set up DemoDev now creates the DCP portal ("Contractor portal: DCP ready"); approving HL-17's plan raised **DCP-2** and linked it to HL-17.
10. **Production deploy** of the tip done at ~03:00 (not installed anywhere yet).

## Bugs found by going live (fixed)
- Forge storage keys can't contain "/": every live photo write was failing (panel, portal, raise). Fixed with a test.
- Chain Auditor replied with an empty context id; Jira showed "Something went wrong". Fixed.
- Seeded "overdue" items were aged for India's 30 days; re-aged for California.

## Needs you (in this order)
1. **Phone (2 minutes):** unlock the Nothing phone, open **HandoverLens Capture**, sign in (site `one-atlas-armd.atlassian.net`, your email, a *classic* API token from id.atlassian.com), and send one capture. Then tap **Take photo → Save step 3** on DCP-1 in the portal from the phone. These are the two taps I couldn't do.
2. **Claude key** into the Worker (optional; without it the Chain Auditor sends the plain cited list): in the Claude Platform tab, create a key, then in your terminal `cd ~/Developer/punchwalk-Handoverlens/handoverlens/remote-agent && npx wrangler secret put ANTHROPIC_API_KEY`. Cap is $1/day and 200 calls in code.
3. **Gemini backup key** (optional): GCP project `handoverlens-516919` has Vertex AI on. Create an API key restricted to the Vertex AI API, then `npx wrangler secret put GEMINI_API_KEY` in the same folder.
4. **A portal customer account** to prove "no Jira licence": which email should I invite as the test contractor? (I won't use yours without asking.)
5. **Install link:** production is deployed. In the developer console: HandoverLens → Distribution → Sharing, pick Jira and Confluence, copy the link. Then I'll run the cold-install test on a second site and time it.
6. **Branches:** stacked feature branches, tip **`feat/portal-on-approval`** (contains everything, including the README). Planning docs are on branch `planning` (worktree `../handoverlens-planning`). Nothing merged to `main`. Want one PR from the tip into `build/core-and-3d`?

## Open issues
- Fixed at 03:12: approving a plan now moves Jira to In Progress (verified on HL-17, which also got DCP-3). Reset DemoDev doesn't remove portal requests (DCP-2 is a leftover test request).
- **Chain Auditor isn't in the issue's "Agents" menu** for assignment yet (works by @mention in Rovo chat). Might need a Rovo admin setting.
- **Rovo says "draft-local-rules tool is not available"** although `find-contractors` (added the same way) works. The same function works from the admin page.
- **Not done tonight:** Teamwork Graph witness suggestion (Teams can't be created from Forge; the query API needs registered persisted queries), the "Snag chain" panel title, procedure limits still metric (bar, mm), screenshots in `docs/screenshots` are still the old mock ones (live ones show your name; you pick).
- **Runs on Atlassian:** lost because of the Worker, as planned.
- Steps 6 to 8 of the runbook (review, roast, win plan) were moved after the build by you; not started.
