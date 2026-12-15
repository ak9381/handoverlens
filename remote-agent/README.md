# SmartSnagFix Worker (`handoverlens-auditor`)

One Cloudflare Worker for the Forge remote `chain-auditor`: the Auditor agent (`/a2a/json-rpc`), the photo read and the
AI before and after check (`/look`), Room in 3D (`/scan`) and public mode (`/public/*`). Every route but `/healthz` and
public mode checks the Forge Invocation Token.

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
