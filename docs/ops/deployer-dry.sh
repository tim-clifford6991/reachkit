#!/usr/bin/env bash
# deployer-dry.sh: dry ticks S1–S6 of the box deployer against a throwaway git repo it builds and deletes.
# Every tick runs DEPLOYER_DRY=1 DEPLOYER_ONCE=1, so Vercel, Inngest, the box's trigger and GitHub writes are lines in
# $S/dry.calls, and the check runs a stub smoke.sh inside the throwaway repo. Nothing reads the main checkout or spends.
# usage: bash docs/ops/deployer-dry.sh <deployer.sh> [S1 … S6]   (default: every case; exit 1 if one fails)
set -u
DEP=$(readlink -f "${1:?usage: deployer-dry.sh <deployer.sh> [case …]}"); shift
cases=${*:-S1 S2 S3 S4 S5 S6}
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
G=(git -C "$W/main" -c user.name=dry -c user.email=dry@example.invalid)
git init -q --bare "$W/origin.git"; git init -q -b main "$W/main"; "${G[@]}" remote add origin "$W/origin.git"
mkdir -p "$W/main/scripts" "$W/wt"; printf '#!/bin/sh\n# --free\nexit 0\n' > "$W/main/scripts/smoke.sh"
"${G[@]}" add scripts; "${G[@]}" commit -q -m A; A=$("${G[@]}" rev-parse HEAD)
"${G[@]}" commit -q --allow-empty -m B; B=$("${G[@]}" rev-parse HEAD)
"${G[@]}" commit -q --allow-empty -m C; C=$("${G[@]}" rev-parse HEAD)
"${G[@]}" push -q origin main
bad=0
names(){ sed -e "s/$A/<A>/g; s/$B/<B>/g; s/$C/<C>/g"; }
fresh(){ # A is live since two days ago, main's head is B
  S=$W/s.$1; mkdir -p "$S"; echo "$A" > "$S/deploy-prod.sha"; echo $(( $(date +%s) - 172800 )) > "$S/deploy-prod.at"
  echo 0 > "$S/deploy-backoff.until"; : > "$S/prod-redeploy.log"; : > "$S/dry.calls"; echo "== $1: $2"
}
tick(){ S=$S DEPLOYER_DRY=1 DEPLOYER_ONCE=1 DEPLOYER_HEAD=${HEAD:-$B} DEPLOYER_MAIN=$W/main DEPLOYER_WT=$W/wt DEPLOYER_HM=${HM:-0000} \
  DEPLOYER_DRY_INSPECT=${BUILD:-Ready} PRODCHECK_BASE_URL=http://127.0.0.1:9 bash "$DEP" >/dev/null 2>&1; }
n(){ grep -c -- "$1" "$S/${2:-dry.calls}" || true; }
expect(){ if [ "$2" = "$3" ]; then echo "  ok   $1 = $3"; else echo "  FAIL $1 = $2, expected $3"; bad=1; fi; }
show(){ sed 's/^/  call: /' "$S/dry.calls" | names; sed 's/^/  log:  /' "$S/prod-redeploy.log" | names; }
prod_sha(){ grep '^deploy production' "$S/dry.calls" | grep -oE '"sha":"[0-9a-f]+"' | cut -d'"' -f4 | names | paste -sd' '; }
for k in $cases; do case $k in
S1) fresh S1 "a normal night: main moved, the build is Ready (three ticks)"; tick; tick; HEAD=$C tick; show
  expect "production sha" "$(prod_sha)" "<B>"; expect "deploy-prod.sha" "$(names < "$S/deploy-prod.sha")" "<B>"
  expect "check" "$(names < "$S/prod-check.last")" "pass <B>"; expect "owner told" "$(n '^tell')" 0
  expect "tries left" "$(cat "$S/deploy-prod.tries.$B" 2>/dev/null)" "" ;;
S2) fresh S2 "every build fails (five ticks), then main moves to C and builds"; for _ in 1 2 3 4 5; do BUILD=Error tick; done
  expect "production calls for B" "$(n '^deploy production')" 2; expect "owner told of B" "$(n "^tell $B")" 1
  expect "deploy-prod.sha" "$(names < "$S/deploy-prod.sha")" "<A>"; HEAD=$C tick; show
  expect "production shas" "$(prod_sha)" "<B> <B> <C>"; expect "deploy-prod.sha" "$(names < "$S/deploy-prod.sha")" "<C>" ;;
S3) fresh S3 "ticks at 07:30, 07:45 and 08:29 UTC, then 08:30"; for t in 0730 0745 0829; do HM=$t tick; done
  expect "production calls inside the hour" "$(n '^deploy production')" 0; HM=0830 tick; show; expect "production sha" "$(prod_sha)" "<B>"
  fresh S3b "a tick at 07:29 UTC"; HM=0729 tick; expect "production sha" "$(prod_sha)" "<B>" ;;
S4) fresh S4 "a deploy already went live today"; date +%s > "$S/deploy-prod.at"; tick; show; expect "production calls" "$(n '^deploy')" 0 ;;
S5) fresh S5 "deploy-prod.inflight is 1 min old, B was built twice"; touch "$S/deploy-prod.inflight"; echo 2 > "$S/deploy-prod.tries.$B"; tick; show
  expect "production calls" "$(n '^deploy')" 0; expect "owner told" "$(n '^tell')" 0 ;;
S6) fresh S6 "a hand build of B already failed once (three ticks)"; echo 1 > "$S/deploy-prod.tries.$B"; for _ in 1 2 3; do BUILD=Error tick; done; show
  expect "production calls" "$(n '^deploy production')" 1; expect "owner told of B" "$(n "^tell $B")" 1 ;;
*) echo "unknown case $k"; bad=1 ;;
esac; done
exit $bad
