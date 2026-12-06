# HandoverLens (PunchWalk for Jira)

A Forge app for Atlassian Codegeist 2026 (Specialized Industries, Best use of Rovo agents).

On a residential tower, a snag ("water seeping at the skirting in the master bath of 1204") is easy to close in a spreadsheet and hard to close honestly. HandoverLens pins each snag to a flat on a 3D model of the tower inside Jira, links it to the contractor's work order, and refuses to let the Jira issue reach Done until every step of the company's own method statement, read live from Confluence, has a photo, a reading inside the limit, and a witness signature from someone other than the person who did the work.

![Tower view](docs/screenshots/01-tower.png)

## What it does

- **Building view** (Jira project page, Custom UI with Three.js). The tower is coloured by flat: red has open snags, amber is being fixed, green is verified. Hover a flat for its status. Tap a floor and the floors above lift away so you can see every flat on it with its own card. Tap a flat for its plan, tap a pin for its fix chain. A list picker and a plain grid do the same job without 3D.
- **Fix chain** (same component in the drawer and in the Jira issue panel). Cause, then plan, then stages, then witness, then sign. Each stage cites the method statement page and step it comes from.
- **The gate** (`src/core/gate.ts`). One pure function decides whether a snag can close. The panel uses it to explain, and the Jira workflow validator uses the same function to refuse the transition to Done. They can't disagree.
- **Separation of duties** (`src/core/sod.ts`). The contractor who records a stage can't witness it, the person who proposed a plan can't approve it, and whoever recorded any stage can't sign. In demo mode one person can play every role, and the check runs on person+role.
- **Rovo agent** "HandoverLens". It reads, proposes, explains and drafts. It never signs, approves or closes. Every claim cites the Confluence page, version and step. It can propose a fix plan from the method statement, explain why a snag is blocked, draft who pays (from a fixed table, never amounts), and create the Confluence handover record once a snag is signed.
- **Photo checks**. Photos are downscaled in the browser and fingerprinted, so the same photo can't be used for two stages.
- **RERA note**. Under RERA s.14(3), a structural or workmanship defect reported within five years of possession must be fixed within 30 days. The handover record shows this as information, not legal advice.

## Screenshots

| | |
|---|---|
| ![Floor slice](docs/screenshots/03-floor-slice.png) | ![Flat plan](docs/screenshots/04-flat-plan.png) |
| ![Fix chain](docs/screenshots/05-fix-chain.png) | ![Photo reuse refused](docs/screenshots/07b-photo-reuse-refused.png) |

All demo data is fictional: the developer is "DemoDev", the project "DemoDev Skyline", and the contractors are made up. The method statements draw on public IS codes (IS 3067, IS 2065, IS 732, IS 3043) and CPWD specifications.

## Run it locally (no Atlassian site needed)

```bash
npm install
npm --prefix static/building install
npm test                 # gate, separation of duties, state machine, end-to-end service flow
npm run dev:ui           # http://127.0.0.1:5173 runs the real service in the browser on mock data
npm run e2e              # with dev:ui running: Playwright journey + screenshots
```

Deep links for demos: `?floor=12&flat=A-12-1204` (floor slice), `&plan=1` (flat plan), `&snag=HL-3` (fix chain), `&role=contractor|approver|witness|qa`, `?grid`, `?view=panel&issue=HL-3`, `?view=admin`.

To deploy to a development site, see [DEPLOY.md](DEPLOY.md).

## How it is built

- `src/core`: pure TypeScript. Gate, state machine, separation of duties, payer table, procedure page parser, tower layout. No Forge imports, fully unit tested.
- `src/service`: `HandoverService`, the only place that changes data. Every method returns a result and never throws. It runs against Forge (KVS custom entities, Jira and Confluence REST) or against in-memory fakes for tests and the mock UI.
- `src/forge`: thin adapters for `@forge/kvs`, Jira and Confluence. `src/index.ts` wires resolvers, Rovo actions and the workflow validator.
- `static/building`: one Custom UI bundle (React, React Three Fiber, Three.js; no CDN) used by the project page, issue panel and admin page.
- Design decisions and deviations from the plan are in [docs/decisions.md](docs/decisions.md).

## Credit

The idea comes from [Punchwalk](https://github.com/lucianobogo/punchwalk) by Luciano Bogomolni, released under the MIT licence. HandoverLens is a fresh TypeScript rebuild for Atlassian Forge and shares no code with it.

## Licence

MIT. See [LICENSE](LICENSE).
