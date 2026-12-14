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

Not built: tightening a limit (the server refuses anything but an added step), a UI for QA to mark the failed step.
