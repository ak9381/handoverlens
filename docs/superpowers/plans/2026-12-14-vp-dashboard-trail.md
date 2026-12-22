# Review loop, decision thread and VP view Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phone and portal events that wait on a decision notify the right reviewer through a Jira comment mention; every item's events and decisions read as one thread from the audit log; the VP sees one project's numbers and rule-found discrepancies (VP tab, gadget, weekly Confluence page) and asks Rovo about them.

**Architecture:** Pure rules in `src/core/` (`vpTypes.ts`, `trail.ts`, `discrepancy.ts`, `vpReport.ts`, `notify.ts`, `thread.ts`), no Forge imports, each with Vitest tests. Two service desks delegated from `HandoverService` the way `BillingDesk` is: `src/service/vp.ts` (numbers, trail, page) and `src/service/loop.ts` (notify, thread). All surfaces read the same service results; nothing in the UI counts.

**Tech Stack:** TypeScript strict, Forge (Custom UI React, resolver, `rovo:agent` actions, `jira:dashboardGadget`), Jira REST v3 issue comments (ADF mentions), Confluence page port, Vitest, k6 browser.

**Spec:** `docs/superpowers/specs/2026-12-14-vp-dashboard-trail-design.md`

## Global Constraints

- No new Forge scope: `permissions.scopes` stays the 21 scopes at head `7c0679a`. If `forge lint` or the Forge docs ask for a scope (gadget, comment, notify), stop and tell the owner.
- No new npm dependency. Trail drawn in inline SVG.
- Every number and discrepancy carries `sources` (issue keys or `WO-113 Pay app #1 line 4`); nothing shown without stored records behind it.
- Small numbers stay counts (`comebackRate`, `SMALL_N` from `src/core/scorecard.ts`).
- Money held is `holdAmount` on pay app lines from the existing sheet builder; uncertified bills say "recommended". No amount on who pays.
- Never rank or recommend a contractor; rows keep work order order; discrepancies keep rule order.
- Never notify the actor of the event or anyone whose work the decision reviews; notifying never fails or undoes the event.
- Example names: Paula Nash (QA), Ray Kim (contractor), Morgan Shaw (approver, costing), Aaron Price (witness). Tests read names through `SEED_NAMES`, never hard-code the old or new names (a separate builder renames the seed).
- Copy: sentence case, no em or en dashes, middle dot, "punch item", US words; "Fictional demo rates".
- UI: `DESIGN.md` tokens, square cards, 2 px controls, no shadow, gradient, glass, pure white, emoji, Lucide-like icon, three boxed cards in a row or check bullets; icons from `icons.tsx`.
- Roles: VP numbers for QA, approver or Jira admin; trail and thread for site staff, Jira admin, and a contractor on its own work orders; owners and witnesses refused (witnesses see the thread of items they witnessed through the existing panel only).
- k6 journey and edge checks for every surface before merge.
- Before each commit: `npm test`, `npm run typecheck`, `scripts/check-secrets.sh`, `scripts/check-banned.sh`; after manifest changes `forge lint`.
- Dates: build 15 to 16 Dec, k6 17 Dec, freeze 18 Dec.

## Review Focus

1. **A phone event while Jira is down or the comment call fails**: the step is saved, the audit gets `reviewer_notify_failed`, the daily nudge retries once; the portal user sees success. Test in Task 5.
2. **Demo mode and a team of one**: every reviewer is the actor, so the comment mentions nobody and says so; no self-notification ever. Test in Task 4.
3. **A large property** (500 items, `tests/bigProject.ts`): `getVpSummary` under 10 s, each item's records read once. Test in Task 3.
4. **A broken comeback chain** (missing original, a cycle): trail and thread stop, show "first visit not found", never loop. Test in Task 2.
5. **A contractor reading a comeback routed to another work order**: no other contractor's pay lines, crew names, money or thread rows about their claims. Test in Task 3 and Task 5.

---

## File ownership (disjoint)

