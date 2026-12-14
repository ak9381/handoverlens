# Workflow UI redesign (phone and Jira) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every role's next decision is the first thing on the screen it lands on, on the phone and in Jira: one decision card (photo, one sentence, reading bar, at most two buttons), photo-first list rows, the Capture app in the same paper and ink as the web plus a "Waiting on me" list that opens decisions in the phone browser.

**Architecture:** Decisions stay in Forge Custom UI (issue panel, JSM portal page, global page), so identity and the no-self-approval check stay in the resolver. The phone finds its work through one indexed issue property (`handoverlens.waiting`, `jira:entityProperty`) that the review loop writes and clears; the Android app reads it with JQL as the signed-in user. No web trigger, no new scope, no egress. One new shared component `Decide.tsx`; everything else is CSS and layout in the existing files.

**Tech Stack:** TypeScript strict, Forge (Custom UI React, resolver, `jira:entityProperty`), Jira REST v3 (`/search/jql`, issue properties, attachment thumbnails), Android Java (no AndroidX, as built), Vitest, k6 browser, Playwright (`e2e/shots.mjs`, `e2e/room3d.mjs`, `e2e/book.mjs`, `e2e/property.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-14-workflow-ui-redesign-design.md`

## Global Constraints

- No new Forge scope, egress, CSP change or web trigger. `permissions:` stays as at `5b77d35`. The only manifest change is one `jira:entityProperty` module (Task S2). If `forge lint` or `forge deploy` reports a major version, stop and tell the owner.
- No new npm dependency, no AndroidX or Gradle dependency (the build is offline).
- Bans (owner list): no harsh gradients, Lucide icons, `#FFFFFF`, rainbow, drop shadows, three cards in a row, emoji, glass, em or en dashes, Inter, Geist, Space Grotesk, colored left stripes, fake testimonials, "it's not X, it's Y", check bullets, three pricing tiers, soft radius everywhere. Icons only from `icons.tsx`.
- Tokens from `DESIGN.new.md` (scratchpad, copied into the repo in Task J1.0). Color only for state; blueprint blue only for the one action.
- One short sentence per card; details behind a `details` element or a tap. US words, "punch item" in running text, fictional DemoDev data only, sample photos labelled.
- The 3D building is untouched: no edit to `Tower3D.tsx`, `Dollhouse.tsx`, `RoomViewer.tsx`, `RoomBoxes.tsx`, `RoomScan.tsx`, `roomBoxMath.ts`, `colors.ts`, `webgl.ts`, `styles/nearby.css` 3D rules. `e2e/room3d.mjs` must pass unchanged.
- Test ids, accessible names and class names never change; new ones are added. Panel order after the card stays: band, rail, stage, reported, room in 3D, More.
- Machine recommends, human signs. No-self-approval stays server side (`witnessStage`, `reviewClaim`, `signAndClose`, `triageSnag`); the UI only explains it with `WhyDisabled`.
- Every feature gets k6 journeys and edges in its own new k6 file before merge (owner rule). Existing suites stay green: `npm test`, `npm run typecheck`, `e2e/shots.mjs`, `e2e/room3d.mjs`, `e2e/book.mjs`, `e2e/property.mjs`, and all four existing k6 scripts.
- Load under 8 before any browser run; one browser suite at a time; each builder runs its own dev server on its own port (S 5201, J1 5202, J2 5203, J3 5204, P uses the emulator only) and stops only its own.
- Before each commit: `npm test`, `npm run typecheck`, `scripts/check-secrets.sh`, `scripts/check-banned.sh`; after manifest changes `forge lint`. Workers do not deploy; production deploys follow the standing yes until the 17 Dec 16:00 freeze, main session only.
- Dates: build 15 to 16 Dec, k6 and integration 17 Dec (deploy before 16:00), 18 Dec fixes only.

## Review Focus

1. **Self-approval through the new card**: the person who recorded a step, raised a capture, or proposed a plan sees the card with Approve disabled and the reason, and a forced call to the resolver is refused. Test in J1.2 and k6 `redesign-panel.js` edge `selfApprove`.
2. **The waiting property lies**: a decision taken in the panel must clear `handoverlens.waiting` in the same commit path; a failed property write never blocks or undoes the decision and is retried by the daily nudge. Test in S2.
3. **The phone shows another person's work**: the JQL runs as the signed-in user, so Jira's own browse permission applies; the property holds account IDs only (no names, no text). Test in S2 (property shape) and P3 (manual, two accounts).
4. **Mobile browser renders the panel**: verified on a real Android phone in Chrome at Task S1 before any phone UI work leans on it; fallback path written down there.
5. **Triage of a phone capture**: appears in the triage group with the right words, accept keeps the frozen raw text, the drafted trade is a suggestion a person confirms. Test in S3.

---

## File ownership (disjoint)

| Track | Builder | Owns |
|---|---|---|
| S, server and loop | 1 (main session or a Forge-aware builder) | `manifest.yml`, `src/core/notify.ts`, `src/core/gate.ts` (headline for triage only), `src/service/loop.ts`, `src/service/service.ts` (`triageQueue`, waiting line, `waitingFor` read), `src/service/ports.ts`, `src/forge/jira.ts`, `src/service/memory.ts`, `static/building/src/mock.ts`, `tests/notify.test.ts`, `tests/loop.test.ts`, `tests/gate.test.ts`, `tests/capture.test.ts`, `tests/manifest.test.ts`, new `tests/waiting.test.ts`, new `e2e/k6/redesign-server.js` |
| P, phone (Android) | 2 | everything under `android/` |
| J1, issue panel and the card | 3 | new `static/building/src/Decide.tsx`, `Chain.tsx`, `ui.tsx`, `ResidentBrief.tsx`, `styles.css`, `styles/panel.css`, `DESIGN.md`, new `tests/uiDecide.test.ts`, new `e2e/k6/redesign-panel.js` |
| J2, lists, dashboard, bills | 4 | `Dashboard.tsx`, `ContractorQueue.tsx`, `BillCheck.tsx`, `RunningBill.tsx`, `styles/dash.css`, `styles/bills.css`, new `tests/uiRows.test.ts`, new `e2e/k6/redesign-lists.js` |
| J3, portal, owner, VP | 5 | `PortalStep.tsx`, `TenantHome.tsx`, `VpView.tsx`, `VpGadget.tsx`, `Rollup.tsx`, `styles/phone.css`, `styles/home.css`, `styles/vp.css`, new `tests/uiPortal.test.ts`, new `e2e/k6/redesign-portal.js` |
| Integration | main session, 17 Dec | `e2e/k6/run.sh`, `e2e/k6/README.md`, `e2e/shots.mjs` (only if a selector must follow a moved element), `docs/planning/progress.md` |

Shared contract: `Decide.tsx` props (Task J1.1) merge first, 15 Dec by 13:00 IST. J2 and J3 import it and do not edit it; a change request goes to J1. `styles.css` (foundation) is J1's; J2 and J3 write only their partials. The resolver data the card reads (`waitingFor`) is S's (Task S3), with a fixture J1 uses until S merges.

## Tracks at a glance

| When | S | P | J1 | J2 | J3 |
|---|---|---|---|---|---|
| 15 Dec am | S1 phone browser check, S2 start | P1 tokens | J1.0 design doc, J1.1 `Decide.tsx` | read J1.1, J2.1 row slot on fixtures | read J1.1, J3.1 portal step card |
| 15 Dec pm | S2 property and index, S3 triage and words | P1 done, P2 start | J1.2 card first in panel | J2.1, J2.2 groups | J3.1 done, J3.2 owner |
| 16 Dec am | S4 k6 server | P2 waiting list | J1.3 reject reasons, reading bar | J2.3 bills rows | J3.3 VP thumbs (cut 2) |
| 16 Dec pm | review J tracks against S | P3 browser open, self-check | J1.4 k6 panel | J2.4 k6 lists | J3.4 k6 portal |
| 17 Dec | integration, deploy dev then prod before 16:00 | APK build, emulator shots | fixes | fixes | fixes |
| 18 Dec | fixes only | fixes only | fixes only | fixes only | fixes only |

Honest size: about 9 builder-days of work in 3 days with 5 parallel builders, plus the main session's integration. That fits only with the cut order below applied if anything slips by 16 Dec 18:00.

## Cut order (first cut first)

1. P4 Atkinson TTF in the APK.
2. J3.3 VP thumbs on discrepancy rows.
3. J3.2 owner room chips and before and after pair.
4. J2 desktop thumbs (keep 390 px thumbs).
5. P2 and S2 "Waiting on me" plus the entity property (fallback: browser line in the comment, S3).

Never cut: J1.1 and J1.2 (the card first, 390 and 600 px), J1.3 Reject with a reason, J3.1 portal step card, P1 token fixes, S3 triage words and queue, S1 check, every track's k6, the 3D untouched.

---

### Task S1: Panel in a phone browser (verify before building)

**Files:** none changed. Record the result in `docs/planning/progress.md` (integration owns it; S sends the line).

- [ ] On a real Android phone, Chrome, signed in to `one-atlas-armd`, open `/browse/HL-3`. Expect the SmartSnagFix issue panel (`hl-chain`) or context panel to render. Note the width the iframe gets.
- [ ] Open the same URL from the Capture app's "Ask SmartSnagFix" with the Jira app installed: note whether the Jira app catches it.
- [ ] If the panel does not render: the fallback is the project page `hl-plan` at `/jira/software/projects/HL/apps/<appId>/<envId>/item/HL-3`. Read the path with `view.createHistory()` (Forge bridge, project and global pages only) and open the item drawer. Write this down for P3 and J1; do not build it unless the check failed.

### Task S2: Waiting property and its index

**Files:** Modify `manifest.yml`, `src/service/loop.ts`, `src/service/ports.ts` (no change if `setIssueProperty` and a delete are there; add `deleteIssueProperty` if not), `src/forge/jira.ts`, `src/service/memory.ts`, `static/building/src/mock.ts`. Test: create `tests/waiting.test.ts`, extend `tests/manifest.test.ts`.

**Interfaces:**

```ts
// src/core/notify.ts (add)
export type WaitingProp = { waitingOn: WaitingOn; who: string[]; since: string; step?: number };
export const WAITING_PROP = 'handoverlens.waiting';
// src/service/loop.ts: after a successful or failed notify, and on every decision that clears the wait
setWaiting(issueKey: string, p: WaitingProp | null): Promise<void>; // null deletes; never throws
```

```yaml
# manifest.yml, modules:
jira:entityProperty:
  - key: hl-waiting-index
    entityType: issue
    propertyKey: handoverlens.waiting
    values:
      - path: who
        type: user
        searchAlias: ssfWaitingWho
      - path: waitingOn
        type: string
        searchAlias: ssfWaitingOn
      - path: since
        type: date
        searchAlias: ssfWaitingSince
```

- [ ] Test first: a step recorded with a witness hold point sets `who` to the witnesses (never the actor), `waitingOn: 'witness'`; witnessing deletes the property; a failed write is audited `waiting_prop_failed` and does not undo the step; demo mode with one person writes `who: []`.
- [ ] `tests/manifest.test.ts`: the module exists, `permissions.scopes` is byte-equal to the list at `5b77d35`, no `webtrigger` added, no `external`.
- [ ] Implement as the app (`asApp`, existing `write:jira-work`). Property holds account IDs, the role word and an ISO time only.
- [ ] `mock.ts`: the in-memory Jira keeps properties (it does) and answers `search/jql` for `ssfWaitingWho = currentUser()` so k6 can see it.
- [ ] `forge lint`; `forge deploy` to development; confirm the CLI reports a minor version. If major: revert the module, tell the owner, apply cut 5.

### Task S3: Triage of phone captures, words, comment line

**Files:** Modify `src/service/service.ts` (`triageQueue` filter, waiting line at about line 4119), `src/core/gate.ts` (headline when triage is pending), `src/core/notify.ts` (comment text). Test: `tests/capture.test.ts`, `tests/gate.test.ts`, `tests/notify.test.ts`.

- [ ] Test first: a capture with `triage: 'pending'` appears in `triageQueue` with `source: 'field'`; its waiting line is `QA: triage the phone capture`; an owner report keeps `QA: triage the owner report`; a comeback keeps its line.
- [ ] Gate headline for a pending triage: `Triage HL-n: check the trade and room.` (no "no root cause or fix plan yet" until triage is accepted). Existing gate tests for other states unchanged.
- [ ] Comment text: replace `Approve or reject in the SmartSnagFix panel on this item.` with `Open HL-n in a browser to approve or reject. The Jira mobile app does not show SmartSnagFix.` Update `tests/notify.test.ts` snapshot.
- [ ] Resolver `waitingFor(issueKey)` returns `{ decision: 'triage'|'witness'|'claim'|'headcount'|'sign'|'plan'|'record'|'confirm', mine: boolean, why?: string }` for the caller, from the existing chain and role checks (no new rule). J1 reads it.

### Task S4: k6 server journeys and edges

**Files:** Create `e2e/k6/redesign-server.js` (uses `lib.js` read-only).

- [ ] Journey `captureTriage`: `?mock&reset&role=qa` raise a field capture through the mock, see it in the triage group with "phone", accept, the waiting list loses it.
- [ ] Journey `waitingProp`: record HL-3 step 5 as the contractor, read the mock property for `aaron-witness`, witness it, the property is gone.
- [ ] Edges: double tap Accept (one audit row), reload mid-triage, a capture with an unknown room (refused, message shown), demo mode with one person (no self-mention).

### Task P1: Capture app on the web tokens

**Files:** Modify `android/app/src/main/java/com/handoverlens/capture/MainActivity.java`, `PinImageView.java`, `android/app/src/main/res/values/styles.xml`. Test: extend `SelfCheck.java`.

- [ ] Constants: `GROUND 0xFFEFECE5`, `PAPER 0xFFF8F6F1`, `RAISED 0xFFFCFBF8`, `INK 0xFF1E1F21`, `SUBTLE 0xFF4E5054`, `RULE_BOLD 0xFF8A857A`, `ACCENT 0xFF1E4E8C`, `ON_ACCENT 0xFFF8F6F1`, `REFUSED 0xFFB3261E`. No `Color.WHITE` anywhere outside the camera's black frame text; replace the white note field (line 581) with `RAISED` and `RULE_BOLD`, and white button text with `ON_ACCENT`.
- [ ] Remove `Typeface.SERIF, Typeface.ITALIC` (lines 206, 748): sans bold, 24 sp.
- [ ] `box()` radius 2 dp for buttons, inputs and the unit bar (no pill).
- [ ] Note field gets a visible label "What's wrong" above it; the hint stays as an example.
- [ ] Pin: numbered brick ring (`REFUSED`, 3 dp stroke, 2 dp `PAPER` outline, "1" in the ring), content description unchanged.
- [ ] Camera loading bar: "Loading units" with no caret until units are loaded.
- [ ] Sent screen: the title shows the key the server returned; if none yet, "Sending" and no key (never `HL-0`).
- [ ] `SelfCheck`: assert no `0xFFFFFFFF` in the palette constants and the sent title never contains `-0 `.
- [ ] Emulator screenshots 05, 06, 14 again at 1080 x 2400 into the scratchpad.

### Task P2: Waiting on me

**Files:** Modify `MainActivity.java`, `JiraClient.java`; create `android/app/src/main/java/com/handoverlens/capture/Waiting.java` (row model and JQL string only).

**Interfaces:**

```java
// JiraClient
List<Waiting.Row> waitingOnMe(String projectKey) throws IOException; // GET /rest/api/3/search/jql?jql=...&fields=summary,attachment&properties=handoverlens.waiting&maxResults=30
// the count on the camera screen is waitingOnMe(...).size(), capped at "30+"; no second call
byte[] thumbnail(String attachmentId) throws IOException;             // GET /rest/api/3/attachment/thumbnail/{id}
```

- [ ] JQL: `project = "<KEY>" AND ssfWaitingWho = currentUser() ORDER BY ssfWaitingSince ASC`. Project key validated against the project list already loaded (no string from elsewhere).
- [ ] Screen: header "Waiting on me" and count; rows of 64 dp thumb, decision word (Triage, Witness, Check, Sign), key, place, age; pull to refresh; empty state "Nothing waits on you." with the signed-in name.
- [ ] Entry: a text button "Waiting on me n" on the camera screen above the shutter row; Back returns to the camera with the unit kept.
- [ ] Errors: offline shows "No signal. Try again." with a Retry; 401 returns to sign-in; 400 from JQL (index not deployed yet) shows "Not set up on this site yet." and hides the entry.
- [ ] `SelfCheck`: the JQL string for key `HL` and the row age text for 2 h and 10 d.

### Task P3: Open in the browser

**Files:** Modify `MainActivity.java`.

- [ ] One helper `openInBrowser(String url)`: `Intent.ACTION_VIEW` with `setPackage("com.android.chrome")` when it resolves, else the default chooser. Used by Sent's "Ask SmartSnagFix" and every waiting row. If S1 chose the project page fallback, the URL is that path.
- [ ] Manual check with two accounts on `one-atlas-armd`: the recorder's phone does not list its own step; the witness's does.

### Task P4: Atkinson in the APK (cut 1)

**Files:** `android/app/src/main/res/font/atkinson_next.ttf`, its `OFL.txt`, `MainActivity.java` typeface.

- [ ] Only if the OFL TTF is already on disk or the owner fetches it; no build-time download.

### Task J1.0: Design doc in the repo

**Files:** Replace `DESIGN.md` with `DESIGN.new.md` plus a "Decision card" and "Reading bar" component entry and an "Android" section (the P1 constants).

### Task J1.1: `Decide.tsx` (merge first, 15 Dec by 13:00)

**Files:** Create `static/building/src/Decide.tsx`; modify `styles.css` (`.hl-decide`, `.hl-readbar`, `.hl-thumb`). Test: create `tests/uiDecide.test.ts`.

**Interfaces:**

```ts
export type DecideProps = {
  issueKey: string;
  sentence: string;                         // one sentence, no dash
  photo?: { src: string; stamp: string; sample?: boolean; alt: string };
  reading?: { value: number; unit: string; limit: number; op: '<=' | '>=' };
  cite?: { code: string; step: number; href?: string };
  who?: string;                             // "Ray Kim recorded it"
  primary?: { label: string; onClick: () => Promise<void>; disabledWhy?: string; testid: string };
  secondary?: { label: string; reasons?: string[]; onSubmit: (reason: string, note: string) => Promise<void>; testid: string };
  details?: React.ReactNode;                // behind <details>
};
export default function Decide(p: DecideProps): JSX.Element;
export function ReadingBar(p: NonNullable<DecideProps['reading']>): JSX.Element;
export function Thumb(p: { src?: string; alt: string; size: 40 | 56 | 64 }): JSX.Element;
```

- [ ] Tests: the reading bar fill and the over-limit state for `<=` and `>=`; disabled primary renders `WhyDisabled` text and `aria-disabled`; Reject requires a reason before submit; the card has one `h3`; no `#fff` or `white` in the new CSS (grep test).
- [ ] CSS: square, paper, 1 px rule, photo 4:3 with stamp, buttons 48 px under 760 px; `.hl-thumb` 1 px photo edge; no shadow; focus ring 2 px.

### Task J1.2: Card first in the panel

**Files:** Modify `Chain.tsx`, `styles/panel.css`, `ResidentBrief.tsx` (triage card content).

- [ ] Read `waitingFor` (S3; fixture until merged). When `mine`, render `Decide` above the band: triage (accept with trade prefilled from the draft, reject), witness (step photo, reading, approve, reject), claim (crew or material against allowance), headcount, sign (all cells proven, "Sign and close"), plan approve. The band, rail and stage follow unchanged.
- [ ] A witness never sees "Sign and close"; a contractor never sees Approve.
- [ ] Triage: the rule-check table moves into the card's details; the raw words stay quoted and frozen.
- [ ] "Overdue 1 days" fixed to "Overdue 1 day" (plural rule).
- [ ] Self-approval: when `waitingFor.why` says the caller did the work, the primary is disabled with that sentence.

### Task J1.3: Reject reasons and the reading bar in the stage

**Files:** `Chain.tsx`, `Decide.tsx`.

- [ ] Reject reasons: "Photo does not show it", "Reading out of limit", "Wrong place", "Other" (note required for Other). Sent through the existing reject resolvers' reason field.
- [ ] The stage's reading line becomes `ReadingBar`.

### Task J1.4: k6 panel

**Files:** Create `e2e/k6/redesign-panel.js`.

- [ ] Journeys at 390 and 1440 px: witness approves HL-3 step 5 from the card; QA triages HL-61 (capture fixture) from the card; QA signs a complete item; contractor sees no Approve.
- [ ] Edges: `selfApprove` (recorder acting as witness: disabled, forced resolver call refused), double tap Approve, Reject with no reason (blocked), reload mid-reject, 390 px no sideways scroll, layout shift under 0.1 when the card loads, dark theme contrast of card text at 4.5 to 1.
- [ ] `e2e/shots.mjs` and `e2e/room3d.mjs` pass unchanged.

### Task J2.1: Photo row slot

**Files:** `Dashboard.tsx`, `ContractorQueue.tsx`, `styles/dash.css`. Test: create `tests/uiRows.test.ts`.

- [ ] Every waiting row: `Thumb` (56 px desktop, 64 px under 760 px), hold tag, decision word, place, mini rail, age. Same order in the contractor queue (with the "Record step n" button inline).
- [ ] Rows with no photo show the drawn camera icon in a dashed square and the words "No photo".

### Task J2.2: Groups and the collapsed plan row

**Files:** `Dashboard.tsx`, `styles/dash.css`.

- [ ] "Waiting on you" grouped by decision word with counts in one ruled strip (Triage, Witness, Check, Sign, Approve plan). "Ask SmartSnagFix for a fix plan" stays one row with its count.
- [ ] Phone captures appear in Triage labelled "phone" (data from S3).
- [ ] Tabs at 390 px: the tab row scrolls inside itself with the selected tab in view; no page sideways scroll; the key and sliders icon buttons get visible labels under 760 px or `aria-label` and a tooltip.

### Task J2.3: Bills rows

**Files:** `BillCheck.tsx`, `RunningBill.tsx`, `styles/bills.css`.

- [ ] Each held line gets the step photo thumb and the claim against allowance as a `ReadingBar`; Accept and Send back stay per line; Certify stays one primary at the foot.

### Task J2.4: k6 lists

**Files:** Create `e2e/k6/redesign-lists.js`.

- [ ] Journeys: QA opens the first Triage row and lands on the card; contractor queue row "Record step 3" opens the step; approver accepts a held line.
- [ ] Edges: 390 and 2560 px widths, 4x slow CPU, layout shift when thumbs load (reserved size), keyboard order through a row.

### Task J3.1: Portal step card

**Files:** `PortalStep.tsx`, `styles/phone.css`. Test: create `tests/uiPortal.test.ts`.

- [ ] Order: key and place, "Step n of m" with mini rail, step name, Take photo (56 px) first, reading stepper only when the step asks, door code, note, crew and material behind one `details` (door code opens itself when the site requires it), Record step n.
- [ ] After record: "Step n recorded 9:02 AM", the notified person's name from the thread, "Next: step n+1".
- [ ] Refused close: the rail with red caps and the first missing step's citation; "Ask SmartSnagFix why" link.

### Task J3.2: Owner home (cut 3)

**Files:** `TenantHome.tsx`, `PortalStep.tsx` (owner screen part only, coordinate with J3.1 inside the same track), `styles/home.css`.

- [ ] Problem rows with the owner's photo thumb, status chip and mini rail; room chips on Report; "Is it fixed?" shows before and after as a matched 4:3 pair with Yes and No.

### Task J3.3: VP thumbs (cut 2)

**Files:** `VpView.tsx`, `VpGadget.tsx`, `Rollup.tsx`, `styles/vp.css`.

- [ ] Each discrepancy row shows up to three 40 px thumbs of its items; the gadget keeps text only if width under 400 px.

### Task J3.4: k6 portal

**Files:** Create `e2e/k6/redesign-portal.js`.

- [ ] Journeys at 390 px: contractor records step 3 in the portal (`?mock&reset&view=portal&request=DCP-1&snag=HL-19` and HL-3's request), sees the recorded line and the next step; owner reports with a room chip and a photo; owner answers Yes.
- [ ] Edges: not-a-photo file, 6000 x 4000 photo, double tap Record, back and forward, reload mid-step, 4x slow CPU.

### Task I1: Integration (main session, 17 Dec)

**Files:** `e2e/k6/run.sh` (add the four new scripts), `e2e/k6/README.md`, `docs/planning/progress.md`.

- [ ] Merge order: J1.1, S2, S3, J1.2 to J1.4, J2, J3, P (APK is separate). After each merge: `npm test`, `npm run typecheck`, `node e2e/shots.mjs`, `node e2e/room3d.mjs`.
- [ ] All k6 scripts, one at a time, load under 8.
- [ ] `npm run build:ui` (static/building/dist) before `forge deploy`; deploy development, smoke on `one-atlas-armd` (S1 path, a witness decision from a phone browser), then production before 17 Dec 16:00.
- [ ] Impeccable detector over changed UI files: `impeccable detect --json --changed`; fix every ban hit.
