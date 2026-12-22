# Legal agent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every repair step and every money or deadline value is checked in server code against cited statutes, adopted code sections and the customer's own Confluence rule pages; a deviation is flagged with its cite and needs a reason, a "must" deviation also needs a second person and holds the dependent action; Rovo explains and lists the allowed options.

**Architecture:** Pure rules in `src/core/` (`legalTypes.ts`, `legalRules.ts`, `legal.ts`, `legalPage.ts`, `legalRegister.ts`), no Forge imports, Vitest each. Two desks delegated from `HandoverService` the way `BillingDesk` is: `src/service/legalDesk.ts` (state, checks, flags, pins, holds) and `src/service/legalSurfaces.ts` (Rovo text, Teamwork Graph lines, issue property, register page). One KVS key, `legal`. The UI runs the same pure check in the page for the live line; the server check is the one that counts.

**Tech Stack:** TypeScript strict, Forge (Custom UI React, resolver, `rovo:agent` GET actions, `jira:workflowValidator` already present, `jira:entityProperty`), Confluence page port, Vitest, k6 browser.

**Spec:** `docs/superpowers/specs/2026-12-17-legal-agent-design.md`

## Global Constraints

- No new Forge scope, no new egress, no new npm dependency, no new trigger. `permissions.scopes` is unchanged; if `forge lint` or the Forge docs ask for a scope, stop and tell the owner. The `avi:confluence:updated:page` trigger is cut: the daily `checkPins()` does that job.
- The agent never acknowledges, restores, approves or closes: both Rovo actions are `actionVerb: GET`.
- Any `deviates` finding needs a reason to save. Only `force: 'must'` needs a second person and holds an action. `force: 'info'` never asks for anything.
- Tex. Prop. Code §53.101 is `force: 'info'`: a Texas trade work order below 10% saves exactly as today (`tests/retention.test.ts:146`, `tests/runningBill.test.ts:493-497`, `tests/manifest.test.ts:153` stay green untouched). Only a pinned subcontract clause asks for a reason or holds.
- A rule with `checked: false` never flags and never gates. No section number in data that the spec's "Checked" table does not list. Code text is never quoted: section, one line in our words, link.
- Out-of-hours records go to the audit log and the item thread only. They are never flags.
- Every detail view carries `LEGAL_LABEL = 'Indicative, not legal advice.'`. No finding reads `NO_RULE = 'No checked rule here.'`.
- Acknowledger is an approver or a Jira admin, never the person who made the change, and never the author of the Confluence page version that raised the flag; enforced in the desk, `SOD_VIOLATION`, `demoDutyCheck` for the demo.
- Reason length 10 to 300 characters, trimmed.
- KVS: only the key `legal`, read once per invocation. `tests/kvsBudget.test.ts` ceilings rise by the measured bytes of that one read on the listed paths (a row is added where an operation has none), with a comment saying so. No other ceiling moves.
- The seed leaves no open hold on any work order; its one acknowledged flag is on WO-121. `e2e/k6/money.js` (WO-122 amounts, lines 304 to 338) and `persona-costing.js` (WO-113) must pass unchanged.
- The Texas pack's `coverLabel` and footer are not edited (a resident reads them in `TenantHome.tsx`).
- Copy: US English, sentence case, one short sentence per card, details on tap. No em or en dashes, middle dot, eyebrow labels, pills, glow, cream, two-word sentences or arrows on buttons. "punch item", "retainage".
- UI: `DESIGN.md` tokens, icons from `icons.tsx` (add one `scale` icon there), the four unit tones only.
- Fictional DemoDev names only; run `scripts/check-banned.sh` and `scripts/check-secrets.sh` before each commit, plus `npm test`, `npm run typecheck`; after a manifest change `forge lint`.
- Builders work in their own worktree, never deploy, never edit another builder's files.

## Review Focus

1. **A value with no rule, or a step in words the list does not know:** shows `NO_RULE`, raises nothing. Test in Task 1.
2. **Units that do not convert** (a hold in "cycles" against a rule in minutes): `cannot_compare`, never a flag or a hold. Test in Task 1.
3. **Team of one and the demo's role switch:** the changer cannot acknowledge; `demoOverride` is audited; the hold stays until then. Test in Task 4.
4. **A pinned page edited or deleted in Confluence:** the app keeps running on the pinned version, the pin reads stale (or gone), nothing loosens by itself. Test in Task 4.
5. **A flag whose value is later restored, or whose rule page is re-pinned without that clause:** the flag closes (`restored`, `rule_changed`), holds lift, history stays. Test in Task 4.
6. **A procedure page loosened after items were planned on the older version:** those items still close; only items pinned on the loosened version or later are held. Test in Task 4.
7. **A contractor or resident calling staff legal resolvers:** refused by `surfaces.ts` (not in `PORTAL_CALLS`); `portalView` carries only rules binding the contractor or all. Test in Task 4 and k6 Task 7.

---

## File ownership (disjoint) and waves