| Track | Builder | Owns |
|---|---|---|
| A, numbers | 1 | `src/core/vpTypes.ts`, `src/core/trail.ts`, `src/core/discrepancy.ts`, `src/core/vpReport.ts`, `src/service/vp.ts`, `src/service/billing.ts` (`heldLines` only), `tests/trail.test.ts`, `tests/discrepancy.test.ts`, `tests/vpReport.test.ts`, `tests/vp.test.ts` |
| B, loop, thread and wiring | 2 | `src/core/notify.ts`, `src/core/thread.ts`, `src/service/loop.ts`, `src/service/service.ts` (delegations, notify hook, seed audit rows in `buildSeedChain`), `src/service/ports.ts`, `src/forge/jira.ts`, `src/forge/people.ts`, `tests/helpers.ts`, `manifest.yml`, `src/index.ts`, `resource/agent/prompts/agent.txt`, `tests/notify.test.ts`, `tests/thread.test.ts`, `tests/loop.test.ts`, `tests/manifest.test.ts`, `tests/evals/actions.test.ts` |
| C, UI and k6 | 3 | `static/building/src/VpView.tsx`, `VpGadget.tsx`, `Rollup.tsx`, `Trail.tsx`, `Thread.tsx`, `styles/vp.css`, `api.ts` (gadget kind), `main.tsx`, `mock.ts` (READS), `Dashboard.tsx` (VP tab, Breakdown), `Scorecards.tsx`, `Chain.tsx` (Trail and thread block in More, notified line under the band), `tests/uiVp.test.ts`, `e2e/k6/features.js`, `e2e/k6/feature-edges.js`, `e2e/k6/README.md` |

Shared contract: `src/core/vpTypes.ts` (Task 1, Track A, merged first; later changes only by A, announced to B and C). The seed rename builder owns `src/seed/demodev.ts`; Track B touches only `buildSeedChain` in `service.ts`.

## Tracks at a glance

| When | Track A | Track B | Track C |
|---|---|---|---|
| 15 Dec am | Task 1 (types) | read Task 1 | read Task 1, layout helpers with fixtures |
| 15 Dec pm | Task 2, Task 3 | Task 4, Task 5 | Task 8 (trail and thread UI on fixtures) |
| 16 Dec am | Task 3, Task 6 | Task 5, Task 7 | Task 9 (VP tab, gadget, roll-up on fixtures) |
| 16 Dec pm | fixes | Task 7 done | Tasks 8 and 9 against mock |
| 17 Dec | k6 fixes | k6 fixes | Task 10 (k6) |
| 17 Dec pm | Task 11 (main session) | | |

---

### Task 1: Shared types

**Files:** Create `src/core/vpTypes.ts`. Test: `tests/trail.test.ts` (type-only import compiles).

**Interfaces:** Produces exactly:

