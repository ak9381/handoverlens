# Idea grill: HandoverLens

Started 7 Dec 2026 with `/grill-idea`, one question at a time. Saved here, not in `docs/`.

## Scope change during the grill (Akash, 7 Dec)

**Final, later on 7 Dec: US only** in the pitch, video and demo. The app says it works in other countries and shows it: a "local rules" agent drafts a cited Confluence rules page for the chosen country, a person approves it, and the app runs on it (plan item E). India (RERA) is the worked example. US rules research: `US-RULES.md`. Competitor complaints: `COMPETITOR-COMPLAINTS.md`.

Earlier the same day (superseded): target **both the US and India**. The pitch and the video lead with the universal problem: a defect closed on an after photo that comes back, with no proof of the fix and a fight over who pays. Judges must not need to know RERA. Local rules become a configurable layer:
- **India:** RERA s.14(3), five years from possession, 30 days to fix.
- **US:** punch-list closeout tied to retainage release, plus new-home warranty claims. Every rule, timeline and term to be cited from real sources (research running 7 Dec).
- Main pitch wording: "the defect liability or warranty period". RERA stays in the product and the India demo.

## Answers so far

**Q1. Who has the problem, in one moment?** (final, yes, 7 Dec, US)
- Demo project: **DemoDev Skyline**, a fictional 20-floor condo tower in **California**.
- On screen: the QA engineer, called back to Unit 1204, finds the same damp patch in the master bath that was punched and marked fixed three weeks earlier. A "closed" punch item, one after photo, no record of what was done under the new tiles.
- Buyer's line: **"I'm filing a warranty claim."**
- Stakes: the head of projects now has California's repair clock running (acknowledge in 14 days, offer a repair within 30 days; Civ. Code §913, §917, see `US-RULES.md`), another crew visit to pay for, and no proof of the first fix. Chip: "Rules: California", each clock cited.
- India and RERA stay as the worked "other country" example.

**Q3. Can a contractor finish their part with no Jira licence and no training?** (yes, 7 Dec)
- Today: no. The contractor role needs a licensed Jira user and the 5-tab issue panel.
- Decision: contractors use the **JSM customer portal as unlicensed portal customers**. A punch item routed to a contractor appears as a request in a "DemoDev Contractor Portal"; the supervisor gets the normal JSM email link; a phone-first screen shows one step at a time (photo, reading, Save). No Jira screens, no Close button.
- All safety rules on the server: portal user mapped to the work order's company, photo fingerprint computed on the server, portal users never witness, approve or sign.
- **Spike first in Step 9:** HL issue to JSM request link, and portal photo save. If it fails, tell Akash before any fallback.
- README: JSM is optional; **without JSM, contractors need a licensed seat.**
- **Pass test and video beat:** a first-time person opens the email link on a phone and records one step, seeing "waiting on the witness", in under 2 minutes with no help.
- Item C grows to L, about 16 to 22 h.

**Q4. Who pays?** (yes, 7 Dec)
- The **builder pays**, per licensed Jira user (QA, approvers, witnesses). **Contractors are free** as portal customers.
- Warranty companies and insurers: a roadmap line only, no claims about them.
- **No price and no savings figures anywhere.**

**Q5. The moat?** (yes, 7 Dec)
- What builds up: a per-unit repair record (cited steps and procedure version, server-fingerprinted photo per step, readings against limits, who recorded and who witnessed, confirmed cause, who-pays decision). One Confluence page per unit answers a warranty claim.
- The builder owns the data in their own Jira and Confluence. A selling point, not lock-in.
- Our edge: the rules and procedure library (US/California, India, local-rules agent) and the gate in Jira's own Done step.
- Roadmap only, not claimed today: **comeback rates per repair method** and **contractor scorecards (repeat defects per contractor and trade)**.

**Q6. Dies if a competitor ships the feature?** (yes, 7 Dec)
- Procore already splits Ready for Review from a final approver. We don't target Procore shops; we target builders already on Jira and Confluence, with contractors free in the portal.
- Rovo reading Confluence is common (Runbook Rabbit, 2024). What a checklist or a generic agent doesn't do: steps tied to the cited procedure version, readings checked against limits, nobody witnesses their own step, server-side photo fingerprint, and Jira's own Done refusing until all of it holds.
- **Video line (Akash, 7 Dec): "The agent can't close it. The procedure does."**
- The photo scan and contractor list are the hook, not the moat.

## Verdict: GO WITH CHANGES (Akash agreed, 7 Dec 2026)

- **Person and moment:** the QA engineer at Unit 1204 of DemoDev Skyline (California), the damp patch marked fixed three weeks ago is back, the buyer says "I'm filing a warranty claim".
- **Problem and today's workaround:** punch items closed on one after photo sent over WhatsApp or text; when it comes back there's no record of the method, readings or who checked, so a repeat visit and a fight over who pays.
- **Why a platform can't paste it on next quarter:** the gate is the company's own cited procedure enforced in Jira's Done step, with evidence per step and no self-approval. Reading procedures is common; enforcing them isn't.
- **Who pays:** the builder, per licensed Jira user. Contractors free in the portal. Not known: price, willingness to pay. No price or savings figures anywhere.
- **Weakest point:** nothing has run on a real Atlassian site yet.
- **Changes:** US-first data and California rules pack; contractors in the JSM portal (spike first); scan-your-room in Rovo chat; the 4 security fixes and space-scoped procedures; local-rules agent (item E) after the fixes and the deploy; Teamwork Graph witness suggestion; assignable agent on a Worker.

Earlier draft of Q1 (superseded):
- On screen: the developer's **QA site engineer on handover day**. The owner points at the same damp patch in the master bath that was marked fixed three weeks ago. The engineer has a "closed" row and one after photo, and no way to show what was done under the new tiles.
- Akash's addition: in the same moment the owner says they'll file a formal complaint, so the **head of projects** now has a fix deadline, another crew visit to pay for, and nothing to prove what was done.

**Q2. How they cope today, and what it costs?** (yes)
- Snags are logged in a spreadsheet or a generic snagging app. The contractor's supervisor sends an "after" photo on WhatsApp (or text message), and QA marks the row closed on that photo.
- The cost, in plain words only: a repeat crew visit when the defect comes back, a dispute about fault and who pays, and exposure under the local defect rules, with no record of method, readings or who checked. No sourced numbers, so none are used.
