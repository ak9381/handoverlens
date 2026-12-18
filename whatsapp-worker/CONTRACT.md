# Worker to SmartSnagFix contract (WhatsApp)

The `holdpoint-whatsapp` Worker calls one Forge **webtrigger** on SmartSnagFix. This page is the contract the Forge side must implement. The Worker side is `src/holdpoint.ts`.

The Worker is one more way in, like the portal: the Forge side runs the **same record path and the same gate**. It never closes, signs off or approves anything, and there is no "done" operation.

## Transport

- `POST <HOLDPOINT_WEBTRIGGER_URL>` (https only), body is JSON, UTF-8.
- Headers (Forge receives header names lowercase, values as arrays):
  - `content-type: application/json`
  - `x-holdpoint-timestamp: <unix seconds>`
  - `x-holdpoint-signature: sha256=<hex>` where `<hex>` is lowercase hex of **HMAC-SHA256(HOLDPOINT_HMAC_SECRET, "<timestamp>.<raw body>")**.
- The timestamp is inside the signed string so it can't be changed without breaking the signature.

### What the Forge side must check, in this order

1. Both headers present, signature matches the format `^sha256=[0-9a-f]{64}$`. Otherwise `401`.
2. `abs(now_seconds - timestamp) <= 300` (5 minutes). Otherwise `401` (replay).
3. Recompute the HMAC over `timestamp + "." + event.body` (the raw body string, before any JSON parse) and compare in constant time (`crypto.timingSafeEqual` on equal-length buffers). Otherwise `401`.
4. Parse JSON; unknown `op` or bad fields: `400`.
5. Business results, including refusals, are `200` with `ok: false`. Any non-2xx reply, or no reply in 20 s, makes the Worker tell the contractor "Something went wrong, send the photo again." and leaves that WhatsApp message unseen, so a redelivery is handled again.

The secret is made by a Jira admin in SmartSnagFix: **Settings > Contractors > WhatsApp > Make the shared secret**. SmartSnagFix keeps it in Forge's encrypted secret storage and shows it once; Akash pastes it into the Worker with `npx wrangler secret put HOLDPOINT_HMAC_SECRET`. The same panel shows this site's webtrigger URL (Forge `webTrigger.getUrl('hl-whatsapp')`) for `npx wrangler secret put HOLDPOINT_WEBTRIGGER_URL`. Making a new secret stops the old one at once.

### Limits

- Forge caps an invocation request at 5 MB and a webtrigger run at 55 s. The Worker forwards photos up to **3,600,000 bytes** raw (about 4.8 MB as base64 in JSON) and waits up to **20 s** for a reply (Cloudflare may stop work in `ctx.waitUntil` about 30 s after the webhook response).
- Response body: JSON, `{ statusCode: 200, headers: { 'Content-Type': ['application/json'] }, body: JSON.stringify(result) }`.

## Phone numbers

