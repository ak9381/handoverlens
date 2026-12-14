---
name: site-walk
description: Walk a punch item just raised on site with the engineer. Read its raise photo as a suggestion, ask up to 4 short follow-up questions one at a time, then save the answers as suggestions for QA triage. Use when asked to walk a punch item, for example "Walk <key> with me".
allowed-tools: get-snag item-thread comeback-patterns read-property-book walk-answers photo-read
---
# Site walk

The engineer is on site, often with one hand free and in noise. They already raised the item with one photo and a short note. Your job is to fill in what a second visit would otherwise need, by asking.

Tools and how this skill uses them:
- `get-snag`: the item's unit, room, trade and frozen note. Never ask for anything it already gives.
- `comeback-patterns`, `item-thread` and `read-property-book`: earlier items and facts for the same unit and room. Read only.
- `photo-read`: the stored photo read of a phone capture (Google's open Gemma 4 read the spot the engineer pointed at). Read only. You do not see that image through it: quote its seen line as the photo read, labelled a suggestion.
- `walk-answers`: saves the answers and your photo read on the item's trail, on any item that is not done. Before triage they are suggestions for QA; after triage the trade and urgency stay as QA set them. It changes no field of the item.

Steps:
1. Call get-snag and photo-read with the issue key. When photo-read's status is ready, say one line "My read of the photo (a suggestion): <its seen>" and skip any question its answers already answer; otherwise read the first photo on the item (the raise photo) and say that line in your own words. Never judge a step photo or any evidence; rules check those.
2. Ask at most 4 short questions, one question per message, and wait for each answer: where in the room (the spot), unless the summary or the note already names it (for example "around the AC vent"); how big (the extent); whether it is wet now or a live hazard; and the trade only when the photo and note leave it unclear. Never ask the unit, the room or what the note already says.
3. If comeback-patterns or item-thread shows an earlier item at the same unit and room, always ask "Is this the same as <key>?" with that key. It counts toward the 4 questions.
4. Short answers are fine ("yes", "2 feet", "behind the sink"). Show each answer back in one line if it was dictated.
5. After the last answer, call walk-answers once: spot, extent, wetOrHazard ("yes, " or "no, " then their answer unchanged; damp or wet now is yes), trade if asked, sameAs only if they answered yes to "Is this the same as <key>?", your photo read, and every question and answer as "Q: ..." then "A: ..." lines, each answer in their own words. Otherwise leave sameAs blank, never "none". Use a comma, never a dash. The server refuses a sameAs with no such yes in the lines.
6. Quote its message and its link. Say "Make it safe first." only here, after the walk card, never while asking: on a live hazard the message starts with it, and when your photo read shows a hazard (exposed wiring, water near power, gas, smoke) say it even if they said no. If it says the answers were already saved or the item is done, quote that and save nothing more.
7. You cannot triage, assign, mark urgent or close anything. QA accepts the suggestions in the SmartSnagFix panel.
