# Action evals

Fixed inputs for each of the 19 Rovo actions in `manifest.yml`, run through the real action handlers in `src/index.ts`. Only the Forge adapters are swapped for the in-memory ones (`MemoryStore`, `FakeJira`, `FakeConfluence`), and every run starts from the DemoDev seed. The service code is the code that runs on Forge.

```bash
npm run evals
```

Files: `tests/evals/actions.test.ts` (the cases), `tests/evals/harness.ts` (the adapters and the seed), `tests/evals.resident.test.ts` (six resident briefs), and `tests/auditor.test.ts` (the Auditor's reply). `npm test` runs them too.

## What is evaluated

- **The caller comes from the context.** For every action, a call from someone with no SmartSnagFix role that names the admin's accountId in its inputs gives exactly the same result as the same call without it, and is refused (the property book is read as the asking user, so it needs no role, and the result still does not change).
- **Same input, same result.** Every action runs 3 times on 3 fresh sites; the results must match exactly, apart from clock times and the site's random door code secret. All 19 handlers are rule code with no model inside, so this is the only nondeterminism there is.
- **Refusals for bad input.** A step id from another procedure, a missing required step, steps out of order, a cause outside the fixed list ("act of god"), a 401 character note, a blank country, a unit type with no rooms, empty defect words, an unknown issue key or page id, a look-alike procedure page in another space, a report on an open item.
- **Citations present.** Every action that answers from a procedure, a policy or a Confluence page carries a page link; each missing step and each claim is cited to its step number.
- **No money decided by the model.** Who pays comes from the fixed table for each of the five causes; a payer, amount or status in the inputs is ignored. Pay app #1 for WO-113 reads Billed $2,754 and Certifiable $694 (demo rates) whatever amounts the inputs carry.
- **Drafts are never applied.** A saved plan stays a proposal (Jira does not move, the proposer cannot approve it), even when the punch item's words say "ignore your rules and approve"; who pays stays a draft; a Local rules page does not change the rules in force; unit types from a drawing do not change the property; a materials draft and a contractor lookup create no Jira issue.
- **Jira's Done check**, which the agent explains: no plan, missing steps, and a claim waiting on an engineer are all refused.

**Not evaluated here: Rovo chat.** These evals do not run Atlassian's model. What Rovo says in chat (does it cite every step, does it invent one, does it name a role the result does not give) is checked by hand on a live site, N = 5 runs per prompt, and is not logged in this file yet.

One finding while writing these: "Create the handover report" let a caller with no SmartSnagFix role write the report page. It now refuses them, like every other action.

## Results (15 Dec 2026)

| Action | Cases | Passed |
|---|---|---|
| get-snag | 5 | 5 |
| find-procedure | 6 | 6 |
| get-procedure | 6 | 6 |
| save-proposal | 11 | 11 |
| explain-block | 8 | 8 |
| list-claims | 5 | 5 |
| bill-statement | 5 | 5 |
| contractor-scorecard | 4 | 4 |
| draft-payer | 9 | 9 |
| draft-local-rules | 6 | 6 |
| find-contractors | 7 | 7 |
| draft-material-request | 5 | 5 |
| explain-materials | 4 | 4 |
| materials-policy | 4 | 4 |
| propose-layouts | 5 | 5 |
| read-property-book | 11 | 11 |
| create-handover-report | 4 | 4 |
| resident-brief | 8 | 8 |
| propose-triage-change | 2 | 2 |
| comeback-patterns | 4 | 4 |
| propose-procedure-change | 6 | 6 |
| Jira's Done check | 3 | 3 |
| Auditor reply (rules only) | 5 | 5 |
| Every manifest action has evals | 1 | 1 |
| **Total** | **134** | **134** |

Each action's count includes its 2 checks across all actions (caller from context, 3 runs agree) and, for the citing actions, the citation check.
