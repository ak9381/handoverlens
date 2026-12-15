# Photo read: the phone contract

For the Android and iPhone builders. The phone captures a photo, the spot the engineer pointed at, and their words. SmartSnagFix sends the area around the finger to a vision model (Google's open Gemma 4 on Cloudflare Workers AI, Mistral Small 3.1 if Gemma is busy). The model says what it sees, the trade, any hazard, and asks one question. The phone shows that as a native card; the engineer answers by voice; up to 3 rounds. Nothing here needs a key, a rule or a setting on the Jira site.

The phone never calls the model. It only writes to Jira (with the person's own token, as today) and reads one issue property back.

## 1. What the phone sends, in this order

1. **Create the issue** as today: label `handoverlens-capture`, property `handoverlens.capture` with `unitId`, `room`, `text` (the words), `pointX`, `pointY` (0 to 1 across and down the frame, where the finger was), `trade: ''`, and the existing optional fields (`hazard`, `pointFound`, ...).
2. **Attach `crop.jpg` first** (optional, recommended). The MediaPipe Interactive Segmenter crop around the pin: JPEG, square, at most 768 px on a side, about 50 KB, **at most 170 KB**, file name exactly `crop.jpg`, MIME type `image/jpeg`. The read starts as soon as this file lands.
3. **Attach the frame** (the raise photo) as today: JPEG, PNG or WebP, at most 170 KB, any file name except `crop.jpg`. With no crop, SmartSnagFix cuts a square around `pointX, pointY` from this frame on the server.
4. The short clip (`clip.mp4`) as today, if any. It is never sent to the model.

`crop.jpg` is never used as the raise photo, and the frame that lands after a crop does not start a second read.

## 2. What the phone reads: issue property `handoverlens.look`

`GET /rest/api/3/issue/{key}/properties/handoverlens.look` with the person's token. **404 means not started yet** (no picture has landed, or the read is off on this site).

```json
{
  "round": 1,
  "seen": "A brown stain on the ceiling where it meets the wall, with paint lifting.",
  "trade": "mold-water",
  "hazard": false,
  "question": "Is it wet to the touch now?",
  "answers": [],
  "status": "ready",
  "model": "@cf/google/gemma-4-26b-a4b-it",
  "at": "2026-12-15T10:00:04.120Z",
  "tries": 1,
  "from": "crop",
  "startedAt": "2026-12-15T10:00:01.900Z",
  "modelMs": 1840
}
```

| Field | Meaning |
|---|---|
| `round` | 1, 2 or 3. Round 1 reads the picture; rounds 2 and 3 carry text only (the earlier reading and the answers), no image. |
| `status` | `pending` (a round is running), `ready` (this round's answer is in), `error` (this round failed; the capture is saved anyway). |
| `seen` | One sentence, a suggestion. Empty until round 1 is ready. In a later round's `pending` or `error`, it is still the last good reading: keep showing it. |
| `trade` | One of `roofer`, `plumber`, `electrician`, `hvac`, `general-contractor`, `drywall-painter`, `mold-water`, `structural-engineer`. Show it in words: roofer, plumber, electrician, HVAC, general contractor, drywall and painting, mold and water damage, structural engineer. |
| `hazard` | `true` only for a danger now (live wires, water near power, water leaking now, loose glass, a falling ceiling). Show "Make it safe first." |
| `question` | The one question the photo cannot answer, or `null` when nothing is left to ask. Always `null` in round 3. |
| `answers` | Every question asked so far with the engineer's answer: `[{ "q": "...", "a": "..." }]`. `q` is the question the phone showed, word for word: each round is read once even when Jira runs the trigger twice for one event. |
| `error` | With `status: "error"`: why, in plain words ("The photo could not be read just now.", "Today's photo reads are used up. Try again tomorrow."). |
| `model`, `at`, `tries`, `from`, `startedAt`, `modelMs` | For the record and the latency log. The phone may ignore them. |

The phone should treat any unknown field as ignorable and any unknown `status` as `pending`.

## 3. Polling

- Start polling after the upload of `crop.jpg` (or of the frame, with no crop) returns.
- Every **1.5 s for the first 20 s**, then every **5 s up to 2 minutes**, then stop and show the card's last state. Stop at once on `ready` or `error`.
- Poll in the background: never hold the camera screen for it (section 5).
- A `pending` whose `at` is more than 90 s old is lost (the trigger died): show it as an error. The next file the phone uploads to the item starts it again.
- **Retry:** round 1 is tried twice at once on the server, and once more on the next Jira event on the item. The phone does not retry by itself.

## 4. Answering (rounds 2 and 3)

Only when `status` is `ready`, `question` is not `null` and `round` is below 3:

1. The engineer answers by voice; the phone turns it into text.
2. The phone posts a Jira comment on the item whose text starts with exactly **`SmartSnagFix answer:`** then a space and the answer (at most 600 characters are used):
   `POST /rest/api/3/issue/{key}/comment` with body (ADF) `{"body":{"type":"doc","version":1,"content":[{"type":"paragraph","content":[{"type":"text","text":"SmartSnagFix answer: yes, it is damp"}]}]}}`
3. The comment trigger runs the next round: the property goes to `status: "pending"`, `round` + 1, the answer added to `answers`, then `ready` (or `error`). Poll as in section 3.

A comment that does not start with the prefix, or that arrives while nothing is asked, does nothing. Anyone who can comment on the item in Jira can answer (Jira's own permission). One answer per question: post once, then wait for the next `question`.

## 5. The phone screens (non-blocking)

- After **Send**, the phone goes straight back to the camera. The read never holds the engineer up.
- The look arrives as a **card on the camera screen** and as a line in **My reports**, in this form:
  `HL-61: <seen> <Trade in words>. <question>`
  for example `HL-61: A brown stain on the ceiling where it meets the wall, with paint lifting. Mold and water damage. Is it wet to the touch now?`
- Tap the card to answer by voice (section 4).
- Show each status honestly, never a placeholder answer:
  - no property yet, or `pending` with an empty `seen`: **"Reading the photo"**
  - `ready`: the line above; with `hazard: true`, "Make it safe first." above it
  - a red **Call 911** button under the card (and under the row in My reports) when the capture's words have a fire or
    gas sign (`HAZARD_SIGNS` in `src/core/hazard.ts`: sparks, burning, scorched, smoke, gas), or `hazard` is true and
    `seen` has one. It opens the dialer with 911 typed in (Android `ACTION_DIAL`, iPhone `tel://911`); the person
    presses call, never the app.
  - `pending` in round 2 or 3: the last reading, with "Reading your answer"
  - `error` with an empty `seen`: **"The photo could not be read. It is saved; QA will check it."**
  - `error` in a later round: the last reading, with "Your answer could not be read just now."
- Label it a suggestion ("Photo read (a suggestion)"). QA confirms the trade at triage in the SmartSnagFix panel.

## 6. Who else reads it

- **The SmartSnagFix panel** shows it under the photo ("Photo read (a suggestion)"), and the triage card prefills the trade and the urgent box from it (water first: `mold-water` is triaged as plumbing). QA confirms or changes both.
- **Rovo** (the SmartSnagFix agent in chat): the read-only action `photo-read` returns the stored reading for the agent to explain. Rovo never sees the image.
- **The SmartSnagFix Auditor** (assignable agent): "Read the photo on HL-61" answers from the stored reading.

## 7. Latency (end to end)

Measured on 15 Dec 2026 against the deployed Worker (`handoverlens-auditor`), 12 public defect photos, 3 runs (36 reads), from a laptop in India. "Model" is the Worker's own time for the model call(s); "wall" adds the network from the caller.

| Step | p50 | p95 | How measured |
|---|---|---|---|
| Phone upload of `crop.jpg` (about 50 KB) | not measured yet | not measured yet | Phone: time from request start to the 200 of the attachment upload |
| Jira event to the Forge trigger | not measured yet | not measured yet | `handoverlens.look.startedAt` minus the attachment's `created` time in Jira |
| Forge to the Worker and back, model included | not measured yet | not measured yet | `at` minus `startedAt` (includes two property writes) |
| Model, Gemma 4 (crop and small frame) | 1.7 to 2.1 s | 4.2 s (one hang: 14.3 s, then Mistral answered) | Worker `ms`, 24 reads |
| Model, Mistral Small 3.1 alone | 1.4 s | 1.6 s | Worker `ms`, 12 reads |
| Round 2 (text only, Gemma) | 2.3 to 2.5 s | (2 samples) | Worker `ms` |
| Wall time to the Worker, Gemma first | 1.9 to 2.4 s | 4.4 s | Caller clock, 24 reads |
| Property write | not measured yet | not measured yet | Forge logs (`look HL-n round 1: ready ... ms`) |
| Phone pickup after `ready` | up to 1.5 s by design | up to 5 s after 20 s | The poll interval in section 3 |

After the 15 Dec test, a hung Gemma call hands over to Mistral after 8 s, and a look gives up after 20 s in total. The "not measured yet" rows need the Forge deploy and a phone; fill them from `startedAt`, `at` and `modelMs` on the first real captures.

## 8. Limits

- Per site, 200 reads a day; all sites together, 2,000 (Worker `DAILY_LOOKS_CAP`, `DAILY_LOOKS_TOTAL_CAP`). Past a cap the round ends `error` with "Today's photo reads are used up. Try again tomorrow."
- A site owner can turn the read off with the Forge variable `PHOTO_LOOK=off`: then no `handoverlens.look` is ever written.
- What leaves Atlassian: the crop, a small copy of the frame, the words and the room name in round 1; the answers as text later. The Worker keeps nothing about the photo. Cloudflare states zero data retention for Gemma 4. See the privacy page.
