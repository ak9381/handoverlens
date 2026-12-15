# Public phone mode: the contract (Android built, iPhone to follow)

For the iPhone builder. The Android app (android/app/src/main/java/com/handoverlens/capture/Public.java and the
`P_` screens in MainActivity.java) follows exactly this. Design: docs/superpowers/specs/2026-12-15-public-phone-design.md.

The person has no Atlassian account and does not sign in. Base URL: `https://handoverlens-auditor.told-you-so.workers.dev`.
No key, no token, no header beyond `Content-Type: application/json`.

## 1. Look at the photo

`POST /public/look`

Round 1 (the photo):
```json
{ "image": "data:image/jpeg;base64,...", "pin": { "x": 0.55, "y": 0.22 },
  "words": "water stain on the ceiling under the bathroom", "zip": "78701", "round": 1 }
```
`pin` is where the finger pointed, 0 to 1 across and down the photo; leave it out when the person did not point. The
Worker cuts a crop around it (Cloudflare Images) and reads the crop and a small copy of the whole photo.

Rounds 2 and 3 (text only, never the photo; the first round's `seen` and one answer per round so far):
```json
{ "words": "water stain on the ceiling under the bathroom", "zip": "78701", "round": 2,
  "seen": "A brown water stain on the ceiling near the light.",
  "answers": [{ "q": "Is it still dripping?", "a": "Yes" }] }
```

The photo: JPEG, at most 768 px on each side, under 150 KB (the Worker refuses over 200,000 characters of data URL,
and reads the pixel size from the JPEG header). Draw the mark where the finger pointed on the photo before sending:
a ring, about 1/14 of the width across. Fresh pixels, so no EXIF and no location. Words: at most 500 characters.

200:
```json
{ "label": "What we see (a suggestion)", "seen": "A brown water stain on the ceiling near the light.",
  "trade": "plumber", "tradeLabel": "plumber", "hazard": "water",
  "safety": "Make it safe first. Turn off the water at the main valve.", "round": 1,
  "question": "Is it still dripping?", "choices": ["Yes", "No", "Not sure"] }
```
- `trade` is one of `roofer, plumber, electrician, hvac, general-contractor, drywall-painter, mold-water, structural-engineer`.
- `hazard` is one of `none, electric, water, gas, fire, structure`. The model only says whether there is a danger now
  (the same model call as the Forge `/look` route); the trade gives the kind, and the person's words ("sparks",
  "smoke", "smell gas") raise it to fire or gas.
- `question` and `choices` are absent in round 3 (and sometimes earlier). Ask at most 2 follow-up questions.
- Errors: `{ "error": "plain words" }` with 400 (bad input), 413 (photo too large), 429 (daily limit), 502 (model
  busy), 503 (not set up). Show the words as they are.

Limits: 10 photo looks (round 1) and 20 follow-up rounds a day per caller, 500 looks a day for everyone together.

## 2. Safety line: show it first, from this table, never from the model

The phone uses its own copy of this table (the Worker sends the same line in `safety`):

| hazard | line | extra |
|---|---|---|
| fire | Get everyone out now and call 911. | |
| gas | Leave the home now and call 911 from outside. Do not switch anything on or off. | |
| electric | Make it safe first. Switch off the breaker for that area and keep away from it. | |
| water | Make it safe first. Turn off the water at the main valve. | |
| structure | Make it safe first. Keep everyone away from that area. | |
| none | (nothing) | |

911 appears only for fire (fire, smoke, sparks) and gas, in the safety line's words. The phones show no call
button.

## 3. Fixers near the ZIP

`GET /public/fixers?trade=plumber&zip=78701`

200:
```json
{ "zip": "78701", "trade": "plumber", "tradeLabel": "plumber",
  "fixers": [{ "name": "Leakwise Plumbing", "trades": ["plumber"], "miles": 2.6, "licence": "SAMPLE-PLU-0301",
               "licenceState": "TX", "licenseUrl": "https://tsbpe.texas.gov/find-a-licenseregistration/",
               "phone": "512-555-0110", "email": "demo-fixer-1@example.com", "fictional": true }],
  "note": "Results come from fixers who joined SmartSnagFix. We have not checked them. DemoDev fixers are fictional, for the demo.",
  "mapsUrl": "https://www.google.com/maps/search/?api=1&query=plumber+near+78701",
  "licenceUrl": "https://tsbpe.texas.gov/find-a-licenseregistration/" }
```
- Order is nearest first. Keep it. Never add ranking words ("best", "recommended", "top", "trusted", "verified").
- `miles`, `licenseUrl`, `phone`, `email`, `since` (YYYY-MM, show "On SmartSnagFix since Dec 2026") and `fictional`
  ("Fictional, for the demo.") are each optional.
- Always show `note`. With no fixers: "No fixer who joined SmartSnagFix covers 78701 for this yet.", then
  "Check the license" (`licenceUrl`, when present) and "Search Google Maps" (`mapsUrl`).
- Limit: 60 lookups a day per caller.

## 4. Screens (one decision each)

1. Start (no saved site): "Get help with a problem at home" (no account and no sign-in) or "Sign in" (staff, crew
   and residents of a builder on SmartSnagFix).
2. "Your ZIP code": 5 digits, kept on the phone, never sent except with a look or a fixer lookup.
3. Camera: hold to record, point at the problem and say what is wrong (the crew's camera, without unit and room).
   "Choose from gallery" beside the shutter opens the system Photo Picker (no storage or library permission).
4. The photo with the mark, the words heard (editable), Retake or "Look at it". A picked photo has no pointing hand,
   so the person taps the spot, and the line under it says `Photo picked from the gallery, taken <date and time>.`
   from its own EXIF (or that it has no capture time). Nothing else changes: the same look and follow-up rounds.
5. The read: the safety line first, the photo, "What we see (a suggestion)", the
   sentence, "Who fixes it: plumber.", then the question with one button per choice, "Or say your answer" (hold to
   talk), "Send my answer", and "Find a fixer".
6. "Is the home under a builder warranty?" Yes, No, Not sure. Yes: "Report it to your builder first" with "Send the
   photo to my builder" (the share sheet) and no fixer list. No or Not sure: the list.
7. "Who can fix this near 78701": the note, then per fixer the name, "plumber, 2.6 miles", "License TX ...", the
   since line, Call, Email and "Check the license". "Change ZIP" at the top, "Search Google Maps" at the end.
   - Call opens the dialer with the number (never calls by itself).
   - Email asks "Send the photo with the email?": "Attach the photo" or "Without the photo", then opens the mail app
     with subject "A plumber job near 78701" and a message with what the person said, "What we see (a suggestion):
     ...", the questions and answers, and "Could you take a look? Please reply with when you could come and a price."
     Never the street address.

## 5. Privacy

The photo, the words and the ZIP go to our Worker and Cloudflare Workers AI (Google's open Gemma 4) for one look.
Neither keeps them: the Worker writes only daily counts keyed by a hash of the caller's IP and the day. The ZIP is
kept on the phone. The photo stays in the app's cache until Retake or the next photo, and leaves the phone only when
the person attaches it to an email or shares it with their builder.

## 6. Style

Neutral gray ground (#EEEEEE), ink #1E1F21, subtle #4E5054, the action in #1E4E8C, the safety line in #B3261E. No
pure white, no pills (2 pt corners), no middle dots, no em or en dashes, no emoji, no arrows on buttons, no eyebrows.
Buttons at least 56 pt tall (64 to 80 for the main ones). VoiceOver: titles are headings, every button says what it
opens ("Call Leakwise Plumbing. Opens the dialer.").
