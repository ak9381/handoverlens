# Decisions and deviations

What changed from the original design, and why. Newest first within each section.

## UI

- **One Custom UI bundle for all three modules.** The docs planned UI Kit for the panel and admin page. The building screen had to be Custom UI for Three.js, and sharing one bundle means the fix chain component is identical in the drawer and the Jira issue panel, and it can be tested with Playwright in mock mode. `view.getContext().moduleKey` picks the screen.
- **3D building view** (new): tower, floor slice with lifted floors and per-flat cards, flat plan with pins, plus a list picker and a flat-grid fallback when WebGL is missing or slow (an FPS watch suggests the grid). No furniture, material swaps, lighting modes or maps.
- **No React StrictMode.** drei's `<Html>` labels lose their inner root under React 19's dev double-mount. Production is unaffected either way.
- **"Load steps from method statement" button.** When Rovo is off or slow, the plan tab can build the proposal straight from the Confluence page. The same validation runs as for the agent's proposal.

## Personas

- **Personas are views, roles are permissions.** Developer, contractor and flat owner are three screens over the same data. Every write still checks the acting role and separation of duties (person+role). Switching to the contractor role sets the contractor view; any other staff role sets the developer view.
- **Contractor scoping is server-side.** `getPlanView`, `getSnagChain`, `getUnit` and every write refuse snags outside the contractor's company (from the work order). Owner reports waiting for triage are hidden from contractors. Outside demo mode the company comes from `settings.companyMap` (accountId to company).
- **Flat owner view is demo-mode only.** Owners are not Jira users. In the app the owner is a fixed actor (`tenant:{flat}`), so every staff check refuses them. A real owner portal, through Jira Service Management or a separate external page with its own sign-in, is post-hackathon work.
- **Owner reports go through QA triage.** A report lands as source `tenant`, triage `pending`, with "[Owner report]" in the Jira summary. QA accepts it (picking the trade and room, which picks the work order) or marks it "not a defect" with a reason the owner sees.
- **Due dates.** Each snag is due 30 days after it was raised. It is covered if raised within five years of possession (`settings.possessionDate`). Overdue snags show on the developer overview and in the contractor queue.
- **Owner sign-off and flat records** are stored in KVS meta keys (`ack:{flat}`, `flatreport:{flat}`). A regenerated flat record gets " (2)" and so on in its title, because Confluence titles must be unique in a space.

## Data and storage

- **Mock mode persists to IndexedDB** (`handoverlens-mock`), so the demo survives a reload. Read-only calls don't write. `?reset` clears it.
- **Photos are stored as compressed JPEG data URLs in KVS** (`photo:{key}`), downscaled to 640 px in the browser, instead of the Object Store (Preview). Avoids a preview API and keeps under the invoke payload limit. The SHA-256 fingerprint of the stored image is what the reuse check compares.
- **Entity attributes added:** `snag.source/triage/triageNote/photoKey` (owner reports), `snag.pinX/pinY` (pin position in the room), `stage_record.key/attempt` (a failed reading can be retried; the latest attempt wins), `fixplan.proposedCause`, `procedure_cache` index `by-procedure`. Procedure cache `version` is stored as a string.
- **Procedure pages fall back to local ids** in mock mode and in tests, so the same seed works without Confluence. On a real site the seed creates real pages.
- **Seeded electrical snags use the "design" cause**, so the payer table shows a non-contractor case in the demo.

## Gate and workflow

- **The validator accepts `signed` or `closed`.** The sign action moves the Jira issue to Done itself, which runs the validator while the chain is `signed`.

## Rovo and manifest

- **`app.rovo` omitted.** Forge CLI 16.0.0's manifest schema rejects it. The docs say it becomes required by 5 Jan 2027; add it back when the CLI accepts it. The agent and skill work without it.
- **Function key `act-create-handover-report` shortened to `act-handover-report`** (23-character limit). The action key is unchanged.
- **The skill (`skills/snag-closure-playbook/SKILL.md`) documents each action**, because the validator warns when a skill doesn't describe its tools.

## Day-1 spikes