```ts
import type { CauseClass, PayerDraft, Role } from './types';
export type Cited = { n: number; text: string; sources: string[] };
export type HeldLine = { woId: string; billNo: string; label: string; lineNo: number; issueKey?: string; amount: number; hold: number; reasons: string[]; certified: boolean };
export type Opened = { kind: 'qa' | 'owner' | 'field' | 'comeback'; of?: string; by: string; at: string };
export type TrailCause = { cause: CauseClass | 'not_recorded'; status?: 'recorded' | 'confirmed' | 'returned'; causedByWo?: string; recordedBy?: string; confirmedBy?: string };
export type TrailItem = { issueKey: string; unitId: string; room: string; state: string; opened: Opened; cause: TrailCause; procedure?: { procedureId: string; version: string; proven: number; total: number }; failedStep?: { procedureId: string; version: string; stepNo: number; stepName: string; note: string; by?: string }; contractor: string; woId: string; crew: string[]; crewMax?: number; checkers: string[]; teams?: { checker: string[]; crew: string[]; same: boolean }; lines: HeldLine[]; held: number; payer?: { kind: PayerDraft['payerKind']; status: PayerDraft['status'] }; comebackOf?: string; comebacks: string[]; missingOriginal?: boolean };
export type Trail = { focus: string; items: TrailItem[]; held: Cited; currency: string };
export type StepGroup = { procedureId: string; stepNo: number; stepName: string; keys: string[] };
export type CauseBucket = { cause: CauseClass | 'waiting' | 'not_recorded'; keys: string[] };
export type Rollup = { contractor: string; trade: string; woIds: string[]; items: Cited; closed: Cited; provenFirstTime: Cited; comebacks: Cited; byStep: StepGroup[]; causes: CauseBucket[]; held: Cited & { recommended: boolean }; payers: { kind: PayerDraft['payerKind']; status: PayerDraft['status']; keys: string[] }[] };
export type Discrepancy = { rule: 'comebacks_at_step' | 'held_grew' | 'first_time_dropped' | 'crew_above_headcount' | 'waiting_review'; text: string; sources: string[]; ask: string };
export type VpNumbers = { open: Cited; overdue: Cited; provenThisWeek: Cited; provenFirstTime: Cited; comebacks: Cited; held: Cited & { recommended: boolean }; backCharges: Cited };
export type VpSummary = { asOf: string; week: { from: string; to: string }; currency: string; numbers: VpNumbers; contractors: Rollup[]; discrepancies: Discrepancy[]; note: string };
export type ThreadRow = { key: string; at: string; actor: string; role?: Role | 'owner' | 'app'; action: string; words: string; evidence: { photoKey?: string; reading?: string; crew?: string; cite?: string; ownerWords?: string }; reason?: string; seq?: number; demo?: boolean };
export type WaitingOn = 'witness' | 'headcount' | 'claim' | 'sign' | 'triage' | 'check';
export type NotifyPlan = { role: Role; waitingOn: WaitingOn; mention: string[]; more: number; text: string };
export type ProjectOption = { key: string; name: string };
```

- [ ] Step 1: write the file; Step 2: `npm run typecheck` passes; Step 3: commit `git commit -m "VP, trail, thread and notify types"`.

### Task 2: Trail, roll-up and summary rules (core)

**Files:** Create `src/core/trail.ts`. Test: `tests/trail.test.ts`.

**Interfaces:**
- Consumes: Task 1 types; `Snag`, `Rca`, `FixPlan`, `StageRecord`, `PayerDraft`, `WorkOrder`; `comebackRate`, `SMALL_N`; `groupComebacks`, `ComebackStep`; `money`.
- Produces:

```ts
export type ItemFacts = { snag: Snag; rca?: Rca; plan?: FixPlan; records: StageRecord[]; payer?: PayerDraft; failed?: ComebackStep; stepName: (procedureId: string, version: string, stepId: string) => { stepNo: number; name: string } | undefined; proven: number; total: number };
export type VpInput = { facts: ItemFacts[]; wos: WorkOrder[]; lines: HeldLine[]; overdue: Set<string>; now: string; weekFrom: string; weekTo: string; currency: string };
export function itemTrail(focus: string, input: VpInput): Trail | undefined;
export function rollups(input: VpInput): Rollup[];
export function vpNumbers(input: VpInput): VpNumbers;
export const VP_NOTE: string;
```

- [ ] **Step 1: Failing tests** (hand fixtures as in `tests/scorecard.test.ts`):
  - `opened` kinds: comeback beats source; tenant is owner; field is field; else qa.
  - chain A, B (of A), C (of B): `itemTrail('B').items` keys `['A','B','C']`, same for `'A'`.
  - `comebackOf: 'GONE'`: one item, `missingOriginal: true`; A and B pointing at each other: two items, returns.
  - causes: confirmed by class, recorded goes to `waiting`, none to `not_recorded`.
  - proven first time: closed with no live comeback; a comeback rejected at triage does not count; `'1 of 2'` under five, `'80%'` at 5 closed and 4 comebacks; no closed gives `'none closed'`.
  - byStep biggest first with names from `stepName`.
  - held: item sums its lines; roll-up sums its work orders' lines; `recommended` when any line is not certified; `text` `'$650'`.
  - triage pending or rejected items left out everywhere.
  - numbers: open, overdue (from the set), proven this week (`signedAt` in week), back-charges (`back_charge` and `fixer_own_cost`, keys only).
  - empty input: every `n` is 0, no `NaN` anywhere (`JSON.stringify` has no `null` from NaN).
  - contractor order equals work order order.
  - no text contains the em dash (U+2014) or the en dash (U+2013).
