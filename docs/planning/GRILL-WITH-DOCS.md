# /grill-with-docs: brief vs docs vs code

Started 7 Dec 2026. Brief = `PUNCHWALK-HANDOVER.md` (the runbook names it the approved brief) plus Akash's 7 Dec decisions (`PLAN-ADDITIONS.md`, `IDEA-GRILL.md`). Docs = `handover-assets/prebuild-docs/` (01 to 08), local `CLAUDE.md`, `docs/decisions.md`. Code = `handoverlens/` at `7dfa8ec`.

## Settled from evidence (no question needed)

1. **Out-of-scope list is superseded.** Pre-build PRD (doc 01) and `CLAUDE.md` §6 list the JSM portal, Teamwork Graph and outside AI as out. Akash put all three in scope on 7 Dec (confirmed again in this grill). Local `CLAUDE.md` to be updated.
2. **Rules become cited data.** Code has constants (`src/core/rera.ts`, `FIX_DAYS=30`, `LIABILITY_YEARS=5`); `CLAUDE.md` §5 wants rule-pack data with a source link. Item E settles it: a shipped, cited rules library (US/California, India) plus an approved Confluence "Local rules" page.
3. **Procedures stay fictional** DemoDev method statements that cite public codes by name only. The US pack gets US code names (to research), never copied text.

## Questions and answers

**Q1. Demo mode vs "nobody witnesses their own step"** (Akash, 7 Dec)
- Demo mode stays (a judge has one account), but **the duty check runs on the person in demo mode too**. When the same person tries to witness their own step, the app shows the **real refusal first**, then a labelled **"Demo only: continue as the witness"** button. Using it writes a **demo override** entry to the audit log (and the handover record shows it).
- (a) A permanent chip: "Demo mode: you're playing four people. On a real site these are four accounts, and the same person is refused."
- (b) One-click "Turn off demo mode" in admin; the video shows the real refusal with two seeded accounts.
- (c) The video never shows one person doing both steps without the chip.
- Code impact (Step 10): `src/core/sod.ts` compares the person (`personOf`) in demo mode for the refusal; the override is a separate, audited action; the gate accepts an overridden witness only while demo mode is on.

**Q2. Video length** (Akash, 7 Dec)
- **Target 3:00, hard cap 3:30.** Supersedes doc 05 (4:40) and `CLAUDE.md` (about 3:00, cap 4:55).
- Order: the refusal by about 0:40, then the contractor's phone step, then the room scan. Line "The agent can't close it. The procedure does." in the video.
- The other-country beat and the architecture line go in only if they fit. If it runs long, Claude shows cut options; nothing is cut silently.

**Q3. Judge setup path** (Akash, 7 Dec)
- One admin button **"Set up DemoDev"**: creates the HL company-managed project, a Confluence space with the two procedure pages and the California rules page, seeds the 20 punch items, and tries to attach the validator to Done via Jira's workflow API. Fallback: three numbered steps with a screenshot; the panel gate refuses either way.
- Adds the Jira **manage configuration** scope. Forge grants scopes app-wide, so the limit is in our code: **only the setup action** calls configuration APIs, after a **server-side site-admin check**; a test proves no other resolver uses them. The README explains why the scope exists.
- **"Reset DemoDev"** restores the 20 items to their starting state (admin only, same check).
- If the site has JSM, setup also creates the Contractor Portal. If the site has **Teamwork Graph**, setup seeds what the witness suggestion needs (if Atlassian teams can't be created from Forge, it seeds what it can and says what it couldn't; check on the live site).
- Clocks: install to setup done, measured, aim under 5 minutes; the 3-minute judge path starts after setup. **Cold install timed for real; numbers in the README.**

**Q4. How the assignable agent reads the chain** (Akash, 7 Dec)
- The app writes a snapshot to the Jira issue property **`handoverlens.gate`** on every chain change. The Worker reads it via Jira REST with the token Jira gives remote agents, and only writes a comment.
- **The Done validator and the panel always read the chain from Forge storage, never from `handoverlens.gate`.** Editing the property can't open the gate. **Test:** a hand-edited property doesn't change the gate result.
- Snapshot holds only: gate result, missing steps with citations, who it's waiting on, chain version, updated-at time. **No internal notes, no who-pays draft.**
- The agent's reply says it's based on the snapshot from that time, and that Jira's Done check is the final word.
- `gate.ts` decides; the LLM (Claude, then Gemini, then the no-LLM answer) only words the reply.

**Q5. After the room scan** (Akash, 7 Dec)
- Rovo describes the photo and calls `find-contractors` (trade, defect words). Reply: the trade ("Rovo's read, a suggestion"), the matching DemoDev procedure cited, the DemoDev contractors for that trade (labelled fictional), and a **"Raise this as a punch item"** link to our raise form, prefilled (trade, room, description). The judge picks a DemoDev unit and re-attaches the photo; the server fingerprints it.
- When Rovo can't read the photo or finds no match: "I couldn't find a DemoDev procedure for this", no contractors, and the raise form shows **5 trade buttons** for a one-tap pick.
- **Re-attaching the photo is a single tap on phone and desktop** (it sits inside the 3-minute path).
- The agent never creates the punch item itself.

## Closed (7 Dec 2026)

**Settled:** out-of-scope list superseded (JSM, TWG, outside AI in); rules as cited data; fictional procedures citing public codes by name; demo-mode duty check with a logged override; video 3:00 target, 3:30 cap; "Set up DemoDev" and "Reset DemoDev" with an admin-only configuration scope; assignable agent reads a `handoverlens.gate` snapshot that never drives the gate; room scan ends in a prefilled raise form with a one-tap photo.

**Still risky:** nothing has run on a real site; Rovo chat images reaching our agent (spike); HL-to-JSM link and portal photo save (spike); validator attach through the workflow API; Teamwork Graph team seeding from Forge; Forge's handling of `rovo:agentConnector` for non-contributors.

**Next:** the runbook's `/to-spec` is replaced by Step 8 (`WIN-PLAN.md` and Akash's picks). Akash's order on 7 Dec: Forge setup from Step 9 (no product code), then Step 6.
