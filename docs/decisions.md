# Decisions and deviations

What changed from the pre-build docs (`prebuild-docs/01`–`08`), and why. Newest first within each section.

## UI

- **One Custom UI bundle for all three modules.** The docs planned UI Kit for the panel and admin page. The building screen had to be Custom UI for Three.js, and sharing one bundle means the fix chain component is identical in the drawer and the Jira issue panel, and it can be tested with Playwright in mock mode. `view.getContext().moduleKey` picks the screen.
- **3D building view** (new): tower, floor slice with lifted floors and per-flat cards, flat plan with pins, plus a list picker and a flat-grid fallback when WebGL is missing or slow (an FPS watch suggests the grid). No furniture, material swaps, lighting modes or maps.
- **No React StrictMode.** drei's `<Html>` labels lose their inner root under React 19's dev double-mount. Production is unaffected either way.
- **"Load steps from method statement" button.** When Rovo is off or slow, the plan tab can build the proposal straight from the Confluence page. The same validation runs as for the agent's proposal.

## Data and storage

- **Photos are stored as compressed JPEG data URLs in KVS** (`photo:{key}`), downscaled to 640 px in the browser, instead of the Object Store (Preview). Avoids a preview API and keeps under the invoke payload limit. The SHA-256 fingerprint of the stored image is what the reuse check compares.
- **Entity attributes added:** `snag.pinX/pinY` (pin position in the room), `stage_record.key/attempt` (a failed reading can be retried; the latest attempt wins), `fixplan.proposedCause`, `procedure_cache` index `by-procedure`. Procedure cache `version` is stored as a string.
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
