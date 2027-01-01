#!/usr/bin/env bash
# scripts/smoke.sh — the production smoke check (docs/PROCESS.md `## Gates`).
#
#   SMOKE_BASE_URL=https://reachkit.app scripts/smoke.sh --free
#
# It sends GETs only and spends nothing, so the deployer runs it on every deploy. It times the first byte of five routes, cold then
# warm, then walks landing → old addresses → hosted page → `GET /api/health` → the report the gallery lists first. It exits non-zero on
# the first step that does not hold, naming it; a production budget miss is named at once and the walk goes on.
#
# It is a visitor: it reads no database, holds no vendor key and sends no header a browser would not send.
#
#   SMOKE_BASE_URL   the deployment to walk. Required, with no default.
#   SMOKE_HOSTED_URL the content host to time. Default `https://content.reachkit.app` when the deployment is
#                    `https://reachkit.app`; with none, the hosted step says so and is skipped.
#
# Exit status: 0 the chain walked · 1 a step did not hold, named on stderr · 2 the run could not be made at all.
#
# It transcribes no pin: every budget is read at run time out of `src/lib/config/constants`.
set -u
set -o pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE_URL="${SMOKE_BASE_URL:-}"
[ -n "$BASE_URL" ] || { echo "smoke: set SMOKE_BASE_URL to the deployment to walk" >&2; exit 2; }
BASE_URL="${BASE_URL%/}"
[ "$*" = --free ] || { echo "usage: scripts/smoke.sh --free" >&2; exit 2; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# One line per step, so a transcript reads as the walk it was.
ok() { printf 'ok   %-22s %s\n' "$1" "${2:-}"; }
note() { printf '     %-22s %s\n' "" "$1"; }

# The first failure ends the run, names the step, and says what was seen —
# "exits non-zero on the first failed step, naming it".
fail() {
  printf 'FAIL %-22s %s\n' "$1" "$2" >&2
  exit 1
}

# A miss is printed at once but fails the run only at its end, so every later step still runs.
missed=""
miss() { printf 'FAIL %-22s %s\n' "$1" "$2" >&2; missed=${missed:-$1}; }

# `pin <name>` — the integer `constants.ts` binds to <name>. A pin this
# script could not read is a refusal, never a default: a smoke check that
# invents its own ceiling proves nothing about the product's.
pin() {
  local value
  # Two spellings, because `constants.ts` holds both: a member of a frozen
  # group (`coldAppMs: 800`) and a standalone binding (`HOSTED_FONT_PRELOADS = 2`).
  value=$(sed -n "s/.*[^A-Za-z_]$1: *\([0-9][0-9]*\).*/\1/p" "$REPO"/src/lib/config/constants/*.ts | head -1)
  [ -n "$value" ] || value=$(sed -n "s/^export const $1 = \([0-9][0-9]*\).*/\1/p" "$REPO"/src/lib/config/constants/*.ts | head -1)
  [ -n "$value" ] || { echo "smoke: src/lib/config/constants/*.ts binds no $1" >&2; exit 2; }
  printf '%s' "$value"
}

TTFB_BUDGET_MS=$(pin HOSTED_TTFB_BUDGET_MS) # issue 1514: a cached hosted article
FONT_PRELOADS=$(pin HOSTED_FONT_PRELOADS)   # issue 1514: a hosted page's preloads
HOSTED_URL="${SMOKE_HOSTED_URL:-}"
[ -z "$HOSTED_URL" ] && [ "$BASE_URL" = "https://reachkit.app" ] && HOSTED_URL="https://content.reachkit.app"
HOSTED_URL="${HOSTED_URL%/}"
# Set empty, no demo is warmed, even on production.
DEMO_URL="${SMOKE_DEMO_URL-}"
[ -z "${SMOKE_DEMO_URL+set}" ] && [ "$BASE_URL" = "https://reachkit.app" ] && DEMO_URL="https://demo.reachkit.app"

echo "smoke: $BASE_URL · free · GETs only"

# ── 0. cold ──────────────────────────────────────────────────────────────
# The first request of the run, right after a deploy, meets every function
# cold, so it is timed before anything else is fetched; then the fastest of
# three more holds the warm budget. Past half again its budget is red, on production only: a
# timing blip elsewhere would otherwise hold every production deploy. A route's
# own content is asserted by its later step; here only the code is.
step=cold
first_byte() { # <path> → "<code> <ms>", or nothing and a named failure; its body and headers stay in $WORK/{body,head}<path with / as _>
  local out
  out=$(curl -sS -o "$WORK/body${1//\//_}" -D "$WORK/head${1//\//_}" -w '%{http_code} %{time_starttransfer}' --max-time 30 "$BASE_URL$1" 2>"$WORK/cold.err") \
    || fail "$step" "GET $1 did not answer ($(tr -d '\n' < "$WORK/cold.err"))"
  awk -v c="${out%% *}" -v s="${out#* }" 'BEGIN { printf "%s %d", c, s * 1000 }'
}
COLD_ROUTES="/ 200 $(pin coldLandingMs) $(pin warmPageMs)
/pricing 200 $(pin coldPricingMs) $(pin warmPageMs)
/signin 200 $(pin coldSigninMs) $(pin warmPageMs)
/app 307 $(pin coldAppMs) $(pin warmPageMs)
/api/health any $(pin coldHealthMs) $(pin warmHealthMs)"
# A miss up to half again its budget is a WARN, so red means an outage; past that, red on production only.
late() { # <ms> <budget> <line>
  [ "$1" -le "$2" ] && return
  if [ "$1" -gt $(( $2 * 3 / 2 )) ] && [ "$BASE_URL" = "https://reachkit.app" ]; then slow="$slow$3"$'\n'; else over="$over$3"$'\n'; fi
}
over=""; slow=""; cold_line=""; warm_line=""
while read -r route want cold_budget _; do
  read -r code ms <<<"$(first_byte "$route")"
  [ -n "$code" ] || exit 1 # `fail` ended only the subshell, and has named the route
  [ "$want" = any ] || [ "$code" = "$want" ] || fail "$step" "GET $route answered $code, not $want"
  cold_line="$cold_line · $route ${ms}ms"
  late "$ms" "$cold_budget" "$route ${ms}ms > ${cold_budget}ms cold"
done <<<"$COLD_ROUTES"
warm_best() { # <path> → the fastest of three first bytes, in ms
  local best="" code ms
  for _ in 1 2 3; do
    read -r code ms <<<"$(first_byte "$1")"
    [ -n "$code" ] || exit 1
    [ -z "$best" ] || [ "$ms" -lt "$best" ] && best=$ms
  done
  echo "$best"
}
while read -r route _ _ warm_budget; do
  best=$(warm_best "$route") || exit 1
  warm_line="$warm_line · $route ${best}ms"
  late "$best" "$warm_budget" "$route ${best}ms > ${warm_budget}ms warm (best of 3)"
done <<<"$COLD_ROUTES"
if [ -n "$slow" ]; then
  note "${cold_line# · } · warm, best of 3: ${warm_line# · }"
  miss "$step" "$(head -1 <<<"$slow")"
else
  ok "$step" "${cold_line# · }"
  note "warm, best of 3: ${warm_line# · }"
fi
while read -r line; do [ -n "$line" ] && printf 'WARN %-22s %s\n' "$step" "$line"; done <<<"$over"
# On production a prerendered page's warm answer comes from the CDN (a fresh deploy may still say PRERENDER or REVALIDATED);
# any other answer means it renders per request again.
# The data pages' warm first byte is recorded with no budget, so a change to them shows in the log.
if [ "$BASE_URL" = "https://reachkit.app" ]; then
  cache_line=""
  for route in / /pricing /about /terms; do
    [ -f "$WORK/head${route//\//_}" ] || warm_best "$route" >/dev/null
    cache=$(grep -i '^x-vercel-cache:' "$WORK/head${route//\//_}" | tail -1 | cut -d: -f2 | tr -d ' \r')
    case $cache in HIT|STALE|PRERENDER|REVALIDATED) cache_line="$cache_line · $route $cache" ;; *) miss "$step" "GET $route answered x-vercel-cache: ${cache:-none}, not a CDN answer (HIT, STALE, PRERENDER or REVALIDATED)" ;; esac
  done
  note "cache ${cache_line# · }"
  data_line="/scans $(warm_best /scans)ms" || exit 1
  newest=$(grep -o 'href="/scan/[^"/?#]*"' "$WORK/body_scans" | head -1 | sed 's/href="\/scan\/\(.*\)"/\1/')
  [ -z "$newest" ] || data_line="$data_line · /scan/$newest $(warm_best "/scan/$newest")ms" || exit 1
  note "data pages warm, best of 3, no budget: $data_line"
