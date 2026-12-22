# Legal agent: codes, statutes and site rules on every step and every money setting (17 Dec)

Owner, 17 Dec: "We need to follow the codes and laws! If someone changes a legal agent should flag this! A legal agent
meaning anything that doesn't follow code, as legal in construction is really important! Depending on the country and
state, all codes and regulations for every step is monitored by legal agent and provides steps and recommendations
within what's possible!" Then: "Let's start a full fledged build and not a small one! We can show it for each step!
Let's drop county but all your HOA and other have their own rules right? That's what I'm worried about!" And: "please
think about how we can use atlassian products for legal agent." Scope confirmed the same day: both halves are first
class, (1) money and deadline settings and (2) every repair step.

It hangs off core flow steps 3 to 8: the plan (3, 4), each recorded step (5), the close gate (6, 7) and the money (8).
Nothing new decides anything. A fixed rule table compares a number with a cited bound; people give reasons and sign.

## Problem and how the agent solves it

A builder's exposure sits in small numbers nobody watches: a retainage percent typed in a rates screen, a repair
deadline on a rules page, a test hold time edited in a method statement, an HOA work-hours clause nobody on the crew
has read. Today each can be changed silently. The first person to notice is the other side's lawyer.

The legal agent is three things working together:

1. **A rule library with sources.** Each rule is data: where it applies, what it constrains, the bound, the citation,
   the day we read it. Statutes and code sections ship with the app. HOA rules, the subcontract and the owner's own
   rules are the customer's Confluence pages, approved by a second person, cited by page and clause.
2. **A server check on every change and every step.** A setting or step that moves past a bound is flagged with the
   citation. A "must" rule needs a written reason and a different person's acknowledgment; until then the action that
   depends on it is held by server code.
3. **The Rovo agent explains and recommends within what is possible.** Which rules apply here, why this is flagged,
   and the allowed options (the range, restore, or keep with a reason and a second person). It never acknowledges.

## Goals

- Every repair step shows its rule line: meets, exceeds, off, or "No checked rule here."
- Every money or deadline value (retainage percent, retainage release days, cure days, proof-ask days, repair offer
  days, cover years, each statutory clock) is checked when it changes, in server code.
- No deviation from a checked bound is saved without a written reason. A deviation from a "must" rule also cannot be
  acknowledged by the person who made it, and holds the dependent action (retainage release, certify, Done) until
  acknowledged.
- HOA, subcontract and owner rules come from Confluence pages and are cited as "DemoDev Skyline HOA rules, clause 4.2".
- Every flag, reason and acknowledgment is on the audit trail, the item thread, the Teamwork Graph and one Confluence
  register page.
- Honest coverage: a rule we have not read at a public URL is marked not checked and never flags or gates.

## Non-goals

- County and city amendments (dropped by the owner). The line says "Your city may have adopted a later edition."
- Reading code text into the product. IRC, IBC, IPC and NEC text is copyrighted: section number, one line in our
  words, a link. Never a quote.
- A new issue type or a linked issue per deviation. It needs project configuration on a judge's site and makes a
  ticket list.
- New personas or roles. The approver or a Jira admin acknowledges.
- Making cure days or proof-ask days statutory. They stay our defaults; only the customer's subcontract page can
  bound them.

## Anti-goals

- The agent never approves, acknowledges, overrides, restores a value or closes anything.
- No invented rule, section number or edition. No "compliant" badge: the words are "meets" with the cite, and
  "Indicative, not legal advice." on every detail.
- No Forge LLM and no outside AI call. Matching and comparing are fixed rules.
- No dashboard of flags as a ticket list. The tower shows where; one card shows what.
- No rule shown to a resident or the public; no builder money flag shown to a contractor.

## Constraints

- No new Forge scope and no new egress (a scope change needs site consent again). Manifest changes are modules only.
- No new npm dependency.
- KVS: one new key, `legal`, read once per invocation through `memoStore`. Static rules cost no read.
- Copy: US English, sentence case, one short sentence per card, details on tap. No em or en dashes, no middle dot, no
  eyebrow labels, pills, glow, cream or arrows on buttons. "punch item", "retainage".
- Fictional DemoDev pages only. No real HOA, builder or contract text.

## Approaches considered

**A. Rule table in core, server check at each writer, private rules from pinned Confluence pages (picked).** Extends
what exists: `src/core/rules.ts` packs with sources, the Local rules page (draft, second-person approval, version
pinned), the Materials policy page (label, parsed table, pinned), the close validator, the audit log. Deterministic,
testable with Vitest, no scope change, two days of work.