- [ ] Step 2: `npx vitest run tests/trail.test.ts` FAILS. Step 3: implement (group as `scorecards()` does: `contractorName|discipline`). `VP_NOTE`: "Counted from punch items, causes, steps, decisions and pay app lines stored in SmartSnagFix. A comeback counts against the contractor who fixed the first visit. Under five closed items the rate is a count. Money held is the hold on pay app lines; on a bill not yet certified it is SmartSnagFix's recommendation." Step 4: PASS. Step 5: commit `"Trail, roll-up and VP numbers rules"`.

### Task 3: Held lines, VP desk, weekly page body and discrepancies

**Files:** Modify `src/service/billing.ts` (public `heldLines`; extract the sheet build out of `runningBillSheet` into a private helper both use). Create `src/core/discrepancy.ts`, `src/core/vpReport.ts`, `src/service/vp.ts`. Tests: `tests/discrepancy.test.ts`, `tests/vpReport.test.ts`, `tests/vp.test.ts`.

**Interfaces:**
- Consumes: Task 2; `People.teamsOf` and `ThreadRow` producer `itemThread` from Task 4 (through the host object; until Task 4 merges the host passes `teamsOf: async () => []` and `thread: async () => []`).
- Produces:

```ts
// billing.ts
heldLines(wos: WorkOrder[], settings: Settings): Promise<HeldLine[]>;
// discrepancy.ts
export const WAIT_DAYS = 2, DROP_WINDOW_DAYS = 30, DROP_MIN_CLOSED = 5;
export function discrepancies(i: { input: VpInput; waiting: { issueKey: string; what: string; since: string }[]; headcount: { issueKey: string; seq: number; claimed: number; seen: number; ref?: string }[] }): Discrepancy[];
// vpReport.ts
export function vpReportTitle(weekFrom: string): string;           // "SmartSnagFix weekly report · week of Dec 14, 2026"
export function vpReportPage(s: VpSummary, meta: { projectName: string; writtenBy: string; ratesNote?: string }): string;
// vp.ts (VpDesk; delegated by Track B in service.ts)
getVpSummary(caller: Caller, p: { project?: string }): Promise<Result<VpSummary & { projectName: string; projects: ProjectOption[]; ratesNote?: string }>>;
getItemTrail(caller: Caller, p: { issueKey: string }): Promise<Result<{ trail: Trail; thread: ThreadRow[] }>>;
vpBrief(caller: Caller, p: { contractor?: string }): Promise<Result<{ lines: { text: string; sources: string[] }[]; note: string; ratesNote?: string }>>;
writeVpReport(caller: Caller): Promise<Result<{ pageId: string; url: string; title: string; updated: boolean }>>;
```

- [ ] **Step 1: Failing tests** (seeded demo via `makeService()` and `seedDemo`; values checked 14 Dec):

```ts
it('held lines: WO-113 Pay app #1 holds 960, 0, 450, 650 by line; Pay app #2 holds 2280; none certified', ...)
it('Bills tab sheet unchanged: Pay app #1 billed 2754, certifiable 694, hold 2060', ...)
it('summary: open 18, proven first time "3 of 8" from HL-1, HL-8, HL-18, comebacks HL-19 HL-23 HL-24 HL-25 HL-26, held 4340 recommended', ...)
it('projects: one option, the Settings project key with its Jira name', ...)
it('discrepancies on the seed: comebacks_at_step (HL-19, HL-23, HL-24), held_grew (2280 over 2060, WO-113), crew_above_headcount (HL-10 step 6, 5 claimed, 3 seen); first_time_dropped does not fire', ...)
it('discrepancies: first_time_dropped fires only with 5 or more closed in both periods; waiting_review only after WAIT_DAYS', ...)  // tests/discrepancy.test.ts with fixtures
it('every discrepancy has sources and an ask that names its keys', ...)
it('trail of HL-19: HL-14 then HL-19, failed step 8, workmanship confirmed, held 650 and 450, total "$1,100", HL-14 who pays fixer_own_cost confirmed', ...)
it('AquaSeal roll-up: 15 items, 5 closed, "1 of 5", byStep 8: HL-19 HL-23 HL-24 and 3: HL-25, causes workmanship 10, waiting HL-6, not_recorded 4', ...)
it('access: owner and contractor refused on the summary; AquaSeal contractor reads HL-19, VoltLine contractor gets NOT_FOUND', ...)
it('weekly page: written in the space with label smartsnagfix-vp-report; second write same week updates (updated true, one page); no space key is VALIDATION and writes nothing; Confluence throwing stores nothing', ...)
it('page body lists HL-19, HL-23, HL-24, escapes < and &, has no img, no em or en dash, ends with the rates note', ...)  // tests/vpReport.test.ts
it('vp-brief: every line has sources; no line says best, worst, recommend, keep or stop', ...)
it('500 items: summary under 10 s and listRecords called once per item', ...)
```

