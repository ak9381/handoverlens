# RESUME: HandoverLens runbook progress

Read this first every session. Continue from the first unchecked step in `../../../START-HERE.md`.
Planning docs live here (`docs/planning/`), only ever committed on the `planning` branch, never on `main`.

- [x] **Step 1. Read.** 6 Dec 2026. Read HACKATHON-HANDOVER.md and PUNCHWALK-HANDOVER.md in full, loaded hackathon-judge, ponytail plugin installed and loaded. Wrote this file.
  - Note: PUNCHWALK-HANDOVER.md section 2 says verdicts go in `research/`. START-HERE.md (newer) says `handoverlens/docs/planning/`. Following START-HERE.
- [x] **Step 2. Rules intake.** 6 Dec 2026. Wrote `HACKATHON-RULES.md` from live pages. Rules unchanged; one new update (48039, Assignable Agents). 7 Dec: also `WINNER-PATTERNS.md` (Codegeist 2024, Runbook Rabbit is the one to beat).
- [x] **Step 3. Validate.** 7 Dec. Akash added: repo public, TWG, JSM, agentConnector, judge "scan your room". `PLAN-ADDITIONS.md` (with his picks) and `IDEA-VERDICT.md`: GO WITH CHANGES, today 3.4/10. Devpost draft "Codegeist draft" (id 1338193) created, form fields in `HACKATHON-RULES.md` §5.
- [x] **Step 4. Scaffold review.** 7 Dec. `SCAFFOLD-REVIEW.md`: 42/42 unit, 68/68 e2e on Mac Node 22, 4 must-fix security holes. Akash pre-approved holes 1 to 4 plus space-scoped procedures for Step 8 (see `PLAN-ADDITIONS.md`). Docs: `progress.md` moved here (uncommitted delete on the branch), `decisions.md` private reference removed (uncommitted). Screenshots re-shot after Step 9.
- [x] **Step 5. Grill.** 7 Dec. `IDEA-GRILL.md` (GO WITH CHANGES; US first, California, contractors in JSM portal, builder pays per seat) and `GRILL-WITH-DOCS.md` (5 answers) plus `GLOSSARY.md`, `US-RULES.md`, `COMPETITOR-COMPLAINTS.md`.
- [~] **Step 9 (setup part only, moved ahead by Akash 7 Dec).** 7 Dec: Forge CLI 16.0.0 installed (analytics off); Akash ran `forge login` and `forge register` (Developer Space "HandoverLens", new app id 73a636f3…, manifest otherwise unchanged); dev site https://one-atlas-armd.atlassian.net (expires 2027-02-28); `forge lint` clean; removed `"noEmit": true` from `tsconfig.json` (blocked Forge bundling; typecheck script keeps `--noEmit`; 42 tests still pass); deployed to development (version 2, Runs on Atlassian eligible); all KVS indexes ACTIVE; installed on Jira and Confluence. **Waiting: Akash signs in to the site in Chrome so Claude can check the app loads.** Uncommitted: manifest app id, tsconfig, decisions.md, progress.md move. Then Step 6.
- [~] **Overnight build 7 to 8 Dec (Akash: "finish the complete product")**: see `OVERNIGHT-PLAN.md` log and **`MORNING-REPORT-8DEC.md`** (read that first). Branch stack tip `docs/readme-live`; production deployed (not installed); dev site has HL, DD, DCP.
- [ ] **Step 6. Complete product review.** `REVIEW.md`.
- [ ] **Step 7. Roast.** Two-judge santa-method, `ROAST.md`. STOP.
- [ ] **Step 8. Fix list and win plan.** `WIN-PLAN.md`. STOP: Akash picks fixes.
- [ ] **Step 9. Setup and live test.** Forge CLI, login, register, dev site, deploy dev, live tests. STOP.
- [ ] **Step 10. Build.**

## Open Chrome tabs / context
(none yet)