**B. The Rovo agent reads statutes and pages and judges each change.** Rejected: it breaks "rules, not models, for
money and clocks" and "gates beat chat", it cannot gate, and an LLM reading of a statute is the invented rule we
promise never to show.

**C. Everything in Confluence: one page per statute rule, the app only parses pages.** Rejected for shipped law: a
judge's fresh site would have no rules until pages exist, and a mistyped page could weaken a statutory bound. Kept
for what is truly the customer's: HOA, subcontract, owner rules. The shipped library is still written out to a
Confluence register page so counsel can read and comment on it.

## Design

### A legal rule (`src/core/legalTypes.ts`)

| Field | Meaning |
|---|---|
| `id` | Stable key, for example `tx-53.101-retainage`, `site-<pageId>-4.2` |
| `jurisdiction` | `US`, `US-TX`, `US-CA`, or `site` (a pinned page) |
| `layer` | `federal`, `state`, `code` (a model code as the state adopts it), `private` |
| `source`, `section`, `url` | "Tex. Prop. Code", "§53.101(a)", the public URL we read |
| `page` | For `private`: page id, title, version, clause, url |
| `edition` | For `code`: "IPC 2021 text; Texas board rule lists the 2018 edition" |
| `summary` | One line in our words. Never a quote of code text |
| `target` | A setting (`retainagePct`, `retainageReleaseDays`, `cureDays`, `proofAskDays`, `dueDays`, `coverYears`, `clock:<label>`) or a step (by procedure and step number, by trade, or by a fixed word list on the step name) |
| `on` (steps) | `period` (a hold time), `value` (a reading limit), `evidence` (proof the step must ask for), `hours` (when work may be recorded), `info` (applies, nothing to compare) |
| `bound` | `>=` or `<=`, a number, a unit. Absent for `evidence`, `hours`, `info` |
| `force` | `must` (reason, second person, hold), `default` (reason and a flag), `info` (shown only) |
| `binds` | `owner`, `builder`, `contractor`, `all`: who the rule is written for, said in the line |
| `checked`, `checkedOn` | True only when a person or this session read the text at `url` on that day |
| `contractsFrom`, `exemptMaxStories`, `note` | Applicability stated by the source (California §8811). A contract dated before `contractsFrom` is not checked against the rule |

### Layers

1. **Federal** (`US`): OSHA construction rules that touch a repair step.
2. **State statute** (`US-TX`, `US-CA`): retainage, prompt pay, the claim clocks, the limit to sue. The existing pack
   clocks become rules without being retyped: the library reads `RULES[pack].clocks` and `retainage`.
3. **Model code as adopted by the state** (`code`): section number, one line, the edition the state names, link.
4. **Private** (`site`): HOA covenants and architectural rules, the subcontract, the owner's own rules. A Confluence
   page labelled `handoverlens-legal` with one table: Clause, Rule, Applies to, Limit, Must or should. "Applies to"
   is `setting: retainage`, `step: MS-WP-03 step 7`, `trade: Tiling` or `all steps`. "Limit" is `>= 10 %`,
   `<= 5 working days`, `hours 08:00 to 18:00 Mon to Fri` or `needs: HOA approval letter`. A row the parser cannot
   read is listed as a problem and blocks pinning, like the Local rules page. A person other than the drafter pins
   the page; the app runs on that version until someone pins a newer one.

Precedence when two rules bound the same thing: every finding is shown; the strictest `must` decides the gate. A
private rule can tighten a statute. It can never loosen one: a private row looser than a checked statute is itself
a finding on the pin screen.

### How a deviation is detected

- **Setting:** `checkSetting(key, value, rules, ctx)` compares the number with each rule's bound. Results: `meets`,
  `exceeds` (stricter than required), `deviates`, `not_checked` (rule exists, `checked` false), or no finding at all,
  which the screen words as "No checked rule here."
- **Step:** `checkStep(step, procedureId, rules)` picks rules by procedure and step number first, then trade, then
  the fixed word list (the way `gate.ts` reads PROVEN_SIGNS). `period` and `value` compare through `src/core/limit.ts`
  with exact time conversion only; different units give `cannot_compare`, worded "Check this one by hand." and never
  a flag. `evidence` checks that the step asks for that proof.
