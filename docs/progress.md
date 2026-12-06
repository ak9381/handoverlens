# Progress

## Done
- Core: gate, state machine, separation of duties (person+role in demo mode), payer table, procedure parser, tower layout. 33 unit tests.
- Service layer over KVS custom entities, Jira and Confluence, with in-memory fakes. Seed is idempotent.
- Rovo agent, skill and seven actions; workflow validator; resolvers.
- Custom UI: 3D tower, hover card, floor slice, flat plan with pins, fix chain drawer, issue panel, admin setup, grid fallback, phone layout.
- Mock mode runs the real service in the browser. Playwright journey (`npm run e2e`) checks the golden path and writes screenshots to `docs/screenshots/`.

## Not done yet
- Register the app and deploy to a development site (needs a Developer Space; see DEPLOY.md). `forge lint` runs after that.
- Live spikes: Confluence read with real labels, `asUser` inside actions, validator on a real workflow.
- Rovo agent tested against real Rovo (prompt and citations are written; only simulated in mock mode).
- Demo video and submission text.