- [ ] Step 2: `npx vitest run tests/vp.test.ts tests/discrepancy.test.ts tests/vpReport.test.ts tests/runningBill.test.ts` FAIL (existing PASS). Step 3: implement; gather facts in one pass, batches of 10 as `rebuild` does; `writeVpReport` follows `writePage` in `billing.ts` (find by title, update or create, as the user); a contractor's trail drops other work orders' lines, crew and thread rows. Step 4: PASS. Step 5: commit `"VP desk: numbers, discrepancies, trail, weekly page; held pay app lines"`.

### Task 4: Notify and thread rules (core)

**Files:** Create `src/core/notify.ts`, `src/core/thread.ts`. Tests: `tests/notify.test.ts`, `tests/thread.test.ts`.

**Interfaces:**
- Consumes: Task 1 types; `AuditEntry`, `StageRecord`, `Role`.
- Produces:

```ts
// notify.ts
export function waitingOn(e: AuditEntry, stateAfter: string, claimFlag?: 'over'): { role: Role; waitingOn: WaitingOn } | undefined;
export function pickReviewers(role: Role, roleMap: Record<string, Role>, exclude: Set<string>, actedOnItem: string[], max?: number): { mention: string[]; more: number };
export function notifyText(p: { actorName: string; company?: string; issueKey: string; place: string; what: string; evidence?: string; waitingOn: WaitingOn; mentionNames: string[]; more: number; role: Role }): string;
// thread.ts
export function itemThread(audit: AuditEntry[], records: StageRecord[], nameOf: (actor: string) => string, cite: (stepId: string) => string | undefined, timeZone: string): ThreadRow[];
```

- [ ] **Step 1: Failing tests:**
  - `waitingOn`: `stage_witness_pending` gives witness; `stage_headcount_pending` gives qa headcount; a `stage_verified` with `claimFlag: 'over'` gives approver claim; a `stage_*` with state after `chain_complete` gives qa sign; `raised` with `source: 'tenant'` or `'field'` gives qa triage; `raised` with `comebackOf` gives qa triage; `quick_fix_recorded` gives qa check; `running_bill_imported` (a desk event, not a phone one) gives `undefined`; `plan_approved`, `photo_added`, `stage_verified` without a claim give `undefined`.
  - `pickReviewers`: the actor is never mentioned; someone with the role who acted on the item is mentioned alone; else all with the role up to 5 in roleMap order with `more` counting the rest; all excluded gives `{ mention: [], more: 0 }`.
  - `notifyText` for step 5 equals: `"Ray Kim (AquaSeal) recorded step 5 on HL-50, Unit 1302 · Bath: Pressure test at 100 psi, held 15 min. Reading 0 psi drop, limit <= 1.5 (MS-WP-03 · step 5). It waits on your witness check. Approve or reject in the SmartSnagFix panel on this item."`; with no one to mention it says "No one else with the witness role to notify." No dash characters.
  - `itemThread`: oldest first; `raised` with `comebackOf` reads "Came back after HL-14" and keeps the owner's words unchanged; `comeback_step_corrected` shows both marks; a stage row carries photo key, reading against its limit and crew from the matching record by `seq`; `reviewer_notified` reads "Notified Aaron Price (witness)"; `demo_override` sets `demo: true`; an unknown action becomes words from its name; a missing record leaves evidence empty, never invented.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: `npx vitest run tests/notify.test.ts tests/thread.test.ts` PASS. Step 5: commit `"Rules: who reviews which phone event, and the item's decision thread"`.

