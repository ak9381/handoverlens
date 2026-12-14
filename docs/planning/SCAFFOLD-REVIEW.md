# Scaffold review: handoverlens/ at 7dfa8ec

7 Dec 2026, on Akash's Mac (Node 22.23.4). Branch `build/core-and-3d`. Read by Claude: `src/index.ts`, `src/core/gate.ts`, `src/core/sod.ts`, `src/forge/*` in full, and `src/service/service.ts` lines 1 to 900 and 1200 to 1384 (all write paths, setup, seed, validator). Skimmed: the test names, `manifest.yml` module list, and docs. **Not read line by line:** `src/core/{procedure,layout,report,rera,state,payer,scope}.ts`, the Custom UI (`static/building/src/*`), `src/seed/demodev.ts`, `service.ts` 1022 to 1200 (queue, dashboard, flat report), and the agent prompt. Those get read in Step 6.

## 1. Real results (run 7 Dec 2026, Mac)

| Check | Result |
| --- | --- |
| `npm ci` (root, UI) | OK. 114 and 248 packages |
| `npm test` | **42 passed**, 4 files, 0.7 s |
| `npm run typecheck`, UI `tsc --noEmit` | Pass |
| `vite build` | Pass. `Tower3D` chunk 923 kB (250 kB gzip), Vite size warning |
| `npm run e2e` (Chrome on macOS, `HL_SHOTS` in the scratchpad) | **68 passed, 0 failed** |
| `npm run check` (secrets, banned names, all tracked files) | Both OK |
| `gitleaks detect` | No leaks, 7 commits |
| `node scripts/validate-manifest.cjs` | **Crashes.** Hardcoded box path `/home/box/.local/lib/node_modules/@forge/cli`; Forge CLI not installed on the Mac |
| `forge lint` | Not run (no Forge CLI, no registered app id) |
| Licences (from lockfiles, production deps) | No copyleft. MIT, ISC, BSD, Apache-2.0, BlueOak, 0BSD, Python-2.0 (argparse); `@forge/*` under Atlassian's own licence; `webgl-constants` has no `license` field but ships an MIT `LICENSE` file |
| `npm audit --omit=dev` | Root: 2 moderate (glob, minimatch; build tooling). UI: 5 high, 2 moderate, the high ones in `prosemirror-view` (paste XSS), pulled by `@forge/bridge` → `@atlaskit/adf-schema`. **Not in our built bundle** (grep of `dist/` finds no prosemirror) |

Node 22 vs the box's Node 24: no difference seen in tests, typecheck, build or e2e. The manifest says `nodejs24.x`, which is the Forge runtime, not the local one.

Side effect noted: `npm run e2e` always rewrites the 29 tracked PNGs in `docs/screenshots/`. I restored them with `git checkout -- docs/screenshots` after the run.

## 2. Ponytail audit

**What this repo does:** a Forge app for Jira. Site staff raise construction defects ("snags") on a 3D tower. Each snag must go through a fix chain (cause, approved plan, recorded steps with photos and readings, a witness), and a Jira workflow validator refuses "Done" until that chain is complete and signed by someone else. A Rovo agent explains and proposes, and Confluence holds the method statements and the handover record.

**Load assumed:** one company's site, a few dozen staff, 80 flats, tens to a few hundred snags. During judging: one judge per site, run from an install link.

### Must fix

1. **Any user can make themselves a witness** (`src/service/service.ts:1235-1267`, `src/index.ts:47-48`)
   - **What this is:** `saveSetup` stores the settings, including `roleMap` (who is QA, approver, witness) and `demoMode`. `seedDemo` loads or resets the demo data.
   - **Problem:** both ignore the caller. Every module shares one resolver, so anyone who can open the project page can call `saveSetup({ roleMap: { me: 'witness' } })` from the browser console and sign their own work. Separation of duties, the product's core promise, is then only a UI rule.
   - **Fix:** in `saveSetup`, `seedDemo` and `getSetup`, check the caller is a Jira admin first (`GET /rest/api/3/mypermissions?permissions=ADMINISTER` as the user) and refuse otherwise. About 15 lines plus one test.
   - **If we skip it:** a security review or a curious judge finds that the "no self-approval" gate can be switched off by any user.

