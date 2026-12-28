#!/usr/bin/env bash
# deployer.sh — the only automatic ask for a Vercel deployment (owner ruling 2026-09-11: wait out the limit).
#   prod (reachkit.app): once per UTC day, and only if main moved since the last production deploy.
#     On demand any time: redeploy.sh --reason "<why>".
#   preview: not built here. On demand: deploy-dev-once.sh. That deployment uses the Preview
#     environment (its own Stripe keys, webhook and HOSTED_TEST_HOST). dev.reachkit.app is the
#     domain tied to the main branch, so it follows that preview and nothing else.
# Hobby allows 100 API deployments a day and refused attempts may count, so a refusal starts a shared back-off.
# 2026-11-25 (owner): no standing dev build, and no dev check in front of production. The production
# smoke check still runs once Ready, and a red check files one [deploy] issue.
# A commit is built at most twice without a Ready, then the owner's digest says so; nothing starts 07:30-08:30 UTC.
# It waits while the commits since production add a migration $S/migrations-applied.txt does not name (`<file> applied`, or `<file> later`).
# Roll forward only (RUNBOOK §1): nothing here points production at an earlier build.
# DEPLOYER_DRY=1 stubs Vercel, Inngest and GitHub writes to lines in $S/dry.calls; DEPLOYER_ONCE=1 runs one tick.
set -u
S=${S:-/root/ops/reachkit/state}; L=$S/prod-redeploy.log; R=tim-clifford6991/reachkit
P=prj_QJUivDYYshplvV0enuc2oZNIjcnd; TEAM=team_lFEcKlyuKD5risdEnak7iRIm; REPO=1354731443
BACKOFF_S=${BACKOFF_S:-7200}; TICK_S=120  # 2026-11-25 owner: one production build per UTC day
MAIN=${DEPLOYER_MAIN:-/root/projects/reachkit}; WT=${DEPLOYER_WT:-/root/projects/reachkit/.wt}; SELF=$(readlink -f "$0"); DRY=${DEPLOYER_DRY:-}
PRODCHECK_BASE_URL=${PRODCHECK_BASE_URL:-https://reachkit.app}
TITLE="[deploy] production check red"
touch $S/deploy-prod.sha $S/deploy-prod.at $S/deploy-backoff.until
stamp(){ date -u +%F' '%H:%M; }
body(){ echo "{\"name\":\"reachkit\",\"project\":\"$P\",\"target\":\"production\",\"gitSource\":{\"type\":\"github\",\"repoId\":$REPO,\"ref\":\"main\",\"sha\":\"$1\"}}"; }
deploy(){ # $1 = the commit to build; prints dpl id or the error code
  vercel whoami >/dev/null 2>&1
  T=$(python3 -c "import json;print(json.load(open('/root/.local/share/com.vercel.cli/auth.json'))['token'])" 2>/dev/null) || { echo no_token; return 2; }
  curl -s -X POST "https://api.vercel.com/v13/deployments?teamId=$TEAM&forceNew=1" -H "Authorization: Bearer $T" -H 'content-type: application/json' \
    -d "$(body "$1")" \
    | python3 -c "import sys,json;d=json.load(sys.stdin);print(d.get('id') or d.get('error',{}).get('code') or 'unknown')"
}
# 2026-11-21: the Ready poll and the alias read use the REST API, not `vercel inspect`: one inspect call grew to
# 2.2 GB RSS at 1.3 cores for ~50 s (OOM kill 2026-11-19 22:27). The token is the one deploy() already reads,
# refreshed by its `vercel whoami`; it goes to curl on stdin, never in argv. Prints the v13 JSON, or nothing.
api_get(){ python3 -c "import json;print('Authorization: Bearer '+json.load(open('/root/.local/share/com.vercel.cli/auth.json'))['token'])" 2>/dev/null \
  | curl -sf -m 20 -H @- "https://api.vercel.com/v13/deployments/$1?teamId=$TEAM"; }
inspect(){ api_get "$1" | python3 -c "import sys,json;print({'READY':'Ready','ERROR':'Error','CANCELED':'Canceled'}.get(json.load(sys.stdin).get('readyState'),''))" 2>/dev/null; }
# 2026-11-06 (owner, "yes to the deployer check"): a pass needs the domain to serve this build; a pinned alias once hid a day
alias_id(){ api_get reachkit.app | python3 -c "import sys,json;print(json.load(sys.stdin).get('id',''))" 2>/dev/null; }
sync_jobs(){ curl -s -o /dev/null -w '%{http_code}' -X PUT https://reachkit.app/api/jobs; }
trigger(){ # $1 = the JSON body for the box's trigger; prints the HTTP code
  printf 'Authorization: Bearer %s' "$(cat /root/ops/reachkit/secrets/box-trigger.secret)" | curl -s -m 30 -o /dev/null -w '%{http_code}' -X POST https://reachkit.app/api/ops/trigger \
    -H @- -H 'content-type: application/json' -d "$1"; }
ask_rescore(){ # $1 = the shipped sha: starts scan/rescore, retried for a minute while the domain still serves the last build; prints the last code
  local c _i; for _i in 1 2 3 4 5 6; do c=$(trigger "{\"kind\":\"rescore\",\"sha\":\"$1\"}"); [ "$c" = 202 ] && break; sleep 10; done; echo "$c"; }
tell_failed(){ # $1 = the sha whose second try failed: one line in the owner's digest; prints the last code
  local c _i; for _i in 1 2 3; do c=$(trigger "{\"kind\":\"build_failed\",\"sha\":\"$1\"}"); [ "$c" = 200 ] || [ "$c" = 400 ] && break; sleep 10; done; echo "$c"; }
hm(){ date -u +%H%M; }
if [ -n "$DRY" ]; then
  deploy(){ echo "deploy production $(body "$1")" >> $S/dry.calls; echo dpl_dryproduction; }
  inspect(){ cat "$S/dry.inspect" 2>/dev/null || echo "${DEPLOYER_DRY_INSPECT:-Ready}"; }
  alias_id(){ echo "${DEPLOYER_DRY_ALIAS:-$1}"; }
  sync_jobs(){ echo "inngest PUT" >> $S/dry.calls; echo 200; }
  ask_rescore(){ echo "rescore $1" >> $S/dry.calls; echo "${DEPLOYER_DRY_RESCORE:-202}"; }
  tell_failed(){ echo "tell $1" >> $S/dry.calls; echo 200; }
  hm(){ echo "${DEPLOYER_HM:-0000}"; }
  gh(){ case "$1 $2" in "issue list") echo "${DEPLOYER_DRY_OPEN:-}" ;; "issue "*) echo "gh issue $2 | ${*: -1}" | tr '\n' ' ' >> $S/dry.calls; echo >> $S/dry.calls; [ -z "${DEPLOYER_DRY_GH_FAIL:-}" ] ;;
        "api "*) echo "${DEPLOYER_HEAD:-$(command gh "$@")}" ;; *) command gh "$@" ;; esac; }
