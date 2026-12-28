#!/usr/bin/env bash
# deployer-dry.sh: dry ticks S1–S11 of the box deployer against a throwaway git repo it builds and deletes.
# Every tick runs DEPLOYER_DRY=1 DEPLOYER_ONCE=1, so Vercel, Inngest, the box's trigger and GitHub writes are lines in
# $S/dry.calls, and the check runs a stub smoke.sh inside the throwaway repo. Nothing reads the main checkout or spends.
# usage: bash docs/ops/deployer-dry.sh <deployer.sh> [S1 … S11]   (default: every case; exit 1 if one fails)
set -u
DEP=$(readlink -f "${1:?usage: deployer-dry.sh <deployer.sh> [case …]}"); shift
cases=${*:-S1 S2 S3 S4 S5 S6 S7 S8 S9 S10 S11}
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
G=(git -C "$W/main" -c user.name=dry -c user.email=dry@example.invalid)
git init -q --bare "$W/origin.git"; git init -q -b main "$W/main"; "${G[@]}" remote add origin "$W/origin.git"
mkdir -p "$W/main/scripts" "$W/wt"; printf '#!/bin/sh\n# --free\nexit 0\n' > "$W/main/scripts/smoke.sh"
"${G[@]}" add scripts; "${G[@]}" commit -q -m A; A=$("${G[@]}" rev-parse HEAD)
"${G[@]}" commit -q --allow-empty -m B; B=$("${G[@]}" rev-parse HEAD)
"${G[@]}" commit -q --allow-empty -m C; C=$("${G[@]}" rev-parse HEAD)
M=20270101000000_new_table.sql; mkdir -p "$W/main/supabase/migrations"; echo "select 1;" > "$W/main/supabase/migrations/$M"
"${G[@]}" add supabase; "${G[@]}" commit -q -m D; D=$("${G[@]}" rev-parse HEAD)
"${G[@]}" push -q origin main
bad=0
names(){ sed -e "s/$A/<A>/g; s/$B/<B>/g; s/$C/<C>/g; s/$D/<D>/g"; }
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
S7) fresh S7 "D adds a migration and there is no list (two ticks), then the list names it"; HEAD=$D tick; HEAD=$D tick; show
  expect "production calls" "$(n '^deploy production')" 0; expect "waiting lines naming the file" "$(n "waits: .*$M" prod-redeploy.log)" 1
  expect "issues naming the file" "$(n "^gh issue create.*$M")" 1; echo "$M applied" > "$S/migrations-applied.txt"; HEAD=$D tick
  expect "production sha" "$(prod_sha)" "<D>"; expect "still waiting" "$(cat "$S/deploy-prod.waits" 2>/dev/null)" "" ;;
S8) fresh S8 "the list calls D's migration later"; echo "$M later, after the deploy" | tr -d , > "$S/migrations-applied.txt"; HEAD=$D tick; show; expect "production sha" "$(prod_sha)" "<D>"
  fresh S8b "the list names another file"; echo "20270101000001_other.sql applied" > "$S/migrations-applied.txt"; HEAD=$D tick; expect "production calls" "$(n '^deploy production')" 0 ;;
S9) fresh S9 "no migration in the range, and the list is a directory"; mkdir "$S/migrations-applied.txt"; tick; expect "production sha" "$(prod_sha)" "<B>"
  fresh S9b "the last production commit is unknown"; echo gone > "$S/deploy-prod.sha"; HEAD=$D tick; show; expect "production sha" "$(prod_sha)" "<D>"
  expect "said so" "$(n 'migrations not checked' prod-redeploy.log)" 1 ;;
S10) fresh S10 "D waits, and the mark of it cannot be written (three ticks)"; mkdir "$S/deploy-prod.waits"; for _ in 1 2 3; do HEAD=$D tick; done; show
  expect "production calls" "$(n '^deploy production')" 0; expect "GitHub asked" "$(n '^gh issue')" 0; expect "waiting lines" "$(n "waits: .*$M" prod-redeploy.log)" 3 ;;
S11) fresh S11 "D waits, and GitHub refuses the issue twice, then takes it"; later(){ touch -d '-61 minutes' "$S/deploy-prod.waits"; }
  export DEPLOYER_DRY_GH_FAIL=1; HEAD=$D tick; HEAD=$D tick; expect "asked inside the hour" "$(n '^gh issue')" 1; later; HEAD=$D tick; expect "asked an hour later" "$(n '^gh issue')" 2
  unset DEPLOYER_DRY_GH_FAIL; later; HEAD=$D tick; later; HEAD=$D tick; show; expect "asked until it exists, then no more" "$(n '^gh issue')" 3
  expect "waiting lines" "$(n "waits: .*$M" prod-redeploy.log)" 1; expect "production calls" "$(n '^deploy production')" 0 ;;
*) echo "unknown case $k"; bad=1 ;;
esac; done
exit $bad
