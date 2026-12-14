# Fixer network (14 Dec)

**Problem.** A resident or a judge with a damp ceiling gets a Google Maps link today, then has to call around, explain
the defect again to each fixer and compare prices by phone. Local fixers who would take the job have no way to hear of
it. The builder sees none of this.
**How the agent solves it.** After its photo read and follow-ups (job E), the SmartSnagFix agent offers to send the job
to the 3 nearest approved fixers of that trade. Each fixer gets one request in the builder's help center (JSM emails
them), replies with a price and an earliest date or declines, and the agent lists the replies as plain rows. The person
picks; the agent never does. Where no approved fixer covers the ZIP, the agent falls back to the links version.

## Inside Atlassian, $0, no manifest permission change

- Fixers are JSM portal customers. They join with a "Join as a fixer" request in the help center and fill the form on
  that request in the SmartSnagFix portal panel (`jiraServiceManagement:portalRequestDetail`, already in the manifest).
- Job requests go to each fixer as a "Fixer job" request raised by the app, with the fixer added as a participant, so
  JSM's own email tells them. Both request types are created by setup next to "Report a problem in my home"; when a site
  cannot create them, the default request type is used.
- New `action` modules only (no scope, no egress, no remote). `forge lint` must stay clean.

## Data (app storage, meta keys)

- `fixer:<id>`: `{ id, name, trades (fixer trade keys), baseZip, radiusMiles, licence, licenceState, contact, accountId?,
  joinRequestKey?, status: pending | approved | declined, fictional?, decidedBy?, decidedAt? }`. Ranking turns approved
  fixers into the contractor directory entries `rankNearby` already ranks (src/core/nearby.ts), by miles.
- `fixerjob:<jobId>`: `{ jobId, by (accountId from context), trade, zip, area, defect, answers, photoRead, at, offers:
  [{ fixerId, name, miles, requestKey?, status: sent | quoted | declined | chosen | not_chosen, price?, earliest?,
  repliedAt? }], pickedFixerId?, trail: [{ at, text }] }`. Never an address: area is words like "upstairs bath ceiling".
- `fixerjobs:<accountId>:<day>`: how many jobs a person sent that day (limit 3).
- Seed: 7 fictional DemoDev fixers around 78701 (Austin, Texas), approved, labelled fictional, no accounts. In demo mode
  anyone may reply for a fictional fixer from its portal request, labelled as a demo reply.

## State (src/core/fixerNetwork.ts, pure)

Offer: `sent -> quoted | declined`; at a pick, the chosen `quoted` offer becomes `chosen` and every other open or quoted
offer `not_chosen`. A declined or not chosen offer takes no reply. A job is picked once.

## Rovo actions

| Action | Verb | Who | What |
|---|---|---|---|
| send-fixer-request | CREATE | anyone signed in | trade, zip, defect, area, answers, photoRead. Up to 3 nearest approved fixers, one request each. Same inputs on the same day: the same job (double confirm). 3 jobs a day per person. None in range: `publicSearch`. |
| fixer-replies | GET | the person who sent it | rows: name, price, earliest, miles, license number, state lookup link, status. No ranking words. |
| pick-fixer | CREATE | the person who sent it | a fixer who quoted. Trail row, chosen fixer told, others told "not chosen". Returns the chosen fixer's contact. |

## Screens

- Portal panel, "Join as a fixer" request: the form (business name, trades, base ZIP, miles, license number and state,
  contact), then "Waiting for the builder to check your license".
- Portal panel, "Fixer job" request: the job (trade, area, words, answers, photo read), price and earliest date, or
  decline; after a pick, "You were chosen" or "Not chosen".
- Settings, Fixers tab (QA or a Jira admin): pending fixers with the license number and the state lookup link,
  Approve or Decline; the approved list. The machine never checks a license.

## Tests

Unit (ranking, offer states), action evals (coverage, forged accountId, each refusal), prompt evals (job E), k6
journeys and edges for the three screens.
