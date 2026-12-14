# US rules layer: cited research (7 Dec 2026)

Gathered by a research subagent on 7 Dec 2026. Quotes under 15 words. Items marked **verify** were from a search summary, not an opened page. "Information, not legal advice" applies to anything the app shows.

**Bottom line:** the US has **no single national defect deadline** like RERA's 30 days. The only federal rule found (HUD/FHA 10-year warranty for high-LTV new homes) was **removed effective 14 Mar 2019** (https://www.govinfo.gov/content/pkg/FR-2018-12-14/html/2018-27116.htm). Deadlines come from three layers: the **contract**, the **builder warranty**, and **state law**. FindLaw: "This process varies from state to state." (https://www.findlaw.com/realestate/construction-defects/construction-defect-laws-by-state.html)

## Layer 1: contract (AIA A201-2017)
- Correction period, §12.2.2.1: "within one year after the date of Substantial Completion" (https://www.millernash.com/industry-news/warranty-vs-correction-period-whats-the-difference-between-these-clauses). Not a cap on claims; state limitation periods still apply (https://learn.aiacontracts.com/?p=14091).
- Punch list at substantial completion, §9.8.2: the contractor lists items to complete or correct; the certificate (G704) "sets the time within which the contractor must complete all punch-list items" (secondary source: https://open-exam-prep.com/study-guides/are/ch20-ce-payment-closeout-evaluation/ce-substantial-completion-punch-list). Primary A201 text not obtained.
- Retainage: the owner may "withhold (retain) the final payment" until punch items are done (https://en.wikipedia.org/wiki/Punch_list).

## Layer 2: builder warranty (1-2-10)
- FTC: workmanship "usually expires after the first year"; systems "generally two years"; "up to 10 years for 'major structural defects'" (https://consumer.ftc.gov/articles/warranties-new-homes).
- 2-10 HBW: 1 / 2 / 10 years from closing (https://www.2-10.com/builder/210/, **verify**).

## Layer 3: state law (examples)

| State | Rule | Timeline | Source |
| --- | --- | --- | --- |
| California, Civ. Code §8812 (private) | Owner releases retention | "within 45 days after completion of the work of improvement" | https://california.public.law/codes/civil_code_section_8812 |
| California, Civ. Code §8814 | Contractor passes retention to subs | "within 10 days after receiving all or part of a retention payment" | https://california.public.law/codes/civil_code_section_8814 |
| California, Pub. Contract Code §7107 (public) | Public retention release | "Within 60 days after the date of completion"; late "charge of 2 percent per month" | https://california.public.law/codes/public_contract_code_section_7107 |
| California SB 800, Civ. Code §913 | Builder acknowledges a homeowner claim | "within 14 days after receipt of the notice of the claim" | https://california.public.law/codes/civil_code_section_913 |
| California, Civ. Code §916 | Inspection | "complete the initial inspection and testing within 14 days"; second inspection "within 40 days" | https://california.public.law/codes/civil_code_section_916 |
| California, Civ. Code §917 | Repair offer | "Within 30 days of the initial or, if requested, second inspection" | https://california.public.law/codes/civil_code_section_917 |
| California, Civ. Code §921 | Repair start and finish | start "within 14 days of acceptance"; "Every effort shall be made to complete the repair within 120 days" (a target, not a hard deadline) | https://california.public.law/codes/civil_code_section_921 |
| Texas, Prop. Code §53.101 | Owner reserves retainage | "10 percent of the contract price"; "for 30 days after the work under the contract is completed" | https://texas.public.law/statutes/tex._prop._code_section_53.101 |
| Texas RCLA, Prop. Code §27.004 | Homeowner claim process | notice 60 days before suit; inspection "During the 35-day period"; repairs "not later than the 60th day" after acceptance | https://texas.public.law/statutes/tex._prop._code_section_27.004 |
| Florida, Stat. §558.004 (2026 text) | Claim process | response "Within 45 days after service of the notice of claim"; repair "by the agreed-upon timetable" | https://m.flsenate.gov/Statutes/558.004 |

Not verified: California private retainage cap of 5% from 2026 (Levelset, page not opened). SB 800 applies to sales from 1 Jan 2003 (search summary). Count of states with right-to-repair laws (sources say 21 to 31).

## Words (India/UK → US)
- snag → **punch list item** ("punch list or snag list", https://en.wikipedia.org/wiki/Punch_list)
- handover → **substantial completion** (contract), **closeout / final completion** (payment), **final walkthrough** or **blue tape walkthrough** (buyer) (https://www.rocketmortgage.com/learn/blue-tape-walkthrough, **verify**)
- defect liability period → **correction period** (contract, 1 year) or **warranty period** (builder, 1-2-10)
- method statement → **not found** in a US source. Likely "installation instructions" or "specification section, Part 3 Execution". Unverified; pick plain words in the UI.

## Product implication
A US rules profile has three clocks, not one: the contract correction period (default one year from substantial completion), the builder warranty tiers (1, 2, 10 years from closing), and a state right-to-repair clock (California, Texas, Florida above). The demo should pick one state and say so.