fi
best=""

# ── 1. landing ───────────────────────────────────────────────────────────
# REQ-001 c1, the landing's whole contract: "exactly one text input and one
# submit control". Asserted as structure — the field's own name, the form's
# action and the submit control — rather than as words, because the words
# are the owner's and change without the chain breaking.
step=landing
body="$WORK/landing.html"
code=$(curl -sS -o "$body" -w '%{http_code}' --max-time 30 "$BASE_URL/" 2>"$WORK/landing.err") \
  || fail "$step" "GET / did not answer ($(tr -d '\n' < "$WORK/landing.err"))"
[ "$code" = 200 ] || fail "$step" "GET / answered $code"
grep -q 'name="website"' "$body" || fail "$step" "GET / carries no website field (name=\"website\")"
grep -q 'type="submit"' "$body" || fail "$step" "GET / carries no submit control"
ok "$step" "200 · the one field and its CTA"

# ── 1. demo ──────────────────────────────────────────────────────────────
# After a deploy the free walk renders the live demo's copy, so no visitor waits for it; GETs only.
step=demo
if [ -z "$DEMO_URL" ]; then note "no demo host to warm (SMOKE_DEMO_URL) — demo step skipped"
else
  bash "$REPO/scripts/warm-demo.sh" "$DEMO_URL" || fail "$step" "a demo address answered other than 200"
  ok "$step" "every /app address the demo links answered 200"
