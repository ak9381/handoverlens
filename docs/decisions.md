# Decisions and deviations

What changed from the pre-build docs (`prebuild-docs/01`–`08`), and why. Newest first within each section.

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
