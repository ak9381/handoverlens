# VP gadget as a one-glance portfolio view: plan (22 Dec 2026)

**Goal:** a VP opening the Jira dashboard sees, in one glance, per project and per trade: what rework cost against what
the estimate allowed, which trade ran over, which took longer than the target, what went well, and what was saved.
Every number traces to stored data. Built so more projects slot in as more rows; today the site holds one (Skyline).

**Why:** owner, 22 Dec: "as a VP he would be looking at multiple projects... in one glance... what's the loss, what was
estimated, which area (plumbing, electricity) costed more, what took more time, what went well, where they saved."
Today's gadget is stat numbers, a contractor table and four prose rows (flagged in reviews 1, 2 and 3 on 21 Dec).

**References:** Procore Portfolio Health Dashboard (one colour-coded row per project, over/under budget %); Procore
Budget Variance view; Power BI on Procore (budget vs EAC per project, planned vs actual duration); Kahua punch analytics
(trade resolution performance); Pinterest "Axiom 3D Building" (one numeral, problem areas in red). None of them prices
rework by trade against an allowance: that is our gap to fill.

## Decision (Akash, 22 Dec): the estimate is the BOQ
Project estimate = sum over all work orders of BOQ contractQty x rate. Defect-correction allowance = a project
percentage of that estimate (Settings `defectAllowancePct`, default 5; Akash: "always overall project cost, like 5
percent for defect corrections"). Each trade's allowance = allowance x (that trade's BOQ total / project estimate).
Sources checked: 5 to 10% general contingency (Procore, AIA); measured rework 0.4 to 0.8% of contract value (ASCE 2026),
2 to 20% in wider studies (ENR, CII).

## Tasks
1. core (pure, Vitest): `boqTotal(wo)`, `projectEstimate(wos)`, `allowanceByTrade(wos, pct)`, `daysVsTarget(snags,
   targetDays, now)` (per trade median of signedAt or now minus raisedAt); exact-value tests incl. no BOQ, no rate,
   open item, empty project.
2. seed: every Skyline work order gets a BOQ of 3 to 5 lines at typical US rates for a 20-floor, 80-unit tower
   (structure, finishes, plumbing and waterproofing, electrical, HVAC). Keep WO-113's WP-02 line as is (other screens
   use it). Settings default `defectAllowancePct: 5`.
3. service: summary adds `estimate {total, allowance, pct}`, `trades[] {trade, boq, allowance, actual, medianDays,
   targetDays, comebacks, provenFirstTime}`, `saved {held, retainageKept, backCharges}` (back charges summed from
   ledger amounts), `projects[]` (one today). Settings accepts `defectAllowancePct` (0 to 25, admin only). Tests.
4. UI: VpGadget.tsx rewritten to the picture below; VpView unchanged. Settings field for the percentage.
5. k6 + perf budget; build UI; deploy production; Start over; screenshot /jira/dashboards/10100.

## Picture
```
Skyline   estimate $X   defect allowance 5% $Y   used $4,340  ██▌░░░░░░   9 d vs 7 d target   2 of 7 proven first time
  Plumbing    actual vs its share  ██████│██ over     12 d vs 7   4 came back
  Electrical  █████░░░░│ under      5 d vs 7    2 proven first time
  ...
Saved  $ held back   $ retainage kept   $ back charges          Open the tower
```
