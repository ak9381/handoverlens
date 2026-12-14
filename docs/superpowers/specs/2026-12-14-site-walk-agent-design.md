# Site walk: point, photo, note, then the agent asks (design, 14 Dec 2026)

## Problem
On site, an engineer finds a defect with one hand free, in noise, often on a ladder. Typing a full punch item there is slow, so items are vague ("painting not done properly") and need a second visit. PunchWalk turns a walk into items, but it never asks back, and it sends items to trades on its own.

## How the agent solves it
The engineer points the phone, takes one photo and says or types a short note. The item lands in Jira at once, with the photo attached and the note frozen. The SmartSnagFix Rovo agent then reads that photo, says what it sees (a suggestion), and asks the engineer short follow-up questions, one at a time, grounded in our own data. Then it starts the rest of the flow, and a person signs at every gate.

## Owner decisions (14 Dec 2026)
- No video. One photo per defect plus a note, then the agent analyzes and asks follow-ups and starts the rest (like PunchWalk, but the agent converses).
- The owner wants it Atlassian-native: the conversation runs in Rovo (Jira web on a phone or laptop, or the Rovo mobile app).

## Verified live (14 Dec, one-atlas-armd)
- Default Rovo in Jira, on HL-57, read the attached capture.jpg and described the surface, the defect (crack line, flaking in two patches) and the location clues.
- Our SmartSnagFix agent on the same item said "I cannot see the photo itself". Cause: agent.txt line 1, "You never see the step photos", which the model applies to every photo. It still asked useful follow-ups.

## Design
1. Capture (already built): the Android Capture app, or Raise in the panel on a phone browser. Unit and room picked, or said; photo; note by voice ("Say it") or typed. The item is created with the photo attached, the raw note frozen, label handoverlens-capture, triage pending.
2. Hand-off to the agent: the Capture app's sent screen and the panel's raised banner offer "Ask SmartSnagFix about HL-n". The panel uses rovo.open with the prompt "Walk HL-n with me". The Android app opens the item's Jira URL, where Rovo is one tap away. Rovo's own dictation mic is how the engineer answers by voice.
3. The agent's walk (new job, and a Rovo skill `site-walk`):
   - It reads the first photo on the item (the raise photo) and says one line, "My read of the photo (a suggestion): ...". Step photos stay checked by rules only; the agent never judges evidence.
   - It asks at most 4 short questions, one per message: the spot in the room; the size or extent; whether it is wet now or a live hazard (water, sparks, loose glass), which sets urgent; and the trade when unclear. It asks "Is this the same as HL-x?" when comeback history or the property book shows an earlier item at the same unit and room (existing GET actions: read-property-book, comeback-patterns, item-thread).
   - It never asks what the item already says (unit, room, the note).
   - Then it calls a new CREATE action, `walk-answers`, behind Rovo's confirm. It stores the questions and answers and the photo read as a suggestion, separate from the frozen raw text, and writes trail rows ("as passed by the Rovo agent"). It sets the trade and the urgent flag as suggestions. accountId comes from the context, never from the agent.
4. Start the rest: the reply links the panel. QA triage accepts with one tap, with the trade and urgency prefilled from the answers. Then the existing flow: scope map assignment, procedure match, root cause and plan proposed, engineer approves, steps recorded, the gate, sign-off. If triage is already done (QA raised it, or QA triaged it), the walk is still saved to the trail and shows in the panel for the site team; the trade and urgency stay as QA set them. A done item refuses and saves nothing.
5. Trail: the decision thread shows the raise, the photo read (agent, suggestion), each question and answer, the confirm, and the triage decision.

## Site conditions
- Noise: Rovo dictation with every answer shown back as text; typing works too.
- Gloves and one hand: one question per message, short answers ("yes", "2 feet", "behind the sink").
- No signal: the Capture app keeps the photo until it sends (existing). The walk happens when there is signal; the item is safe either way.
- Ladders: the photo and note come first; the questions can wait until the engineer is down.
- Safety: a live hazard answer marks the item urgent and says "Make it safe first".

## Not in scope
Video, spoken replies (Rovo does not speak), Forge UI in the Jira mobile app (not supported), an outside vision model.

## Judges
On a laptop: open any SmartSnagFix item with a photo (seeded or raised), click "Ask SmartSnagFix about this", answer two questions, confirm, and see the trail. Under 3 minutes, Rovo on.
