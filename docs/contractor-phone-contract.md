# Phone contract: crews and residents (no Jira seat)

This is the contract an iPhone build must match. The Android build is `android/app/src/main/java/com/handoverlens/capture/`
(`PortalActivity`, `PortalClient`, `PhoneBlock`, `Spoken`, `Outbox`, `Shot`); the server side is `src/service/phone.ts`,
`src/core/phoneBlock.ts` and `src/core/spoken.ts`. Shared fixtures, read by both the server tests and the phone's
SelfCheck: `android/app/src/debug/assets/spoken-cases.json` and `android/app/src/debug/assets/job-card-sample.txt`.
An iPhone build should run the same two files in its own tests.

## 1. Identity: who can use it, and the fallback

- The phone signs in with the person's Atlassian email and an API token, sent as HTTP basic auth to their own site
  only. The token is kept encrypted on the phone (Android Keystore; on iPhone, the Keychain).
- A portal-only customer account cannot use the REST API. Atlassian: "users will need to have an Atlassian Account to
  authenticate against the REST API"; a site admin converts a portal-only customer (Site administration, Jira Service
  Management, Portal only customers, Convert to Atlassian Account), then the person makes an API token at
  id.atlassian.com, Security, API tokens, and uses email plus token as basic auth.
  Source: https://support.atlassian.com/atlassian-cloud/kb/jira-service-desk-cloud-rest-api-changes-to-atlassian-account/
- A customer with an Atlassian account and no Jira licence may call the JSM customer API on their own requests:
  `GET /rest/servicedeskapi/request` ("For customers, the list returned will include request they created (or were
  created on their behalf) or are participating in only"), `GET /rest/servicedeskapi/request/{key}` (same limit),
  `POST .../servicedesk/{id}/attachTemporaryFile` ("Permission to add attachments in this Service Desk"),
  `POST /rest/servicedeskapi/request` ("Permission to create requests in the specified service desk"), comments and
  attachments on their own requests.
  Source: https://developer.atlassian.com/cloud/jira/service-desk/rest/api-group-request/ and
  https://developer.atlassian.com/cloud/jira/service-desk/basic-auth-for-rest-apis/
- Fallback, built in: when neither `/rest/api/3/myself` nor the customer API accepts the token, sign-in says "This
  account can't sign in with a token. Crews and homeowners need an Atlassian account: ask the site team to convert
  your portal account, then make an API token. Until then, use the portal in the browser." and shows "Open the portal
  in the browser" (`https://{site}/servicedesk/customer/portals`). The portal's own step screen records steps.
  A crew lead with a Jira seat uses the same phone flow.
- Policy note: Atlassian's basic-auth page says apps that collect API tokens do not meet its security requirements for
  cloud apps. This app is the person's own tool on their own phone, as the QA capture app already is; a distributed
  product would use OAuth 2.0 (3LO).
- Not yet seen on the dev site: whether `avi:jira:commented:issue` fires for a customer's comment on a JSM request.
  JSM requests are Jira issues, and the server only needs the comment id; check it with `forge logs` on the first try.

## 2. Sign-in decides the mode

