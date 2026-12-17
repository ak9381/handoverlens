# remote-agent: the SmartSnagFix Worker

One Cloudflare Worker (`handoverlens-auditor`) serves the Forge remote (the chain auditor, the photo read at `/look`,
Room in 3D at `/scan`) and the public phone mode (`/public/look`, `/public/fixers`, in `src/public.ts`).
Settings live in `wrangler.toml`. Secrets are set by the account owner with `npx wrangler secret put <NAME>` and are
never written in this folder.

## Workers AI budget (photo reads)

Every photo read round is one Workers AI call: Gemma 4 first (`@cf/google/gemma-4-26b-a4b-it`), and Mistral Small
3.1 only when Gemma fails or answers off the schema.

Cloudflare's pricing page (checked 15 Dec 2026):

- 10,000 neurons a day are free on both Workers Free and Workers Paid. The count resets at 00:00 UTC.
- On Workers Paid, use above that costs $0.011 per 1,000 neurons.
- On Workers Free there is no overage: past 10,000 neurons, every model call fails until the next day.
- Gemma 4 26B: 9,091 neurons per million input tokens, 27,273 per million output tokens.
- Mistral Small 3.1: 31,876 and 50,488. That is about 3.5 times Gemma, so a fallback call costs more.

Estimate per call. The pricing page does not say how a photo counts as input tokens, so these figures are
assumptions to check against the dashboard:

| Call | Input tokens | Output tokens | Neurons (Gemma) |
|---|---|---|---|
| Round 1 (photo and words) | about 1,500 | about 200 | about 19 |
| Round 2 or 3 (text only) | about 800 | about 150 | about 11 |

Caps in `wrangler.toml` (every round counts, on both routes):

| Route | Per caller | All together per day |
|---|---|---|
| `/look` (Forge sites) | `DAILY_LOOKS_CAP` 40 per site | `DAILY_LOOKS_TOTAL_CAP` 400 |
| `/public/look` (phone, no sign-in) | `PUBLIC_LOOKS_PER_DAY` 10 photos, `PUBLIC_ROUNDS_PER_DAY` 20 follow-ups per IP | `PUBLIC_LOOKS_TOTAL_PER_DAY` 80 |

At the caps, the worst day is 2,500 calls, about 47,500 neurons at 19 each. That is about 37,500 over the free
allocation, roughly $0.41 a day on Workers Paid, or about $13 for a month of judging. Mistral fallbacks raise it.
On Workers Free the same day fails after roughly 500 to 900 calls, for every site at once.

### Plan

1. The account is on Workers Free (owner, 15 Dec 2026). The caps above are set to stay under the free 10,000
   neurons a day: 480 calls at about 19 neurons is about 9,100. Past a cap the caller is told the photo read is
   resting until tomorrow; raising the item still works.
2. After a few real reads, open AI, Workers AI, and note the neurons per request. Replace the estimates above.
3. On Workers Free, lower `DAILY_LOOKS_TOTAL_CAP` and `PUBLIC_LOOKS_TOTAL_PER_DAY` so their sum stays under about
   500 calls (10,000 neurons at about 19 each), or move to Workers Paid.
4. On Workers Paid, keep the caps. They bound the bill to well under $1 a day.
5. Optional: add a budget alert for Workers AI in the dashboard.

## The AI before and after check (15 Dec)

`POST /look` with `mode: "compare"`, the raise photo (`before`) and the latest repair photo (`after`) as JPEG data
URLs, the spot on each when known (`beforeSpot`, `afterSpot`, 0..1) and the defect words. The Worker cuts each photo
around its spot with Cloudflare Images (a photo with no spot is cut at its center when the other has one), then asks
Gemma 4, with Mistral Small 3.1 if Gemma fails, inside `LOOK_BUDGET_MS`. Answer:
`{ verdict: "looks_fixed" | "still_there" | "cannot_tell", sentence, confidence, model, ms }`, one short sentence;
under 0.4 confidence it says `cannot_tell`. It counts against the photo read's daily caps (`DAILY_LOOKS_CAP`,
`DAILY_LOOKS_TOTAL_CAP`): one count per check. The Forge side stores it as the issue property `handoverlens.compare`.
A suggestion only: nothing in the gate or the sign-off reads it.

## Deploy (the account owner runs it)

The Forge app works before this deploy: until the Worker has the compare mode, "Check with AI" answers that the photos
could not be compared, and the panel and the seed's stored samples show as before.

```sh
cd remote-agent
npx wrangler deploy
curl -s https://handoverlens-auditor.<account>.workers.dev/healthz   # ok
```

No new secret, binding or variable: compare uses the `[ai]` and `[images]` bindings and the caps already in
`wrangler.toml`. Tests run from the repository root: `npx vitest run tests/compareWorker.test.ts tests/lookWorker.test.ts`.

## Public web app (no install, no sign-in)

The Android app's public mode in a phone browser, served by this Worker on its own origin as static assets
(`[assets]` in `wrangler.toml`, wrangler 4.171): `web/app.ts` is bundled into `public/app.js` by `web/build.mjs`,
which `[build]` runs before `wrangler dev` and `wrangler deploy`, and which copies the hand model from
`android/app/src/main/assets/hand_landmarker.task` (one copy in git). Any path that is not a file, so every
`/public/*` route, `/look`, `/scan`, `/a2a/json-rpc` and `/healthz`, still reaches `src/worker.ts`.

- Point and speak: the rear camera (video only), MediaPipe's hand landmarker in VIDEO mode on about 5 frames a
  second, and `web/point.ts`, a line for line port of the Android `Point.java`. Speech is the browser's own
  recognizer, run on its own; the words can always be typed. No finger seen, or no hand finder: a tap on the photo.
  "Take a photo" opens the phone's camera through `<input capture>` for older phones.
- The hand finder loads only when the camera screen opens. First load is about 62 KB before compression (page, CSS,
  script, one font). The hand finder is 17.7 MB (WASM 9.5 MB, model 7.8 MB, loaders 0.3 MB), cached by `public/sw.js`
  after first use. The service worker never caches `/public/*`.
- `public/mediapipe/`: `vision_bundle.mjs`, `vision_wasm_internal.js` and `.wasm` from `@mediapipe/tasks-vision`
  0.10.17 (Apache 2.0, Google), unmodified; see `NOTICE.txt` there for what was checked.
- Tests: `npx vitest run tests/publicWebPoint.test.ts tests/publicWebLook.test.ts` (the Point port with SelfCheck's cases, the photo and the
  request), and `node e2e/public-web.mjs` against `npx wrangler dev --port 8799` (fake camera, mocked `/public/look` with 3 rounds, a 429 and a dropped connection,
  390x844 and 360x573, light and dark).
