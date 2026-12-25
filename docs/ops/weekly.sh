#!/usr/bin/env bash
# Starts the weekly review, then opens its upkeep drafts. SKILL.md holds the rules; the limits a script can hold are held here.
set -euo pipefail
cd /root/projects/reachkit
# The subscription, never the API: with a key in the environment, claude bills it.
unset ANTHROPIC_API_KEY
mode=${1:-live}
[[ $mode == live || $mode == dry-run ]] || { echo "usage: weekly.sh [dry-run]" >&2; exit 2; }
day=$(date -u +%F)
out=.review/weekly
tree=.wt/weekly
# No live draft before this day (owner).
drafts=no
[[ $mode == dry-run || ! $day < 2027-01-04 ]] && drafts=yes
# --restricted reads no settings file or project skill, so the tools named here are all a run has.
run=(/root/.local/bin/claude -p --restricted --strict-mcp-config --model opus --permission-mode dontAsk)
# The only files a draft may change. Everything else is refused.
allowed='^(src/(ui|lib/(business|site-issues))|tests/(business|journeys|known-content|locale|market|measure|opportunities|scan|site-issues|ui))/.+\.(ts|tsx|css)$|^docs/(RUNBOOK|design/hosted-rules)\.md$'
# A kind is all a plan may say in words, so nothing the review read reaches a build or GitHub.
declare -A titles=(
  [dead-code]="refactor: remove dead code"
  [flaky-test]="test: steady a flaky test"
  [slow-check]="test: speed up a slow check"
  [bundle-size]="perf: make the bundle smaller"
  [outdated-doc]="docs: correct an outdated document"
)

held() {
  gh pr list --state open --limit 500 --json number --jq '.[].number' | while read -r pr; do
    gh api --paginate "repos/{owner}/{repo}/pulls/$pr/files?per_page=100" --jq '.[] | .filename, (.previous_filename // empty)'
  done | sort -u >"$out/held-files.txt"
}

# Sets result to a reason when a planned file may not be changed.
check_files() {
  local file
  held
  for file in "${files[@]}"; do
    if ! [[ $file =~ $allowed ]]; then result="not opened, a file is outside the folders a draft may change"
    elif ! git cat-file -e "origin/main:$file" 2>/dev/null; then result="not opened, a file is not on main"
    elif grep -qFx -- "$file" "$out/held-files.txt"; then result="not opened, an open pull request holds one of its files"
    fi
  done
}

mkdir -p "$out"
git fetch -q origin
rm -f "$out"/draft-[123].txt
held

read_tools="Read Grep Glob WebFetch(domain:reachkit.app) WebFetch(domain:content.reachkit.app) Edit(./.review/weekly/**) Bash(git fetch -q origin) Bash(git ls-files src) Bash(xargs wc -l) Bash(sort -n) Bash(tail -21) Bash(mkdir -p .review/weekly) Bash(date -u +%F) Bash(date -u -d '7 days ago' +%F) Bash(curl -fsS https://reachkit.app/api/health) Bash(curl -fsSi https://reachkit.app/) Bash(curl -fsS https://reachkit.app/robots.txt) Bash(curl -fsS https://reachkit.app/sitemap.xml) Bash(curl -fsSi https://content.reachkit.app/) Bash(curl -fsS https://content.reachkit.app/robots.txt) Bash(curl -fsS https://content.reachkit.app/sitemap.xml) Bash(curl -fsS https://content.reachkit.app/rss.xml) Bash(npm run unused) Bash(npm run costs -- --stored) Bash(npm outdated --json) Bash(npm audit --omit=dev --json) Bash(node scripts/hygiene.mjs) Bash(node scripts/outcomes.mjs --since:*) Bash(gh issue list:*) Bash(gh issue view:*) Bash(gh pr list:*) Bash(gh run list:*) Bash(gh api 'repos/tim-clifford6991/reachkit/actions/runs?per_page=100' --jq:*)"
# The run writes only under .review/weekly/ and has no tool that writes to GitHub.
args="read-only"
[[ $mode == dry-run ]] && args="dry-run $args"
[[ $drafts == yes ]] && args="$args drafts"
"${run[@]}" "Follow .claude/skills/weekly-review/SKILL.md. Arguments: $args" \
  --tools "Read,Grep,Glob,WebFetch,Edit,Write,Bash" \
  --allowedTools "$read_tools" \
  --disallowedTools "Read(./.env*)"

