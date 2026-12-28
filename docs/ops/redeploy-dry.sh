#!/usr/bin/env bash
# redeploy-dry.sh: dry cases R1–R9 of the hand production redeploy against a scratch state it builds and deletes.
# Every run is REDEPLOY_DRY=1, so Vercel, GitHub and Inngest are lines in $S/dry.calls. Nothing reads the box or spends.
# usage: bash docs/ops/redeploy-dry.sh <redeploy.sh> [R1 … R9]   (default: every case; exit 1 if one fails)
set -u
RD=$(readlink -f "${1:?usage: redeploy-dry.sh <redeploy.sh> [case …]}"); shift
cases=${*:-R1 R2 R3 R4 R5 R6 R7 R8 R9}
# a redeploy.sh without the dry stubs would POST to Vercel and write the box state
grep -q REDEPLOY_DRY "$RD" || { echo "$RD has no REDEPLOY_DRY: refusing to run it"; exit 2; }
W=$(mktemp -d); trap 'for s in "$W"/s.*; do echo Ready > "$s/dry.inspect"; done 2>/dev/null; sleep 1; rm -rf "$W"' EXIT
G=(git -C "$W/main" -c user.name=dry -c user.email=dry@example.invalid); git init -q -b main "$W/main"
"${G[@]}" commit -q --allow-empty -m A; A=$("${G[@]}" rev-parse HEAD); "${G[@]}" commit -q --allow-empty -m H; H=$("${G[@]}" rev-parse HEAD)
M=20270101000000_new_table.sql; mkdir -p "$W/main/supabase/migrations"; echo "select 1;" > "$W/main/supabase/migrations/$M"
"${G[@]}" add supabase; "${G[@]}" commit -q -m D; D=$("${G[@]}" rev-parse HEAD)
bad=0
names(){ sed -e "s/$A/<A>/g; s/$H/<H>/g; s/$D/<D>/g"; }
fresh(){ S=$W/s.$1; mkdir -p "$S"; echo "$A" > "$S/deploy-prod.sha"; : > "$S/prod-redeploy.log"; : > "$S/dry.calls"; echo "== $1: $2"; }
inflight(){ touch -d "-$1 minutes" "$S/deploy-prod.inflight"; }
run(){ local c=$1; shift; S=$S REDEPLOY_DRY=1 REDEPLOY_MAIN=$W/main REDEPLOY_HEAD=${HEAD:-$H} REDEPLOY_POLL_S=0.2 REDEPLOY_RETRY_S=0 REDEPLOY_HM=${HM:-0000} bash "$RD" --reason "dry $c" "$@" >/dev/null 2>&1; rc=$?; }
settle(){ echo "$1" > "$S/dry.inspect"; for _ in $(seq 1 25); do [ -e "$S/deploy-prod.inflight" ] || break; sleep 0.2; done; sleep 0.5; }
n(){ grep -c -- "$1" "$S/${2:-dry.calls}" || true; }
expect(){ if [ "$2" = "$3" ]; then echo "  ok   $1 = $3"; else echo "  FAIL $1 = $2, expected $3"; bad=1; fi; }
show(){ sed 's/^/  call: /' "$S/dry.calls" | names; sed 's/^/  log:  /' "$S/prod-redeploy.log" | names
  echo "  deploy-prod.sha: $(names < "$S/deploy-prod.sha")"; }
accepted(){ # R3 and R4 start the same way: no in-flight mark, one hand redeploy
  run "$1"; expect "exit" "$rc" 0; expect "production POSTs" "$(n '^deploy production')" 1
  expect "in-flight mark after ACCEPTED" "$([ -e "$S/deploy-prod.inflight" ] && echo present)" present; }
for k in $cases; do case $k in
R1) fresh R1 "deploy-prod.inflight is 5 min old"; inflight 5; run R1; show
  expect "exit" "$rc" 3; expect "production POSTs" "$(n '^deploy production')" 0
  expect "refused line" "$(n "redeploy refused: production build in flight (inflight 5m old) trigger=hand reason=\"dry R1\"" prod-redeploy.log)" 1 ;;
