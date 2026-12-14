# Procedure change from comebacks: plan (14 Dec 2026)

Spec: docs/superpowers/specs/2026-12-14-procedure-learns-design.md. Hard stop: if Jira does not refuse on the new step by end of day, drop it.

Each task: failing test first, smallest code to pass, `npx vitest run <file>`, commit.

## Task 0: spike (done, 5765554)
- `appendStepToPage` in src/core/procedure.ts; `pinProcedureVersion` and `pinnedProcedure` in the service; loadChain reads the pinned version.
- tests/procedureChange.test.ts: page written through FakeConfluence, parser reads step 9, new item refused without it, HL-3 keeps 8 steps.

## Task 1: grouping rule (core)
- Test (tests/procedureChange.test.ts): `groupComebacks` groups by procedure and failed step within 90 days; 3 on one step is common, the rest are outliers; nothing at 3 gives no common group.
- Code: src/core/comebacks.ts, pure.

## Task 2: seed 5 comebacks
- Test: after seedDemo, MS-WP-03 has a common group of 3 on step 8 (HL-19, HL-23, HL-24) and one outlier (HL-25); MS-EL-02 has one outlier only.
- Code: 2 closed repairs and 4 comebacks (2 joint, 2 decoys) after the existing 20, `comebackSteps` meta written by the seed, labelled fictional. Fix counts in tests (20 to 26).

## Task 3: comeback-patterns and propose-procedure-change (service)
- Tests: patterns per procedure with citations; propose saves a draft with proposedBy from the caller; a decoy, a partial group, MS-EL-02 ("No common cause found"), a second draft, a contractor and a stranger are refused, nothing saved.

## Task 4: approve or reject
- Tests: proposer refused (SOD), approver writes v+1, new item has 9 steps and is refused at step 9, HL-3 unchanged, reject writes nothing, page moved since draft refused, Confluence refusal leaves everything as it was. Step list marks the step `learned`. Reset clears changes.

## Task 5: Rovo actions, skill, prompt, evals
- manifest: 2 actions, functions, agent list, skill `procedure-change-from-comebacks`. index.ts handlers via `out()`. Prompt job N.
- tests/evals/actions.test.ts: both in ACTIONS (coverage, determinism, forged accountId), decoy refused, no common cause, draft only.

## Task 6: UI
- `ProcedureChanges` card on the dashboard Site tab: photos of the group (outliers greyed), the proposed step with its cited keys, Approve and Reject. Chain step list: "added after 3 comebacks" tag. Mock mode supports it.

## Task 7: e2e and verification
- e2e/shots.mjs: approve path, then a new item shows the new step and is refused at it.
- Run npm test, evals, typecheck, build:ui, forge lint, check-secrets, check-banned, e2e, property, book, k6.
