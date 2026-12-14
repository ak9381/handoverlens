# Public phone mode (15 Dec)

**Problem.** Someone with a leak, a dead outlet or a cracked ceiling at home has no builder login and no Atlassian
account. Today SmartSnagFix only helps people signed in to a site, so this person gets nothing: no read of the
photo, no word on whether it is dangerous, and no list of people nearby who fix it.
**How the agents solve it.** The phone app gets a second door, "Get help with a problem at home", with no sign-in.
The person points and speaks as the crew does. Google's open Gemma 4 vision model on Cloudflare Workers AI reads the
photo and the words through our Worker. Rules say how to make it safe first, and the model asks up to two follow-up
questions. The Worker then lists approved SmartSnagFix fixers near the ZIP, nearest first. The person calls or emails
the one they choose. Nothing is kept: not the photo, not the words, not the ZIP.

Owner, 15 Dec: "a non-resident version where anyone can click a photo and ask to analyze and find their best suited
contractor/fixer". Hangs off core flow step 1 (raise a defect with a photo) and the fixer network (14 Dec spec).

## Worker routes (remote-agent/, the existing `handoverlens-auditor` Worker)

All public routes live under `/public/`. They are new, separate routes. The photo read is the same call as the
Forge-authenticated `/look` route: worker.ts hands `runLook` (with the crop around the pin) to the public route, so
the prompt, models (Gemma 4, then Mistral Small 3.1), checks and time budget are shared (remote-agent/src/look.ts).

| Route | Who | In | Out |
|---|---|---|---|
| `POST /public/look` | anyone, no sign-in | `{ image?: "data:image/jpeg;base64,...", pin?: {x, y}, seen?, words, zip, round: 1..3, answers?: [{q, a}] }`. Round 1 needs the image; rounds 2 and 3 are text only and send the first `seen` | `{ seen, trade, tradeLabel, hazard, safety, question?, choices?, round, label }` |
| `GET /public/fixers?trade&zip` | anyone, no sign-in | a fixer trade key and a 5 digit ZIP | `{ zip, trade, fixers: [...], note, mapsUrl, licenceUrl? }` |
| `POST /public/directory` | the Forge app only (Forge Invocation Token checked) | `{ fixers: PublishedFixer[] }` | `{ ok, count }` |

Limits on `/public/look`:
- Rate: 10 photo looks (round 1) a day per caller and 20 follow-up rounds a day per caller; 500 looks a day for
  everyone together, which bounds the Workers AI bill. The caller key is a SHA-256 of the IP and the day, so no IP
  is stored. Counts sit in Workers KV with a two-day expiry. KV has no atomic add, so two calls in the same instant
  can both pass. That is a small overshoot, written as a shortcut in the code.
- Image: a JPEG data URL, at most 200,000 characters (about 150 KB), and at most 768 px on each side. The Worker
  reads the size from the JPEG header and refuses anything larger.
- Words: at most 500 characters. Answers: at most 2, 200 characters each.
- Zero retention: the image, the words and the ZIP are never written to KV or logs. Replies carry
  `Cache-Control: no-store`. Gemma 4 on Workers AI states zero data retention.
- `/public/fixers` has its own cap of 60 lookups a day per caller, so nobody can scrape the directory.

The read: `seen` is labelled a suggestion. `trade` is one of the fixer trade keys (src/core/fixer.ts). The model
says only whether there is a danger now; the trade gives the kind (`electric | water | structure`), and words the
person says ("sparks", "smoke", "smell gas") raise it to `fire` or `gas`. `safety` comes from a fixed rule table, never from
the model:

| hazard | safety line |
|---|---|
| fire (fire, smoke, sparks) | Get everyone out now and call 911. |
| gas | Leave the home now and call 911 from outside. Do not switch anything on or off. |
| electric | Make it safe first. Switch off the breaker for that area and keep away from it. |
| water | Make it safe first. Turn off the water at the main valve. |
| structure | Make it safe first. Keep everyone away from that area. |
| none | (no line) |

911 appears only for fire and gas.

## The published directory

When QA or a Jira admin approves, declines or changes a fixer, the Forge app pushes the site's snapshot through
the existing remote (`chain-auditor`, `invokeRemote`, no manifest change) to `POST /public/directory`. Only fixers
who are approved and ticked "Show my business to people nearby who ask SmartSnagFix" on the join form go in, and
only these fields: business name, trades, base ZIP, miles they travel, license number and state, phone or email,
and the approval month ("on SmartSnagFix since"). Account ids, request keys and who approved them stay in Forge.
The Worker keeps one snapshot per installation (`pubdir:<installationId>`, at most 500 fixers) and merges them.

Demo: while `PUBLIC_DEMO_FIXERS = "on"` in wrangler.toml, the 8 fictional DemoDev fixers (src/seed/fixers.ts) are
added with 555 phone numbers and example.com emails, labelled fictional.

`/public/fixers` ranks with the same `nearestFixers` code as the fixer network (straight-line miles between ZIP
centres), nearest first, up to 5. No ranking words. Every answer also carries the Google Maps search link and the
state's license board link for that trade (`tradeLicenceUrl`), the fallback when nobody is near.

## Phone (Android now; iPhone from docs/public-phone-contract.md)

One decision per screen:
1. Start (no saved site): "Sign in" (staff, crew, resident) or "Get help with a problem at home".
2. ZIP, typed once and kept on the phone.
3. Camera: point and speak (the crew's camera flow, without the unit and room bar).
4. Photo and words: the mark where the finger pointed, the words heard, "Look at it".
5. The read: the safety line first when there is a hazard, "What we see (a suggestion): ...", the trade, then the
   question with tap answers and Hold to talk. Up to 2 rounds. Then "Find a fixer".
6. "Is the home under a builder warranty?" Yes: "Report it to your builder first", no fixer list. No or Not sure:
   the list.
7. "Who can fix this near 78701": rows with name, trade, miles, license number, "Check the license", "On
   SmartSnagFix since", Call and Email. "Results come from fixers who joined SmartSnagFix. We have not checked them."
   Call opens the dialer. Email opens the mail app with the read in the message; the photo goes only if the person
   picks "Attach the photo".

What leaves the phone: the photo (768 px at most, with the mark drawn on it), the words and the ZIP, to our Worker
and Workers AI. Neither keeps them. The ZIP stays on the phone in app storage.

## Tests

- Worker (tests/publicWorker.test.ts): rate limit per caller and total, image size cap (bytes and pixels), round
  rules, no KV write holds the image or words, safety table and word overrides, fixers nearest first, snapshot
  shape refused when it carries extra fields, the directory route needs the Forge token.
- Forge (tests/publicDirectory.test.ts): approving a consented fixer pushes only the published fields; a fixer who
  did not tick the box, a pending one and the fictional ones are never pushed; decline removes.
- Android SelfCheck: ZIP check, the look payload, the safety table, no ranking words in any public string.
- k6: the join form's new consent box (journey and edge).