fi

# ── 1a. old-paths ────────────────────────────────────────────────────────
# Every address ReachKit ever published still answers 200, its 301 or 410: a
# ranked page that turns 404 loses its place. Plain GETs, so no scan and no spend.
step=old-paths
paths_out=$(node "$REPO/scripts/old-paths.mjs" "$BASE_URL" 2>&1) \
  || fail "$step" "$(grep -m1 '^FAIL' <<<"$paths_out" || tail -1 <<<"$paths_out")"
ok "$step" "$(tail -1 <<<"$paths_out")"

# ── 1b. hosted ───────────────────────────────────────────────────────────
# SPEC §7 (2026-10-18, issue 1514, B6): a customer's cached article answers
# within the budget, preloads at most two fonts, ships no script, and states a language.
# The article is the index's newest; it is asked four times, the first
# answer, which may fill the cache, is not timed, and the fastest of the
# other three is the one held to the budget (one slow answer from a shared
# box is the network's, three are the page's).
step=hosted
if [ -z "$HOSTED_URL" ]; then
  note "no content host to time (SMOKE_HOSTED_URL) — hosted step skipped"
else
  index="$WORK/hosted-index.html"
  code=$(curl -sS -o "$index" -w '%{http_code}' --max-time 30 "$HOSTED_URL/" 2>"$WORK/hosted.err") \
    || fail "$step" "GET $HOSTED_URL/ did not answer ($(tr -d '\n' < "$WORK/hosted.err"))"
  [ "$code" = 200 ] || fail "$step" "GET $HOSTED_URL/ answered $code"
  slug=$(grep -o 'aria-labelledby="featured".*' "$index" | grep -o 'href="/[a-z0-9][a-z0-9-]*"' | head -1 | sed 's/href="\/\(.*\)"/\1/')
  if [ -z "$slug" ]; then
    note "$HOSTED_URL has published nothing — no article to time"
  else
    article="$WORK/hosted-article.html"
    ttfb=""
    for attempt in 1 2 3 4; do
      ttfb=$(curl -sS -o "$article" -D "$WORK/hosted-head.txt" -w '%{http_code} %{time_starttransfer}' --max-time 30 "$HOSTED_URL/$slug" 2>"$WORK/hosted.err") \
        || fail "$step" "GET $HOSTED_URL/$slug did not answer ($(tr -d '\n' < "$WORK/hosted.err"))"
      [ "${ttfb%% *}" = 200 ] || fail "$step" "GET $HOSTED_URL/$slug answered ${ttfb%% *}"
      [ "$attempt" = 1 ] && continue
      ms=$(awk -v s="${ttfb#* }" 'BEGIN { printf "%d", s * 1000 }')
      best=${best:-$ms}
      [ "$ms" -lt "$best" ] && best=$ms
    done
    [ "$best" -le "$TTFB_BUDGET_MS" ] || fail "$step" "/$slug took ${best} ms to its first byte, past the ${TTFB_BUDGET_MS} ms budget"
    # Next states a preload in the page (a cached render) or in its `Link`
    # header (one rendered for the request); both are counted.
    in_page=$(grep -o '<link[^>]*rel="preload"[^>]*as="font"' "$article" | wc -l)
    in_header=$(grep -i '^link:' "$WORK/hosted-head.txt" | grep -o 'rel=preload; as="font"' | wc -l)
    preloads=$((in_page + in_header))
    [ "$preloads" -le "$FONT_PRELOADS" ] || fail "$step" "/$slug preloads $preloads fonts, more than $FONT_PRELOADS"
    # A cached article is its HTML and its sheet: no script to download, no flight data.
    if grep -q '<script[^>]*src=' "$article"; then fail "$step" "/$slug ships a <script src>"; fi
    if grep -q 'self.__next_f' "$article"; then fail "$step" "/$slug ships React flight data"; fi
    lang=$(grep -o '<html[^>]* lang="[^"]*"' "$article" | sed 's/.* lang="\([^"]*\)"/\1/' | head -1)
    [ -n "$lang" ] || fail "$step" "/$slug states no <html lang>"
    ok "$step" "/$slug · first byte ${best} ms ≤ ${TTFB_BUDGET_MS} ms · ${preloads} font preloads · lang $lang"
  fi
