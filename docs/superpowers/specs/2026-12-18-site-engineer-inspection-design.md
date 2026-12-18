# Video check on hard-to-verify steps replaces the witness (18 Dec 2026, revised)

## Why
Akash (former costing engineer at a residential builder): builders don't have a "witness" person. On the few steps that can't be checked once they're covered up (a membrane before tile, a pipe before drywall), the contractor shows the work on video and explains it. The AI checks the video, and the site engineer decides.

## The flow (Akash, 18 Dec)
1. **Only critical steps.** The AI marks a step critical when the work is very hard to verify after that step. Examples: covered, buried or tested-then-closed work. Not every step qualifies. The mark and its one-line reason are set when the procedure is read for the item, for example "Membrane is hidden once tile goes on." They show on the plan, so the engineer sees them when he approves the plan. A step the procedure page flags (the old Witness column, now "Video check") is always critical. Internally this reuses `step.witness`, as the OR of the page flag and the AI mark.
2. **Contractor records a video with an explanation.** When the contractor records a critical step, the app asks for a video of up to 30 s, with him explaining aloud what he did. On the phone, speech-to-text captures his explanation as text (Web Speech on the web, SpeechRecognizer on Android, with a typed fallback). The phone keeps 6 evenly spaced frames, each 768 px or less and 170 KB or less, with no EXIF. The video file never leaves the phone; frames and transcript are uploaded and stored like step photos.
3. **The AI verifies and sends a note to the site engineer.** It gets the frames, the transcript and the step (name, evidence text, limit). It returns:
   - a mark, **Green** (looks right) or **Suspicious**;
   - its reasons, each tied to a frame or a quote from the explanation;
   - for Suspicious, what to look at on site.

   The engineer is notified with the mark.
4. **The site engineer decides, always.** On the note he sees the frames, the explanation, the mark and the reasons. Whether the mark is Green or Suspicious, he does one of these:
   - **Approve.** The next step opens.
   - **Visit the site.** He commits to inspect in person within 24 hours. The item shows a 24 h clock, and he must approve or reject before it runs out. An overdue visit shows as late to him and his lead. The contractor is not given a date; he just waits. After the visit, the engineer records what he saw: app-camera photos with the usual stamping rules, plus one line. Then he approves or rejects.
   - **Reject, with a reason.** The contractor redoes the step and sends a new video.
5. **The contractor waits until approval.** Until then the next step stays locked, and the contractor sees "Wait for the site engineer to check step 5." The server enforces this, not only the UI.

The AI never approves or rejects. If the AI read fails, the engineer decides on the frames and the explanation alone, and the note says the AI could not read it. Third-party inspectors only receive reports, and that is out of scope.

## Honesty about "Rovo"
The automatic check runs on the photo-read engine on the Worker (remote-agent look.ts, Workers AI). It's the same engine as point and speak, because the check must run on its own when a video arrives. Label it "AI check" in the UI. Rovo can read the note and explain it in Jira chat through an action, if one fits cheaply. Don't call the Worker check "Rovo".

## Keep the diff small
- Internal keys stay: `witness`, `witnessBy`, `stage_witness_pending` and the rest. Only the meaning and the words change.
- The `witness` role is read as `qa` (site engineer). `ROLES` drops `witness`, and the demo role switcher drops "Witness".
- Procedure column: "Video check". The parser accepts "Witness" and "Engineer inspects" as aliases.
- The crew headcount confirmation and the sign-off by someone who recorded no step go to the site engineer.
- One extra KVS read at most per screen. No new scheduled triggers: the 24 h clock is computed when it's read.

## Words
Keep the copy short: one sentence per card, and the copy rules hold. Examples:
- "Step 5 is hard to check once covered. Record a 30 second video and say what you did."
- "AI check: Green. Membrane laps shown at both corners."
- "AI check: Suspicious. No ponding water is visible in frames 3 to 6."
- Buttons: "Approve step 5", "Visit within 24 hours", "Reject".
- "Wait for the site engineer to check step 5."

## Out of scope
Third-party inspectors, storing the video file, live video calls, and scheduling with the contractor.
