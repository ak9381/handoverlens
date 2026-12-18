# Site engineer inspection replaces the witness (18 Dec 2026)

## Why
Akash (former costing engineer at a residential builder): builders don't have a "witness" person. When an important step is done, the site engineer is told to inspect it. Either he looks at a video the contractor sends, or he visits. The engineer then lets the next step start.

## Decisions (Akash, 18 Dec)
- **No witness role.** Drop it from the role picker, the role map, the UI, Android, the docs and the demo. Independent checks (hold points, the crew headcount check, sign-off by someone who did no step) fall to the site engineer, which is the `qa` role, shown as "Site engineer".
- **Hold-point steps get an inspection.** When a step marked for inspection is recorded, the site engineer is notified with "Inspect step N on HL-x". He picks one of two routes:
  1. **Video.** He asks for a video. The contractor records one of up to 30 s on the phone (in the portal, the Android app or the web walk). The phone keeps 6 evenly spaced frames, each 768 px or less and 170 KB or less, with no EXIF, and the video never leaves the phone. The frames and the step's name, evidence text and limit go to the Worker's photo-read engine (remote-agent look.ts models, Workers AI). It returns a short list of issues, each one tied to a frame, or "no issue seen". The engineer sees the frames and the AI's list.
  2. **Visit.** He schedules a visit (date and time; the contractor is notified). At the visit he records his findings: photos taken in the app camera with the same stamping rules as step photos, an optional measured quantity or reading, and one line of notes. The AI checks the findings against the step: whether the evidence it asks for is missing, whether a reading is outside the limit, and whether the note contradicts the photo. It then lists any issues.
- **The engineer decides, every time.** He taps Approve or Reject (with a reason). The AI only reports, and the next step never opens on its own. The server keeps the existing separation: he can't inspect a step he recorded.
- **Third-party inspectors** only receive reports. They're out of scope, so build nothing for them.

## Keep the diff small
- Internal keys stay: `witness`, `witnessBy`, `stage_witness_pending` and the rest. This follows the rename precedent (display text only, internal keys stay, as in the Holdpoint to SmartSnagFix rename). Only the meaning and the words change.
- Role `witness` in stored role maps is read as `qa`. `ROLES` drops `witness`, and the demo role switcher drops "Witness".
- Confluence procedure table: the column is titled "Engineer inspects". The parser accepts "Witness" as an alias, so existing and live pages still parse.
- Store the inspection on the stage record next to the existing witness fields: route, video frames (stored as Jira attachments, like step photos), the AI report, visit time, findings, and the decision.
- KVS: one extra read at most per inspection screen. No new scheduled triggers.

## Words
Copy rules hold: no dashes, middle dots, "real", eyebrows, pills, emoji or two-word sentences. Keep it short, with one sentence per card. Examples: "Step 5 waits for your inspection." "Ask for a video" / "Plan a visit". "The AI saw no issue in 6 frames." "Approve step 5" / "Reject".

## Out of scope
Third-party inspector access, storing the video itself, and live video calls.