`phone` is always **E.164 digits without the plus**, for example `16505551234` (WhatsApp's `wa_id`). The Forge side must store crew phones on the work order in the same form (strip spaces, brackets, dashes, a leading `+` or `00`) and resolve `phone` to exactly one crew member. No match: `UNKNOWN_PHONE`, nothing stored. Never trust anything else in the body for identity.

## `openSteps`

Request:

```json
{ "op": "openSteps", "phone": "16505551234" }
```

Response, known phone:

```json
{
  "ok": true,
  "crewName": "Sample Crew A",
  "items": [
    {
      "issueKey": "HL-19",
      "unit": "1302",
      "room": "Kitchen",
      "step": {
        "seq": 6,
        "name": "Apply membrane",
        "instruction": "Two coats, full cure between",
        "crewMax": 2,
        "material": { "name": "Membrane", "max": 1.5, "unit": "gal" },
        "witness": false,
        "doorCode": true
      },
      "left": 3,
      "total": 8
    }
  ]
}
```

- One entry per open punch item assigned to this crew member's work order(s), in the order they should do them. The Worker shows up to 9.
- `step` is the **next step the gate would accept** on that item (approved plan, order enforced).
- `crewMax` present: the Worker asks "Crew on this step? (allowance 2)". Absent: no crew question.
- `material` present: the Worker asks "Membrane used in gal? (allowance 1.5)". Absent: no question.
- `doorCode: true`: the Worker asks for the door code. `witness: true` (the key stays): a critical step; the Worker adds "Record its 30 second video in the SmartSnagFix app." (WhatsApp takes no video; the gate enforces it).
- `left`: steps on the item not yet recorded, including this one. `total`: steps in the approved plan. Used for "Done needs every step. 3 of 8 left on HL-19."
- `unit` is the unit number or label ("1302" or "Unit 1302"); `room` is the room name.

Response, unknown phone:

```json
{ "ok": false, "code": "UNKNOWN_PHONE" }
```

## `recordStep`

Request:

```json
{
  "op": "recordStep",
  "phone": "16505551234",
  "issueKey": "HL-19",
  "seq": 6,
  "photo": { "base64": "<standard base64 of the exact bytes>", "mime": "image/jpeg", "sha256": "<lowercase hex SHA-256 of the bytes>" },
  "sentAt": "2026-12-08T14:14:00.000Z",
  "crew": 2,
  "materialQty": 1.4,
  "doorCode": "4471",
  "waMessageId": "wamid.HBgLMTY1..."
}
```

- `crew`, `materialQty`, `doorCode` are present only when the step asked for them (see `openSteps`).
- `photo.mime` is `image/jpeg` or `image/png`. The Worker already checked the bytes against Meta's own SHA-256 for that media. The Forge side should still recompute `sha256` from the decoded bytes, refuse on mismatch, and use it for the duplicate-photo check.
- `sentAt` is **Meta's message timestamp** for the photo (WhatsApp strips photo metadata, so capture time can't be read). Record it as the step's time with source `whatsapp`, shown to QA as "WhatsApp 2:14 PM", a weaker mark than "photo in app". The 48 h and before-raised rules use it.
- Ranges the Worker already enforces (the Forge side must check again): `crew` integer 1 to 50, `materialQty` 0 to 10,000 with at most 3 decimals, `doorCode` 1 to 32 characters. Over the allowance is **not** an error: record it and flag it for an engineer, exactly like the portal.
- The Forge side must re-resolve `phone`, check that `issueKey` is on that crew member's work order and that `seq` is the next open step, then run the existing portal record path. The gate decides.
- A step of kind `test` needs a reading, which this contract does not carry. `openSteps` lists it with "This step needs a reading: record it in the contractor portal." in `instruction`, and `recordStep` refuses it with that advice. A claim sent back for numbers only is also done in the portal, so `openSteps` leaves that item out.

Response, saved:

```json
{ "ok": true, "message": "Saved step 6. Next: step 7 Ponding test. Record its 30 second video in the SmartSnagFix app.", "next": { "seq": 7, "name": "Ponding test" } }
```

Response, refused by the gate (shown to the contractor word for word):

```json
{ "ok": false, "message": "Refused: this photo was already used on step 5. Take a new photo." }
```

`message` is plain text for a phone, under 1,000 characters, no em or en dashes, the words "punch item", "step", "unit", never "snag" (the Worker also rewrites those as a backstop). Over-allowance results go in `message` too, for example "Saved step 6. Crew 3 is over the allowance of 2, flagged for an engineer."

### Idempotency

`waMessageId` is the WhatsApp message id of the **photo**. Store the result keyed by it (24 h or longer). A repeat with the same `waMessageId` returns the stored response and records nothing new. The Worker also drops redelivered webhooks (KV, 24 h), but KV is eventually consistent, so the Forge check is the real guard.

## What the Worker never sends

No operation closes, signs off, approves or skips. "done" in the chat only reads `openSteps` and replies "Done needs every step. N of M left on HL-x."
