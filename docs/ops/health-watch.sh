#!/usr/bin/env bash
# Probes production, one customer's website and one article on it every 5 minutes (rk-health-watch.timer), from the box,
# which is outside Vercel. After two failed rounds in a row it prompts the coordinator pane, and again every 6 hours until
# it recovers. A failed rk-* unit counts as a failed round. Owner OK 2026-12-01.
# Sends nothing outside the box. STATE and LOG elsewhere make a dry run: with no coordinator.pane there, it only logs.
set -u
STATE=${STATE:-/root/ops/reachkit/state}
LOG=${LOG:-/root/ops/reachkit/log/health-watch.log}
PANE_FILE=$STATE/coordinator.pane
FAILS_FILE=$STATE/health-watch.fails
# The watched website's name. Our own pages are served the same way, and stand in until a customer's is named.
site=$(cat "$STATE/health-watch.site" 2>/dev/null || echo content.reachkit.app)
# A search of its article list is never cached, so it fails when the database does; every other page may be a stored copy.
# The list is at the root, or at /guides on a bare name, whose root is the homepage.
case "$site" in *.*.*) list=/ ;; *) list=/guides ;; esac
URLS="https://reachkit.app/ https://reachkit.app/api/health https://$site/ https://$site$list?q=health"
now=$(date -u +%Y-%m-%dT%H:%MZ)
bad=""
# The sitemap only names the article to open.
article=$(curl -sS -m 20 "https://$site/sitemap.xml" 2>/dev/null | grep -oE "https://$site/[^<]+" | grep -vxF "https://$site/guides" | head -1)
if [ -n "$article" ]; then URLS="$URLS $article"; else bad=" https://$site/sitemap.xml=no article"; fi
for u in $URLS; do
  : > /tmp/rk-health-watch.body
  code=$(curl -sS -m 20 -o /tmp/rk-health-watch.body -w '%{http_code}' "$u" 2>/dev/null)
  if [ "$code" != 200 ]; then bad="$bad $u=$code:$(head -c 200 /tmp/rk-health-watch.body 2>/dev/null | tr '\n"' '  ')"; fi
done
for u in $(systemctl list-units --failed --plain --no-legend 'rk-*' | awk '{print $1}'); do bad="$bad $u=failed"; done
fails=$(cat "$FAILS_FILE" 2>/dev/null || echo 0)
if [ -z "$bad" ]; then
  [ "$fails" != 0 ] && echo "$now recovered after $fails failed rounds" >> "$LOG"
  echo 0 > "$FAILS_FILE"; exit 0
fi
fails=$((fails + 1)); echo "$fails" > "$FAILS_FILE"
echo "$now fail $fails:$bad" >> "$LOG"
[ $((fails % 72)) = 2 ] || exit 0
pane=$(cat "$PANE_FILE" 2>/dev/null || true)
msg="[rk-health-watch, automated, not the owner] $fails failed health rounds in a row at $now:$bad. Investigate (job_runs, Vercel logs, vendor status, journalctl -u for a failed unit), fix only what the rulings allow, write the finding to the notes and report to the owner."
if [ -n "$pane" ] && HERDR_ENV=1 /root/.local/bin/herdr pane send-text "$pane" "$msg" >/dev/null 2>&1 && HERDR_ENV=1 /root/.local/bin/herdr pane send-keys "$pane" Enter >/dev/null 2>&1; then
  echo "$now prompted coordinator pane $pane" >> "$LOG"
else
  echo "$now COULD NOT PROMPT coordinator (pane '$pane')" >> "$LOG"
fi
