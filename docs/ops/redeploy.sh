#!/usr/bin/env bash
# redeploy.sh [--retry] [--reason "<why>"] — production redeploy of origin/main on Vercel through the REST API.
# Refreshes the CLI token first (a stale one answers 403 to everything). Prints only ids and codes.
# --retry: keep trying every 2 h, 30 times, until ACCEPTED (Hobby: 100 deployments / rolling day; "retry in 24 hours").
# It refuses (exit 3) while deploy-prod.inflight is under 30 min old, so a hand build never lands on the deployer's, (exit 5)
# 07:30-08:30 UTC, and (exit 6) a commit already built twice without a Ready, unless --urgent; and (exit 7) commits that add a migration
# $S/migrations-applied.txt does not name (`<file> applied`, or `<file> later`).
# It builds the head it read by SHA and records that SHA once Ready. REDEPLOY_DRY=1 stubs Vercel, GitHub and Inngest.
set -u
S=${S:-/root/ops/reachkit/state}; L=$S/prod-redeploy.log; DRY=${REDEPLOY_DRY:-}; POLL_S=${REDEPLOY_POLL_S:-20}; MAIN=${REDEPLOY_MAIN:-/root/projects/reachkit}
# 2026-10-22 (#1802, owner-approved): every line says why and who triggered it
RETRY=""; URGENT=""; REASON="unspecified"; while [ $# -gt 0 ]; do case "$1" in --retry) RETRY=1;; --urgent) URGENT=1;; --reason) shift; REASON="${1:-unspecified}";; esac; shift; done
# 2026-12-05 (#3686, #3689): refuse (exit 4) when the team's on-demand budget pauses production and under $1.50 of it is left,
# read from the hourly rk-vercel-budget state. --urgent overrides. A pause is an outage; a build costs about 5 cents.
if [ -z "$URGENT" ] && [ -z "$DRY" ] && [ -r "$S/vercel-budget-next.json" ]; then
  left=$(python3 -c "import json;d=json.load(open('$S/vercel-budget-next.json'));print('%.2f'%(d['amount']-d['lastSpend']) if d.get('pause') else 'x')" 2>/dev/null)
  if [ -n "$left" ] && [ "$left" != x ] && python3 -c "import sys;sys.exit(0 if float('$left')<1.5 else 1)"; then
    echo "$(date -u +%F' '%H:%M) redeploy refused: Vercel budget headroom \$$left under \$1.50 with pause on (#3686) trigger=hand reason=\"$REASON\"" | tee -a "$L"; exit 4
  fi
fi
P=prj_QJUivDYYshplvV0enuc2oZNIjcnd; TEAM=team_lFEcKlyuKD5risdEnak7iRIm; REPO=1354731443
body(){ echo "{\"name\":\"reachkit\",\"project\":\"$P\",\"target\":\"production\",\"gitSource\":{\"type\":\"github\",\"repoId\":$REPO,\"ref\":\"main\",\"sha\":\"$1\"}}"; }
hm(){ date -u +%H%M; }
main_head(){ gh api repos/tim-clifford6991/reachkit/commits/main -q .sha 2>/dev/null; }
post(){ # $1 = sha; prints the Vercel answer
  vercel whoami >/dev/null 2>&1
  T=$(python3 -c "import json;print(json.load(open('/root/.local/share/com.vercel.cli/auth.json'))['token'])" 2>/dev/null) || return 2
  curl -s -X POST "https://api.vercel.com/v13/deployments?teamId=$TEAM&forceNew=1" -H "Authorization: Bearer $T" -H 'content-type: application/json' -d "$(body "$1")"
}
# 2026-11-21: REST, not `vercel inspect` (2.2 GB per call); same token as post(), on curl's stdin
inspect(){ python3 -c "import json;print('Authorization: Bearer '+json.load(open('/root/.local/share/com.vercel.cli/auth.json'))['token'])" 2>/dev/null \
  | curl -sf -m 20 -H @- "https://api.vercel.com/v13/deployments/$1?teamId=$TEAM" \
  | python3 -c "import sys,json;print({'READY':'Ready','ERROR':'Error','CANCELED':'Canceled'}.get(json.load(sys.stdin).get('readyState'),''))" 2>/dev/null; }
sync_jobs(){ curl -s -o /dev/null -w '%{http_code}' -X PUT https://reachkit.app/api/jobs; }
ask_rescore(){ # $1 = the shipped sha: starts scan/rescore, retried for a minute while the domain still serves the last build; prints the last code
  local c _i; for _i in 1 2 3 4 5 6; do
    c=$(printf 'Authorization: Bearer %s' "$(cat /root/ops/reachkit/secrets/box-trigger.secret)" | curl -s -m 30 -o /dev/null -w '%{http_code}' -X POST https://reachkit.app/api/ops/trigger \
      -H @- -H 'content-type: application/json' -d "{\"kind\":\"rescore\",\"sha\":\"$1\"}")
    [ "$c" = 202 ] && break; sleep 10; done; echo "$c"; }
if [ -n "$DRY" ]; then
  hm(){ echo "${REDEPLOY_HM:-0000}"; }
  main_head(){ echo "${REDEPLOY_HEAD:-}"; }
  post(){ echo "deploy production $(body "$1")" >> $S/dry.calls; echo '{"id":"dpl_dryhand"}'; }
  inspect(){ cat "$S/dry.inspect" 2>/dev/null; }
  sync_jobs(){ echo "inngest PUT" >> $S/dry.calls; echo 200; }
  ask_rescore(){ echo "rescore $1" >> $S/dry.calls; echo 202; }
fi
unlisted(){ # $1 = the commit to ship: each migration it adds to production's that $S/migrations-applied.txt does not call applied or later.
  # Commits that cannot be read are logged and ship as before; a list that cannot be read names nothing, so it holds only a new migration.
  local f added
  git -C "$MAIN" cat-file -e "$1^{commit}" 2>/dev/null || timeout 60 git -C "$MAIN" fetch -q origin main 2>/dev/null
  added=$(git -C "$MAIN" diff --no-renames --diff-filter=A --name-only "$(cat $S/deploy-prod.sha 2>/dev/null)" "$1" -- 'supabase/migrations/*.sql' 2>/dev/null) \
    || { echo "$(date -u +%F' '%H:%M) migrations not checked for $1: the commits since production cannot be read" >> "$L"; return; }
  for f in $added; do f=${f##*/}
    awk -v f="$f" '$1==f && ($2=="applied" || $2=="later"){ok=1} END{exit !ok}' "$S/migrations-applied.txt" 2>/dev/null || echo "$f"; done | paste -sd' '; }
try() {
  local waits age head r id st c e tries hm; hm=$(hm)
  # The publish and the daily write run then (PROCESS rule 4).
  if [ "$hm" -ge 0730 ] && [ "$hm" -lt 0830 ]; then
    echo "$(date -u +%F' '%H:%M) redeploy refused: no production deploy starts 07:30-08:30 UTC trigger=hand reason=\"$REASON\"" | tee -a "$L"; return 5
  fi
  if [ -n "$(find $S/deploy-prod.inflight -mmin -30 2>/dev/null)" ]; then
    age=$(( ($(date +%s) - $(stat -c %Y $S/deploy-prod.inflight)) / 60 ))
    echo "$(date -u +%F' '%H:%M) redeploy refused: production build in flight (inflight ${age}m old) trigger=hand reason=\"$REASON\"" | tee -a "$L"; return 3
  fi
  head=$(main_head); tries=$(cat "$S/deploy-prod.tries.$head" 2>/dev/null || echo 0)
  if [ "$tries" -ge 2 ] && [ -z "$URGENT" ]; then
    echo "$(date -u +%F' '%H:%M) redeploy refused: $head was built $tries times without a Ready (--urgent builds it again) trigger=hand reason=\"$REASON\"" | tee -a "$L"; return 6
  fi
  waits=""; [ -n "$head" ] && waits=$(unlisted "$head")
  if [ -n "$waits" ]; then
    echo "$(date -u +%F' '%H:%M) redeploy refused: not in migrations-applied.txt: $waits trigger=hand reason=\"$REASON\"" | tee -a "$L"; return 7
  fi
  r='{"error":{"code":"no_head"}}'
  if [ -n "$head" ]; then r=$(post "$head") || { echo "no token"; return 2; }; fi
  id=$(python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('id') or d.get('error',{}).get('code') or 'unknown')" <<<"$r")
  case "$id" in dpl_*)
      touch $S/deploy-prod.inflight; echo $((tries + 1)) > "$S/deploy-prod.tries.$head"
      echo "$(date -u +%F' '%H:%M) production redeploy of main $head ACCEPTED: $id trigger=hand reason=\"$REASON\"" | tee -a "$L"
      # 2026-10-22 (#1802): once Ready, sync Inngest here too, so a hand redeploy needs no hand PUT
      ( for i in $(seq 1 60); do st=$(inspect $id | grep -m1 -oE "Ready|Error|Canceled"); [ -n "$st" ] && break; sleep $POLL_S; done
        # recorded only once live, so the deployer still ships a commit whose hand build failed
        [ "$st" = Ready ] && { echo "$head" > $S/deploy-prod.sha; date +%s > $S/deploy-prod.at; rm -f "$S/deploy-prod.tries.$head"; }
        # a timed-out poll leaves the in-flight mark to expire, so nothing builds over a build that may still land
        [ -n "$st" ] && rm -f $S/deploy-prod.inflight
        c=$(sync_jobs); e="not asked"; [ "$st" = Ready ] && e=$(ask_rescore "$head"); echo "$(date -u +%F' '%H:%M) production $id ${st:-timeout}; inngest sync $c; rescore $e" >> "$L" ) >/dev/null 2>&1 &
      return 0;;
    *) echo "$(date -u +%F' '%H:%M) redeploy refused: $id trigger=hand reason=\"$REASON\"" | tee -a "$L"; return 1;; esac
}
if [ -n "$RETRY" ]; then
  for i in $(seq 1 30); do try && exit 0; sleep "${REDEPLOY_RETRY_S:-7200}"; done   # every 2 h: a refused attempt may itself count toward the API limit (2026-09-11)
  echo "$(date -u +%F' '%H:%M) redeploy gave up after 30 refused tries trigger=hand reason=\"$REASON\"" | tee -a "$L"; exit 1
else try; fi