| Wave | Task | Builder | Owns |
|---|---|---|---|
| 1 | 1 Core check | A | `src/core/legalTypes.ts`, `src/core/legalRules.ts`, `src/core/legal.ts`, `tests/legal.test.ts`, `tests/legalRules.test.ts` |
| 1 | 2 Pages | B | `src/core/legalPage.ts`, `src/core/legalRegister.ts`, `src/core/rulesPage.ts`, `src/core/rules.ts`, `src/seed/legalPages.ts`, `tests/legalPage.test.ts`, `tests/legalRegister.test.ts`, `tests/localRules.test.ts` |
| 1 | 3 UI parts on fixtures | C | `static/building/src/LegalLine.tsx`, `LegalFlagCard.tsx`, `LegalLens.tsx`, `SiteRules.tsx`, `legalMath.ts`, `styles/legal.css`, `icons.tsx` (one icon), `tests/uiLegal.test.ts` |
| 2 | 4 Desk and gates | A | `src/service/legalDesk.ts`, `src/service/legalSurfaces.ts` (typed stub only, then handed to Task 5), `src/service/service.ts`, `src/service/billing.ts`, `src/service/ports.ts`, `src/service/memory.ts`, `src/service/memoStore.ts`, `src/forge/kvsStore.ts`, `src/forge/confluence.ts`, `src/core/thread.ts`, `tests/legalDesk.test.ts`, `tests/kvsBudget.test.ts`, `tests/helpers.ts` |
| 2 | 5 Atlassian surfaces | B | `src/service/legalSurfaces.ts` (bodies, after Task 4's stub is merged), `src/index.ts`, `manifest.yml`, `resource/agent/prompts/agent.txt`, `src/core/graphMap.ts`, `src/service/graphSync.ts`, `tests/legalSurfaces.test.ts`, `tests/manifest.test.ts`, `tests/evals/actions.test.ts`, `tests/evals/prompt.test.ts` |
| 2 | 6 UI wiring | C | `static/building/src/Chain.tsx`, `PortalStep.tsx`, `Rates.tsx`, `Settings.tsx`, `Dashboard.tsx`, `Building.tsx` (`DashTab` at line 91), `Tower3D.tsx`, `VpView.tsx`, `api.ts`, `main.tsx`, `mock.ts`, `tests/uiLegalRates.test.ts` |
| 3a | 8 Demo seed | A | `src/seed/demodev.ts`, the seed block of `src/service/service.ts`, `src/service/propertySetup.ts` (line 119: drop seeded pins), `tests/demoLoad.test.ts`, `tests/seedFit.test.ts`, `tests/kvsBudget.test.ts` (demo load and reset ceilings only; rebased onto Task 4) |
| 3b | 7 k6 per persona | C | `e2e/k6/legal.js`, `e2e/k6/run.sh`, `e2e/k6/README.md` |
| 3c | 9 Docs, screenshots, dev deploy | main session | `README.md`, `docs/FEATURES.md`, `docs/decisions.md`, `docs/planning/progress.md`, `docs/screenshots/legal-*` |

Shared contract: `src/core/legalTypes.ts` is Task 1, step 1, committed and merged before anything else in wave 1 continues; later changes only by A, announced to B and C. In wave 2, Task 4 merges first: it commits the typed stub of `legalSurfaces.ts` (the class in Task 4's Interfaces block, every method returning an empty result), constructs it in `service.ts`, adds every delegation line and every `surfaces.publish(...)` call. Task 5 then only fills the method bodies and never opens `service.ts`. Task 6 codes against the Interfaces blocks and rebases onto Task 4. Wave 3 is sequenced: Task 8, then Task 7 (the k6 checks read the seeded pins and flag), then Task 9.

| When | A | B | C |
|---|---|---|---|
| 17 Dec pm | Task 1 | Task 2 | Task 3 |
| 18 Dec am | Task 4 | Task 5 against the stub's types | Task 6 on fixtures |
| 18 Dec pm | Task 4 merged by midday, fixes | Task 5 merged | Task 6 against mock |
| 19 Dec am, first | Task 8 | review of 4 and 5 (`security-reviewer`) | prepares Task 7 |
| 19 Dec am, then | fixes | | Task 7 |
| 19 Dec midday | Task 9, main session | | |

Wave 3 runs on the morning of 19 Dec, after the 18 Dec freeze in `CLAUDE.md`; the owner asked for the full build first.

---

### Task 1: Core check

**Files:** Create `src/core/legalTypes.ts`, `src/core/legalRules.ts`, `src/core/legal.ts`. Test: `tests/legal.test.ts`, `tests/legalRules.test.ts`.

**Interfaces:** Produces exactly (`legalTypes.ts`):

```ts
export type LegalLayer = 'federal' | 'state' | 'code' | 'private';
export type Jurisdiction = 'US' | 'US-TX' | 'US-CA' | 'site';
export type SettingKey = 'retainagePct' | 'retainageReleaseDays' | 'cureDays' | 'proofAskDays' | 'dueDays' | 'coverYears' | `clock:${string}`;
export type Bound = { op: '>=' | '<='; value: number; unit: string };
export type StepMatch = { procedureId?: string; stepNo?: number; trade?: string; words?: string };
export type StepOn = 'period' | 'value' | 'evidence' | 'hours' | 'info';
export type LegalTarget = { kind: 'setting'; key: SettingKey } | { kind: 'step'; match: StepMatch; on: StepOn };
export type Hours = { from: string; to: string; days: number[] }; // "08:00", "18:00", 1 = Monday
export type LegalRule = {
  id: string; jurisdiction: Jurisdiction; layer: LegalLayer; source: string; section?: string; url?: string;
  page?: { pageId: string; title: string; version: number; clause: string; url: string };
  edition?: string; summary: string; target: LegalTarget; bound?: Bound; evidence?: string; hours?: Hours;
  force: 'must' | 'default' | 'info'; binds: 'owner' | 'builder' | 'contractor' | 'all';
  checked: boolean; checkedOn?: string; contractsFrom?: string; exemptMaxStories?: number; note?: string;
};
export type FindingStatus = 'meets' | 'exceeds' | 'deviates' | 'not_checked' | 'cannot_compare' | 'info';
export type Finding = { rule: LegalRule; status: FindingStatus; value?: number | string; cite: string; line: string; gate: boolean; options: string[] };
export type FlagScope = { kind: 'wo'; woId: string } | { kind: 'pack' } | { kind: 'procedure'; procedureId: string; stepNo: number; version: number };
export type LegalFlag = {
  id: string; ruleId: string; cite: string; url?: string; scope: FlagScope;
  key: string;                       // one open flag per key: `wo:<woId>:<setting>:<ruleId>`, `pack:<setting>:<ruleId>`, `proc:<procedureId>#<stepNo>:<ruleId>`
  from?: number | string; to: number | string; line: string; gate: boolean;
  reason?: string; by: string; at: string;
  author?: string;                   // a flag raised by a Confluence edit: that page version's author
  ack?: { by: string; at: string; reason: string };
  closed?: { at: string; why: 'restored' | 'rule_changed' };
};
export type PinnedRules = { pageId: string; url: string; title: string; version: number; kind: 'hoa' | 'subcontract' | 'owner'; rules: LegalRule[]; by: string; at: string; stale?: { version?: number; at: string }; seeded?: boolean };
export type LegalState = { pins: PinnedRules[]; flags: LegalFlag[] };
export type FlagView = LegalFlag & { byName: string; ackName?: string; canAck: boolean; who: string }; // who: who can acknowledge, in words
export type PinView = Omit<PinnedRules, 'rules' | 'by'> & { byName: string; rules: number; problems: string[] };
export type RatesLegal = { rules: LegalRule[]; flags: FlagView[]; stories?: number };
export const LEGAL_LABEL = 'Indicative, not legal advice.';
export const NO_RULE = 'No checked rule here.';
export const FLAGS_MAX = 100; // closed flags beyond this are trimmed oldest first; the audit log keeps them
```

`legal.ts`:

```ts
export function legalRules(pack: RulesPack, pins: PinnedRules[]): LegalRule[];           // shipped rules for the pack's state plus US plus pinned
export function jurisdictionOf(pack: RulesPack): 'US-TX' | 'US-CA' | undefined;           // id, or a custom pack whose label equals a library label
export function checkSetting(key: SettingKey, value: number, rules: LegalRule[], ctx: { stories?: number; contractDate?: string }): Finding[];
export function checkStep(step: Step, procedureId: string, rules: LegalRule[], viewer?: 'contractor'): Finding[];
export function checkHours(rules: LegalRule[], step: Step, procedureId: string, recordedAt: string, timeZone: string): Finding | undefined;
export function gateOf(fs: Finding[]): Finding | undefined;                                // the strictest 'must' deviation
export function openHolds(state: LegalState, scope: FlagScope): LegalFlag[];               // gate flags with no ack and not closed; a procedure scope matches flags whose version <= scope.version
export function ackProblem(flag: LegalFlag, actorId: string, reason: unknown): string | undefined; // refuses flag.by and flag.author
export function reasonOf(raw: unknown): string | undefined;                                 // 10 to 300 chars trimmed, else undefined
export function citeOf(r: LegalRule): string;                                               // "Tex. Prop. Code §53.101(a)", or for a private rule "<page.title>, clause <clause>"
```

`legalRules.ts`: `export const LEGAL_LIBRARY: LegalRule[]`, the 18 checked rows of the spec's table with the force and jurisdiction given there (clock and retainage rows are built from `RULES[...]`, not retyped) and the unchecked rows with no `section`. §53.101 is `info`; §16.009 is one rule, `coverYears >= 10`, `default`, the 6-year case in `note`; §8811 has `contractsFrom: '2026-01-01'`, `exemptMaxStories: 4` and the (b)(2) bond case in `note`; IPC §312.5 and §312.9 are `US-TX`, `default`, `edition: 'IPC 2021 text read; Texas names the 2018 edition'`, and §312.9's `summary` starts "Shower liners:".

- [ ] **Step 1: Write `legalTypes.ts` exactly as above, commit, tell B and C it is merged.**
- [ ] **Step 2: Failing tests in `tests/legal.test.ts`** (rules from `LEGAL_LIBRARY`, packs from `RULES`):
  - `checkSetting('retainagePct', 0, tx, {})` has one finding for `tx-53.101-retainage` with `status: 'info'`, `gate: false`, cite `Tex. Prop. Code §53.101(a)`, and no finding is `deviates`.
  - `checkSetting('retainagePct', 10, ca, { stories: 13 })`: `deviates`, `gate: true`, cite `Cal. Civ. Code §8811`, an option containing `5% or less`; with `{ stories: 4 }`: `info`, `gate: false`; with `{ stories: 13, contractDate: '2025-11-01' }`: `info`; with `contractDate: '2026-03-01'`: `deviates`.
  - `checkSetting('retainagePct', 5, ca, { stories: 13 })`: `meets`.
  - `checkSetting('dueDays', 90, tx, {})`: `deviates`, `gate: true` (§27.004(b)); `30`: `exceeds`.
  - `checkSetting('coverYears', 8, tx, {})`: `deviates`, `gate: false`, the rule's `note` names six years; `10`: `meets`.
  - `checkSetting('cureDays', 2, tx, {})` is `[]`; with a pinned rule `>= 5 working days` must: `deviates`, `gate: true`, cite `<page.title>, clause 9.1`.
  - `checkSetting('retainagePct', 0, tx + a pinned rule '>= 10 %' must, {})`: one `deviates` with `gate: true` citing the page, plus the §53.101 `info`.
  - `checkStep(MS-WP-03 step 7 (24 h), 'MS-WP-03', tx)`: `exceeds` for IPC §312.9, `gate: false`, and `line` is exactly `Meets IPC §312.9 (shower liners): hold at least 15 min. This step holds 24 h.`; the same step with `period: '10 min'`: `deviates`, `gate: false`, `line` `Below IPC §312.9 (shower liners): hold at least 15 min. This step holds 10 min.`; with `period: '3 cycles'`: `cannot_compare`.
  - `checkStep(MS-WP-03 step 7, 'MS-WP-03', ca)` and step 5 with `ca`: no finding from the IPC rules.
  - `checkStep(MS-WP-03 step 5, 'MS-WP-03', tx)`: `meets` IPC §312.5. `checkStep(MS-EL-02 step 1)`: `meets` 29 CFR 1926.417; the same step with evidence `'Photo of the breaker'` (no "tag"): `deviates`, `gate: true`.
  - `checkStep(MS-EL-02 step 4)`: one finding, `not_checked`, `rule.section` undefined, `gate: false`.
  - `checkStep(MS-WP-03 step 8)` is `[]`.
  - `checkStep(..., 'contractor')` drops rules with `binds` `owner` or `builder`.
  - `checkHours` with a pinned rule 08:00 to 18:00 Mon to Fri, `America/Chicago`: a record at 19:10 local Tuesday deviates, `gate: false`; 09:00 Tuesday undefined; Saturday 10:00 deviates.
  - `openHolds(state with a gating procedure flag at version 5, { kind: 'procedure', procedureId, stepNo, version: 4 })` is `[]`; with `version: 5` and `6` it returns the flag.
  - `ackProblem(flag by 'u1', 'u1', 'a long enough reason')` is a string; a flag with `author: 'u3'` acknowledged by `'u3'` is a string; `'u2'` with reason `'short'` is a string; `'u2'` with a 10-character reason undefined.
  - A rule with `checked: false` and a bound never returns `deviates`.
- [ ] **Step 3: `tests/legalRules.test.ts`:** every rule with `checked: true` has `url` and `checkedOn`; every `layer: 'code'` rule's `summary` is under 160 characters; no rule with `checked: false` has `section`; ids are unique; no IPC rule has a jurisdiction other than `US-TX`; no text has an em dash, en dash or middle dot.
- [ ] **Step 4: Run `npx vitest run tests/legal.test.ts tests/legalRules.test.ts`, expect FAIL (missing module).**
- [ ] **Step 5: Implement.** Time units compare through `holdMs` (`src/core/gate.ts:83`) and `parseLimit` (`src/core/limit.ts`); no other unit conversion. Step word lists are regex sources on the rule (`words`), tested case-insensitive on `step.name`. A setting rule with `contractsFrom` later than `ctx.contractDate` gives `info` (no `contractDate`: the rule applies). Options are fixed strings built from the bound: the allowed range, "Restore <from>", "Keep it with a written reason. A second person must acknowledge." (the last only when `gate`).
- [ ] **Step 6: Run the two files, expect PASS. `npm run typecheck`. Commit `feat(legal): rule table and checks`.**

### Task 2: Pages

**Files:** Create `src/core/legalPage.ts`, `src/core/legalRegister.ts`, `src/seed/legalPages.ts`. Modify `src/core/rulesPage.ts`, `src/core/rules.ts`. Test: `tests/legalPage.test.ts`, `tests/legalRegister.test.ts`, `tests/localRules.test.ts`.

**Interfaces:** Consumes `legalTypes.ts`. Produces:

```ts
// legalPage.ts
export const LEGAL_LABEL_TAG = 'handoverlens-legal';
export type SiteRulesDraft = { kind: 'hoa' | 'subcontract' | 'owner'; rows: { clause: string; rule: string; appliesTo: string; limit: string; force: string }[] };
export function renderSiteRulesPage(d: SiteRulesDraft, status: 'Draft' | 'Pinned', note: string): string;   // table data-hl="legal"
export type SiteRulesParse = { ok: true; kind: SiteRulesDraft['kind']; rules: Omit<LegalRule, 'page'>[]; problems: string[] } | { ok: false; error: string };
export function parseSiteRulesPage(html: string): SiteRulesParse;
export function starterSiteRules(kind: SiteRulesDraft['kind']): SiteRulesDraft;                              // blank rows with the grammar shown
// legalRegister.ts
export function renderLegalRegister(p: { property: string; packLabel: string; rules: LegalRule[]; flags: LegalFlag[]; names: Record<string, string>; at: string }): string;
// rules.ts
export type RulesPack = { /* existing */ proofAsk?: ProofAskRule };
// rulesPage.ts: RulesDraft gains optional string fields retainagePct, retainageReleaseDays, cureDays, proofAskDays
// seed/legalPages.ts
export const DEMO_HOA: SiteRulesDraft; export const DEMO_SUBCONTRACT: SiteRulesDraft;
export const DEMO_HOA_TITLE = 'DemoDev Skyline HOA rules'; export const DEMO_SUBCONTRACT_TITLE = 'DemoDev subcontract terms';
```

Grammar (the parser accepts exactly these; anything else is a problem naming the clause): Applies to `setting: retainage | retainage release days | cure days | proof ask days | offer days | cover years`, `step: <PROCEDURE-ID> step <n>`, `trade: <name>`, `all steps`. Limit `>= <n> <unit>`, `<= <n> <unit>`, `hours HH:MM to HH:MM <Mon to Fri | every day | Mon to Sat>`, `needs: <words>`. Must or should: `must` or `should` (should becomes `force: 'default'`). Rule ids `site-<clause>`; the desk prefixes the page id. A pinned page applies to every work order.

- [ ] **Step 1: Failing tests `tests/legalPage.test.ts`:** render then parse `DEMO_HOA` gives 2 rules (clause 4.2 `hours` 08:00 to 18:00 days 1 to 5; clause 6.1 `evidence: 'HOA approval letter'` on `trade: Waterproofing`), no problems; `DEMO_SUBCONTRACT` gives 4 rules: clause 7.2 `retainagePct >= 10 %` must, clause 9.1 `cureDays >= 5 working days` must, clause 9.4 `proofAskDays <= 2 working days` default, clause 11.3 `step: MS-WP-03 step 7`, `period >= 24 h` must; a row with limit `about ten` yields a problem containing its clause and no rule for it; a page with no `data-hl="legal"` table is `ok: false`; an HTML-escaped clause survives the round trip; more than 40 rows is a problem.
- [ ] **Step 2: Failing tests in `tests/localRules.test.ts`:** a Local rules page with rows `cureDays 3`, `proofAskDays 4`, `retainagePct 5`, `retainageReleaseDays 30` parses and `packFromDraft` gives `cure.workingDays 3`, `proofAsk.workingDays 4`, `retainage.pct 5`, `retainage.daysAfterCompletion 30`; a page without those rows parses as today (`cure` undefined); a non-number there is a problem.
- [ ] **Step 3: Failing test `tests/legalRegister.test.ts`:** the page has one row per rule with cite and link, "Not checked yet" for `checked: false`, each rule's `note` when it has one, each flag with both reasons and names from `names`, the line `Indicative, not legal advice.`, and no quote marks around code summaries.
- [ ] **Step 4: Run, expect FAIL. Implement** with `node-html-parser` the way `rulesPage.ts` does. In `rules.ts` only add `proofAsk: PROOF_ASK` to both packs and the type field; `coverLabel` and the footers stay as they are.
- [ ] **Step 5: Run the three files plus the existing rules tests, expect PASS. Commit `feat(legal): site rules page, register page, pack rows`.**

### Task 3: UI parts on fixtures

**Files:** Create `static/building/src/LegalLine.tsx`, `LegalFlagCard.tsx`, `LegalLens.tsx`, `SiteRules.tsx`, `legalMath.ts`, `styles/legal.css`. Modify `icons.tsx` (add `scale`). Test: `tests/uiLegal.test.ts`.

**Interfaces:** Consumes `Finding`, `FlagView`, `PinView` from `src/core/legalTypes.ts` (types only; these parts take findings as props and run no check). Produces:

```tsx
<LegalLine findings={Finding[]} ack?: string />       // one line: worst finding first, NO_RULE when empty; tap opens the detail; ack is the acknowledger's name
<LegalFlagCard flag={FlagView} onAck={(reason: string) => Promise<void>} />   // Acknowledge shows only when flag.canAck
<LegalLens units={Record<string, 'open' | 'acknowledged'>} floors={{ from: number; to: number; tone: 'open' | 'acknowledged' }[]} sentence={string} onPick={(flagId: string) => void} />
<SiteRules pins={PinView[]} onDraft onPin />          // Settings block: draft, problems, pin, "changed since pinned"
// legalMath.ts
export function worst(fs: Finding[]): Finding | undefined;            // deviates(gate) > deviates > cannot_compare > not_checked > exceeds > meets > info
export function lineOf(fs: Finding[], ack?: string): string;          // worst(fs).line, NO_RULE when empty; a deviates line with ack ends "Acknowledged by <ack>."
export function lensSentence(flags: FlagView[], woFloors: Record<string, { from: number; to: number }>): string;
```

Test ids: `legal-line`, `legal-detail`, `legal-flag`, `legal-reason`, `legal-ack`, `legal-save-reason`, `lens-rules`, `legal-sentence`, `site-rules`, `site-rules-pin`.

- [ ] **Step 1: Failing tests `tests/uiLegal.test.ts`:** `worst` order as above; `lineOf([])` is `NO_RULE`; `lineOf` of the IPC §312.9 exceeds finding is `Meets IPC §312.9 (shower liners): hold at least 15 min. This step holds 24 h.`; `lineOf([deviates finding], 'Morgan Shaw')` ends `Acknowledged by Morgan Shaw.`; `lensSentence` for one open flag on WO-113 (floors 9 to 13) is `Retainage on WO-113 is off on floors 9 to 13.`; two open flags give `2 rules are off. Tap a floor.`; one acknowledged and none open gives `1 flag is acknowledged. Tap to read the reason.`; three acknowledged give `3 flags are acknowledged. Tap to read the reasons.`; none gives `Every checked rule is met.`; `LegalFlagCard` with `canAck: false` renders no `legal-ack`; no output has a dash or middle dot.
- [ ] **Step 2: Run, expect FAIL. Implement `legalMath.ts`, then the four components** (rendered in the test with `react-dom/server`). Detail shows: summary, the rule's `note`, who it binds, cite as a link, edition, last checked, `LEGAL_LABEL`. The reason box enforces 10 to 300 characters and keeps the typed text on a refused save. Tones use the existing unit tone tokens; no new color.
- [ ] **Step 3: Run, expect PASS. `npm --prefix static/building run build` succeeds. Commit `feat(legal): rule line, flag card, rules lens`.**

### Task 4: Desk and gates

**Files:** Create `src/service/legalDesk.ts`, `src/service/legalSurfaces.ts` (stub). Modify `src/service/service.ts`, `src/service/billing.ts`, `src/service/ports.ts`, `src/service/memory.ts`, `src/service/memoStore.ts`, `src/forge/kvsStore.ts`, `src/forge/confluence.ts`, `src/core/thread.ts`, `tests/helpers.ts`, `tests/kvsBudget.test.ts`. Test: `tests/legalDesk.test.ts`.

**Interfaces:** Consumes Tasks 1 and 2. Produces:

```ts
// ports.ts
// Store:
getLegal(): Promise<LegalState>;            // { pins: [], flags: [] } when unset
putLegal(s: LegalState): Promise<void>;     // KVS key 'legal'
// ConfluencePage gains: versionBy?: string  // account id of the version's author (Confluence returns version.authorId); FakeConfluence sets it too
// memoStore.ts: READS.getLegal = ['legal'], WRITES.putLegal = ['legal']

// legalDesk.ts (host object like BillingDesk's `h`)
class LegalDesk {
  rules(): Promise<{ rules: LegalRule[]; state: LegalState; pack: RulesPack; stories?: number }>;
  guardSetting(v: Viewer, scope: FlagScope, key: SettingKey, from: number | undefined, to: number, reason: unknown): Promise<Result<never> | { flags: LegalFlag[]; close: string[] }>;
  commitFlags(g: { flags: LegalFlag[]; close: string[] }): Promise<void>;      // one putLegal, audits, then surfaces.publish()
  held(scope: FlagScope): Promise<string | undefined>;                         // refusal words with cite and who can acknowledge
  acknowledge(caller: Caller, p: { flagId?: unknown; reason?: unknown; demoOverride?: boolean }): Promise<Result<FlagView>>;
  getLegal(caller: Caller): Promise<Result<{ rules: LegalRule[]; flags: FlagView[]; pins: PinView[]; label: string }>>;   // staff only
  ratesLegal(v: Viewer): Promise<RatesLegal>;
  homeLegal(v: Viewer | undefined): Promise<{ flags: FlagView[] } | undefined>;  // developer persona only
  panelLegal(chain, v: Viewer): Promise<{ steps: Record<number, Finding[]>; flags: FlagView[] }>;   // flags: procedure flags whose version <= the plan's pinned version
  stepLine(step: Step, procedureId: string): Promise<Finding[]>;                // for portalView, viewer 'contractor'
  procedureRead(proc: Procedure, page: ConfluencePage): Promise<void>;          // called from loadProcedure(live); never throws
  hoursNote(issueKey: string, seq: number, step: Step, procedureId: string, at: string, by: string): Promise<void>;   // audit 'legal_hours_outside' on the item; no flag, no putLegal
  draftSiteRules(caller: Caller, p: { kind?: unknown }): Promise<Result<{ pageId: string; url: string; title: string; problems: string[] }>>;
  pinSiteRules(caller: Caller, p: { pageId?: unknown; demoOverride?: boolean }): Promise<Result<PinView>>;
  checkPins(): Promise<number>;                                                 // daily: marks stale, returns how many
}

// legalSurfaces.ts: Task 4 commits this as a typed stub; Task 5 fills the bodies and changes no signature
class LegalSurfaces {
  constructor(h: { store: Store; desk: LegalDesk; confluence: Confluence; jira: Jira; graph: GraphDesk; now: () => string });
  legalCheck(caller: Caller, p: { issueKey?: unknown; woId?: unknown }): Promise<Result<{ lines: string[]; citations: { label: string; url: string }[]; label: string }>>;
  legalFlags(caller: Caller, p: { tower?: unknown; floor?: unknown; woId?: unknown }): Promise<Result<{ lines: string[]; open: number; acknowledged: number }>>;
  writeLegalRegister(caller: Caller): Promise<Result<{ pageId: string; url: string }>>;
  itemProperty(issueKey: string): Promise<{ open: number; acknowledged: number; rules: string[] }>;
  publish(issueKey?: string): Promise<void>;   // the item's handoverlens.legal property and its graph lines; no key: every item a changed flag touches. Swallows its own errors
}

// service.ts delegations (the names Tasks 5 and 6 rely on):
// legalAcknowledge, getLegal, draftSiteRules, pinSiteRules  -> LegalDesk
// writeLegalRegister, legalCheck, legalFlags                -> LegalSurfaces
```

`VALIDATION` with `details: { legal: Finding[]; needsReason: true }` is the refusal for any `deviates` finding saved without a reason. Holds use `GATE_BLOCKED`.

Wiring (each is one call into a desk; no logic in the callers):
- `billing.ts saveRates`: `guardSetting(v, { kind: 'wo', woId }, 'retainagePct', wo.retentionPct ?? pack default, next, p.reason)` before `putWorkOrders`, then `commitFlags`. `releaseRetainage` and `certifyRunningBill`: `held({ kind: 'wo', woId })` first. `askForProof` and the bill sheet read `pack.proofAsk ?? PROOF_ASK`. `getRates` returns `legal: RatesLegal` from `ratesLegal(v)`.
- `service.ts approveLocalRules`: check `dueDays`, `coverYears`, each clock (matched to the library clock by label), and the four optional rows against the library for `jurisdictionOf(pack)`; payload gains `reasons: Record<SettingKey, string>`; a deviating row without its reason is refused listing each row; with reasons the flags are stored already acknowledged (`by` the drafter, `ack.by` the approver).
- `loadProcedure(pageId, live)` (`service.ts:632`), after the parsed procedure is cached: `legal.procedureRead(parsed.procedure, page)`. For each step, `checkStep`; a `deviates` finding with no open flag of the same `key` raises one (`by: 'confluence-edit'`, `author: page.versionBy`, `scope.version: page.version`, no reason, `gate` from the rule); an open flag whose step now meets the rule closes as `restored`. An open flag with the same key is left as it is (its version stays the first deviating one). `decideProcedureChange` is not touched: a proposal can only add a step or tighten a limit (`service.ts:866`).
- `validateClose` and `signAndClose`: for each step of the item's procedure, `held({ kind: 'procedure', procedureId, stepNo, version: <the plan's pinned page version, read where pinnedProcedure does at service.ts:659> })`; refusal reads `Can't close HL-7: step 7 holds 10 min, below DemoDev subcontract terms, clause 11.3 (at least 24 h). Morgan Shaw or a Jira admin can acknowledge.`
- `recordStageFor`, `portalRecordFor`: after the record commits, `hoursNote(...)`; never refuses, never writes `legal`.
- `afterCommit` (`service.ts:167`, beside the gate property written at `:353`): one more side-by-side output, `surfaces.publish(key)`, on the same chain read.
- `getHome` adds `legal`; `getIssuePanel` adds `legal`; `portalView` steps gain `legal: Finding[]` from `stepLine`.
- `nudgeOverdue` (`service.ts:2557`): `await this.legal.checkPins().catch(() => undefined)` beside the other retries.
- `thread.ts`: words for `legal_flag_raised` ("Flagged: <line>"), `legal_flag_acknowledged` ("Acknowledged the flag: <reason>"), `legal_flag_closed`, `legal_rules_pinned`, `legal_hours_outside` ("Recorded outside the work hours in <cite>").

- [ ] **Step 1: Failing tests `tests/legalDesk.test.ts`** on the seeded harness (`tests/evals/harness.ts`), Texas pack:
  - With no pin, `saveRates(approver, { woId: 'WO-113', retentionPct: 0 })` succeeds with no reason, raises no flag and holds nothing (§53.101 is `info`); `releaseRetainage` and `certifyRunningBill` behave as before.
  - With `DEMO_SUBCONTRACT` pinned, the same save fails `VALIDATION` with `details.needsReason`, a `deviates` finding citing `DemoDev subcontract terms, clause 7.2` and an `info` finding citing §53.101(a); the work order is unchanged.
  - With `reason: 'Trade posted a bond instead'` it saves; `getLegal` shows one open flag; audit has `legal_flag_raised` under `legal:wo:WO-113`.
  - `releaseRetainage` and `certifyRunningBill` for WO-113 now fail `GATE_BLOCKED` with the cite; for another work order they behave as before.
  - `legalAcknowledge` by the same account fails `SOD_VIOLATION`; by QA fails `FORBIDDEN_ROLE`; by a second approver with a 10-character reason succeeds; the hold is gone, the flag stays with `ack`.
  - Saving `retentionPct: 10` again closes the flag (`restored`). Saving 0 twice with a reason leaves one open flag (same `key`).
  - California pack, 13 floors, no pin: `retentionPct: 10` needs a reason and raises a gating flag (§8811).
  - `approveLocalRules` on a Texas draft with `dueDays 90` and no reasons fails naming `dueDays`; with `reasons.dueDays` it approves and stores an acknowledged flag.
  - With `DEMO_SUBCONTRACT` pinned: editing the MS-WP-03 page in `FakeConfluence` so step 7 holds `10 min` (version bumps to N, `versionBy: 'u9'`), then a live load (`proposeFromProcedure` on a raised item) raises one `procedure` flag with `scope.version: N`, `author: 'u9'`, `gate: true`, citing clause 11.3, and a second non-gating one citing IPC §312.9. A second live load raises nothing more.
  - `validateClose` on an item whose plan pinned the version before N returns `{ result: true }` as before; on an item planned after the edit it returns `{ result: false }` with `clause 11.3` in the message, until acknowledged.
  - `legalAcknowledge` of that flag by the account `'u9'` fails `SOD_VIOLATION`.
  - Editing the page back to `24 h` and loading it live closes both flags (`restored`).
  - A portal record at 19:10 site time with `DEMO_HOA` pinned is saved; the item's audit has `legal_hours_outside` with the cite; `getLegal().flags` is unchanged and `putLegal` was not called; `portalView` for the crew shows the hours rule line and no retainage rule.
  - `pinSiteRules` by the drafter fails `SOD_VIOLATION`; a page outside the procedures space fails `VALIDATION`; a page with problems fails listing them; a page whose row is looser than a checked `must` statute (retainage `<= 8 %` must, California) pins with that row reported and dropped.
  - `checkPins` after `FakeConfluence` bumps the page version marks the pin stale and rules stay as pinned; after the page is removed the pin reads stale with no version.
  - Review Focus 5: re-pinning a page without the clause closes its open flags as `rule_changed`.
  - A contractor and a tenant calling `getLegal` or `legalAcknowledge` get `FORBIDDEN_ROLE`.
  - `afterCommit` calls `surfaces.publish` once per chain change with the item's key (a spy on the stub).
- [ ] **Step 2: Run, expect FAIL. Implement the store methods (memory and KVS, one key; `memoStore` READS and WRITES), `versionBy` on the Confluence port and both implementations, the desk, the `LegalSurfaces` stub, then the wiring above.**
- [ ] **Step 3: `tests/kvsBudget.test.ts`:** run `KVS_BUDGET_OUT=/tmp/kvs.json npx vitest run tests/kvsBudget.test.ts`. For `getHome`, `getIssuePanel`, `portalView`, `getRates`, `saveRates`, `releaseRetainage`, `certifyRunningBill`, `validate-close`, `approveLocalRules`, `daily-nudge` and every operation that loads a procedure live (as the measurement shows them), raise the ceiling by the measured size of one `getLegal` read (1 KB empty), or add a row where the operation has none. Add rows for the new resolvers. `recordStage` and `portalRecordStep` read `legal` only for the hours rule: one read each. Write the reason in the comment above `CEILING`. `memo` must show `getLegal` read once per invocation. The demo load and reset ceilings are Task 8's.
- [ ] **Step 4: `npm test`, `npm run typecheck`, expect PASS with `tests/retention.test.ts`, `tests/runningBill.test.ts` and `tests/manifest.test.ts` unedited. Commit `feat(legal): desk, gates and holds`.**

### Task 5: Atlassian surfaces

**Files:** Modify `src/service/legalSurfaces.ts` (fill the bodies of Task 4's stub; no signature changes), `src/index.ts`, `manifest.yml`, `resource/agent/prompts/agent.txt`, `src/core/graphMap.ts`, `src/service/graphSync.ts`, `tests/manifest.test.ts`, `tests/evals/actions.test.ts`, `tests/evals/prompt.test.ts`. Test: `tests/legalSurfaces.test.ts`. Never opens `service.ts`.

**Interfaces:** Consumes `LegalDesk` and the `LegalSurfaces` signatures in Task 4's Interfaces block, `renderLegalRegister` (Task 2). Produces in `graphMap.ts`: `Decision` kinds gain `'legal_flag' | 'legal_ack'`; `decisionLine` words them; `itemLabels` adds `legal-flag` while one is open; `workOrderObject` takes an optional list of flag lines for its text.

Manifest (modules only): actions `legal-check` and `legal-flags` (`actionVerb: GET`, functions `act-legal-check`, `act-legal-flags`, added to `hl-agent.actions`); conversation starter `Which rules apply to this punch item?`; `jira:entityProperty` `hl-legal-index` on `handoverlens.legal` (`open` number alias `ssfLegalOpen`, `acknowledged` number alias `ssfLegalAck`). Resolvers in `index.ts`: `legalAcknowledge`, `getLegal`, `draftSiteRules`, `pinSiteRules`, `writeLegalRegister`. None is added to `PORTAL_CALLS`. Before editing the manifest, query the Forge MCP for the `jira:entityProperty` shape. No trigger is added.

`legalCheck` lines: one per finding, the finding's `line`, then the rule's `note` when it has one, then `Options:` lines from `finding.options`; a step with none reads `Step 8: No checked rule here.`; ends with `LEGAL_LABEL`. Agent prompt adds: relay these lines as given; cite or say "No checked rule here."; never say something is legal or compliant; never offer to acknowledge or change a value; for anything beyond the options say it is not legal advice and name the page.

- [ ] **Step 1: Failing tests `tests/legalSurfaces.test.ts`:** `legalCheck({ issueKey })` on an MS-WP-03 item has a line with `IPC §312.9 (shower liners)`, a line `Step 8: No checked rule here.`, a citation whose url is the rule's url, no quoted code text; `legalCheck({ woId: 'WO-113' })` after the pinned-clause 0% save names the flag, the reason and `Morgan Shaw or a Jira admin can acknowledge`; a contractor asking about another company's work order gets `FORBIDDEN_ROLE`; `legalFlags({ tower: 'A' })` counts match `getLegal`; `writeLegalRegister` creates the page once and updates it the second time; `itemProperty` is `{ open: 1, ... }` for an item planned on a loosened procedure version and `{ open: 0, ... }` for one planned before it; `publish` with a failing Jira port resolves without throwing.
- [ ] **Step 2: `tests/manifest.test.ts`:** scopes list is byte-equal to head; both actions are GET; no new `trigger` module; skill and action name rules hold. `tests/evals/actions.test.ts`: the two actions return text for the seeded demo. `tests/evals/prompt.test.ts`: the prompt has the five rules above.
- [ ] **Step 3: Run, expect FAIL. Implement.**
- [ ] **Step 4: `npm test`, `forge lint`, expect PASS and no scope warning. Commit `feat(legal): Rovo actions, register page, graph and JQL`.**

### Task 6: UI wiring

**Files:** Modify `static/building/src/Chain.tsx`, `PortalStep.tsx`, `Rates.tsx`, `Settings.tsx`, `Dashboard.tsx`, `Building.tsx`, `Tower3D.tsx`, `VpView.tsx`, `api.ts`, `main.tsx`, `mock.ts`. Test: `tests/uiLegalRates.test.ts`.

**Interfaces:** Consumes Task 3 components, `checkSetting` from `src/core/legal.ts` (imported as `rulesPick.ts` imports core) and the Task 4 payloads (`getHome().legal`, `getIssuePanel().legal`, `portalView` step `legal`, `getRates().legal: RatesLegal`, resolvers `legalAcknowledge`, `getLegal`, `draftSiteRules`, `pinSiteRules`, `writeLegalRegister`). Produces a mock-only hook for k6: `?legaledit=<procedureId>:<stepNo>:<period>` edits that step's hold on the in-memory Confluence page before the app loads (`mock.ts`; ignored outside `?mock`).

- [ ] **Step 1: Failing test `tests/uiLegalRates.test.ts`** (`react-dom/server`): the Rates form given a save result `{ ok: false, error: { code: 'VALIDATION', details: { needsReason: true, legal: [finding] } } }` renders `legal-reason`, a button reading `Save with a reason`, and the finding's line; given a plain success it renders neither.
- [ ] **Step 2: `Chain.tsx`:** `<LegalLine>` in the step detail under the strip for the open tile (findings from `legal.steps[seq]`, `ack` from the matching flag); an open flag on the item's procedure shows `<LegalFlagCard>` above the gate line; a Done refusal for a legal hold shows the server message with its cite. `PortalStep.tsx`: `<LegalLine>` under the step's cite tag.
- [ ] **Step 3: `Rates.tsx`:** under the retainage field, `<LegalLine findings={checkSetting('retainagePct', typed, legal.rules, { stories: legal.stories })} />`; on the refusal above the form shows the reason box; after saving, the work order row shows the flag card.
- [ ] **Step 4: `Settings.tsx`:** `<SiteRules />` beside Local rules and Materials policy; the Local rules approval shows one reason box per deviating row from the refusal's details; a "Write legal register" button for the approver or admin.
- [ ] **Step 5: `Building.tsx`, `Dashboard.tsx`, `Tower3D.tsx`:** `DashTab` gains `'rules'` (`Building.tsx:91` reads it from `?tab=`); a `lens-rules` button beside Money and Rework; `<LegalLens>` recolors units from `legal.flags`; tapping a unit or floor opens the flag card. Reduced motion and the slow-tower fallback show the sentence and the card without the 3D view. `VpView.tsx`: the lens sentence, read only.
- [ ] **Step 6: Run the test, expect PASS. Verify in the preview** (`npm run dev:ui`, `?mock&role=approver&tab=bills`): with the seeded subcontract page pinned, type 0 in WO-113's retainage, see the line change, save with a reason, switch role, acknowledge; at 390 px nothing scrolls sideways. `npm --prefix static/building run build`. Commit `feat(legal): rule line on steps and rates, rules lens, site rules`.

### Task 8: Demo seed (wave 3, first)

**Files:** Modify `src/seed/demodev.ts`, the seed block of `src/service/service.ts`, `src/service/propertySetup.ts`, `tests/demoLoad.test.ts`, `tests/seedFit.test.ts`, `tests/kvsBudget.test.ts` (rebased onto Task 4).

- [ ] **Step 1: Failing tests:** after `setupDemoDev` and after `resetDemo`, `getLegal` has two pins marked `seeded` (the two DemoDev pages exist in `FakeConfluence` with the label), exactly one flag, acknowledged, on WO-121 (retainage 5%, citing `DemoDev subcontract terms, clause 7.2`, reason "Short job, owner agreed in writing", acknowledged by Morgan Shaw, changed by another seeded staff member read through `SEED_NAMES`); no open hold on any work order; WO-113's and WO-122's retainage and sheets are byte-equal to before; creating a builder's own property drops the seeded pins and their flag (`propertySetup.ts:119`, as the demo Materials policy is dropped).
- [ ] **Step 2: Implement with the existing demo page writer; the reset recreates the same state. In `tests/kvsBudget.test.ts` raise only the demo load and reset ceilings, by the measured `legal` write and the two page writes, with the reason in the comment.**
- [ ] **Step 3: `npm test`, `k6 run e2e/k6/money.js`, `k6 run e2e/k6/persona-costing.js`: unchanged. Commit `feat(legal): DemoDev site rules and one acknowledged flag`.**

### Task 7: k6 per persona (wave 3, after Task 8)

**Files:** Create `e2e/k6/legal.js`. Modify `e2e/k6/run.sh` (add `legal` to the loop), `e2e/k6/README.md` (one line with the group names).

Groups (`HL_ONLY=`), each at 1440 px then 390 px, using `lib.js` helpers and thresholds as `persona-costing.js` does. Each group opens its own page, so its changes stay in that page's in-memory site.

- [ ] `costing`: WO-113 retainage 0 shows the clause 7.2 line and the §53.101 line; Save asks for a reason; a 5-character reason is refused; saved; Certify for WO-113 is refused with the cite; as a second approver, Acknowledge; Certify proceeds; restoring 10 closes the flag. WO-121 shows its seeded acknowledged flag with both reasons.
- [ ] `siteQa`: an MS-WP-03 item's step 7 line reads `Meets IPC §312.9 (shower liners)`; step 8 reads `No checked rule here.`; the detail has the link and `Indicative, not legal advice.`. Opened with `?legaledit=MS-WP-03:7:10 min`: a newly planned item shows the flag card citing clause 11.3, Done is refused with the cite, QA has no Acknowledge button; an item planned before the edit closes as before.
- [ ] `contractor`: the portal step shows the HOA hours line and the IPC line; no retainage text and no money clause; `call(page, 'getLegal')` and `legalAcknowledge` are refused.
- [ ] `vp`: `?tab=rules` shows the tower, the sentence `1 flag is acknowledged. Tap to read the reason.`, the flag card with no Acknowledge button.
- [ ] `resident` and `public`: no `[data-testid^="legal-"]` on any screen of their day; `getLegal` refused.
- [ ] `edges`: double tap on Save with a reason raises one flag; reload mid-reason keeps the field's server value; a stale pin shows "changed since pinned"; layout shift under 0.1 when the line changes while typing.
- [ ] Run `k6 run e2e/k6/legal.js`, then `npm run e2e:k6` in full: every earlier script still passes. Commit `test(legal): k6 per persona`.

### Task 9: Docs, screenshots, dev deploy (main session)

- [ ] `docs/decisions.md`: one line each for: one KVS key; §53.101 is shown, never flagged, on trade work orders; acknowledgment lifts the hold, never the flag; unchecked rules never flag; out-of-hours records are thread lines, not flags; a loosened procedure page holds only items planned on that version or later; no page-updated trigger, the daily check instead.
- [ ] `docs/FEATURES.md`, `README.md` (what it does, the checked-rule table with links, the JQL `ssfLegalOpen > 0` and a sample Jira Automation rule, "Indicative, not legal advice"), `docs/planning/progress.md` (copied to the planning worktree).
- [ ] Screenshots from `HL_SHOTS=docs/screenshots k6 run e2e/k6/legal.js`: step line, rates flag, rules lens, site rules, register page.
- [ ] `npm run build:ui`, `forge lint`, `forge deploy` (development), then on the dev site: load the demo, run the costing flow, ask Rovo "Which rules apply to HL-7?" and "Why is this work order held?", move an item to Done against a legal hold, open the register page. `forge-app-review` before production.

## KVS budget impact

One new value, `legal` (empty 1 KB as billed; the seeded demo a few KB: two pins of 2 and 4 rules, one flag; Task 4 measures it). One read per invocation on the paths in Task 4 step 3, one write on a flag or pin change, none for an out-of-hours record. Shipped rules are code and cost nothing. No list query, no Custom Entity, no new index.