R2) fresh R2 "deploy-prod.inflight is 31 min old"; inflight 31; echo Ready > "$S/dry.inspect"; run R2; show
  expect "exit" "$rc" 0; expect "production POSTs" "$(n '^deploy production')" 1 ;;
R3) fresh R3 "no deploy-prod.inflight, main's head is H"; accepted R3; show
  expect "request names H" "$(n "^deploy production .*\"gitSource\":{\"type\":\"github\",\"repoId\":[0-9]*,\"ref\":\"main\",\"sha\":\"$H\"}")" 1
  expect "deploy-prod.sha while it builds" "$(names < "$S/deploy-prod.sha")" "<A>"
  read -r _ _ _ _ _ _ sha _ id _ < <(grep ACCEPTED "$S/prod-redeploy.log")
  expect "deployer recovery parser reads" "$(echo "$sha $id" | names)" "<H> dpl_dryhand"
  expect "deployer recovery pattern" "$(grep -cE '^[0-9-]+ [0-9:]+ production (re)?deploy of main [0-9a-f]+ ACCEPTED: dpl_' "$S/prod-redeploy.log")" 1 ;;
R4) fresh R4 "after R3's ACCEPTED, the stub answers Ready"; accepted R4; settle Ready; show
  expect "deploy-prod.sha" "$(names < "$S/deploy-prod.sha")" "<H>"; expect "tries left" "$(cat "$S/deploy-prod.tries.$H" 2>/dev/null)" ""
  expect "in-flight mark after Ready" "$([ -e "$S/deploy-prod.inflight" ] && echo present || echo gone)" gone
  expect "Ready line" "$(n "production dpl_dryhand Ready; inngest sync 200" prod-redeploy.log)" 1
  expect "inngest PUT" "$(n '^inngest PUT')" 1; expect "re-score asked at H" "$(n "^rescore $H")" 1 ;;
R5) fresh R5 "two hand builds fail, a third is asked for, then with --urgent"; accepted R5; settle Error; run R5; settle Error; run R5
  expect "third exit" "$rc" 6; expect "production POSTs" "$(n '^deploy production')" 2; expect "deploy-prod.sha" "$(names < "$S/deploy-prod.sha")" "<A>"
  run R5 --urgent; show; expect "--urgent exit" "$rc" 0; expect "production POSTs" "$(n '^deploy production')" 3 ;;
R6) fresh R6 "asked at 07:45 UTC, also with --urgent"; HM=0745 run R6; expect "exit" "$rc" 5; HM=0745 run R6 --urgent; show
  expect "--urgent exit" "$rc" 5; expect "production POSTs" "$(n '^deploy production')" 0 ;;
R7) fresh R7 "--retry is refused every time"; HM=0745 run R7 --retry; tail -1 "$S/prod-redeploy.log"
  expect "exit" "$rc" 1; expect "gave-up line" "$(n 'redeploy gave up after 30 refused tries' prod-redeploy.log)" 1 ;;
R8) fresh R8 "D adds a migration: no list, then --urgent, then a list that names it"; HEAD=$D run R8; expect "exit" "$rc" 7
  HEAD=$D run R8 --urgent; show; expect "--urgent exit" "$rc" 7; expect "production POSTs" "$(n '^deploy production')" 0
  expect "refused lines naming the file" "$(n "redeploy refused: .*$M" prod-redeploy.log)" 2
  echo "$M later" > "$S/migrations-applied.txt"; HEAD=$D run R8; expect "exit once listed" "$rc" 0; expect "production POSTs" "$(n '^deploy production')" 1 ;;
R9) fresh R9 "the last production commit is unknown"; echo gone > "$S/deploy-prod.sha"; HEAD=$D run R9; show; expect "exit" "$rc" 0
  expect "said so" "$(n 'migrations not checked' prod-redeploy.log)" 1 ;;
*) echo "unknown case $k"; bad=1 ;;
esac; done
exit $bad
