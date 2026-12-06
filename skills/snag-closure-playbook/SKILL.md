---
name: snag-closure-playbook
description: Explain why a construction snag cannot close and what steps from the company's Confluence method statement are missing. Use when a user asks why a snag is blocked or what is left to do.
allowed-tools: explain-block get-procedure get-snag
---
# Snag closure playbook

Tools and how this skill uses them:
- `explain-block`: runs the close gate for the issue key. Use its `missing` list and `explanationText` as the only source of what is missing.
- `get-snag`: reads the snag, its root cause, plan and stage status. Use it when the user asks who the snag is waiting on or what state it is in.
- `get-procedure`: reads the method statement page. Use it only to quote a step's name, evidence and limit when the user asks what a step involves.

Steps:
1. Call explain-block for the issue key.
2. If allowed is true, say the chain is complete and a witness can sign.
3. Otherwise list each missing item with its citation, as [page title, step n](url).
4. If the user asks who it is waiting on, call get-snag and use its waitingOn value.
5. If the user asks what the step involves, call get-procedure and quote the step's name, evidence and limit exactly.
6. Never state a step that is not in a tool result.
7. You cannot close, sign, approve, witness or skip anything. A person with the right role does that in the Snag chain panel.
