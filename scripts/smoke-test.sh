#!/usr/bin/env bash
# Smoke test for a running Fin-alysis server, usually the production image.
#
#   scripts/smoke-test.sh http://127.0.0.1:3500   # after deploy/scripts/run-local.sh
#   scripts/smoke-test.sh http://127.0.0.1:8080   # what CI runs against its container
#
# It checks what a broken image gets wrong first: the server starts, static
# assets were copied into the runtime stage, the bundled stock list is present,
# and the security headers are set. Nothing here depends on Screener.in, Yahoo
# or Google News answering, so a bad day for a provider cannot turn it red.
set -euo pipefail

BASE="${1:?usage: smoke-test.sh BASE_URL}"
BASE="${BASE%/}"
failures=0

# Run a command; report it as passed or failed without stopping the script.
check() {
  local description="$1"
  shift
  if "$@"; then
    printf '  ok    %s\n' "$description"
  else
    printf '  FAIL  %s\n' "$description"
    failures=$((failures + 1))
  fi
}

# Both tolerate a failed connection, so one bad request is a FAIL line rather
# than an abort with nothing printed.
status() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 "${BASE}$1" || true; }
body() { curl -s --max-time 20 "${BASE}$1" || true; }
returns() { [ "$(status "$1")" = "$2" ]; }
contains() { grep -q -- "$2" <<<"$(body "$1")"; }

# Wait for the server to accept requests, up to 60 seconds.
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null "${BASE}/api/health" 2>/dev/null; then break; fi
  sleep 1
done
if ! curl -fsS -o /dev/null "${BASE}/api/health" 2>/dev/null; then
  echo "The server at ${BASE} did not answer /api/health within 60 seconds."
  exit 1
fi

page="$(body /)"
asset="$(grep -o '/_next/static/[^"]*\.js' <<<"$page" | head -n 1 || true)"
headers="$(curl -sI --max-time 20 "${BASE}/" || true)"

has_header() { grep -qi "^$1:" <<<"$headers"; }
lacks_header() { ! has_header "$1"; }
verification_in_head() { grep -q 'name="google-site-verification"' <<<"${page%%</head>*}"; }
asset_served() { [ -n "$asset" ] && returns "$asset" 200; }

check "liveness /api/health" contains /api/health '"status":"ok"'
check "readiness /api/health/ready" returns /api/health/ready 200
check "home page renders" grep -q 'Fin-alysis' <<<"$page"
check "static asset served (if not, .next/static is missing from the image)" asset_served
check "Google Search Console tag is in the head" verification_in_head
check "SEBI notice is in the page before any script runs" grep -q 'not registered with SEBI' <<<"$page"
check "bundled stock list answers a search" contains '/api/nse/search?q=reliance' '"RELIANCE.NS"'
check "unknown ticker is refused before any upstream call" returns '/api/nse/quote?symbol=NOTAREAL' 404
check "robots.txt" returns /robots.txt 200
check "Content-Security-Policy header" has_header content-security-policy
check "X-Powered-By header is hidden" lacks_header x-powered-by

if [ "$failures" -gt 0 ]; then
  echo "${failures} smoke check(s) failed"
  exit 1
fi
echo "all smoke checks passed"