node scripts/this-week.mjs >"$out/this-week-$day.md"
if [[ $mode == live ]]; then
  page=$(gh issue list --state open --author @me --search '"ReachKit this week" in:title' --json number,title --jq '[.[] | select(.title == "ReachKit this week").number][0] // empty')
  { [[ -n $page ]] && gh issue edit "$page" --body-file "$out/this-week-$day.md"; } ||
    printf '\nNot republished: "ReachKit this week".\n' >>"$out/$day.md"
fi

[[ $drafts == yes ]] || exit 0
export GIT_LITERAL_PATHSPECS=1
trap 'git worktree remove --force "$tree" 2>/dev/null || true' EXIT
printf '\n## Upkeep drafts\n\n' >>"$out/$day.md"
for n in 1 2 3; do
  [[ -s "$out/draft-$n.txt" ]] || continue
  mapfile -t files <"$out/draft-$n.txt"
  kind=${files[0]:-none}
  title=${titles[$kind]:-}
  files=("${files[@]:1}")
  branch="weekly-$(date -u +%G-w%V)-$n"
  result=""
  if [[ -z $title || ${#files[@]} -eq 0 || ${#files[@]} -gt 20 ]]; then result="not opened, the plan is not a kind and 1 to 20 files"
  else check_files; fi
  if [[ -z $result ]]; then
    git worktree remove --force "$tree" 2>/dev/null || true
    git worktree add -q --detach "$tree" origin/main
    mkdir -p "$tree/.review"
    # Written from the checked values, never copied from the review's file.
    printf '%s\n' "$kind" "${files[@]}" >"$tree/.review/draft.txt"
    # No shell, no network, no memory: it reads and edits files in its own worktree, and nothing else.
    (cd "$tree" && "${run[@]}" --safe-mode "Follow .claude/skills/weekly-review/SKILL.md, section 'Build one draft', and nothing else in it." \
      --tools "Read,Grep,Glob,Edit,Write" --allowedTools "Edit Write") || result="not opened, the build stopped"
  fi
  if [[ -z $result ]]; then
    # A run with no shell cannot delete a file, so it empties it.
    for file in "${files[@]}"; do [[ -s "$tree/$file" ]] || rm -f -- "$tree/$file"; done
    # Only planned files are ever staged; a build that changed anything else is refused whole.
    git -C "$tree" add -u -- "${files[@]}"
    if ! git -C "$tree" diff --quiet || [[ -n $(git -C "$tree" ls-files --others --exclude-standard) ]]; then result="not opened, the build changed a file outside its plan"
    elif git -C "$tree" diff --cached --quiet; then result="not opened, nothing to change"
    elif [[ $(gh pr list --state all --head "$branch" --json number --jq length) != 0 ]]; then result="not opened, this week's draft $n exists"
    else check_files; fi
  fi
  if [[ -z $result && $mode == dry-run ]]; then result="would open from $branch"
  elif [[ -z $result ]]; then
    {
      printf '## Root cause\n\nRoutine upkeep the weekly review found: %s.\n\n' "${title#*: }"
      printf '## Change\n\nOnly these files:\n\n'
      printf -- '- `%s`\n' "${files[@]}"
      printf '\n## Deletes\n\n%s.\n\n' "$(git -C "$tree" diff --cached --shortstat | xargs)"
      printf '## Conditions\n\n- Behaviour is unchanged: the four gates.\n- The reason and its evidence are in the owner'\''s weekly report.\n\n'
      printf '## Overlaps\n\nnone: no open pull request held these files when this was opened.\n'
    } >"$out/body.md"
    git -C "$tree" commit -qm "$title"
    { git -C "$tree" push -q origin "HEAD:refs/heads/$branch" &&
      result=$(gh pr create --draft --base main --head "$branch" --title "$title" --body-file "$out/body.md"); } ||
      result="not opened, GitHub refused the branch $branch or its pull request"
  fi
  printf -- '- %s: %s. Files: %s\n' "${title:-unknown kind}" "$result" "${files[*]:-none}" | tee -a "$out/$day.md"
done
