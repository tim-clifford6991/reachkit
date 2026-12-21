#!/usr/bin/env bash
# Renders the live demo's cached copy before a visitor asks for it, and fails when an address does not answer 200: GETs
# `/app` on the demo host, then every `/app` address the screens link, one after another: an expired copy answers only
# once rendered, so two never render together. GETs only, so it spends nothing.
#   scripts/warm-demo.sh [demo-url]   default https://demo.reachkit.app
set -u -o pipefail
DEMO="${1:-https://demo.reachkit.app}"
DEMO="${DEMO%/}"
# The copy is fresh for the layout's revalidate; a STALE one younger than that was shortened by a data cache.
FRESH_S=$(sed -n 's/^export const revalidate = \([0-9]*\);/\1/p' "$(dirname "$0")/../src/app/(demo)/demo/[copy]/layout.tsx")
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
bad=0

get() {
  local code cache age
  : > "$WORK/body"; : > "$WORK/head"
  code=$(curl -sS -o "$WORK/body" -D "$WORK/head" -w '%{http_code}' --max-time 120 "$DEMO$1") || code=000
  cache=$(tr -d '\r' < "$WORK/head" | sed -n 's/^x-vercel-cache: *//Ip' | tail -1)
  age=$(tr -d '\r' < "$WORK/head" | sed -n 's/^age: *//Ip' | tail -1)
  printf '%-56s %s %s %s\n' "$1" "$code" "${cache:--}" "${age:--}"
  [ "$code" = 200 ] || bad=1
  if [ "$cache" = STALE ] && [ "${age:-0}" -lt "${FRESH_S:-0}" ]; then echo "WARN $1 went STALE at ${age}s, before ${FRESH_S}s" >&2; fi
}

queue=(/app)
: > "$WORK/seen"
while [ "${#queue[@]}" -gt 0 ]; do
  path=${queue[0]}
  queue=("${queue[@]:1}")
  grep -qxF "$path" "$WORK/seen" && continue
  echo "$path" >> "$WORK/seen"
  get "$path"
  while read -r link; do
    # A draft is one copy per id, so only the drafts `/app` itself links are warmed, not every draft each list holds.
    [ "${link#/app/draft/}" = "$link" ] || [ "$path" = /app ] || continue
    queue+=("$link")
  done < <(grep -oE 'href="/app([/?][^"]*)?"' "$WORK/body" | sed -E 's/^href="(.*)"$/\1/; s/&amp;/\&/g' | sort -u)
done
exit "$bad"
