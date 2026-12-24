#!/usr/bin/env bash
# Starts the weekly review. This file is not a copy of the rules; SKILL.md is.
set -euo pipefail
cd /root/projects/reachkit
# The subscription, never the API: with a key in the environment, claude bills it.
unset ANTHROPIC_API_KEY
read_tools="Read Grep Glob Skill WebFetch Edit(./.review/weekly/**) Bash(git fetch -q origin) Bash(git ls-files src) Bash(xargs wc -l) Bash(sort -n) Bash(tail -21) Bash(mkdir -p .review/weekly) Bash(date -u +%F) Bash(date -u -d '7 days ago' +%F) Bash(curl -fsS https://reachkit.app/api/health) Bash(curl -fsSi https://reachkit.app/) Bash(curl -fsS https://reachkit.app/robots.txt) Bash(curl -fsS https://reachkit.app/sitemap.xml) Bash(curl -fsSi https://content.reachkit.app/) Bash(curl -fsS https://content.reachkit.app/robots.txt) Bash(curl -fsS https://content.reachkit.app/sitemap.xml) Bash(curl -fsS https://content.reachkit.app/rss.xml) Bash(npm run unused) Bash(npm run costs -- --stored) Bash(npm outdated --json) Bash(npm audit --omit=dev --json) Bash(node scripts/hygiene.mjs) Bash(node scripts/outcomes.mjs --since:*) Bash(node scripts/this-week.mjs) Bash(gh issue list:*) Bash(gh issue view:*) Bash(gh pr list:*) Bash(gh run list:*) Bash(gh api 'repos/tim-clifford6991/reachkit/actions/runs?per_page=100' --jq:*)"
# The only file it may write is under .review/weekly/; a dry run is given no tool that writes to GitHub.
write_tools="Bash(gh issue edit:*)"
[[ "${1:-}" == "dry-run" ]] && write_tools=""
exec /root/.local/bin/claude -p "/weekly-review ${1:-}" \
  --permission-mode dontAsk \
  --allowedTools "$read_tools $write_tools" \
  --disallowedTools "NotebookEdit Bash(git push:*) Bash(git commit:*) Bash(gh pr merge:*) Bash(npm run panel:*) Bash(gh api -X:*) Bash(gh api --method:*)"
