# Idea verdict: HandoverLens, with the 7 Dec additions

7 Dec 2026, Atlassian Codegeist 2026. Rubric from https://codegeist2026.devpost.com/rules §6, read live 6 Dec 2026 (see `HACKATHON-RULES.md`). Scored by Claude (the idea came from Akash and Grok, so the skill says the session scores it; a fresh judge scores the build in Step 7).

**Verdict: GO WITH CHANGES.** Confidence: medium.

**Weakest point:** nothing has run on a real Atlassian site. Today a judge can install nothing, and Rovo has never answered a single question.

**10-second pitch:**
- Problem: "A buyer's bathroom leak gets 'fixed' with new tiles over the same wet slab, and the snag is closed on one after photo."
- Solution: "HandoverLens stops the Jira snag from closing until every step of the company's own repair method has proof, signed by someone else."

**AI-central check (gate 1 run twice, per playbook part 2.7):**
- Platform, Forge: pass. `manifest.yml` has a project page, issue panel, admin page, `jira:workflowValidator`, `rovo:agent` with 7 actions and a skill.
- AI, Rovo agent (the rules name no model; Rovo is our choice and the sponsor's own AI): **fix.** Take Rovo out today and the product mostly still works: the gate, the chain and the views are rules and UI. Rovo proposes a plan and explains a block, which a button already does without it ("Load steps from method statement"). Addition A (Rovo reads a photo of a real defect, names the trade and procedure, finds contractors) gives Rovo a step nothing else in the app can do.

**Wow moment:** at about 0:40 in the video, a contractor clicks Done on the leak snag with only an after photo, **Jira refuses the transition**, and Rovo lists the missing method statement steps with citations. It is real only once the validator runs on a real Jira site (not yet). Second wow for judges: they photograph their own wall and get the trade, the procedure and the contractors in one chat reply.

## Gates

| # | Gate | Result | Evidence |
| --- | --- | --- | --- |
| 1 | AI is the product | Forge pass, Rovo **fix** (M) | See above. Fix: addition A, plus Rovo cites every step |
| 2 | 10-second test | **fix** (S) | The old one-liner had "and" plus a list. The rewrite above passes on paper; test it on someone cold |
| 3 | Judge runs it in under 3 min, laptop only | **fix** (L) | Never deployed (`PUNCHWALK-HANDOVER.md` §9). Needs production deploy, install link, a one-click DemoDev loader on a real site, and addition A as the non-hardcoded path |
| 4 | Wow exists, AI driven, real | **fix** (M) | The refusal is proven only in unit tests against a fake Jira (`tests/flow.test.ts`). The Rovo explanation has never run live |
| 5 | Real problem, real evidence | **fix** (S) | RERA s.14(3) is cited (five years, 30 days). No sourced data yet on how often snag fixes fail or get disputed. Add 2 or 3 sourced facts or say none |
| 6 | Buildable solo in time | **fix** (M) | 15 days left. Additions are 42 to 64 h on top of deploy, review fixes and video. Fits only if the dev deploy lands by 9 Dec |
| 7 | Honest | pass | Mock mode and the simulated agent are labelled in the UI. Contractors are fictional DemoDev. Rovo's photo read must be labelled as a suggestion |
| 8 | Platform risk | pass | Rovo reading procedures is already common (Runbook Rabbit, 2024). What holds: the Done gate, evidence per step, no self-approval, the RERA clock |
| 9 | Rules and safety | pass | Forge app, fictional data (`scripts/check-banned.sh`), MIT/Apache deps only. No egress today. The Gemini fallback would add egress: Akash decides |
| 10 | Memorability | pass | "The Jira ticket that wouldn't close over new tiles": the tower going red to green, and Done refused |

## Judge scores

Equal weights (20% each). "Today" is the score. "Projected" is a guess if built as planned with the changes, capped at 8 because no day-1 spike has passed.

| Criterion | Today | Projected | Evidence for today |
| --- | --- | --- | --- |
| Technological Implementation | 3 | 8 | Real service code, 42 unit tests, 68 e2e checks, but mock only. Rovo, validator, Confluence write never ran. A judge can't reach any of it (cap 3) |
| Design | 4 | 8 | Three persona views, 3D tower, screenshots in `docs/screenshots/`. Exists but a judge can't reach it |
| Potential Impact | 4 | 7 | Specific audience (Indian developers, RERA). Nothing demonstrated on a real site yet |
| Innovation/Idea | 5 | 7 | Enforced procedure plus evidence plus separation of duties is new. Rovo over procedures alone is not (Runbook Rabbit) |
| Presentation | 1 | 8 | No video yet |

- Today: (3 + 4 + 4 + 5 + 1) / 5 = 17 / 5 = **3.4 of 10**.
- Projected (not a score): (8 + 8 + 7 + 7 + 8) / 5 = 38 / 5 = 7.6.

**Beats these winners:**
- Runbook Rabbit (2024, 1st place plus Best Rovo): it suggests next steps from the runbook. We enforce them: Done refused until each step has proof and a second person's sign-off.
- Budgety (2024, 2nd plus Best Rovo): a domain agent. Ours cites the exact step, and it is not able to close, sign or approve.

## Changes required

1. Production-grade live path: dev deploy, then production deploy with an install link, DemoDev loader, validator on Done. **L**
2. Addition A, scan your room (Rovo reads the photo, `find-contractors` action). **M**
3. Rovo answers live with citations, and a refusal demo where Rovo won't close or sign. **M**
4. Addition C, JSM owner portal (replaces the demo-only owner view). **M**
5. Addition D, Teamwork Graph witness suggestion. **S to M**
6. Addition B, Assignable Agent, the Chain Auditor on `rovo:agentConnector`. **L**
7. 2 or 3 sourced facts on failed or disputed snag fixes, or say there are none. **S**
8. README first screen: "Review in 3 minutes" for judges. **S**

## Day-1 spikes (start of Step 9)

1. Attach a photo in Rovo chat with our agent. Does it describe the photo and call an action? Proof: a screenshot of the reply, plus the action call in `forge logs`.
2. The validator on a real Done transition refuses HL-3. Proof: the Jira error banner.
3. A Confluence read by label, and a handover page written. Proof: the page URL.

## Time check

15 days left. The original plan (must-ship 13 Dec, feature freeze 18 Dec, submit 21 Dec) still holds if the dev deploy lands by 9 Dec. B (the Assignable Agent) is the first thing at risk. If time runs short I'll show the options; nothing gets cut silently.

## What it takes to win

1. **A judge installs it and Jira refuses Done on a real snag within 3 minutes** (Technological Implementation, Design). Proof: the install link and the README's 3-minute path.
2. **Rovo does something only AI can do, on the judge's own input**: reads their photo and cites the procedure (Technological Implementation, Innovation). Proof: a live chat reply with citations.
3. **The video tells one story in the first 10 seconds** (the facade fix refused) and runs the full loop end to end (Presentation, Impact).