2. **The photo reuse check trusts a hash the browser sends** (`src/service/service.ts:567-577`, `:601-603`)
   - **What this is:** each stage needs a fresh photo. The app refuses a photo whose SHA-256 (a fingerprint of the file) was already used.
   - **Problem:** the fingerprint comes from the client and is never compared with the stored image. A contractor can send the same "after" photo with a made-up hash, or point `photoKey` at another issue's photo, and the check passes. That is exactly the facade fix the product exists to stop.
   - **Fix:** in `uploadPhoto`, compute the SHA-256 on the server from `dataUrl` with `node:crypto` and return it. In `recordStage`, load the photo by `photoKey`, recompute, and use that hash. Delete the `photoSha` input. About 10 lines, one test with a fake hash.
   - **If we skip it:** the wow claim "a reused photo is refused" is only true for honest clients.

3. **When the user is not allowed, the app does it anyway** (`src/forge/jira.ts:10-18`, `src/forge/confluence.ts:21-30`)
   - **What this is:** every Jira and Confluence call tries as the user, then retries as the app.
   - **Problem:** on a 401 or 403 (the user lacks permission), it retries with the app's own wider rights. A user who can't create issues in HL, transition them, or write in the Confluence space still gets it done. Atlassian's security guidance and our own `CLAUDE.md` ("check the user's Jira permission before `asApp()`") say not to do this.
   - **Fix:** fall back to `asApp()` only when there is no user context (validator, background). Treat 401 and 403 as a refusal and show it. About 6 lines in each adapter.
   - **If we skip it:** permission bypass, and a likely flag in `forge-security-review` and the judges' security read.

4. **Anyone can read any snag's chain, including who pays** (`src/service/service.ts:79-88`, `:322-366`, `src/index.ts:16`, `:66`, `:70`)
   - **What this is:** `guard()` blocks tenants and other contractors. `issueKeyOf` takes the issue key from the payload first.
   - **Problem:** when the caller has no role (`viewer()` returns undefined, which is any user outside `roleMap` when demo mode is off), `guard` returns "allowed". So any app user can call `getSnagChain` or the Rovo action `get-snag` with any key and read causes, notes, names and the payer draft. `explain-block`, `find-procedure` and `get-procedure` take no caller at all.
   - **Fix:** make `guard` refuse when `v` is undefined, and pass the caller into `explainBlock`. Two small edits plus a test.
   - **If we skip it:** internal notes and money drafts leak to anyone on the site.

### Should fix

5. **Any Confluence page with the right label becomes "the company's method statement"** (`src/forge/confluence.ts:34-40`)
   - **What this is:** procedures are found with CQL `label = "punchwalk-procedure"` across every space.
   - **Problem:** anyone who can create a page in any space can add a fake procedure, say one with no pressure test. `find-procedure` may rank it first, and the agent proposes from it. An approver still has to approve, but the citation looks official.
   - **Fix:** add `AND space = "<settings.spaceKey>"` to the CQL. One line.
   - **If we skip it:** the "company's own procedure" claim can be spoofed, and judges test for prompt and data injection.

6. **A snag shows "closed" even when Jira did not move** (`src/service/service.ts:718-728`)
   - **What this is:** after signing, the app moves the Jira issue to Done, then marks the snag closed.
   - **Problem:** if the transition fails (no Done transition, permission, validator error), the app still says closed and writes the handover record, while Jira shows it open.
   - **Fix:** stay `signed` when `jiraMoved` is false and show "Signed. Move the issue to Done in Jira." Small edit.
   - **If we skip it:** Jira and the app disagree on a real site; the judge sees two truths.

7. **The manifest check only works on the old box** (`scripts/validate-manifest.cjs:3`)
   - **What this is:** an offline manifest validator.
   - **Problem:** it hardcodes `/home/box/.local/lib/node_modules/@forge/cli`. On the Mac it crashes.
   - **Fix:** once the Forge CLI is installed, delete the script and use `forge lint`. That deletes 13 lines.
   - **If we skip it:** a check in the docs that never runs.

8. **`npm run e2e` overwrites the committed screenshots** (`e2e/shots.mjs:8`)
   - **What this is:** the e2e writes every shot to `HL_SHOTS` and to `docs/screenshots/`.
   - **Problem:** a normal test run dirties 29 tracked files. They are easy to commit by mistake, and the public README images change with every run.
   - **Fix:** write to `docs/screenshots/` only when `HL_UPDATE_SHOTS=1`. One line.
   - **If we skip it:** noisy diffs and accidental commits.

