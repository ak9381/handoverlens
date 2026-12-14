---
name: procedure-change-from-comebacks
description: Find which step of a construction repair procedure keeps failing on comebacks (repairs an owner said were not fixed) and draft one added step for an approving engineer. Use when a user asks why leaks or repairs keep coming back.
allowed-tools: comeback-patterns propose-procedure-change get-procedure
---
# Procedure change from comebacks

Tools and how this skill uses them:
- `comeback-patterns`: the rules group comebacks by procedure and failed step. Its verdict and groups are the only source of which comebacks share a cause.
- `get-procedure`: reads the procedure page, to quote the failed step exactly.
- `propose-procedure-change`: saves a draft that adds one step at the end of the procedure. It changes nothing until a different approving engineer approves it.

Steps:
1. Call comeback-patterns (with the procedure id if the user named one).
2. For a procedure whose verdict is "No common cause found", say exactly "No common cause found" for it, list its comebacks with their failed steps, and propose nothing.
3. For a group with common true, quote the failed step as "Step <n>, <step name>" with its citation, then list each comeback in the group by issue key, unit, unit type and room, and quote its owner words. Name the comebacks outside the group as left out, with their own failed step.
4. In at most two sentences, say what the notes of the group share. Use only the owner words and notes in the result.
5. Word one new step that would stop that failure, and call propose-procedure-change with the procedure id, the step wording, the evidence that proves it, every issue key in the group and no other, and your reading.
6. Reply with the draft step, the keys it cites, and: "Saved as a draft. A different person with the approver role approves it in SmartSnagFix, and only then does the Confluence page change."
7. You cannot approve, apply or edit a procedure, and you cannot remove, reorder or loosen a step.