1. `GET /rest/api/3/myself` works and the SmartSnagFix units property can be read (the QA app's own catalog load):
   **qa**, the existing capture app.
2. Else `GET /rest/servicedeskapi/request?requestOwnership=ALL_REQUESTS&requestStatus=ALL_REQUESTS&limit=50`:
   if any request's description holds a job card (a line starting `SSF1 job;`): **crew**; otherwise **resident**.
3. Neither works: the fallback above. A Jira user on a site without a portal: **qa**.

The mode is stored with the sign-in and used on the next launch. Sign-out is a long press on the screen title, then a
confirm (never a plain tap). Items waiting in the outbox stay on the phone.

## 3. Phone to server: one comment with one SSF1 line

Every step, report photo and answer is a public comment on the person's own request. With a photo, it is one call pair:

1. `POST /rest/servicedeskapi/servicedesk/{serviceDeskId}/attachTemporaryFile` (multipart field `file`, file name
   `ssf-{id}.jpg`, headers `X-Atlassian-Token: no-check`, `X-ExperimentalApi: opt-in`).
2. `POST /rest/servicedeskapi/request/{key}/attachment` with
   `{"temporaryAttachmentIds":[...],"public":true,"additionalComment":{"body":"<the comment>"}}`.

Without a photo: `POST /rest/servicedeskapi/request/{key}/comment` with `{"body":"<the comment>","public":true}`.

The comment is three parts: a plain sentence, the SSF1 line, and optionally `Said: <the words>` (at most 500
characters). Fields are separated by `; `; a value never holds `;` or a line break (replace them with `,`).

```
Step 6 sent from the SmartSnagFix phone app.
SSF1 step; id 3f2a9c1e2b4d7a10; step 6; photo ssf-3f2a9c1e2b4d7a10.jpg; taken 2026-12-15T10:21:00Z; crew 3; hours 2.5; material 1.75 gal; qty 40; reading 0.5; door 4821
Said: three guys two and a half hours one and three quarter gallons forty square feet
```

| kind | fields |
| --- | --- |
| `step` | `id` (required), `step` (1 to 200), `photo`, `taken` (ISO time the camera returned the photo, or a gallery photo's own EXIF time; left out when a gallery photo has none), `crew` (whole people), `hours`, `material` (number, then the step's unit), `qty`, `reading` (test steps), `door` (the unit's door code when the card says `door yes`), `picked gallery` (section 6) |
| `photo` | `id`, `photo`, `taken`: the resident's report photo, sent right after the report request is made |
| `answer` | `id`, `fixed yes` or `fixed no`, `photo` (with No), then `Said:` (what is still wrong) |
| `crew` | `id`, `day` (YYYY-MM-DD, the day on the card's `SSF1 labor` line), `photo` (`ssf-{id}.jpg`), `taken`, then up to two more crew photos `photo2 ssf-{id}-2.jpg`, `taken2`, `photo3 ssf-{id}-3.jpg`, `taken3`; optional `sheet ssf-{id}-sheet.jpg` and `sheettaken` (a sign-in sheet or gate log); `names` (the workers, separated by `, `; a comma inside a name becomes a space); optional `note` (at most 200 characters on the line, as every value). Section 11. |

Rules the server enforces (the phone shows its reply, never decides):

- `id`: 8 to 32 lower-case letters and digits, new for each item; `photo` must be exactly `ssf-{id}.jpg`.
- The same id twice on a request records once; a refused item frees its id, so a resend after a fix can go through.
- The author is Jira's comment author. A crew member must be mapped to the work order's company in Settings and have
  no site team role; a resident must be the reporter of the request.
- A step goes through the portal's record path: photo time and reuse fingerprint, door code, order and hold times,
  test readings, crew and material allowances (over goes to an engineer), the trail ("Recorded step 6 on the phone").
- The material unit, when sent, must be the step's own unit. Convert before sending (section 5).

The server answers on the same request, in plain words with a short reference to the id:
`Step 6 saved. Claimed 3 crew, allowance 2: over the allowance, an engineer will check it. (ref 3f2a9c1e)` or
`Step 4 not saved: that door code doesn't match this unit. (ref 9b1e0c44)`. A No answer gets
`Thanks for telling us. We reopened it as HL-81; this time every repair step is checked.`

A crew evidence comment (section 11) attaches every photo in one call pair (all the temporary attachment ids at once):

```
Crew evidence for Nov 25 sent from the SmartSnagFix phone app.
SSF1 crew; id c0ffee12ab; day 2026-11-25; photo ssf-c0ffee12ab.jpg; taken 2026-11-25T16:00:00Z; photo2 ssf-c0ffee12ab-2.jpg; sheet ssf-c0ffee12ab-sheet.jpg; sheettaken 2026-11-25T12:30:00Z; names Ana Ruiz, Ben Cole, Joe Kim; note Ben and Joe came at 11, after the gate count
```

### The video of a critical step

The crew records up to 30 s in the phone's camera app and says what they did (SpeechRecognizer, typed when speech is
not there). The phone keeps 6 frames from the middle of 6 equal parts, each 768 px or less and 170 KB or less, encoded
fresh (no EXIF). The video file never leaves the phone. The frames go as attachments `ssf-{id}-f1.jpg` to
`ssf-{id}-f6.jpg` with one comment:

```
Video of step 5 sent from the SmartSnagFix phone app.
SSF1 video; id {id}; step 5; frames 6
Said: Gauge held at 100 psi for 15 minutes.
```

The server runs the same path as the panel and the portal: the AI check marks it Green or Suspicious, the site
engineer is told, and he approves, visits within 24 hours or rejects. A second video for the same step is refused.

## 4. Server to phone: the job card and the status comments

The crew's repair request description holds the job card under the intro sentence. SmartSnagFix rewrites it after
every chain change. Read only the lines that start with `SSF1 job;` and `SSF1 card;`, after removing a backslash
before any character (Jira's wiki text may add one). See `job-card-sample.txt` for a whole card.

```
SSF1 job; item HL-3; unit Unit 1204; room Master bath; next 0; total 8; due 2026-12-18; door yes; lane proven; open yes
SSF1 card; step 5; state waiting; kind test; name Pressure test at 100 psi, held 15 min; photo Gauge photo ...; reading psi drop, max, 1.5; witness yes; video yes
SSF1 card; step 6; state locked; kind work; name Apply membrane, two coats, 4 in up the wall; photo Photo of both coats with the upturn visible; crew 2; material Membrane, 1.5, gal; qty Membrane area, sq ft
```

- `next 0`: nothing to record now (`total 0`: the plan is not approved yet). `open no`: signed off.
- `state`: `done`, `waiting` (with the site engineer, a headcount or an engineer), `next`, `redo` (sent back, take it again),
  `numbers` (the engineer sent back the numbers only: send the step with no photo), `locked`.
- `material Name, max, unit`: the name may hold commas, the last two parts are the numbers. `qty Name, unit`.
  `reading unit, max|min, value`. `witness yes` (the key stays): a critical step, hard to verify once covered, so the
  crew records a video of it. `video yes`: the step is recorded and its video is due (the phone asks for it);
  `video sent`: the crew waits for the site engineer. The next step stays locked until he approves.
- `photo` is what the photo must show. Shown as "The photo must show: " plus the text without a leading "Photo of ".
- `SSF1 labor; day 2026-11-25; notseen 2; withheld 640; currency USD; state open|waiting|rejected; reason <QA's words>`:
  a day this job was worked when the bill withholds labor for workers not counted on site (section 11). `withheld`
  and `currency` only when the work order has a labor rate; `reason` only on `rejected`. The lines follow the step
  lines; none when nothing is asked. See `labor-card-sample.txt`.

Residents read the app's own status comments on their report: the newest comment starting with one of `Reported.`,
`Already reported.`, `Not a defect.`, `Open.`, `Being fixed.`, `Ready to sign.`, `Proven.` gives the status word.
`Proven.` with no later answer from the resident (`SSF1 answer;`) and no `Thanks for telling us.`: ask "Is it fixed?".
Without any status comment, the request's status category gives Open, Being fixed or Proven. Staff names never show:
every app comment names roles only.

## 5. "Say materials and labor": the fixed-rule parser

Hold to talk (or tap to start and tap to stop) runs the phone's own speech recognizer in English; the words go through
fixed rules, never a model, for THAT step only. `spoken-cases.json` holds 41 cases with the expected crew, hours,
material and quantity; both builds must pass all of them.

- Numbers: digits, `1/2`, `1,200`, words to ninety-nine, `hundred`, `dozen`, `half`, `a half`, `a quarter`,
  `three quarters`, `two point five`, `one and a half`, `a couple of`, and `a`, `an`, `another` as 1 before a unit.
- Crew: a whole number before `guys`, `men`, `people`, `workers`, `helpers`, `crew`, ... (`two of us`, `crew of three`,
  `a 2 man crew`); `me and two helpers` is 3; `just me`, `by myself` is 1.
- Hours: `three hours`, `an hour and a half`, `three hours and a half`, `forty five minutes`, `half a day` (4),
  `all day` or `a full day` (8). Hours are for the record only; labor on the bill is the crew and the daily headcount.
- Material: a number with the step's unit, or a unit that converts exactly: gal, qt, l, ml; sq ft, sq m; ft, m, in;
  lb, kg, oz. Containers (roll, bucket, pail, bag, box, tube, sheet, piece, can, tile) never convert. Amounts said
  twice add up (`a gallon then another half gallon` is 1.5). A converted amount says where it came from ("Said as 2 l").
- Quantity: a number in the step's quantity unit (`forty square feet`).
- Anything else with a unit is listed as "Not on this step's list, so not counted" and never sent.
- Each line shows against its allowance in one sentence: `Crew: 2, within the allowance of 2.` or
  `Membrane: 2 gal. Over the allowance of 1.5 gal, so an engineer checks it.` (over in the refused color).
- The crew edits with Less and More (64 dp each; crew by 1, hours by 0.5, material by 0.25 when the allowance is at
  most 5, else 1, quantity by 1). Send is the confirm.

## 6. The photo

- Taken with the phone's own camera app (no hand tracking needed). The app turns it upright, scales it to at most
  1600 px on its long side and writes a fresh JPEG of at most 160 KB (the server's limit is 230,000 characters as a
  data URL), stepping quality down from 85 to 45, then the size down by a quarter, until it fits.
- The fresh JPEG has no EXIF: no place leaves the phone. `taken` is the moment the camera returned the photo.
- A resident's mark is drawn into the photo (a ring, paper outline) before it is sent, so the site team sees the spot.
- "Choose from gallery" sits under every Take photo (crew step, Retake on the claim, resident report, the pin screen,
  and `No, photo from the gallery` on Is it fixed?). It opens the system Photo Picker (`ACTION_PICK_IMAGES`, the file
  picker on phones without it; PhotosPicker on iPhone), so the app asks for no storage or library permission. A picked
  photo is made ready exactly like a camera one (upright, at most 1600 px, a fresh JPEG of at most 160 KB, under the
  server's `PHONE_MAX_PHOTO_BYTES` of 172,000) and then takes the same screens.
- A picked photo's `taken` is its own EXIF capture time, read as `exifCapturedAt` in `src/core/exif.ts` reads it
  (DateTimeOriginal, else DateTimeDigitized, with its offset tag when present, else the phone's local time; year 0000
  or an unreadable value is no time). Never the moment it was picked. No EXIF time: no `taken`.
- The record says so: the lead sentence gets `Photo picked from the gallery, taken Dec 14, 2026, 9:30 AM.` (or
  `Photo picked from the gallery. It has no capture time.`) on a step, a report photo, a report's description and a No
  answer, and the phone shows the same line under the photo.
- A crew step photo also gets `; picked gallery` on its SSF1 line when it has no EXIF time, or its time is more than
  10 minutes (the server's clock allowance) before the step opened. The step's open time is the card's optional
  `opened <ISO time>` on its `SSF1 card;` line when the server writes one, else the request's created time. The phone
  does not block it: the photo time gate decides, and QA sees the mark. The server reads unknown fields as nothing
  today; recording `picked` on the stage is the server's to add.

## 7. The outbox

Every step, answer and report is written to the phone first (the comment, the request key, the service desk id and
the photo file), then sent. It leaves the phone only after the portal accepted it. Without signal it stays, and the
lists say "1 item is kept on this phone until there is signal." A report keeps the request key it was given before its
photo is sent, so a retry never raises a second request. The outbox is sent again on every list refresh.
The QA app's walk rows use the same outbox in a folder of their own, so a crew or resident never sends them
(photo-look-contract.md, section 9).

## 8. Screens and words (one decision per screen)

Crew:

| screen | content | the one action (bottom, 64 dp) |
| --- | --- | --- |
| My jobs | rows: last photo sent on the job (or a plain tile), `Unit 1204, Master bath`, `Next: step 6, <name>`, `Due in 3 days` / `Due today` / `2 days overdue` (overdue in the refused color; words, never a pill) | tap a row |
| Job | the place, `HL-3. Due in 3 days`, the steps as rows: number, name, `Done` / `Being checked` / `Next` / `Take again` / `Fix the numbers` / `Later`; the current one outlined | `Record step 6` |
| Step | `Step 6 of 8`, the name, `The photo must show: ...`, `After the photo, record a 30 second video of this step.` on a critical step | `Take photo` (`Choose from gallery` under it) |
| Video | `Step 5 is hard to check once covered. Record a 30 second video and say what you did.`, the 6 frames kept, `What you did` (typed) and `Hold to talk` | `Record video`, then `Send video` (`Record again` under it) |
| Claim | the photo (Retake photo, Choose from gallery), the picked line in the refused color when the step mark applies, reading stepper only on a test step with its limit, `Say materials and labor`, `Heard: ...`, Crew, Hours, the material, the quantity, each with its line; `Door code from this unit's door` when the card says so | `Send` |
| Sent | `Step 5 sent. Now record its video.` (a critical step), `Video of step 5 sent. Wait for the site engineer to check step 5.`, or `Step 6 sent. The site team will check it.`; offline: `Step 6 is kept on this phone. It sends when there is signal.`; `The site team answers on the job in the portal. A refusal says why.` | `Next step` (the next step not done), then `My jobs` |

Resident:

| screen | content | the one action |
| --- | --- | --- |
| My home | an `Is it fixed? <room>` card for each proven request not answered, then My requests: photo, room, status word, `Changed 3 hours ago`; a row opens the request in the browser | `Report a problem` (`Choose from gallery` under it) |
| Photo | the phone's camera app | the shutter |
| Where is the problem? | the photo, tap to mark, the picked line for a gallery photo, `Choose from gallery` | `Next` (Retake beside it) |
| What is wrong? | room buttons (Kitchen, Bath, Master bath, Bedroom, Living room, Hall, Laundry, Balcony, Garage, Other), the words with Hold to talk, `Is it dangerous right now?` Yes / No | `Send` |
| Sent | `Your report is sent. The site team will look at it.`; dangerous: `Make it safe first. Turn off the water or power if you can, and call the site office.` | `My home` |
| Is it fixed? | the photo, `<room>. The repair was checked and signed off by someone who did not do it.` | `Yes` / `No` (No: camera, then `What is still wrong?`, Send); `No, photo from the gallery` under them |

The report request: type `Report a problem in my home` (found by name in the person's service desks),
summary `<Room>: <first 60 characters>`, description `<words>`, a blank line, `Room: <Room>. Dangerous right now: yes,
it is not safe.` (or `no.`), then `Sent from the SmartSnagFix phone app.`. The server makes the punch item from it.

## 9. Style

Neutral grays from the web tokens (ground `#EEEEEE`, raised `#FAFAFA`, paper `#F6F6F6`, ink `#1E1F21`, subtle
`#4E5054`, rule `#7D7D7D`, refused `#B3261E`), no pure white, the one action filled in ink at the bottom, 64 dp
targets, 2 dp corners (no pills), no arrows on buttons, no eyebrows, no middle dots or dashes, every control with a
spoken label, titles as headings, status lines as polite live regions.

## 10. Checks to mirror

- All `spoken-cases.json` cases, a converted amount, and a unit not on the step.
- The SSF1 lines byte for byte (step with every field, step without photo, answer, photo), new ids, a value with `;`.
- `job-card-sample.txt`: head, step 6 material and quantity, step 5 reading, escapes, the next step after a send.
- Mode from requests (a card makes a crew), Proven and unanswered asks, answered does not.
- A 1500 x 2000 noisy photo fits 160 KB, turned on its side, with no EXIF time or place.
- Gallery: a file with DateTimeOriginal `2026:12:14 09:30:00` and offset `-06:00` reads `2026-12-14T15:30:00Z`; the copy
  sent fits 160 KB and carries no EXIF; no offset is local time; 0000 or a broken date is no time; marked with no time
  or more than 10 minutes before the step opened, not marked within it; the picked SSF1 step and answer lines byte
  for byte; the picker intent resolves. The outbox keeps an item and
  its photo until sent, and refuses an id that is not letters and digits.

## 11. Crew evidence: "show the workers"

The bill pays labor per person-day as the lower of the crew claimed on that day's steps and the crew the site
engineer counted at the daily headcount (`src/core/muster.ts`). When fewer were counted than claimed, the money for
the workers not seen is withheld, and the contractor may show who worked. The rule never changes; QA's accepted
review raises that day's headcount (at most to the crew claimed), and the bill recomputes. Server:
`src/core/laborEvidence.ts`, `src/service/billing.ts` (`submitEvidenceFor`, `reviewLaborEvidence`),
`src/service/phone.ts` (`phoneCrewEvidence`). Fixtures both phones check: `labor-card-sample.txt` (a card with a
rejected request) and `crew-comment-sample.txt` (the comment byte for byte).

- The ask, from each `SSF1 labor` line: `2 workers not seen on site on Nov 25. Show who worked.` (`1 worker` for one).
  With `withheld`: `$640 withheld.` under it. `state waiting`: `Your evidence is with the site engineer for review.` and no button.
  `state rejected`: `Not accepted: <reason>` in the refused color, and the button again (they may send more).
- What they send: one to three photos of the crew at work (camera or gallery, each made ready as in section 6),
  the workers' names (required, at most the crew claimed that day, 50 at most), an optional photo of the sign-in sheet
  or gate log, one optional note. `taken` is the camera's moment or a gallery photo's own EXIF time (none: left out).
- The server marks, never refuses, a photo whose capture date (site time zone) is not that day or has none; the
  phone shows `Taken on another day, so it is marked.` or `No capture date, so it is marked.` under such a photo.
  A camera photo taken today for an earlier day is marked: that is the rule, and the screen says so before Send.
- The server's reply on the request: `Crew evidence for Nov 25 saved. The site engineer reviews it.` (plus `2 photos
  were not dated that day, so they are marked.`) or `Crew evidence for Nov 25 not saved: <why>`. Sending again while one
  is waiting is refused.
- Who reviews: the site engineer (QA) only, never the contractor, never someone who recorded a step with crew that
  day, never the sender. Reject needs a reason, which the card's `reason` carries back to the crew. The phone never
  decides anything.

| screen | content | the one action |
| --- | --- | --- |
| Job | under the steps, one row per `SSF1 labor` line: the ask sentence, the amount, the state line | tap the row (open or rejected only) |
| Show who worked | the ask, `Photos of the crew at work that day` (up to 3 thumbnails, each with its mark line), `Take photo` with `Choose from gallery` under it, `Names of the workers` (one field, commas between), `Sign-in sheet or gate log (optional)` photo, `Note (optional)` | `Send` |
| Sent | `Your evidence is with the site engineer for review.`; offline: `Kept on this phone. It sends when there is signal.` | `My jobs` |