9. **No test for the risky permission paths** (`tests/`)
   - **What this is:** 42 unit tests cover the gate, separation of duties on the chain, and the flow.
   - **Problem:** nothing fails if `saveSetup` is opened up, if `guard` allows a no-role caller, or if a fake photo hash passes. Those are findings 1, 2 and 4.
   - **Fix:** one test each, written together with those fixes.
   - **If we skip it:** the holes can come back silently.

10. **Plan view does one storage read per snag** (`src/service/service.ts:204-205`, `src/forge/kvsStore.ts:70-73`)
    - **What this is:** `getPlanView` loads every snag (9 queries, one per state), then calls `getPlan` once per snag.
    - **Problem:** fine at 20 snags. At several hundred, it is hundreds of KVS calls inside a 25 s resolver limit. `tenantView` does a full `loadChain` per snag too.
    - **Fix:** keep it for the demo. Note the limit with a `shortcut:` comment, and if a real site grows, store a `hasPlan` flag on the snag instead of reading every plan.
    - **If we skip it:** none for the hackathon. A slow tower view on a big project.

### Nice to have

11. **`getPhoto` takes no caller** (`src/service/service.ts:580-582`). Photo keys include a 16-hex hash, so they are hard to guess. Add the same role check as `uploadPhoto` for consistency.
12. **`WRONG_ROOM` checks a room the client picks** (`src/service/service.ts:604`, `src/core/gate.ts:84`). The pin room defaults to the snag's room, so the check only catches honest mistakes. Fine, but don't claim it as proof in the README or video.

3 smaller items left out (wording, one unused `_caller` parameter on `getSetup`, the 923 kB 3D chunk already in the handover's bug list).

**Verdict:** the core (gate, state, separation of duties on the chain) is sound and well tested. Fix 1 to 4 first: they are the difference between "the gate holds" and "the gate holds if users are polite".

**Lean:** about -13 lines (delete `validate-manifest.cjs`), 0 dependencies. The codebase is already small for what it does.

**Not checked:** the UI components, the agent prompt text, `procedure.ts` parsing edge cases, and anything on a real Atlassian site (KVS index limits, `asUser` inside Rovo actions, validator on a real workflow, payload limits). Step 6 and Step 9 cover these.

## 3. Keep, fix, rebuild

**Keep (works, tested, matches the brief):**
- `src/core/*`: the gate as one pure function used by panel, validator and agent; state machine; separation of duties; payer table; RERA five years and 30 days (asserted in tests).
- `HandoverService` shape: every method returns a `Result`, never throws; one service for UI, validator and Rovo.
- Ports and in-memory fakes, mock mode in IndexedDB, the Playwright journey (68 checks).
- Custom UI: 3D tower, floor slice, flat plan, three persona views, grid fallback, phone layouts.
- Rovo agent with 7 actions, `save-proposal` that only accepts real steps in procedure order.
- Workflow validator that fails closed on errors and passes non-snag issues.
- Scripts: `check-secrets.sh`, `check-banned.sh`.

**Fix (small, before or during Step 10):**
- Audit findings 1 to 4 (security), then 5, 6, 8, 9.
- `validate-manifest.cjs`: replace with `forge lint` (finding 7).
- `docs/progress.md` says 41 tests; real count is 42.
- `app.rovo` block back in the manifest when the CLI accepts it (due 5 Jan 2027).
- Floor-slice label overlap (open bug 1 in the handover).

**Rebuild:** nothing. The flat owner view moves to JSM (plan addition C) instead of being rebuilt in place, and stays as the demo fallback.

**Add (from `PLAN-ADDITIONS.md`):** `find-contractors` action and photo flow in Rovo chat (A), JSM portal modules (C), Teamwork Graph witness suggestion (D), the Cloudflare Worker agent behind `rovo:agentConnector` (B).

## 4. The existing docs: judge-facing or planning?

| File | Judge-facing? | Recommendation |
| --- | --- | --- |
| `docs/decisions.md` | Yes | Keep on the public branch. It explains design choices in plain words, and it helps the prize rule that checks "role in the creation". Remove the reference to `prebuild-docs/01`–`08` (private, not in the repo) |
| `docs/progress.md` | No | Move to `docs/planning/`. It is an internal status and to-do list, which Akash's rules keep out of public repos |
| `docs/screenshots/` | Yes | Keep. The README links them. Re-shoot from the real site after Step 9, so judges see real Jira, not mock mode |

Waiting for Akash's call on these.
