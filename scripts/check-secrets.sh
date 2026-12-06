#!/usr/bin/env bash
# Scans staged changes (or, with --all, every tracked file) for things that look like secrets.
# Exit 1 if anything is found. Run before every commit (the git hook does it for you).
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

PATTERN='(ATATT[A-Za-z0-9_=-]{20,}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|gho_[A-Za-z0-9]{30,}|sk-ant-[A-Za-z0-9_-]{20,}|sk_[a-f0-9]{40,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|FORGE_API_TOKEN=[^[:space:]$"'"'"'<][^[:space:]]*|GITHUB_PAT=[^[:space:]$"'"'"'<][^[:space:]]*|"(cookies|storageState)"[[:space:]]*:)'

if [[ "${1:-}" == "--all" ]]; then
  hits=$(git ls-files -z -- . ':(exclude)scripts/check-secrets.sh' | xargs -0 grep -I -n -E "$PATTERN" 2>/dev/null || true)
else
  hits=$(git diff --cached -U0 --diff-filter=ACM -- . ':(exclude)scripts/check-secrets.sh' | grep -E '^\+[^+]' | grep -E "$PATTERN" || true)
fi

# Never allow these files to be tracked at all.
files=$(git ls-files | grep -E '(^|/)(\.env|\.env\.local|credentials\.json)$|(^|/)video/auth/|\.pem$|\.key$' || true)
staged=$(git diff --cached --name-only --diff-filter=ACM | grep -E '(^|/)(\.env|\.env\.local|credentials\.json)$|(^|/)video/auth/|\.pem$|\.key$' || true)

fail=0
if [[ -n "$hits" ]]; then echo "POSSIBLE SECRET in changes:"; echo "$hits" | cut -c1-160; fail=1; fi
if [[ -n "$files$staged" ]]; then echo "SECRET-TYPE FILE is tracked or staged:"; printf "%s\n%s\n" "$files" "$staged" | sed "/^$/d"; fail=1; fi
if [[ $fail -eq 1 ]]; then echo "check-secrets: FAILED. Remove it and rotate the credential if it was ever pushed."; exit 1; fi
echo "check-secrets: ok"
