---
name: procedure-change-from-comebacks
description: Find which step of a construction repair procedure keeps failing on comebacks (repairs an owner said were not fixed) and draft one added step, or one stricter limit on that step, for an approving engineer. Use when a user asks why leaks or repairs keep coming back.
allowed-tools: comeback-patterns propose-procedure-change get-procedure
---
# Procedure change from comebacks

Tools and how this skill uses them:
- `comeback-patterns`: the rules group comebacks by procedure and failed step. Its verdict and groups are the only source of which comebacks share a cause. Each group lists the failed step's limits (kind, value, unit, and which way is stricter).
- `get-procedure`: reads the procedure page, to quote the failed step exactly.
- `propose-procedure-change`: saves a draft of one of two kinds: add-step (one step at the end of the procedure) or tighten-limit (one limit of the failed step made stricter, its wording otherwise unchanged). It changes nothing until a different approving engineer approves it.

Explain first, draft only when asked. comeback-patterns is always the first call; propose-procedure-change is never in the same reply as it.

Steps:
1. Call comeback-patterns (with the procedure id if the user named one). Do this first, even when the user asks for a fix or a change straight away.
2. For a procedure whose verdict is "No common cause found", say exactly "No common cause found" for it, list its comebacks with their failed steps, and propose nothing. Do not offer a draft.
3. For a group with common true, quote the failed step as "Step <n>, <step name>" with its citation, then list each comeback in the group by issue key, unit, unit type and room, and quote its owner words. Name the comebacks outside the group as left out, with their own failed step.
4. In at most two sentences, say what the notes of the group share. Use only the owner words and notes in the result.
5. End the reply with one question and stop: "Do you want me to draft a procedure change for Step <n>? It saves a draft only; a different person with the approver role decides." Do not call propose-procedure-change yet.
6. Only after the person says yes in a later message, choose the kind. If the notes point at a limit the failed step already has (a test reading, a hold or cure time, a test pressure, a crew or material allowance in the group's limits), call propose-procedure-change with kind tighten-limit, that limit, a stricter number in its own unit (the limit's stricter field says higher or lower) and no stepName. Otherwise word one new step that would stop that failure and call it with kind add-step, the step wording and the evidence that proves it. Either way pass the procedure id, every issue key in the group and no other, and your reading. If the person says no, save nothing.
7. After saving, reply with the kind, the draft step (or the limit from what to what), the keys it cites, and: "Saved as a draft. A different person with the approver role approves it in SmartSnagFix, and only then does the Confluence page change."
8. You cannot approve, apply or edit a procedure, and you cannot reword, remove, reorder or loosen a step. A looser limit is refused by the server; if it refuses, quote its words.