| Spike | Result |
|---|---|
| Manifest with entities, validator, agent, skill, actions | Pass offline with the CLI's `FullValidationProcessor` (`scripts/validate-manifest.cjs`). `forge lint` needs a registered app id. |
| Gate shared by panel and validator | Pass (unit tests: the validator refuses HL-3 in the fake Jira). |
| Read a labelled Confluence page and parse steps | Pass against the fake; parser rejects a page with any malformed step. Live call not yet run. |
| Object Store upload | Not run. Replaced by KVS data URLs (above). |
| `asUser` Jira/Confluence inside an action | Not run live. Adapters try `asUser` first and fall back to `asApp`. |
| Validator attached to Done on a real site | Not run: no registered app or dev site yet (see DEPLOY.md). |

## December 2026: live site and second build

- **US first, other countries through Local rules pages.** California is the default rules pack (cited claim timelines); India (RERA) ships as the second pack. Any other country gets a drafted, cited Local rules page that a person must approve before it applies. Rules are data with sources, never constants.
- **Demo mode keeps the duty check on the person.** One judge can play four roles, but the real refusal shows first; a labelled "Demo only" override continues and is logged in the audit and the handover record.
- **Set up DemoDev creates a gated workflow.** A project made from the simplified Kanban template can't take validators, so setup creates a workflow with the validator on every transition into Done and switches the project to it. The configuration scope is used only there, after a server-side admin check.
- **Calls run as the user; a refusal is final.** The app's own rights are used only where there is no user (the workflow validator, triggers) and, in the contractor portal, only after the person's company is checked (portal customers can't call Jira as themselves).
- **Photo fingerprints come from the server**, from the stored bytes. Stored photo keys avoid "/" (Forge storage keys don't allow it).
- **Contractors use the JSM portal** as unlicensed customers. Without JSM they need a licensed seat.
- **Room scan uses Rovo's own reading of the photo.** Forge actions take text only, so Rovo describes the photo and a person confirms the trade before anything is raised. No other vision model.
- **The Chain Auditor is a remote agent on a Cloudflare Worker.** It reads a read-only gate snapshot (an issue property the gate never reads back). An optional model only rewords the answer under a hard daily cap, and its text is dropped unless it keeps every citation. This outside host means the app is not Runs on Atlassian.
- **Phone captures are plain Jira issues** (label `handoverlens-capture`, a capture property, the photo as an attachment) that a trigger turns into punch items.
- **Bill check is quantities only.** Per work order: crew and material claimed, allowed and accepted. "Accepted" is the claim within the allowance, or all of it once an engineer accepts the extra; the rest is "over, not accepted". No rates or money (the billing engineer prices the bill). QA, approvers and Jira admins see every work order, a contractor only their own, owners never. The CSV is built in the browser.
- **Capture time comes from EXIF and never blocks when missing.** A tiny hand-written JPEG EXIF reader (no dependency) reads DateTimeOriginal before the photo is re-encoded. The server refuses a step photo taken before the item was raised (10 minutes of clock slack) or more than 48 hours earlier; no capture data records "capture time unknown". EXIF can be edited, so this raises the bar, it is not proof.
- **The witness counts the crew blind.** On a hold point with a crew allowance the witness enters the crew they saw without seeing the contractor's number; a different count flags the claim (claimFlag 'over', reason "Witness saw n crew, contractor claimed m") and reopens any earlier decision, so an engineer decides.
- **No chain in the Holdpoint project means no Done.** The validator used to pass an issue created straight in Jira. Now it refuses with "Raise this in Holdpoint first"; the issue panel's Bring into Holdpoint reads the unit from the words and queues it for QA triage like an owner report (phone captures take the capture path).
- **Drawing to property: Rovo drafts, a person creates.** Rovo reads an attached floor plan and calls `propose-layouts` (actionVerb CREATE, like save-proposal and draft-payer: it creates a draft record, never changes the property). Jira admin only, caller from the action context. Input is one string ("Type A: Living, Kitchen; Type B: ...", or JSON) because Rovo action inputs are string, integer, number or boolean only; 1 to 12 types, 1 to 20 rooms, names 40 characters, no markup or links; refused rather than trimmed so the agent corrects once. Only `settings.layoutDraft` is written; setup shows it as one card and "Use these" fills the wizard, which the person edits and creates.
- **Plan images per unit type.** Browser downscales to 1600 px JPEG 0.75 and under 450,000 characters (the bridge invoke request limit is 500 KB); the server checks PNG or JPEG by first bytes and stores 200,000-character chunks with the photo storage (KVS values max 240 KiB). Refs live in `settings.plans`, cleared when the property is created again. A pin on the plan is stored as fractions of the whole image with `pinOnPlan: true` (only when that type has a plan); older room pins stay room-relative. The demo's Type A plan is a drawn SVG illustration built from the demo's room boxes, rendered in the browser and never stored, so room pins map onto it exactly. Replaced plan images leave their old chunks in storage (small; same image re-uploaded overwrites).
- **A step photo needs the app's capture time (replaces "missing never blocks").** Evidence photos come only from the camera input; the browser stamps the EXIF time, else the older of the file's date and now. The server refuses a step or quick-fix photo with no time ("Take the photo in Holdpoint so its time is recorded.") or one more than 5 minutes ahead of its own clock, keeps the 48 h and before-raised rules, and stores its own `receivedAt`. A browser can still lie about the time; this raises the bar with the door code and the headcount, it is not proof.
- **Door codes, not QR.** No QR library is a dependency, so each unit gets a 6-character code (SHA-256 of a random site secret, the project key and the unit id, mapped to an alphabet without look-alikes). The secret lives in its own storage key (`doorSecret`), never in settings, so no settings screen returns it. Off by default for a property (a Jira admin turns it on in the Door codes sheet); on for the demo tower. The contractor enters the code once per visit (kept for the browser session) and it is sent and checked with every step; the record stores `doorCheck: 'ok'`. In demo mode only, the punch item shows the door's code so one person can play the contractor. Scanning is a roadmap item.
- **Crew seen on site on every crew claim that matters.** A step with a crew allowance needs someone other than the recorder (QA or the witness) to confirm the crew they saw when the claim is over the allowance or the step is sampled (1 in 5, hashed from punch item and step, not the attempt, so a redo can't re-roll it). Hold points keep the witness's count. A different count flags the claim like a hold-point witness. New stage status `headcount_pending` and gate code `HEADCOUNT_PENDING`; fields `headcountBy`, `headcountAt`, `witnessCrew`. Seeded demo chains that need a count carry one from the seeded QA.
- **One view for the punch item, demo controls in a pill.** The five tabs became the gate box, the steps list (the step that needs you opens inline: record, witness, confirm crew, check claim) and a "More" disclosure (cause, plan, history; open by itself before the plan is approved). The demo role and view switchers moved into one "Demo: acting as ..." pill (top right in the app, bottom right in the Jira panel), shown only in demo mode.
- **Walk on a phone: the tap opens the camera.** On a touch screen a tap on the plan opens the camera in the same gesture; the card asks photo, room, words (with "Say it" when the browser has the Web Speech API; hidden otherwise), Raise · next. Akash asked for the voice note on 8 Dec, overriding the earlier "no voice dictation" scope line.
- **Crew muster drives labour (8 Dec).** Per work order and site day (rules time zone), labour person-days certified = min(crew claimed across that day's steps, the site engineer's headcount), and within the allowance unless an engineer accepted the extra. A day with steps and no muster certifies nothing ("no muster"). Only QA records a muster, one per work order per day (server time; edits kept in `edits` and the audit log under `muster:<WO>`). Settings `crewMusters: false` falls back to one day per step. Demo HL-10 moved to 13 days ago so its step 6 day is alone on WO-113: claimed 5 · seen on site 3 · allows 2.
- **Running bill certification (8 Dec).** CSV only (no permissive xlsx parser in deps; "Save as CSV from Excel"). Parsed and mapped in the browser, every line checked again on the server; at most 150 lines. Lines share the proof in bill order (labour per day pools, material by name and unit, punch item lines by state), so nothing is certified twice. The billing engineer is an approver or a Jira admin, never a contractor or QA; overrides away from the recommendation need a reason; certified sheets are frozen in `ra_bill.sheet` and written to the procedures space as "RA-n certification · <contractor> <WO>". The demo seeds a fictional AquaSeal RA-1 (imported, not certified).
- **service.ts split.** Bill check, contractor records, rates, musters and running bills live in `src/service/billing.ts` (`BillingDesk`); HandoverService keeps one-line delegates so the resolver, mock and tests call the same methods.
