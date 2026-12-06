# Plan additions, 7 Dec 2026 (Akash's asks)

Akash asked for four things on 7 Dec. This file holds what each one is, the facts that shape it (checked in Atlassian docs on 7 Dec, links below), the size, and the open decision. It feeds `WIN-PLAN.md` in Step 8. No product code changes until Step 8.

Decided: **the repo stays public** (settles the vault checklist's "private" advice).

Time left: 15 days (7 Dec to 22 Dec 12:00 PM PT). Work already on the list before these: dev site, live deploy, live spikes, review fixes, README, video.

---

## A. "Scan your room": a judge photographs a real defect and gets the right contractors

**What the judge does.** Opens Rovo chat with the HandoverLens agent, attaches a photo of something in their own room (a damp patch, a cracked tile, a loose switch plate) and asks "who fixes this?". The agent says what it sees, names the trade, cites the matching DemoDev method statement, lists the contractors for that trade from the app's contractor list, and offers to raise a snag. A human confirms before anything is created.

**Why it matters.** It is the one path a judge can run that is not a hardcoded demo path (rubric #1 says exactly that). And it makes the AI do a step nobody else in the app can do: look at a photo. That fixes gate 1.

**Facts that shape it:**
- Forge LLMs are text only: "Only text input/output is currently supported" (https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-models/). Paid, no free allowance. Out.
- Rovo action inputs are strings, numbers and booleans only. A Forge action cannot receive the image (https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/).
- Rovo chat itself can read images a user uploads (Atlassian issue ROVO-37, closed as fixed, Oct 2025). Not yet checked whether that works inside a custom Forge agent's chat.
- Any outside vision API (Gemini) means egress and loses "Runs on Atlassian" ("Your app must not egress data", https://developer.atlassian.com/platform/forge/runs-on-atlassian/). 2024 winners sold "no egress" as a feature.
- Custom UI iframes allow the camera by default (https://developer.atlassian.com/platform/forge/custom-ui/iframe). `<input type=file capture>` is the safer path.

**Recommended design (no cost, no egress):** Rovo reads the photo in chat. Our agent prompt tells it to turn what it sees into a short defect description and a trade, then call a new GET action `find-contractors` (input: trade, defect words, optional flat) that returns contractors from the scope map and the best matching procedure with its citation. Rovo's description is advisory and labelled; QA confirms the trade before a snag is raised.

**Fallback if Rovo chat won't pass images to our agent:** the judge uploads the photo in our Custom UI and picks the trade from 5 big buttons, with the photo saved as evidence. No AI on that step, said plainly. A Gemini hint behind a flag stays possible but costs egress and needs Akash's yes.

**Honesty:** contractors listed are **fictional DemoDev contractors** (or the company's own list set in admin). The app never lists real local businesses. Rovo's read of the photo is a suggestion, never a diagnosis.

**Size:** M, about 8 to 12 h. **Day-1 spike:** on the dev site, attach a photo in chat with our agent and check it describes it and calls an action.

## B. Assignable Agent (`rovo:agentConnector`)

**What it is.** In Jira a user can assign a work item to the agent, @mention it, or chat with it. Jira sends the agent an A2A 1.0 JSON-RPC message with the issue id, key, summary and description (https://developer.atlassian.com/platform/forge/remote-agents-in-jira/).

**Facts that shape it:**
- The agent must be **hosted outside Forge** ("The web application (also hosted by you)"), and must verify the Forge Invocation Token on every request.
- The docs don't require an LLM. Atlassian's own sample (https://github.com/atlassian-labs/explore-forge-remote-agent) runs a scripted flow with no model.
- "Non-production apps might fail ... if the user triggering the agent is not a contributor to the app." The judges' install comes from production, so this should be fine, but it is not tested.
- Loses "Runs on Atlassian" (the app calls an outside host).
- Side effect: the app's system user is no longer mentionable.
- Status (preview or EAP) is not stated in the docs.

**Recommended design: "Chain Auditor", no LLM, free hosting.** Assign an HL snag to the agent. It reads the snag's fix chain through our app, runs the same `gate.ts`, and replies on the issue with what is missing, each step cited, then sets the task to "input required" for the right person. It never closes or signs. Host it as one small Cloudflare Worker on the free tier (no card needed for the free plan; Akash creates the account). The reasoning AI stays Rovo (A); the assignable agent is the procedure's enforcer.

**Size:** L, about 16 to 24 h, plus Akash's Cloudflare sign-up. **Risk:** an outside server on the judge path during judging (5 Jan to 3 Feb). If it is down, the core app still works.

## C. Jira Service Management: a real owner portal

**What it is.** Today the flat owner view is demo mode only, because owners aren't Jira users. JSM's customer portal fixes that: an owner reports a problem in the portal with a photo, it lands as an HL snag waiting for QA triage, and the owner sees plain status on the request page.

**Facts:** portal modules support unlicensed and customer users, each module needs an `unlicensedAccess` list, the app must be set to "Sharing", and only JSM customers can make `asUser()` calls (https://developer.atlassian.com/platform/forge/access-to-forge-apps-for-unlicensed-jsm-users). The create panel saves fields as issue properties. File upload there is not documented, so we use the portal's own attachment field or a resolver `asApp()`.

**Size:** M, about 10 to 16 h, including a test with a real portal-only account. **Install impact:** judges' sites need JSM. Decide whether JSM is required or optional at install.

## D. Teamwork Graph

**What it is, smallest useful version:** suggest a witness or approver for a snag who is **a different person** from the one who did the work, from the teams around the issue (issue, assignee, teams). It feeds separation of duties instead of being decoration.

**Facts:** Preview; only persisted queries for new apps ("Raw `cypherQuery` is unavailable to new apps"); one scope per object type; missing scopes return empty results silently; installing needs an **org admin** (judges are org admins, per the forum). Connectors can't hold a "contractor" type (26 fixed types), so we don't ingest contractors (https://developer.atlassian.com/platform/forge/call-the-teamwork-graph-api/).

**Size:** S to M, about 8 to 12 h. The app must work when the graph returns nothing.

**Note:** only one bonus can pay. We stay entered for **Best Agents**. TWG and JSM count for the main rubric (Tech, Design, Impact), not for a second bonus.

---

## E. US first, other countries through a "local rules" agent (Akash, 7 Dec 2026)

**Decided:** the pitch, video and demo are **US**. The app says it works in other countries and **shows it**. An admin picks a country, and an agent gathers that country's defect rules (cover period, fix deadline, notice rules, local words) and writes them into Confluence as a **Local rules** page. The app reads its deadlines and words from that page, the same way it reads method statements. India (RERA s.14(3): five years, 30 days) is the worked example, already in the code.

**Guardrails (from Akash's standing rules; not new decisions):**
- Every value on the page carries a source link. A value with no source is written "not found" and the app runs without that deadline. Nothing is guessed.
- The page is a **draft** until a named person approves it in the app (machine recommends, human signs). Only an approved page drives due dates.
- Labelled "information, not legal advice", like the RERA footer today.
- Where the data comes from: a **cited rules library we ship** for the US and India (checked by hand), and for any other country the Worker agent researches with the LLM per `../AKASH-DECISIONS.md` (Claude main, Gemini backup, hard caps). If both fail, it writes a blank draft that says so.
- It reuses the procedure reader: the rules page is parsed like a method statement, so a malformed page is refused.

**What the judge sees:** Admin, Country: India, then "Draft local rules". The agent writes a Confluence page with RERA s.14(3) and its source. An approver approves it. The same snag's due date and footer switch from the US warranty wording to the RERA wording.

**Changes it drives:**
- Demo data moves to US words and rules: unit, punch item, closing, installation instructions. The method statements now cite Indian codes (IS 3067, IS 2065, IS 732, IS 3043); they need US equivalents, named by code only, never copied (to research).
- The US rules pack waits on the cited US research (running 7 Dec).

**Size:** L, about 14 to 20 h (rules page format and parser, admin country picker, rules library for US and India, agent action, the Worker research path, approval, tests).

## Totals and order

| # | Addition | Size | Feeds | Order |
| --- | --- | --- | --- | --- |
| A | Scan your room (Rovo reads the photo, `find-contractors`) | M, 8 to 12 h | Tech, Impact, gate 1, judge path | 1st, spike on day 1 of Step 9 |
| C | JSM owner portal | M, 10 to 16 h | Design, Impact | 2nd |
| D | Teamwork Graph witness suggestion | S to M, 8 to 12 h | Tech | 3rd |
| B | Assignable Agent (Chain Auditor) | L, 16 to 24 h | Best Agents bonus, Innovation | 4th |
| E | US first plus local rules agent | L, 14 to 20 h | Impact, Innovation, Best Agents | US data and words early; the **agent after the 4 security fixes and the live deploy** (Akash, 7 Dec). If time runs short, show it on a **recorded India example**, never cut |

Total: about **56 to 84 h** on top of the existing list. This fits only if the live deploy (Step 9) happens in the next 2 days. If we fall behind, I'll show you the options. Nothing gets cut silently.

## Decisions (Akash, 7 Dec 2026)

1. Photo (A): **Rovo chat only.** No Gemini. If the day-1 spike fails, fall back to 5 trade buttons with no AI on that step.
2. Assignable Agent (B): **Cloudflare Worker with an LLM.** Per Akash's LLM file (outside the repo, `../AKASH-DECISIONS.md`, 7 Dec): **Claude API is the main model** (his monthly API credits), **Gemini through Vertex AI is the backup** (a new GCP project on his existing billing). A **hard spend cap per provider in code** (GCP budgets only alert). If both fail or hit caps, the agent returns the **no-LLM answer** (the plain gate list); it must never break. Keys only in Worker secrets, never in repo, logs or chat. No spend beyond those credits without asking. The gate result stays deterministic: `gate.ts` decides what is missing, the LLM only words the reply.
3. JSM (C): **optional at install.** The portal lights up when JSM is present.
4. Devpost: create the draft under a **placeholder name** to read the form fields.

## Pre-approved for Step 8 (Akash, 7 Dec 2026)

From `SCAFFOLD-REVIEW.md`, each with a test proving the bypass is closed:
1. `saveSetup`, `seedDemo`, `getSetup`: Jira admins only.
2. Photo fingerprint computed on the server from the actual stored photo. The browser's hash is never trusted.
3. When the user is refused (401/403), stop and return that refusal. No retry with the app's own permissions. `asApp()` only where there is no user context (validator, background).
4. Callers with no role can't read chains; Rovo actions pass the caller.
5. Procedure lookup limited to the one Confluence space set in admin settings.

## Devpost rule (Akash, 7 Dec 2026)

The private draft "Codegeist draft" stays untouched until the build is finished. Then Claude drafts every field for Akash to review. Nothing is submitted without his go.