- **Recorded step:** `checkHours(rule, recordedAt, timeZone)` notes a record made outside an HOA work-hours rule on the
  audit log and the item's thread. It is never a flag and never a refusal: the work happened and the record must stay
  (crews do work Saturdays), and a note per record would grow the flag list without end.
- Applicability from the source is honored: a rule with `exemptMaxStories` reads the building's floors and becomes
  `info` when the exemption may apply; `contractsFrom` is stated in the line.

### Where the check runs (the only writers of these values)

| Change | Writer | Check |
|---|---|---|
| Retainage percent on a work order | `BillingDesk.saveRates` | setting |
| Pack values: offer days, cover years, each clock, and new optional rows retainage percent, retainage release days, cure days, proof-ask days | `approveLocalRules` (the Local rules page) | setting, per row |
| A step's limit, hold time or evidence | `loadProcedure(live)`: the one place a procedure page edited in Confluence is read back. (A procedure change proposed in the app can only add a step or tighten a limit, so it cannot loosen one.) | step, one flag per step and rule |
| A recorded step | `recordStageFor`, `portalRecordFor` | hours, audit and thread only |
| A private rules page | `pinSiteRules` | rows vs checked statutes |

Cure days and proof-ask days are constants today. They become optional rows on the Local rules page, carried into the
pack (`pack.cure`, new `pack.proofAsk`); the bill check reads `pack.proofAsk ?? PROOF_ASK`. So every money and
deadline value has exactly one server writer, and each writer calls the check.

### Gated in server code, or only flagged

| Case | Behavior |
|---|---|
| `must`, checked, deviates, no reason | The save is refused with the finding (cite, bound, options). Nothing is written |
| `must`, checked, deviates, reason given (10 to 300 characters) | Saved. A flag opens, waiting for a second person |
| An open `must` flag on a work order | `releaseRetainage` and `certifyRunningBill` for that work order are refused, with the cite and who can acknowledge |
| An open `must` flag on a step of a procedure, raised at page version N | The Jira Done validator (`validate-close`, already on the workflow) and sign-off refuse, with the cite, only for items whose plan pinned version N or later. Items on an earlier version close as before |
| An open `must` flag on the pack | Approval itself is the second person: `approveLocalRules` needs the approver's reason for each deviating row, records the flag as acknowledged by the approver and changed by the drafter |
| `default`, checked, deviates (cover years under 10 in Texas, a test hold under the Texas plumbing code, a "should" clause) | The save needs a reason too. A flag opens with the cite. No second person needed, nothing held |
| A recorded step outside HOA hours | A line on the audit log and the item's thread with the cite. No flag, nothing asked, nothing held |
| `not_checked`, `cannot_compare`, `info` | Shown. Never a flag, never a hold |

Acknowledgment: the approver or a Jira admin, never the person who made the change, and for a flag raised by a
Confluence edit never the author of that page version (`SOD_VIOLATION`, the existing
`demoDutyCheck` covers a demo team of one and audits `demo_override`). It needs its own reason. It lifts the hold and
never the flag: the flag stays on the tower, the item and the register as "Acknowledged by Morgan Shaw", with both
reasons. Restoring the value closes the flag as restored. The agent has no action that does either.

### Audit trail

`legal_flag_raised`, `legal_flag_acknowledged`, `legal_flag_closed`, `legal_rules_pinned`, `legal_hours_outside` go to
the existing audit log, under `legal:<scope>` and, for an item's step, under the item's key so they read on its
thread. Each row keeps rule id, cite, from, to, bound, reason, actor. A refused save is not audited (nothing changed).

### What a person sees

- **Per step (panel and portal):** one line under the step tile with a small scale icon: "Meets IPC §312.9 (shower
  liners): hold at least 15 min. This step holds 24 h." or "Below IPC §312.9." or, once a second person has
  acknowledged, "Below IPC §312.9. Acknowledged by Morgan Shaw." or "No checked rule here." Tap opens the detail: the
  rule in one line, who it binds, source link, edition, last checked, "Indicative, not legal advice."
- **Per setting change (Rates, Local rules):** the line sits under the field and updates as the number is typed
  (the pure core check runs in the page). On a deviation Save becomes "Save with a reason"; after saving the card
  says who can acknowledge. The approver sees Acknowledge with a reason box on the same card.
