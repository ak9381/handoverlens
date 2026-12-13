# k6 browser tests

End-to-end tests with [Grafana k6](https://k6.io) and its browser module, against the local preview in mock mode
(`?mock`: the real service runs in the page, with in-memory Jira and Confluence). Forge resolvers cannot be called from
outside Jira, so these tests measure the UI as a person feels it, not the Forge round trip.

```bash
npm run e2e:k6                                 # both scripts; starts the dev server on :5173 if it is not up
HL_ONLY=owner k6 run e2e/k6/journeys.js        # one journey (siteManager, billCheck, contractor, owner)
HL_ONLY=photos k6 run e2e/k6/edges.js          # one edge group (doubleClicks, words, photos, backForwardReload,
                                               # widths, slowPhone, layoutShift)
HL_DEBUG=1 ...                                 # print each timed action as it runs
HL_URL=http://127.0.0.1:5180/ ...              # another preview
```

Written against k6 v2.4 (`k6 version`) with its browser module, and Google Chrome. One browser runs at a time. Do not run it while the Playwright
suites run.

## What each script covers

- `journeys.js`: each persona's main journey, clicked as a person would.
  - Site manager: Site tab, crew count with a photo and Save, raise a punch item (unit, room, trade, words), open HL-10
    from "waiting on your team".
  - Bill check: Bills tab, totals line, $960 withheld on WO-113, show the folded work orders, certify Pay app #1 as the
    approver, the Overview counts.
  - Contractor: the queue, open HL-3, door code, step photo, claim, Record step, the form moves to the next step.
  - Owner: report a problem with a room, words and a photo, see it in the list with its reference.
- `edges.js`: what a real user runs into. Double clicks on Send report, Raise, crew Save, Record step and Certify; spaces
  only and over-limit words; emoji and non-Latin words; a file that is not a photo on every photo button; a 6000 x 4000
  photo; back and forward; reload in the middle of a step; 390 px and 2560 px screens (sideways scroll and layout
  shift); a phone CPU 4x slower; layout shift on the Bills tab opened from a link.
- `lib.js`: opening a page, the timed action helper, in-page error and layout shift capture, the budgets.
- `run.sh`: what `npm run e2e:k6` runs.

## What is measured, and the budgets

- `action_ms{action:...}`: from the click to the result on screen, per key action. Budget **1 s** each. The service runs
  in the page, so anything slower is the UI itself (render, photo re-encode, IndexedDB save). A real Forge invoke adds
  about 300 to 800 ms, so 1 s here keeps the real site under the 2 s point where a person on site taps again.
- `cpu4x-*`: the same actions with the CPU 4x slower (a mid-range phone). Budget **2 s**.
- `ready_ms`: from navigation to the persona's first screen being usable. Budget **3 s** (the dev server serves
  unbundled modules, slower than the built app).
- Web vitals from k6: LCP p75 under 2.5 s and CLS p75 under 0.1 (Google's "good"); INP is reported.
- `checks`: every check must pass. A failed check in `edges.js` names a bug.

## Not included

- **Network throttling.** In mock mode nothing goes over the network after the first load, and the first load comes from
  the Vite dev server (hundreds of unbundled modules), which says nothing about the built app inside Jira. The slow
  phone is simulated with CPU throttling instead.
- **An HTTP load script.** There is no backend in mock mode: the only server is Vite serving static files to one
  developer. Loading it would measure Vite, not SmartSnagFix. Load on the real app belongs to Forge's own limits.
