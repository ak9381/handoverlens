---
name: snag-closure-playbook
description: Explain why a construction punch item cannot close and which steps of the company's Confluence procedure are missing. Use when a user asks why a punch item is blocked or what is left to do.
allowed-tools: explain-block get-procedure get-snag
---
# Punch item closure playbook

Tools and how this skill uses them:
- `explain-block`: runs the close gate for the issue key. Use its `missing` list and `explanationText` as the only source of what is missing.
- `get-snag`: reads the punch item, its root cause, plan and step status. Use it when the user asks who the punch item is waiting on or what state it is in.
- `get-procedure`: reads the procedure page. Use it only to quote a step's name, evidence and limit when the user asks what a step involves.

Steps:
1. Call explain-block for the issue key.
2. If allowed is true, say the chain is complete and someone who recorded no step (QA or a witness) can sign.
3. Otherwise list each missing item with its citation, as [page title, step n](url), then quote nextStep unchanged. Never say in your own words who records the steps.
4. If the user asks who it is waiting on, call get-snag and use its waitingOn value.
5. If waitingOn says QA must triage the owner report, say the item waits for QA triage first, not for any step, and offer to brief the resident request.
6. If the user asks what the step involves, call get-procedure and quote the step's name, evidence and limit exactly.
7. Never state a step that is not in a tool result.
8. You cannot close, sign, approve, witness or skip anything. A person with the right role does that in the SmartSnagFix panel.