- **Tower (spatial):** a Rules lens beside Items, Money and Rework. Units with an open flag on one of their items
  take the red tone, acknowledged the yellow, the rest stay white; a work-order flag shades the floors that work
  order covers. One sentence under the tower ("Retainage on WO-113 is off on floors 9 to 13."; with only
  acknowledged flags left, "1 flag is acknowledged. Tap to read the reason."; with none, "Every checked rule is
  met."), a tap opens the one flag card. No list.
- **Settings:** "Site rules" beside Local rules and Materials policy: draft a page (HOA, subcontract, owner), read
  problems, pin as a second person, see "changed since pinned".

### Per persona

| Persona | Sees | Can do |
|---|---|---|
| Costing engineer (approver) | Rule line on every rate and pack value, holds on release and certify with the cite | Save with a reason, acknowledge another person's flag |
| Site engineer, QA | Rule line on every step, an out-of-hours line on the item's thread, the flag card on an item whose procedure page was loosened | Read. QA is not the acknowledger |
| Contractor (portal, phone) | Rule lines that bind the contractor or everyone on their own steps, HOA work hours before recording | Nothing new. Never sees money flags or the subcontract of another company |
| VP (read only) | Rules lens and its sentence, counts by rule on the Rework view's basis | Read. Never acknowledge |
| Resident | The claim clocks as today | Nothing new. No flags |
| Public | Nothing | Nothing |

### Atlassian products: what each one does here

| Product | Use | What it buys | New scope |
|---|---|---|---|
| **Confluence, rule library** | HOA, subcontract and owner rules are pages (label `handoverlens-legal`, one table). Page version is pinned at approval; a newer version shows "changed since pinned" until re-pinned | The customer's lawyer edits a page, not our app. Version history is the change log. Page comments are counsel review, free | None (`read:page:confluence`, `write:page:confluence` are granted) |
| **Confluence, legal register** | "Write legal register" writes one page per property: every rule in force (layer, cite, link, last checked, checked or not) and every flag with reasons and names | The artifact a VP or counsel asks for, with history, shareable without a Jira seat | None |
| **Confluence, Local rules page** | Gains optional rows for retainage, release days, cure days, proof-ask days | Money and deadline settings live on an approved, versioned page | None |
| **Jira workflow validator** | The existing `hl-chain-signed` validator also refuses Done while a `must` flag is open on the item's steps | Jira itself refuses; the agent can only explain | None, no new module |
| **Jira issue property + `jira:entityProperty`** | `handoverlens.legal` on the item (`open`, `acknowledged`, `rules`), indexed for JQL | Boards, filters and the customer's own Jira Automation rule ("when `handoverlens.legal.open > 0`, mention the approver") with no code from us | None (a module, `write:jira-work` is granted) |
| **Rovo agent** | Two GET actions. `legal-check`: the rules that apply to an item's steps, a work order or the site, each finding with cite and the allowed options. `legal-flags`: open and acknowledged flags by tower, floor or work order. Prompt rules: cite or say "No checked rule here.", never advise beyond the options, never claim to acknowledge | "Which rules apply to step 7?", "Why is WO-113 held?", "What can I do instead?" answered with page and section | None |
| **Teamwork Graph** | Flags and acknowledgments are decision lines on the item's existing object and the work order's object, labelled `legal-flag` | Rovo search across the site answers "what legal flags are open on Tower A" and who acknowledged them | None (objects already written) |
| **Forge scheduled trigger** | The existing daily nudge re-reads each pinned page's version and marks a pin stale | A changed HOA page is noticed within a day without a new trigger | None |

Considered and left out: a page-updated trigger (`avi:confluence:updated:page`: stale within seconds instead of a
day, but cut from this build unless the Forge docs confirm the granted scopes already cover the event; the daily
check stays either way); adding the approver to "Waiting on me" for an open flag; a dedicated issue type or linked issue per deviation (project configuration on the judge's
site, and a ticket list); Custom Entities for flags (a new index to deploy, and nothing here needs a query beyond one
small list); a `rovo:skill` (two actions and six prompt lines do the job); Jira Service Management for owners (a
resident has no part in the builder's legal flags).

### Rovo: recommend within what is possible

`optionsFor(finding)` is a fixed function, not the model: for a bound, the allowed range ("10% or more"), restore
the last value, or "keep it with a written reason; a second person must acknowledge"; for evidence, "add the proof to
the step"; for a private rule, "ask the HOA for written approval and pin the updated page"; for not checked, "have a
person read the source and mark it checked." Rovo relays these lines with the cite. Asked for more, it says it is
not legal advice and names the page to read.

### What the others do not do

PunchWalk keeps a punch list with photos and has no rules. Procore and Fieldwire track inspections, forms and
contract retainage as the user types them; in their public documentation we found no check of a typed retainage or
deadline against a statute, no code section on a repair step, and no HOA clause cited on a step (public docs only,
not a product audit). Here the number, the step and the clause are checked by server code, the cite is on screen,
and Jira refuses the move.

## Seeded rules

Checked means the text was read at the URL on the date shown. Everything else ships `checked: false`: it is listed in
the register as "Not checked yet", never flags, never gates, and shows no section number we have not read.

### Checked

| # | Rule | Constrains | Force, binds | Source read |
|---|---|---|---|---|
| 1 | Tex. Prop. Code §53.101(a): the owner reserves 10% during the work and for 30 days after completion | shown beside `retainagePct` and `retainageReleaseDays` | info, owner. It binds the owner's reserve on the original contract, not the builder's retainage to a trade (`rules.ts`), so a trade work order below 10% saves as it does today. Only a pinned subcontract clause asks for a reason or holds | statutes.capitol.texas.gov/Docs/PR/htm/PR.53.htm (17 Dec, in `rules.ts`) |
| 2 | Tex. Prop. Code §27.004(a), (b): inspect within 35 days, written offer within 60, owner answers within 25, repairs within 60 of acceptance | `clock:*`, `dueDays` <= 60; owner's 25 days >= 25 | must, builder | texas.public.law/statutes/tex._prop._code_section_27.004 (9 Dec, in `rules.ts`) |
| 3 | Tex. Prop. Code §28.002(a), (b): owner pays within 35 days of the request; contractor pays its trades within 7 days of being paid | info line on certify | info, owner and builder | texas.public.law/statutes/tex._prop._code_section_28.002 (17 Dec) |
| 4 | Tex. Civ. Prac. & Rem. Code §16.009: suit within 10 years of substantial completion. Note: 6 years when the contractor gave the written warranty in (a-3) and the home is a detached one or two family dwelling or a townhouse of three stories or fewer ((a-4)(2)) | `coverYears` >= 10 | default, builder | texas.public.law/statutes/tex._civ._practice_and_remedies_code_section_16.009 (17 Dec) |
| 5 | Tex. Local Gov't Code §214.212: the IRC as it existed on 1 May 2012 is the municipal residential code; cities may amend | edition line on residential code rules | info | texas.public.law/statutes/tex._local_gov't_code_section_214.212 (17 Dec) |
| 6 | Tex. Local Gov't Code §214.214: the NEC as it existed on 1 May 2001 is the municipal electrical code (current NEC for commercial buildings begun from 2006); cities may amend | edition line on electrical rules | info | texas.public.law/statutes/tex._local_gov't_code_section_214.214 (17 Dec) |
| 7 | 22 Tex. Admin. Code §367.2: the plumbing board adopts the 2018 UPC and 2018 IPC | edition line on plumbing rules | info | law.cornell.edu/regulations/texas/22-Tex-Admin-Code-SS-367-2 (17 Dec; amended effective 16 Feb 2023) |
| 8 | IPC §312.5: water supply test at working pressure or more (air at 50 psi or more for non-plastic pipe), held at least 15 min. Texas only | MS-WP-03 step 5, `period` >= 15 min | default, contractor | up.codes/viewer/texas/ipc-2021/chapter/3/general-regulations (17 Dec, 2021 text; the 2018 numbering was not re-read and the line says so) |
| 9 | IPC §312.9: shower liner test, water at least 2 in deep at the threshold, held at least 15 min. Texas only. It covers shower liners, not balcony drains or ceiling stains, and the line says so | MS-WP-03 step 7, `period` >= 15 min | default, contractor | same page (17 Dec) |
| 10 | 29 CFR 1926.417: de-energized circuits are made inoperative and tagged | MS-EL-02 step 1, `evidence`: tag photo | must, contractor | osha.gov/laws-regs/regulations/standardnumber/1926/1926.417 (17 Dec) |
| 11 | 29 CFR 1926.1153(c)(1), Table 1: a handheld saw on tile or masonry uses a water feed; indoors a respirator applies | MS-WP-03 step 2, MS-EL-02 step 3 | info, contractor | osha.gov/laws-regs/regulations/standardnumber/1926/1926.1153 (17 Dec) |
| 12 | Cal. Civ. Code §8811: retention on a private work is at most 5% of a payment and of the contract price, a subcontract no higher than the prime; contracts from 1 Jan 2026; not residential projects of four stories or fewer that are not mixed use. Note: under (b)(2) the cap does not apply where a noticed performance and payment bond was required and the subcontractor did not furnish it | `retainagePct` <= 5 | must, all; `info` when the building has four floors or fewer or the contract is dated before 1 Jan 2026 | california.public.law/codes/civil_code_section_8811 (17 Dec) |
| 13 | Cal. Civ. Code §8812: the owner pays retention within 45 days of completion; may withhold up to 150% of a disputed amount | `retainageReleaseDays` <= 45 | must, owner | california.public.law/codes/civil_code_section_8812 (17 Dec) |
| 14 | Cal. Civ. Code §8814: the direct contractor pays each trade its share within 10 days of receiving retention | info line on release | info, builder | california.public.law/codes/civil_code_section_8814 (17 Dec) |
| 15 | Cal. Civ. Code §913, §916, §917, §921: acknowledge in 14 days, inspect in 14, offer in 30, repairs within 120 | `clock:*`, `dueDays` <= 58 | must, builder | california.public.law (in `rules.ts`, checked 7 to 8 Dec) |
| 16 | California Title 24, 2025 edition, effective 1 Jan 2026 | edition line on California code rules | info | dgs.ca.gov/BSC/Codes (17 Dec) |
| 17 | Cal. Civ. Code §4765: an HOA's decision on a physical change is made in good faith and in writing, with reasons if refused | info on a private rule that needs HOA approval | info | california.public.law/codes/civil_code_section_4765 (17 Dec) |
| 18 | Tex. Prop. Code §202.004: a court may award up to $200 a day for breaking a restrictive covenant | info on a private HOA rule | info | texas.public.law/statutes/tex._prop._code_section_202.004 (17 Dec) |

### Not checked (ship as `checked: false`, no section shown)

- Electrical code rules for moving an outlet (box access, receptacle type, ground fault protection): no free text
  read. MS-EL-02 steps 3 to 7 show "Electrical code as adopted: not checked yet."
- The Texas electrical licensing rule's NEC edition (16 Tex. Admin. Code ch. 73): page read, edition not found.
- IPC 2018 section numbers for the two tests (only the 2021 text was read).
- California Plumbing and Electrical Code sections, and Cal. Civ. Code §941 and §896 beyond what `rules.ts` holds.
- Residential code (IRC) sections for wet areas.
- Texas Property Code ch. 209 (HOA procedures).
- AIA A401 cure practice (5 working days): stays our default in `rules.ts`, not a legal rule.

### Private (fictional, DemoDev)

Two seeded pages, marked demo: "DemoDev Skyline HOA rules" (work hours 08:00 to 18:00 Mon to Fri; wet work on
balconies needs the HOA approval letter) and "DemoDev subcontract terms" (retainage 10% must; cure notice 5 working
days must; step photo within 2 working days should; the ponding test of MS-WP-03 step 7 held 24 h must). A pinned
page applies to every work order. The seed pins both and leaves one acknowledged flag on WO-121 (retainage 5%), so
WO-113 and WO-122 keep the numbers the money journeys assert.

## Known limits, said on screen or in the register

- The Texas pack's cover line says 10 years and stays as it is (the resident reads it); the 6-year case is a note on
  rule 4 for staff.
- §53.101 binds the owner's reserve. On a builder-to-trade work order it is shown, never flagged; the reason and the
  hold come from the pinned subcontract clause.
- The two IPC test rules are read from the 2021 text while Texas names the 2018 edition, so they are defaults in
  Texas only and absent in California.
- A pinned subcontract page applies to every work order; one page per work order is not built.
- State editions are the state's minimum. A city may have adopted a later one.
- A step is matched to a code rule by procedure and step number or a fixed word list. A step written in other words
  gets "No checked rule here." rather than a guess.

## Tests

Vitest for the core check, the page parser, the desk (every gate, self-acknowledgment refused, hold lifted only by a
second person, items on an older procedure version not held), the manifest and the Rovo action text. `tests/kvsBudget.test.ts`: one more read of `legal` on the
paths listed in the plan, ceilings raised by the measured bytes only, with the reason in the file. k6 browser checks
per persona in `e2e/k6/legal.js`, including that a resident and the public see no flag.