fi
unlisted(){ # $1 = the commit to ship: each migration it adds to production's that $S/migrations-applied.txt does not call applied or later.
  # Commits that cannot be read are logged and ship as before; a list that cannot be read names nothing, so it holds only a new migration.
  local f added
  git -C "$MAIN" cat-file -e "$1^{commit}" 2>/dev/null || timeout 60 git -C "$MAIN" fetch -q origin main 2>/dev/null
  added=$(git -C "$MAIN" diff --no-renames --diff-filter=A --name-only "$(cat $S/deploy-prod.sha 2>/dev/null)" "$1" -- 'supabase/migrations/*.sql' 2>/dev/null) \
    || { echo "$(date -u +%F' '%H:%M) migrations not checked for $1: the commits since production cannot be read" >> "$L"; return; }
  for f in $added; do f=${f##*/}
    awk -v f="$f" '$1==f && ($2=="applied" || $2=="later"){ok=1} END{exit !ok}' "$S/migrations-applied.txt" 2>/dev/null || echo "$f"; done | paste -sd' '; }
schema_ready(){ # $1 = the commit to ship; false while it waits for a migration, told once for each set of files
  # The mark is stored before GitHub is asked, so a disk that keeps nothing asks nothing; a refused ask is tried again after an hour.
  local m held w=$S/deploy-prod.waits; m=$(unlisted "$1"); [ -z "$m" ] && { rm -f "$w"; return 0; }
  held=$(cat "$w" 2>/dev/null); [ "$held" = "$m"$'\ntold' ] && return 1
  if [ "$held" = "$m" ]; then [ -n "$(find "$w" -mmin -60 2>/dev/null)" ] && return 1; else echo "$(stamp) production deploy of $1 waits: not in migrations-applied.txt: $m" >> $L; fi
  { echo "$m" > "$w"; } 2>/dev/null || return 1
  TITLE="[deploy] production waits for a migration" file_issue "Production waits at \`$1\` until these are applied and listed in \`state/migrations-applied.txt\`: \`$m\`" && echo told >> "$w"
  return 1; }
poll(){ local st _i; for _i in $(seq 1 60); do st=$(inspect "$1" | grep -m1 -oE "Ready|Error|Canceled"); [ -n "$st" ] && break; sleep 20; done; echo "${st:-timeout}"; }
check(){ # $1 base url, $2 sha, $3 tree name; prints "pass", or "red <step>" and the failed line
  local t=$WT/$3-$2 out rc=1 line step
  git -C $MAIN fetch -q origin main 2>/dev/null
  git -C $MAIN worktree add -q --detach "$t" "$2" >/dev/null 2>&1 || { echo "red checkout"; echo "git worktree add $2 failed"; return; }
  # a smoke.sh without --free would read the flag as a domain and start a paid scan
  if grep -q -- '--free' "$t/scripts/smoke.sh"; then out=$(SMOKE_BASE_URL=$1 bash "$t/scripts/smoke.sh" --free 2>&1); rc=$?
  else out="FAIL run smoke.sh at $2 has no --free"; fi
  git -C $MAIN worktree remove --force "$t"
  [ $rc = 0 ] && { echo pass; grep '^WARN' <<<"$out"; return; }  # 2026-11-09 (#2553): a timing miss within 1.5x its budget is a WARN, not red
  line=$(grep -m1 '^FAIL' <<<"$out" || tail -1 <<<"$out"); step=$(awk '$1=="FAIL"{print $2; exit}' <<<"$line")
  echo "red ${step:-run}"; echo "$line"
}
file_issue(){ # one open [deploy] issue: comment on it, or open it ($2 set: comment only, never open)
  local n; n=$(gh issue list --repo $R --state open --search "\"$TITLE\" in:title" --json number,title -q '[.[]|select(.title|startswith("[deploy]"))][0].number // empty')
  if [ -n "$n" ]; then gh issue comment "$n" --repo $R --body "$1" >/dev/null; elif [ -z "${2:-}" ]; then gh issue create --repo $R --title "$TITLE" --body "$1" >/dev/null; fi
}
after(){ # $1 deployment id, $2 sha: the Ready poll and what follows it
  local st c e="not asked" r w tries note=""
  st=$(poll "$1")
  [ "$st" = Ready ] && { echo "$2" > $S/deploy-prod.sha; date +%s > $S/deploy-prod.at; rm -f $S/deploy-prod.tries.$2; }
  c=$(sync_jobs); [ "$st" = Ready ] && e=$(ask_rescore "$2"); echo "$(stamp) production $1 $st; inngest sync $c; rescore $e" >> $L
  if [ "$st" = Ready ]; then r=$(check "$PRODCHECK_BASE_URL" "$2" prodcheck); else r=$(printf 'red build\nproduction build %s' "$st"); fi
  # 2026-11-06: a red hosted first-byte step right after Ready is usually a cold start (#2455); re-run the check once, 60 s later
  case "$r" in "red hosted"*) [ -n "$DRY" ] || sleep 60; echo "$(stamp) production check of $2: hosted red, re-running once" >> $L; r=$(check "$PRODCHECK_BASE_URL" "$2" prodcheck) ;; esac
  w=$(grep '^WARN' <<<"$r"); r=$(grep -v '^WARN' <<<"$r")
  if [ "$r" = pass ]; then local a _j; for _j in 1 2 3 4 5 6; do a=$(alias_id "$1"); [ "$a" = "$1" ] && break; [ -n "$DRY" ] || sleep 10; done
    [ "$a" = "$1" ] || r=$(printf 'red alias\nreachkit.app serves %s, not %s: production is pinned (instant rollback?); run vercel promote %s' "${a:-unknown}" "$1" "$1"); fi
  [ "$r" = pass ] && [ "$c" != 200 ] && r=$(printf 'red inngest\nInngest sync PUT /api/jobs answered %s, not 200' "${c:-nothing}")
  [ "$r" = pass ] && [ "$e" != 202 ] && r=$(printf 'red rescore\nPOST /api/ops/trigger rescore answered %s, not 202' "$e")
  rm -f $S/deploy-prod.inflight
  echo "$(stamp) production check of $2 ($1): $(tr '\n' ' ' <<<"$r")${w:+· $(tr '\n' ' ' <<<"$w")}" >> $L
  [ "$r" = pass ] && { echo "pass $2" > $S/prod-check.last
    [ -n "$w" ] && file_issue "Production check passed at \`$2\`, deployment \`$1\`, with a timing warning (not an outage):"$'\n\n```\n'"$w"$'\n```' warn-only; return; }
  echo "red $2 $(head -1 <<<"${r#red }")" > $S/prod-check.last
  tries=$(cat $S/deploy-prod.tries.$2 2>/dev/null || echo 0)
  [ "$st" != Ready ] && [ "$tries" -ge 2 ] && note=$'\n\n'"Attempt $tries of 2 failed: production stays held at this SHA until main moves."
  file_issue "Production check red at \`$2\`, deployment \`$1\`, step \`$(head -1 <<<"${r#red }")\`:"$'\n\n```\n'"$(tail -1 <<<"$r")"$'\n```'"$note"
}
tell_owner(){ # each commit whose second try ended without a Ready, by this script or by hand, is told once
  local f sha
  for f in "$S"/deploy-prod.tries.*; do
    sha=${f##*.}; [ "$(cat "$f" 2>/dev/null || echo 0)" -ge 2 ] && [ ! -e "$S/deploy-prod.told.$sha" ] || continue
    touch "$S/deploy-prod.told.$sha"; echo "$(stamp) production build of $sha failed twice, held until main moves; owner told $(tell_failed "$sha")" >> $L
  done
}
ff_main(){ # 2026-11-01 (owner, "yes, add the fast-forward step"): keep $MAIN on origin/main, only when on main, clean and a pure fast-forward
  [ -n "$DRY" ] || [ "${DEPLOYER_FF:-1}" = 0 ] && return
  local br why="" old new
  br=$(git -C $MAIN symbolic-ref --short -q HEAD 2>/dev/null)
  git -C $MAIN fetch -q origin main 2>/dev/null || return
  old=$(git -C $MAIN rev-parse HEAD 2>/dev/null); new=$(git -C $MAIN rev-parse origin/main 2>/dev/null)
  [ "$old" = "$new" ] && { rm -f $S/ff-skip; return; }
  if [ "$br" != main ]; then why="on ${br:-detached HEAD}, not main"
  elif [ -n "$(git -C $MAIN status --porcelain --untracked-files=no 2>/dev/null)" ]; then why="tracked changes"
  elif ! git -C $MAIN merge-base --is-ancestor "$old" "$new" 2>/dev/null; then why="local commits not on origin/main"
  elif git -C $MAIN merge -q --ff-only "$new" >/dev/null 2>&1; then echo "$(stamp) main checkout fast-forwarded ${old:0:8}..${new:0:8}" >> $L; rm -f $S/ff-skip; return
  else why="ff-only merge failed"; fi
  [ "$(cat $S/ff-skip 2>/dev/null)" = "$new $why" ] && return
  echo "$new $why" > $S/ff-skip; echo "$(stamp) main checkout not fast-forwarded to ${new:0:8}: $why" >> $L
}
detach(){ # its own unit, so a deployer restart or OOM kill cannot take the Ready poll and the Inngest sync with it
  if [ -d /run/systemd/system ]; then
    systemd-run --quiet --collect ${DEPLOYER_ONCE:+--wait} --unit="rk-deploy-sync-$1" -E PATH -E HOME -E S="$S" \
      -E PRODCHECK_BASE_URL="$PRODCHECK_BASE_URL" -E DEPLOYER_DRY="$DRY" -E DEPLOYER_MAIN="$MAIN" -E DEPLOYER_WT="$WT" \
      -E DEPLOYER_DRY_INSPECT="${DEPLOYER_DRY_INSPECT:-}" -E DEPLOYER_DRY_OPEN="${DEPLOYER_DRY_OPEN:-}" -E DEPLOYER_DRY_ALIAS="${DEPLOYER_DRY_ALIAS:-}" bash "$SELF" after "$@"
  else setsid -f bash "$SELF" after "$@" </dev/null >/dev/null 2>&1; fi
}
[ "${1:-}" = after ] && { shift; after "$@"; exit; }
find $S -maxdepth 1 \( -name 'deploy-prod.tries.*' -o -name 'deploy-prod.told.*' \) -mtime +30 -delete
# a production build accepted in the last 2 h with no sync line lost its poll: poll it again and sync
since=$(( $(date +%s) - 7200 ))
while read -r d t _ _ _ _ sha _ id _; do
  [ "$(date -ud "$d $t" +%s)" -ge "$since" ] || continue
  grep -qE "production $id .*inngest sync" $L && continue
  systemctl is-active --quiet "rk-deploy-sync-$id" && continue
  echo "$(stamp) production $id recovered: no Ready line, polling again" >> $L; touch $S/deploy-prod.inflight
  detach "$id" "$sha"
done < <(grep -E '^[0-9-]+ [0-9:]+ production (re)?deploy of main [0-9a-f]+ ACCEPTED: dpl_' $L 2>/dev/null)
while true; do
  now=$(date +%s); hm=$(hm)
  ff_main
  inflight=$(find $S/deploy-prod.inflight -mmin -30 2>/dev/null)
  [ -z "$inflight" ] && tell_owner
  if [ "$now" -ge "$(cat $S/deploy-backoff.until 2>/dev/null || echo 0)" ]; then
    head=$(gh api repos/$R/commits/main -q .sha 2>/dev/null)
    # 2026-11-25 (owner): production once per UTC day, when main has moved. Preview is deploy-dev-once.sh.
    # 2026-12-20 (owner): a red production check no longer lifts the daily limit (25 deploys in 3 days, #4079).
    # The publish and the daily write run 07:30-08:30 UTC (PROCESS rule 4).
    if [ -n "$head" ] && [ ! -e "$S/prod-frozen" ] && { [ "$hm" -lt 0730 ] || [ "$hm" -ge 0830 ]; }; then
      f=$S/deploy-prod.sha
      last=$(cat $S/deploy-prod.at 2>/dev/null || echo 0)
      today=$(date -u +%F)
      last_day=$(date -u -d "@${last:-0}" +%F 2>/dev/null || echo never)
      due=0; [ "$today" != "$last_day" ] && due=1
      if [ "$due" = 1 ] && [ "$(cat $f 2>/dev/null)" != "$head" ] && [ -z "$inflight" ] && [ "$(cat $S/deploy-prod.tries.$head 2>/dev/null || echo 0)" -lt 2 ] && schema_ready "$head"; then
        sha=$head
        id=$(deploy "$sha")
        case "$id" in
          dpl_*) echo $(( $(cat $S/deploy-prod.tries.$sha 2>/dev/null || echo 0) + 1 )) > $S/deploy-prod.tries.$sha
                 touch $S/deploy-prod.inflight
                 echo "$(date -u +%F' '%H:%M) production deploy of main $sha ACCEPTED: $id trigger=deployer reason=\"main moved\"" >> $L
                 # 2026-10-22 (#1802, owner-approved): once a production deploy is Ready, sync Inngest (nothing else does)
                 detach "$id" "$sha";;
          *) echo "$(date -u +%F' '%H:%M) production deploy refused: $id trigger=deployer — backing off $((BACKOFF_S/60)) min" >> $L
             echo $((now + BACKOFF_S)) > $S/deploy-backoff.until;;
        esac
      fi
    fi
  fi
  [ -n "${DEPLOYER_ONCE:-}" ] && exit 0
  sleep $TICK_S
done
