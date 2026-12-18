# SmartSnagFix on WhatsApp (`holdpoint-whatsapp`)

A Cloudflare Worker that lets a contractor record punch item steps by chatting with the SmartSnagFix WhatsApp number. It is one more way in, like the contractor portal: the same gate, the same rules. It never closes anything.

**Judges can't message the test number (5 verified phones max); the portal remains the judge path.** In the README and video this is labelled "WhatsApp (demo number, up to 5 phones)".

## What it does

1. Meta sends each WhatsApp message to `POST /webhook`. The Worker checks `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret, constant-time compare), answers Meta `200` at once and handles the message after.
2. A small deterministic chat (no LLM), per phone, kept 24 h in KV:
   - "hi" or "list": your open punch items and the next step to do.
   - Send a photo. Then, only if the step has them: "Crew on this step? (allowance 2)", "Membrane used in gal? (allowance 1.5)", "Door code for unit 1302?".
   - The Worker downloads the photo from Meta and sends it, signed, to SmartSnagFix's Forge webtrigger. SmartSnagFix runs the portal record path and replies, for example "Saved step 6. Next: step 7 Ponding test. Record its 30 second video in the SmartSnagFix app." or the gate's refusal.
   - "next", "skip" / "other", "1" / "2" (pick from the list), "help".
   - "done" never closes: "Done needs every step. 2 of 8 left on HL-19."
   - Numbers are read leniently ("2 guys", "1.4 gal", "1,4"). A bad answer is asked again once with the allowance, then the step starts over.
   - A new photo while answering asks "Use this new photo for step 6? yes/no".
3. Evidence honesty: WhatsApp strips photo metadata, so the step's time is Meta's message timestamp, shown to QA as "WhatsApp 2:14 PM".

Routes: `GET /webhook` (Meta's verify handshake), `POST /webhook`, `GET /health`.

The contract with the Forge side is in [CONTRACT.md](CONTRACT.md).

## Files

- `src/worker.ts`: routes, signature check, `ctx.waitUntil` processing, replies.
- `src/chat.ts`: the state machine and reply texts.
- `src/holdpoint.ts`: signed client for the Forge webtrigger.
- `src/meta.ts`: webhook parser, media download (jpeg/png only, 8 MB cap), send text, mark read. Graph API `v27.0` (set by `GRAPH_API_VERSION`).
- `src/crypto.ts`: HMAC, constant-time compare, phone normalising and masking.
- `tests/`: Vitest, with Meta-shaped fixture payloads in `tests/fixtures/`.

## Develop

```sh
npm install
npx tsc --noEmit -p .
npm test
```

Logs never contain secrets, message text or full phone numbers (last 4 digits only).

## Secrets (names only)

`WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `HOLDPOINT_WEBTRIGGER_URL`, `HOLDPOINT_HMAC_SECRET`

Akash sets them himself, from this folder (each command asks for the value; never paste them into chat or a file):

```sh
npx wrangler secret put WHATSAPP_TOKEN
npx wrangler secret put WHATSAPP_APP_SECRET
npx wrangler secret put WHATSAPP_VERIFY_TOKEN
npx wrangler secret put HOLDPOINT_WEBTRIGGER_URL
npx wrangler secret put HOLDPOINT_HMAC_SECRET
```

`HOLDPOINT_HMAC_SECRET` must be the same value as the one set on the Forge side. A long random string works, for example from `openssl rand -hex 32` run in his own shell.

Plain vars in `wrangler.toml`: `GRAPH_API_VERSION` and `WHATSAPP_PHONE_NUMBER_ID` (optional; when set, webhooks for any other number are ignored).

## KV namespace (once, before the first deploy)

```sh
npx wrangler kv namespace create CHAT
```

Paste the printed id into `wrangler.toml` under `binding = "CHAT"` (replace `REPLACE_WITH_CHAT_KV_NAMESPACE_ID`).

## Meta setup (Akash: account creation and credentials are his)

1. developers.facebook.com: Create app, type Business, add the WhatsApp product (a Meta business portfolio may be needed).
2. WhatsApp, API Setup page: note the test business number and its **Phone number ID** (put it in `WHATSAPP_PHONE_NUMBER_ID` in `wrangler.toml`). Add his own WhatsApp number as a recipient (Meta sends a code by WhatsApp). The test number can message up to 5 verified phones.
3. Generate a temporary access token (24 h) for testing, or a System User permanent token later. This is `WHATSAPP_TOKEN`.
4. App settings, Basic: the **App secret** is `WHATSAPP_APP_SECRET`.
5. Deploy the Worker (the lead does this), then WhatsApp, Configuration, Webhook: Callback URL = `https://<worker-url>/webhook`, Verify token = a string he chooses (the same value goes in `WHATSAPP_VERIFY_TOKEN`). Verify and save, then subscribe to the `messages` field.
6. Put the five secrets into the Worker himself (commands above).
7. Message the test number "hi" from his phone. A crew phone must be stored on a work order in SmartSnagFix first, or the reply is "This number is not on any work order."

Cost: messages from the test number to up to 5 verified recipients are free (Meta get-started guide). For a production number, replies inside the 24 h service window are free-form; check Meta's current rate card before going live. Messages outside the window need an approved template (not built).
