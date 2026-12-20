#!/usr/bin/env bash
# Blocks real company / institution names from entering the repo.
# The names live in docs/private/banned-names.txt (one per line, gitignored on purpose).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
LIST="docs/private/banned-names.txt"
if [[ ! -f "$LIST" ]]; then
  echo "check-banned: $LIST not found. Create it first: one real name per line that must never appear in the repo (fictional demo data only: no real builder, client or site name). It is gitignored."; exit 1
fi
names=$(grep -v '^[[:space:]]*\(#\|$\)' "$LIST" || true)
[[ -z "$names" ]] && { echo "check-banned: list is empty"; exit 1; }
pattern=$(echo "$names" | paste -sd'|' -)
# Vendored third-party code, unmodified (minified browser checks there match a name by chance; see its NOTICE.txt).
VENDOR="remote-agent/public/mediapipe/vision_bundle.mjs"

if [[ "${1:-}" == "--all" ]]; then
  hits=$(git ls-files -z | grep -zv -e '^docs/private/' -e "^$VENDOR" | xargs -0 grep -I -n -i -E "$pattern" 2>/dev/null || true)
else
  hits=$(git diff --cached -U0 --diff-filter=ACM -- . ':(exclude)docs/private' ":(exclude)$VENDOR" | grep -E '^\+[^+]' | grep -i -E "$pattern" || true)
fi
if [[ -n "$hits" ]]; then
  echo "BANNED NAME found (real company/institution data is not allowed):"; echo "$hits" | cut -c1-160
  exit 1
fi
echo "check-banned: ok"