fi

# ── 2. health ───────────────────────────────────────────────────
step=health
code=$(curl -sS -o "$WORK/health.json" -w '%{http_code}' --max-time 30 "$BASE_URL/api/health" 2>"$WORK/health.err") \
  || fail "$step" "GET /api/health did not answer ($(tr -d '\n' < "$WORK/health.err"))"
[ "$code" = 200 ] || fail "$step" "GET /api/health answered $code: $(head -c 200 "$WORK/health.json")"
ok "$step" "200"

# ── 3. report ───────────────────────────────────────────────────
# The newest report the gallery lists answers, whichever site it is.
step=report
listing="$WORK/listing.html"
code=$(curl -sS -o "$listing" -w '%{http_code}' --max-time 30 "$BASE_URL/scans" 2>"$WORK/listing.err") \
  || fail "$step" "GET /scans did not answer ($(tr -d '\n' < "$WORK/listing.err"))"
[ "$code" = 200 ] || fail "$step" "GET /scans answered $code"
newest=$(grep -o 'href="/scan/[^"/?#]*"' "$listing" | head -1 | sed 's/href="\/scan\/\(.*\)"/\1/')
[ -n "$newest" ] || fail "$step" "GET /scans lists no report"
page="$WORK/report.html"
code=$(curl -sS -o "$page" -w '%{http_code}' --max-time 30 "$BASE_URL/scan/$newest" 2>"$WORK/report.err") \
  || fail "$step" "GET /scan/$newest did not answer ($(tr -d '\n' < "$WORK/report.err"))"
[ "$code" = 200 ] || fail "$step" "GET /scan/$newest answered $code"
ok "$step" "200 · /scan/$newest, the newest listed"

[ -z "$missed" ] || { echo "smoke: RED at $missed · $BASE_URL walked cold → landing → health → report, GETs only"; exit 1; }
echo "smoke: PASS · $BASE_URL walked cold → landing → health → report, GETs only"
exit 0
