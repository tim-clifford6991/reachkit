#!/usr/bin/env bash
# Starts the weekly review, then opens its upkeep drafts. SKILL.md holds the rules; the limits a script can hold are held here.
set -euo pipefail
cd /root/projects/reachkit
# The subscription, never the API: with a key in the environment, claude bills it.
unset ANTHROPIC_API_KEY
day=$(date -u +%F)
out=.review/weekly
tree=.wt/weekly
# --restricted reads no settings file or project skill, so the tools named here are all a run has.
run=(/root/.local/bin/claude -p --restricted --strict-mcp-config --model opus --permission-mode dontAsk)
# Never in a draft: root files, rules, agents, CI, scripts, migrations, customer words, prices, paid calls, security.
never='^[^/]+$|^(\.[^/]+|scripts|supabase|emails|marketing|public|docs/ops|docs/walk)/|^docs/(SPEC|PROCESS)\.md$|^src/(jobs|app/api|lib/(account|config|costs|crypto|db|egress|limits|llm|mail|presentation|vendors))/|^src/middleware\.ts$'

held() {
  gh pr list --state open --limit 500 --json number --jq '.[].number' | while read -r pr; do
    gh api --paginate "repos/{owner}/{repo}/pulls/$pr/files?per_page=100" --jq '.[] | .filename, (.previous_filename // empty)'
  done | sort -u
}

mkdir -p "$out"
git fetch -q origin
rm -f "$out"/draft-[123].md
held >"$out/held-files.txt"

read_tools="Read Grep Glob WebFetch Edit(./.review/weekly/**) Bash(git fetch -q origin) Bash(git ls-files src) Bash(xargs wc -l) Bash(sort -n) Bash(tail -21) Bash(mkdir -p .review/weekly) Bash(date -u +%F) Bash(date -u -d '7 days ago' +%F) Bash(curl -fsS https://reachkit.app/api/health) Bash(curl -fsSi https://reachkit.app/) Bash(curl -fsS https://reachkit.app/robots.txt) Bash(curl -fsS https://reachkit.app/sitemap.xml) Bash(curl -fsSi https://content.reachkit.app/) Bash(curl -fsS https://content.reachkit.app/robots.txt) Bash(curl -fsS https://content.reachkit.app/sitemap.xml) Bash(curl -fsS https://content.reachkit.app/rss.xml) Bash(npm run unused) Bash(npm run costs -- --stored) Bash(npm outdated --json) Bash(npm audit --omit=dev --json) Bash(node scripts/hygiene.mjs) Bash(node scripts/outcomes.mjs --since:*) Bash(node scripts/this-week.mjs) Bash(gh issue list:*) Bash(gh issue view:*) Bash(gh pr list:*) Bash(gh run list:*) Bash(gh api 'repos/tim-clifford6991/reachkit/actions/runs?per_page=100' --jq:*)"
# The only files it may write are under .review/weekly/; a dry run is given no tool that writes to GitHub.
write_tools="Bash(gh issue edit:*)"
[[ "${1:-}" == "dry-run" ]] && write_tools=""
"${run[@]}" "Follow .claude/skills/weekly-review/SKILL.md. Arguments: ${1:-} drafts" \
  --tools "Read,Grep,Glob,WebFetch,Edit,Write,Bash" \
  --allowedTools "$read_tools $write_tools"

trap 'git worktree remove --force "$tree" 2>/dev/null || true' EXIT
printf '\n## Upkeep drafts\n\n' >>"$out/$day.md"
for n in 1 2 3; do
  [[ -s "$out/draft-$n.md" ]] || continue
  branch="weekly-$(date -u +%G-w%V)-$n"
  git worktree remove --force "$tree" 2>/dev/null || true
  git worktree add -q --detach "$tree" origin/main
  mkdir -p "$tree/.review"
  cp "$out/draft-$n.md" "$tree/.review/draft.md"
  cp "$out/held-files.txt" "$tree/.review/"
  # No shell and no network: it can only read and edit files in its own worktree.
  built=yes
  (cd "$tree" && "${run[@]}" "Follow .claude/skills/weekly-review/SKILL.md, section 'Build one draft', and nothing else in it." \
    --tools "Read,Grep,Glob,Edit,Write" --allowedTools "Edit Write") || built=no
  git -C "$tree" add -A
  # A run with no shell cannot delete a file, so it empties it.
  git -C "$tree" diff --cached --name-only --diff-filter=M | while read -r file; do
    [[ -s "$tree/$file" ]] || git -C "$tree" rm -qf -- "$file"
  done
  git -C "$tree" diff --cached --name-only --no-renames >"$out/changed.txt"
  title=$(head -1 "$tree/.review/draft.md")
  tail -n +2 "$tree/.review/draft.md" >"$out/body.md"
  files=$(paste -sd' ' "$out/changed.txt")
  held >"$out/held-files.txt"
  earlier=$(gh pr list --state all --head "$branch" --json number --jq length)
  if [[ $built == no ]]; then result="not opened, the build stopped"
  elif [[ ! -s "$out/changed.txt" ]]; then result="not opened, nothing to change"
  elif grep -qE "$never" "$out/changed.txt"; then result="not opened, it touches a path no draft may"
  elif grep -qFxf "$out/held-files.txt" "$out/changed.txt"; then result="not opened, an open pull request holds one of its files"
  elif [[ $earlier != 0 ]]; then result="not opened, this week's draft $n exists"
  elif [[ "${1:-}" == "dry-run" ]]; then result="would open from $branch"
  else
    git -C "$tree" commit -qm "$title"
    git -C "$tree" push -q origin "HEAD:refs/heads/$branch"
    result=$(gh pr create --draft --base main --head "$branch" --title "$title" --body-file "$out/body.md")
  fi
  printf -- '- %s: %s. Files: %s\n' "$title" "$result" "${files:-none}" | tee -a "$out/$day.md"
done
