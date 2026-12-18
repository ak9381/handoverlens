#!/usr/bin/env bash
# npm run e2e:k6: the k6 browser journeys and edge cases against the local preview in mock mode.
# Like the Playwright suites, it uses the dev server on http://127.0.0.1:5173 (npm run dev:ui): it reuses one that is
# already up, or starts one for the run and stops it after. HL_URL points at another preview instead.
set -u
cd "$(dirname "$0")/../.."
export HL_URL="${HL_URL:-http://127.0.0.1:5173/}"
started=""
if ! curl -fs -o /dev/null "$HL_URL"; then
  port=$(echo "$HL_URL" | sed -E 's#^[a-z]+://[^:/]+:([0-9]+).*#\1#')
  # The same server as npm run dev:ui, run as one process so the trap can stop it.
  (cd static/building && exec node node_modules/vite/bin/vite.js --port "$port" --host 127.0.0.1 --strictPort) >/dev/null 2>&1 &
  started=$!
  trap 'kill $started 2>/dev/null' EXIT
  for _ in $(seq 60); do curl -fs -o /dev/null "$HL_URL" && break; sleep 0.5; done
fi
status=0
for s in journeys edges features feature-edges photo-look graph qa-walk damage-dispute phone personas money sendlist \
  persona-contractor persona-vp persona-costing persona-site-qa persona-resident persona-public legal live9 live10 phone-browser inspection agents demo-beats; do
  echo "== k6 $s"
  k6 run -q "e2e/k6/$s.js" || status=1
done
exit $status
