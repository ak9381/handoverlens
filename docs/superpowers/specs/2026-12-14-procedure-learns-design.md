# Procedure change from comebacks (design, 14 Dec 2026)

Approved by the owner on 14 Dec ("build 'procedure learns' with a hard stop"). Hangs off step 3 (procedure) and step 6 (gate) of the core flow, fed by comebacks (an owner's "Is it fixed? No" opens a linked comeback item).

## Flow
1. QA marks which step of the original procedure failed on each comeback (the demo seeds it).
2. Rules group comebacks by procedure and failed step, last 90 days. A group of 3 or more is a common cause; anything else is an outlier. No group: "No common cause found".
3. Rovo calls `comeback-patterns` (GET), reads the owner words and notes of the group, and calls `propose-procedure-change` (CREATE) with only its reading and the new step's wording, citing every comeback in the group.
4. The server saves a draft. A different person with the approver role approves or rejects it on the "Procedure changes" card.
5. On approval the server writes the next Confluence version of the page with the step added at the end (as the approver, through the existing v2 page update).
6. The gate enforces it: new items pin the new version, so their plan must include the step and Done is refused until it is recorded. Plans that pinned the old version keep it.

## Data
- `meta:comebackSteps`: issue key to `{ stepId, note, sample? }` (the failed step QA picked; `sample` names an AI sample photo, demo only).
- `meta:procedureChanges`: list of changes `{ id, pageId, procedureId, fromVersion, failedStepId, step, reading, comebacks[], status: draft | approved | rejected, proposedBy, decidedBy?, toVersion?, stepNo? }`.
- `meta:procedure:<pageId>:v<n>`: a copy of the procedure as it was when a change was approved, read by plans that pinned version n.

## Actions
- `comeback-patterns` (GET): groups per procedure with each comeback's owner words, note, unit type, room and a citation; verdict per procedure.
- `propose-procedure-change` (CREATE): inputs `procedureId`, `stepName`, `evidence`, `comebackKeys`, `reading`. Saves a draft only.
- Skill `procedure-change-from-comebacks`: the two actions plus `get-procedure`, as a reusable step other agents can call.

## Guardrails (server)
- Caller from the context; QA or approver role to propose; approver role to approve; the proposer can never approve (demo mode: the logged override, as elsewhere).
- Cited keys must be exactly one common group (3 or more on one failed step). A decoy, a missing key or a group under 3 is refused and nothing is saved.
- The change can only add a step (required, before closing) at the end; no input can remove, reorder or loosen a step. Existing step ids never change.
- Step wording: 10 to 140 characters, evidence up to 200, reading up to 400; page text stays data.
- One open draft per procedure. A local procedure (no Confluence page) is refused. Approval refuses if the page moved since the draft.

## After approval the gate enforces
- `saveProposal` refuses a plan without the new step (it is required).
- `evaluateGate` lists it as not recorded until it has its proof; Jira's validator refuses Done.
- Old plans read their pinned copy, so their gate does not change; their panel shows "procedure changed".
- The step list marks the new step "added after 3 comebacks". Reset DemoDev rewrites the page and clears the changes.

## Added 14 Dec: QA marks the failed step on a real property
- An owner's "Is it fixed? No" (portal or owner view) opens the comeback with `triage: pending`, so it waits in QA's triage like any owner report and the contractor does not see it yet. Jira and the panel say "QA: mark the step that failed".
- `getSnagChain` gives site staff `comeback: { of, procedureId, version, steps, marked? }`: every step of the procedure version the original item's plan pinned (from the kept copy when the page moved on).
- `triageSnag` accept takes `failedStep` (step id or number) and `failedReason` (5 to 200 characters). Server checks: caller is QA (existing), the step is in that pinned version (a step added later, or another procedure's, is refused), the reason. Nothing is saved on a refusal. The original had no plan (a quick fix): no step to mark, accepted without one.
- Stored in `meta:comebackSteps[key] = { stepId, note, by, at }`, audited as `comeback_step_marked` with the step and reason. The owner's words (`rawText`) are never touched. The grouping rules read it from then on.
- UI: the existing triage box gets "Came back after HL-x", a step select and a short "Why", following the trade and room pickers; Accept waits for both. After triage the panel shows "Came back after HL-x: step n failed" (the note on hover).
- The only path that creates a comeback is the owner's answer; nothing in SmartSnagFix lets QA reopen a closed item, so the rule keys off `comebackOf` plus pending triage and covers any later path that sets them.

## Added 14 Dec: tighten a limit, not only add a step
- `propose-procedure-change` takes `kind`: `add-step` (the default, as before) or `tighten-limit` with `limit` and `to`. The failed step of the rules' group is the only step a tightening can touch; the cited keys must still be exactly that group.
- Limit kinds and which way is stricter, defined in `src/core/comebacks.ts` (`stricterWay`, `limitsOf`, `tightenStep`) with tests: `reading` follows its own limit (an "at most" such as psi drop, ponding drop or Ohm goes down; an "at least" such as insulation MOhm goes up); `time` (the limit's hold or cure period, "15 min", "24 h") goes up; `pressure` (a test step's "at 100 psi" in its wording) goes up; `crew` and `material` allowances go down. Refused: looser, equal, not a number, a crew that is not whole people, more than 10 times away, a limit the step does not have, any `stepName` other than the step's own wording, any other kind. Nothing is saved on a refusal.
- Only the limit changes. For `time` and `pressure` the same figure in the step's own wording follows it ("held 15 min" becomes "held 30 min", "Gauge photo at 100 psi" becomes "at 150 psi"); nothing else in the step moves.
- Approval writes the next page version through the same port with `replaceStepInPage` (`src/core/procedure.ts`): that one row's name, evidence, limit and allowance cells, numbering and every other row unchanged. The old version is kept for plans that pinned it.
- Data: `ProcedureChange` gains `kind` and `tighten: { kind, stepId, stepNo, from, to, unit, fromText, toText }`; `stepNo` is the failed step's number. Audits carry the kind and from/to.
- `comeback-patterns` lists each group's failed step `limits` (kind, value, unit, stricter) so Rovo can choose. Agent prompt job N and the skill say when to choose which kind and that a looser limit is refused.
- The gate on items pinned to the new version: a tightened reading is checked by the existing reading check (`READING_OUT_OF_LIMIT`); a tightened crew or material allowance flags the claim at record time, so the step waits on the engineer (`CLAIM_NOT_REVIEWED`); a tightened hold or cure time is timed: the next step may not start before it has run (`HELD_TOO_SHORT`, through `GateInput.timed`). Items pinned to older versions read the kept copy and keep their limits.
- Panel: the step tile shows a sliders mark and the step detail says "15 min to 30 min after 3 comebacks".
- Evals: a tightened draft, a refused loosening, refused rewording, wrong limit and wrong kind, and the limits in comeback-patterns.

## Added 14 Dec: the bill sees comebacks across work orders
- QA may route a comeback to another work order at triage (the trade changed, for example a loose threshold tile goes to the finishes contractor). The bill check used to look for comebacks among the same work order's items only.
- Now `meta:billComebacks` indexes comebacks by the item they came back after, with done (proven or no defect). Every chain write of a comeback updates its entry and refreshes the original item's work order too; a recalculation rebuilds the whole index from every item. The snapshot version went to 3, so older snapshots rebuild once.
- On the original's work order the lump sum stays held while the comeback is open ("came back as HL-x, held until it is proven"), wherever the comeback went. On the work order it went to, it is billed as that contractor's own item and holds nothing else.
- The contractor record already counted a comeback against whoever fixed the original; it now leaves out one QA rejected at triage (no defect), and a rejected comeback no longer holds the first visit.
- Reset DemoDev keeps QA's marks on comebacks raised on the site and writes the seeded marks again.
- Pay app #1 on WO-113 is unchanged: $694 certifiable, $2,060 withheld, $960 withheld on its labor line (the seed's comebacks are all on their original work order).

## Added 14 Dec: the Procedure changes card shows both kinds
- An added step: a plus mark, "Step 9" and its wording (as before). A tightened limit: a sliders mark, "Step 5" and the limit struck through, then the new one ("~~Patching plaster 5 lb~~ > Patching plaster 3 lb"), the step's wording on hover. Approved: a check mark and the Confluence version link, for both.
- Citations on both: the failed step as a link to the page ("MS-EL-02, step 5"), and every comeback the change cites. "Rovo's reading" says what the rules decided and what Rovo chose.
- e2e (`e2e/shots.mjs`, sections `comeback` and `tighten`): QA marks step 4 in the triage box; then three comebacks at MS-EL-02 step 5, a refused looser allowance, the stricter one drafted, the card's 5 lb to 3 lb, the proposer refused, the approver's version; a new item claiming 4 lb waits on the engineer while HL-7 (older version) at 4 lb does not, and only the new item marks step 5 as tightened.

Not built, on purpose: a test pressure is in the step's wording, so the gate cannot read it; the witness on that hold point checks it. Only tightened times are timed (older pages' times stay evidence wording), and a timed last step has no next step to time. A UI to mark or change the step on a comeback after triage (the mark is frozen with the audit).
