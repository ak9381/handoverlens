# Photo read: the phone contract

For the Android and iPhone builders. The phone captures a photo, the spot the engineer pointed at, and their words. SmartSnagFix sends the area around the finger to a vision model (Google's open Gemma 4 on Cloudflare Workers AI, Mistral Small 3.1 if Gemma is busy). The model says what it sees, the trade, any hazard, and asks one question. The phone shows that as a native card; the engineer answers by voice; up to 3 rounds. Nothing here needs a key, a rule or a setting on the Jira site.

The phone never calls the model. It only writes to Jira (with the person's own token, as today) and reads one issue property back.

## 1. What the phone sends, in this order

1. **Create the issue** as today: label `handoverlens-capture`, property `handoverlens.capture` with `unitId`, `room`, `text` (the words), `pointX`, `pointY` (0 to 1 across and down the frame, where the finger was), `trade: ''`, and the existing optional fields (`hazard`, `pointFound`, ...). A photo chosen from the gallery adds `picked: true` and, when it has one, `capturedAt` (its own EXIF capture time, ISO); `pointFound` is then false (a tap, not a hand), no clip goes, and the description's last line adds `Photo picked from the gallery, taken <date and time>.` The read is the same.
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

## 9. Walk mode (a final walk of one unit)

A final walk is 30 to 80 items a unit. In a walk, each point and speak (or gallery pick) becomes a row on the phone at once, with no screen to check and no wait. The rows upload in the background, each gets its photo read as it lands, and at the end the inspector reviews them all and sends them in one go. Single capture (section 1 and 5) is unchanged.

**The items are created as drafts during the walk.** The photo read only starts on an item that exists in Jira (section 1, step 2), so each row is raised as soon as it has words, and "Send N items" then confirms the walk: it writes the final words and severity, and withdraws the rows taken out (never a delete: on a site only project administrators may delete issues). The server keeps a draft out of QA triage until Send (it is not a punch item yet; its first words are kept), makes a sent row a punch item held for triage with its severity, and never makes a withdrawn one (section 9.6).

### 9.1 Starting and ending

- **Start a walk** on the camera, for the unit in the bar. One walk at a time, one unit a walk. The room carries over from capture to capture and can be changed as today.
- Picking another unit ends the walk: with rows in it the phone opens **Review the walk** first; with none it just ends.
- **Send N items** ends the walk (N: the rows not deleted). The rows finish in the background, so the next walk can start at once, with or without signal.
- The walk and its rows live in the app's private files (Android `files/walk/`, iPhone Application Support `walk/`), so it resumes after the app is closed or the phone restarts.
- **Rows belong to the account that made them** (the site and email signed in, in lower case). Another account never sees, sends or reads them. Sign-out with rows still on the phone asks: **Keep for this account** (they upload when the same account signs in again) or **Discard** (they leave the phone, nothing is sent; drafts already raised stay in Jira as drafts for QA triage).

### 9.2 One row

| Field | From |
|---|---|
| `id` | new for each row, 8 to 32 lower-case letters and digits |
| `n` | the row's number in the walk, 1 up, never reused |
| room | the room in the bar when it was captured |
| words | what was said during the clip (a gallery pick: none yet) |
| `pointX`, `pointY` | where the finger pointed; with no finger found, or a gallery photo, the middle (`0.5`, `0.5`) and `pointFound: false` |
| photo | the frame (or the picked photo, made ready as in contractor-phone-contract section 6) and its `crop.jpg` |
| severity | `standard` until changed |

A row with fewer than 5 characters of words waits on the phone (the server refuses fewer) and says **Add the words**; it is raised once it has them. No clip goes in a walk: 80 clips would not fit a site's signal.

### 9.3 Upload (the outbox)

Rows go through the phone's outbox (Android `Outbox`, iPhone `Outbox`, the same files as the crew outbox but in their own folder), oldest first. Each step is recorded on the row as it succeeds, so a retry never repeats one:

1. **Create the issue** as in section 1, with the description's last line `Captured on the SmartSnagFix Capture app in a walk of <Unit>.` (plus the gallery line for a picked photo) and two more fields in `handoverlens.capture`:
   ```json
   { "severity": "standard", "walk": { "id": "<walk id>", "row": "<row id>", "n": 6, "state": "draft" } }
   ```
2. **Attach `crop.jpg`** (a refusal here only means the server cuts its own square).
3. **Attach the frame** as `capture.jpg`.
4. **Poll the read** for this row on the schedule of section 3, in the background; the row shows it as it arrives (section 5's words).

No signal: stop, keep everything, and try again 20 s later while the app is open, and on every return to the app. A refusal (4xx): the row keeps Jira's words and the next row is tried. shortcut: a create whose answer is lost on the way back can raise a second item on the retry; QA closes it at triage. Upgrade to a JQL check on `walk.row` once that field is indexed.

### 9.4 Review the walk

Every row: its photo with the ring and its number, the room, the words (tap to edit), the photo read line, and three choices: **Cosmetic**, **Standard**, **Urgent**. **Delete** takes a row out. A row whose read says `hazard: true` shows "Make it safe first.", is set to Urgent and stays Urgent, as today's hazard does. The one action at the bottom: **Send N items**. Back returns to the camera, still in the walk.

### 9.5 Send N items

For each row, in order, each step recorded on the row:

1. Finish any upload still waiting (9.3).
2. A removed row with an item is **withdrawn**, never deleted: `PUT /rest/api/3/issue/{key}/properties/handoverlens.capture` with the property as created plus `walk.state: "withdrawn"`, then `PUT /rest/api/3/issue/{key}` with `{"update":{"labels":[{"add":"handoverlens-withdrawn"}]}}` (the label edit is the issue event the server sees). Both are safe to repeat. A removed row never raised just leaves the phone.
3. A kept row: `PUT /rest/api/3/issue/{key}/properties/handoverlens.capture` with the property as created plus the final `text`, `severity`, `urgent: true` when Urgent, and `walk.state: "sent"`. When the words changed after the item was raised, also `PUT /rest/api/3/issue/{key}` with the new `summary` and `description` (same format as section 1). Both recorded on the row as done.
4. `PUT /rest/api/3/issue/{key}` with `{"update":{"labels":[{"add":"handoverlens-sent"}]}}`: a property write fires no issue event, so this label edit is the event the server sees. Safe to repeat.
5. The row leaves the phone.

**Send happens once**: a row leaves only when all its steps are done, and every step is safe to repeat after a lost answer.

### 9.6 What the server reads (today and later)

| Field | In `handoverlens.capture` | Today |
|---|---|---|
| `severity` | `cosmetic`, `standard` or `urgent` | read: the item's severity (from the phone). `urgent` keeps today's urgent handling. QA can change it at triage; once QA set it, a later phone write does not undo it. Cosmetic suggests the quick-fix lane, which QA confirms |
| `walk.id`, `walk.row`, `walk.n` | which walk and row | read: kept on the item |
| `walk.state` | `draft` until Send, then `sent`, or `withdrawn` for a row taken out in review | read: a `draft` is held out of triage (not a punch item yet; its first words are kept as the frozen raw text). `sent` makes the punch item, held for triage. `withdrawn` never makes one (one tombstone audit line); an item already made from that row is forgotten like a deleted item |
| label `handoverlens-withdrawn` | on a withdrawn row's issue | read: the same signal as `walk.state: "withdrawn"`, findable in JQL |
| label `handoverlens-sent` | on a sent row's issue | the issue event that makes the server read the property again |
| `urgent` | `true` when the inspector chose Urgent | read with `severity` |
| `text` | the final words | read: the item's raw text stays the words first said (the draft's); words edited in review are kept beside it as the reviewer's words |

Words: "Start a walk", "Review the walk: 6 items", "Added item 6 in Kitchen.", "Add the words", "Kept on this phone until there is signal.", "Send 6 items", "6 items sent for Unit 1204.", "End the walk of Unit 1204? Review its 6 items first.", "Keep for this account", "Discard"