### Task 5: The loop in the service, Jira comment, seed audit rows

**Files:** Create `src/service/loop.ts`. Modify `src/service/service.ts` (construct `LoopDesk` and `VpDesk`; one call to `loop.afterEvent(entry, snagAfter)` after each commit that writes an audit entry from: `recordStage`, `portalRecordStep`, the WhatsApp record path, `ingestOwnerReport`, `tenantRaiseSnag`, `ownerConfirm`/`tenantConfirmFixed` (comeback), `ingestCapture`, `quick fix` recording; delegation lines for `getVpSummary`, `getItemTrail`, `vpBrief`, `writeVpReport`, `getItemThread`; `buildSeedChain` writes the audit entries its records imply), `src/service/ports.ts` (`Jira.commentOnIssue`, `People.teamsOf`), `src/forge/jira.ts`, `src/forge/people.ts`, `tests/helpers.ts` (fakes record comments; `teamsOf` from an optional map). Tests: `tests/loop.test.ts`.

**Interfaces:**
- Consumes: Task 4; existing `audit`, `nameOf`, `deps.jira`, `nudgeOverdue`.
- Produces:

```ts
// ports.ts
commentOnIssue(issueKey: string, text: string, mentions: string[]): Promise<void>;   // Jira: ADF paragraph with mention nodes, POST /rest/api/3/issue/{key}/comment, asApp
teamsOf(accountId: string): Promise<{ id: string; name?: string }[]>;
// loop.ts
afterEvent(entry: AuditEntry, snagAfter: Snag): Promise<void>;    // never throws
getItemThread(caller: Caller, p: { issueKey: string }): Promise<Result<{ rows: ThreadRow[]; notified?: { names: string[]; at: string } }>>;
```

- [ ] **Step 1: Failing tests** (`tests/loop.test.ts`, seeded, fake Jira records comments):
  - a contractor records HL-3's witness step on the portal: one comment on HL-3 mentioning the witness account from roleMap, text from `notifyText`; audit gets `reviewer_notified` with role and account ids.
  - a step with nothing to check: no comment.
  - a crew claim over allowance: comment mentions the approver, not QA.
  - an owner report and a comeback from `tenantConfirmFixed(fixed: false)`: comment on the new item mentions QA.
  - demo mode (one account, every role): comment posted with no mention and the "No one else" sentence; never the actor.
  - `commentOnIssue` throws: the step is still saved and returns ok; audit `reviewer_notify_failed`; `nudgeOverdue` retries it once.
  - `getItemThread('HL-19')` after seeding: rows in order `raised` (came back after HL-14), `comeback_step_marked`, `rca_recorded`, `rca_confirmed`, `plan_proposed`, `plan_approved`, step rows 1 to 5, `stage_witnessed` on 5; names from `SEED_NAMES`.
  - a contractor reading a thread on another company's item: `NOT_FOUND`.
- [ ] Step 2: FAIL. Step 3: implement; `afterEvent` runs after the commit, catches everything, writes its own audit row. Step 4: `npx vitest run tests/loop.test.ts tests/flow.test.ts tests/portal.test.ts tests/whatsapp.test.ts tests/owner.test.ts` PASS. Step 5: commit `"Review loop: phone events notify the reviewer in Jira; decision thread from the audit log; seed writes its audit rows"`.

### Task 6: Weekly page and brief wired to Rovo text (core check)

**Files:** `src/core/vpReport.ts` (Track A), test `tests/vpReport.test.ts`.

- [ ] Add the discrepancies section to the page (rule text and items) and to `vpBrief` lines; tests: page lists each discrepancy with its keys; brief has one line per discrepancy with the same sources; commit `"Weekly page and brief carry the discrepancies"`.

### Task 7: Manifest, resolvers, Rovo actions, prompt, evals

**Files:** `manifest.yml`, `src/index.ts`, `resource/agent/prompts/agent.txt`, `tests/manifest.test.ts`, `tests/evals/actions.test.ts`.

**Interfaces:** resolvers `getVpSummary`, `getItemTrail`, `getItemThread`, `writeVpReport`; actions `vp-brief` (function `act-vp-brief`, GET, input `contractor` optional) and `item-thread` (function `act-item-thread`, GET, input `issueKey` required); module:

```yaml
  jira:dashboardGadget:
    - key: hl-vp-gadget
      title: SmartSnagFix for the VP
      description: Proven first time, comebacks, money held and what is out of line, each with its punch items.
      thumbnail: resource:ui;hl-icon.svg
      resource: ui
      resolver:
        function: resolver
```

- [ ] **Step 1: Failing tests:** `permissions.scopes` equals the 21 scopes at `7c0679a` (copied into the test); gadget present with resource `ui`, resolver `resolver`; both actions listed on the agent; evals ACTIONS gains `'vp-brief'` and `'item-thread'` (coverage, determinism, forged `accountId` ignored); `item-thread` for a contractor on another company's item is refused; every brief line has sources.
- [ ] Step 2: FAIL. Step 3: implement; prompt job O: "VP: when asked how the project or a contractor is doing, or about something out of line, call vp-brief (with the contractor if named). When asked why something happened on an item or who decided, call item-thread with its key. Quote lines and rows unchanged with their keys and citations. Name who decided what only from the thread. Repeat the note and the rates note. Never rank, recommend, keep or stop a contractor, and never state a number, cause or decision the result does not give. End with: A person decides about each contractor." Step 4: `npx vitest run tests/manifest.test.ts tests/evals` and `forge lint` PASS; any scope request: stop. Step 5: commit `"VP gadget, vp-brief and item-thread Rovo actions, resolvers; scopes unchanged"`.

### Task 8: Trail graph and thread (UI)

**Files:** Create `Trail.tsx`, `Thread.tsx`, `styles/vp.css`. Modify `Chain.tsx` (a `details` "Trail" in More with Graph and Thread toggles; under the band "Aaron Price was notified 10:02 AM" when `getItemThread` returns `notified`), `mock.ts` (READS gains `getItemTrail`, `getItemThread`, `getVpSummary`). Test: `tests/uiVp.test.ts`.

**Interfaces:**
- Produces `trailLayout(items): { w; h; nodes: { key; col: 0 | 1 | 2 | 3; x; y; w; h }[]; edges: { from; to; dashed }[] }` (pure), `<Trail data onOpenSnag onPick />`, `<Thread rows onPick />`.

- [ ] **Step 1: Failing tests:** two items give 8 nodes, one dashed edge, first visit on row 0; one item no dashed edge; 12 items no overlap; thread helper groups consecutive step rows of one actor on one day ("Recorded steps 1 to 4") without dropping any row's evidence.
- [ ] Step 2: FAIL. Step 3: implement per the spec (inline SVG, tokens, glyph state color on item nodes only, list under 480 px, `role="img"` plus hidden list, keys focusable; picking a node scrolls the thread to its rows). Step 4: tests PASS, `npm run typecheck`, `npm run build:ui`; check `?mock&view=panel&issue=HL-19` light and dark at 390 and 1440 px. Step 5: commit `"Item trail graph and decision thread in the panel"`.

### Task 9: VP tab, gadget, roll-up (UI)

**Files:** Create `VpView.tsx`, `VpGadget.tsx`, `Rollup.tsx`. Modify `Dashboard.tsx` (tab `vp` labelled "VP" after Overview; Breakdown opens `Rollup`), `Scorecards.tsx` (drop `ContractorRecord` if unused), `api.ts` (`ModuleKind` gains `'gadget'` for `hl-vp-gadget` and mock `?view=gadget`), `main.tsx` (render `VpGadget`; lazy-import `PersonaApp` so the gadget skips the 3D code). Test: `tests/uiVp.test.ts`.

**Interfaces:** consumes `getVpSummary`, `writeVpReport`, `askAgent(prompt)`, `openIssue`; produces `citedLabel(c: Cited): string` ("3 of 8 proven first time: HL-1, HL-8, HL-18").

- [ ] **Step 1: Failing tests:** `citedLabel` wording; bar widths 0 for an empty project, never NaN; the project select has one option per `projects` entry and shows "1 project set up" for one.
- [ ] Step 2: FAIL. Step 3: implement per the VP wireframe: project select, one ruled strip, discrepancy rows (warning icon, text, keys, "Ask the agent about this" calling `askAgent(d.ask)`; mock shows the simulated reply), contractor rows in order with `>` to the roll-up, "Write this week's report" (QA or approver) then the page link; gadget = strip, discrepancies, contractor rows, refusal sentence for others; empty: "No punch items yet. Numbers appear when QA raises the first one." Test ids: `vp-view`, `vp-project`, `vp-num-<key>`, `vp-disc-<rule>`, `vp-ask-<rule>`, `vp-row-<woId>`, `rollup-<woId>`, `rollup-step-<procedureId>-<stepNo>`, `vp-write-report`, `vp-report-link`, `vp-gadget`. Step 4: PASS, typecheck, build:ui, visual check at 390 and 1440 px, light and dark. Step 5: commit `"VP tab with project select and discrepancies, gadget, contractor roll-up"`.

### Task 10: k6 journeys and edges

**Files:** `e2e/k6/features.js` (groups `loop`, `vp`), `e2e/k6/feature-edges.js` (group `vpEdges`), `e2e/k6/README.md`.

- [ ] **Step 1: Journeys.**
  - `loop`: as the contractor, record HL-3's next step with a photo; switch to the witness (`?as=`): the band shows "was notified", the thread's last rows are the step and "Notified"; witness it; the thread gains "Witnessed step n". As QA, the owner's report on the triage queue shows "Notified" in its thread.
  - `vp`: VP tab: project select shows DemoDev Skyline and "1 project set up"; strip "3 of 8" and "$4,340"; three discrepancy rows on the seed (`comebacks_at_step`, `held_grew`, `crew_above_headcount`); tap the comebacks row's HL-19: drawer opens on its thread; Ask the agent shows the mock reply with the prefilled question; AquaSeal `>` opens the roll-up with step 8 listing HL-19, HL-23, HL-24; HL-19's Trail graph has nodes HL-14 and HL-19, "$650 held", a dashed edge; picking HL-14's node scrolls the thread; `?view=gadget` shows the strip and the discrepancies; Write this week's report shows a link, pressing again keeps the same title; no console errors; layout shift within the suite budget.
- [ ] **Step 2: Edges** (`vpEdges`): double tap on Write report and on Witness (one page, one decision, one notified row); 390 px VP tab, gadget and trail (list form) with no sideways scroll; 2560 px; reload with the thread open; back from the drawer to the VP tab; phone CPU 4x slower; keyboard Tab reaches every discrepancy key, Ask button and trail key; contractor persona sees the gadget refusal sentence and no VP tab; layout shift opening `?view=gadget` from a link.
- [ ] Step 3: `HL_ONLY=loop k6 run e2e/k6/features.js`, `HL_ONLY=vp k6 run e2e/k6/features.js`, `HL_ONLY=vpEdges k6 run e2e/k6/feature-edges.js` all pass; failures go back to the owning track. Step 4: README bullets. Step 5: commit `"k6: review loop, VP view, gadget, trail and thread journeys and edges"`.

### Task 11: Verify and deploy to development (main session)

- [ ] `npm test`, `npm run typecheck`, `npm run evals`, `npm run build:ui`, `forge lint`, `scripts/check-secrets.sh`, `scripts/check-banned.sh`, `npm run e2e:k6` pass.
- [ ] `git diff 7c0679a -- manifest.yml` shows no line under `permissions:` changed.
- [ ] `forge deploy` (development); on the dev site: add the gadget to a dashboard, record a step from the portal as a second test account and see the mention in Jira's bell, open HL-50's thread and graph, write the weekly page, ask Rovo one VP question. Screenshot each for the owner. Production waits for the owner.
- [ ] Update `docs/planning/progress.md`, `docs/decisions.md` (one line per call in the spec), README one line, `docs/FEATURES.md` one paragraph.
