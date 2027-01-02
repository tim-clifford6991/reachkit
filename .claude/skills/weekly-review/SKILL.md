---
name: weekly-review
description: ReachKit's one scheduled weekly review (PROCESS.md rule 3, C7). Reports the six ideas as measured outcomes, reads code, CI and production read-only through five lenses (bloat, production health, SEO, dependencies, flaky tests), classifies each finding under Coherence in its report to the owner, files no issues, plans at most three upkeep drafts, and republishes the pinned "ReachKit this week" page. Use when the rk-weekly timer starts a run, or when asked for the weekly review or its dry run.
---

# Weekly review

One run a week. It measures, it reads, it classifies, it reports to the owner, it republishes one page. Then it stops.

## Rules (each one ends the run if it would be broken)

- **Read-only.** The drafts of section 5 are built and opened by the wrapper, not by this run. Never edit, commit, push, merge or deploy. Never run a migration, `redeploy.sh`, `smoke.sh`, or a command that writes to production. The only file written is under `.review/weekly/` (ignored by git).
- **0¢.** No paid vendor or model API call. Never run `npm run panel` (other than `--recheck`), `scripts/page.mjs`, `pass.mjs`, `free-scan.mjs`, or `npm run costs` without `--stored`. Do not use DataForSEO, Anthropic, Resend or Stripe. The run's own model use is the box's Claude subscription; `ANTHROPIC_API_KEY` is unset by the wrapper (README).
- **No issues.** The run never files or comments on an issue; its findings go to the owner in its report (owner, 2026-11-23, #2722 ruling 99). This run never starts an engineer.
- **Not measured is never shown as 0.** A source that cannot be read is written as not read, with why.
- **Every customer.** A finding is a general condition that holds for SaaS and local sites alike, never a tune for reachkit.app.

## Modes

- `dry-run` (the argument): do every read, write the report and the page to `.review/weekly/`, and run no `gh issue edit` command. The wrapper gives a dry run no tool that writes to GitHub.
- live (the timer): as above, then republish.
- `read-only` (added by the wrapper): skip section 3; the wrapper republishes. The rest is the mode it is given with, live when none is.
- `drafts` (added by the wrapper): section 5 too. Without it, skip section 5.

Read `date -u +%F` (DAY) and `date -u -d '7 days ago' +%F` (SINCE) once and write both as literal dates in every later command: the wrapper allows each command only exactly as this page writes it, with no other option, shell expansion or redirection. Write files with the Write tool. Work from `/root/projects/reachkit` after `git fetch -q origin`; read `origin/main`, never change the checkout.

## 0. Outcomes

`node scripts/outcomes.mjs --since SINCE --day DAY` prints the six outcomes over SINCE to DAY, each from one fixed SELECT in that script: free scans finished and report mails sent, checkout → setup, setup → first page in 24 h, days delivered per paid site, sign-in → app, and CPU per site per day. It takes no SQL and opens a read-only session as the read-only role (`READONLY_DATABASE_URL`, in the environment or the main checkout's `.env.local`; without it every row reads `not measured`, and the report's first line says so). The Supabase connector is not given to the run. Copy its table into the report as printed: a `not measured` row stays not measured, never 0.

Its last line names the worst measured rate and its SPEC section. Read that section and name the rule row most tied to the outcome, and the lines its deletion would remove. That is the week's one deletion candidate, written in the report. `Worst: none` names no candidate.

## 1. Five lenses

Read every lens yourself; no subagent is started. Run the commands in the table, one plain command each, then follow each result into the code with Read, Grep and Glob. Each lens gives at most three findings, each with: what, evidence (command and output line), the surface (`scan`, `content`, `app`, `public`, `jobs`, `mail`, `db` or none), and the smallest change that fixes it.

| Lens | Reads |
|---|---|
| Bloat (budgets) | The budget lines `node scripts/hygiene.mjs` prints, where it has them. `git ls-files src \| xargs wc -l \| sort -n \| tail -21`. `npm run unused`. A helper a library on `docs/DESIGN.md`'s list already provides. Output in the form "library X does this; delete Y and its test" (CLAUDE.md, nothing is kept because a test protects it). |
| Production health | `curl -fsS https://reachkit.app/api/health` (a GET). `npm run costs -- --stored`. **Limits:** copy its `Vercel limits` lines into the report as printed, then the database size against its limit, from the newest dated report in `/root/ops/reachkit/reports/daily-check/`, and the connections as not read; a limit at 75% or more is a finding, and `docs/RUNBOOK.md` §8 *Limits* says what to raise. Open issues titled `[hygiene]`, `[nightly]` or `[layout]`. The Supabase and Vercel connectors are not given to the run (a permission rule cannot hold SQL to `SELECT`), so `job_runs`, stalled sites and runtime errors are written as not read. |
| SEO | `curl -fsSi https://reachkit.app/`, `curl -fsS https://reachkit.app/robots.txt`, `curl -fsS https://reachkit.app/sitemap.xml`, `curl -fsSi https://content.reachkit.app/`, `curl -fsS https://content.reachkit.app/robots.txt`, `curl -fsS https://content.reachkit.app/sitemap.xml` and `curl -fsS https://content.reachkit.app/rss.xml` (the titles). Then WebFetch the three newest hosted pages in that sitemap. Check status, canonical, title and description, that both sitemaps list only live addresses, and that each page answers its own title's question first. A finding is a condition for every customer's hosted pages, never a tune for ours. No DataForSEO and no paid tool. |
| Dependencies | `npm outdated --json` and `npm audit --omit=dev --json`. One grouped upgrade finding on the first Monday of a month only; Next.js is excluded (its upgrade is its own issue). |
| Flaky tests | CI history: `gh api 'repos/tim-clifford6991/reachkit/actions/runs?per_page=100' --jq '.workflow_runs[] \| select(.run_attempt > 1 and .conclusion == "success") \| [.name, .head_sha, .html_url] \| @tsv' -X GET -f created='>=SINCE' --paginate` (every run of the week that failed and then passed on the same SHA), and open issues whose title starts `Flaky` or `[flaky]`. A root-cause note on the oldest. |

## 2. Classify under Coherence first

`docs/PROCESS.md` › Coherence decides where each finding would go, in this order; the report says which, and the owner decides:

1. **Already filed?** `gh issue list --state open --search "<key words>"`. If an open issue covers it, the report names that issue.
2. **An example of a registry parent** (#1454 scan, #1127 content, #1457 app, #1458 public): the report names that parent.
3. **A word, a label or a screen** against the strategy in `docs/DESIGN.md`: a proposed issue that extends the copy check in `audit` or the layout gate.
4. **A new condition**: a proposed issue with root cause, change, Deletes, Conditions and Overlaps.
5. **A production failure on the paying path**: a proposed issue labelled `P0`.

Rank the findings by harm to a paying customer, then by lines removed. Each carries its root cause, Conditions, Overlaps and evidence.

## 3. Republish "ReachKit this week"

`node scripts/this-week.mjs`, and write its output with the Write tool to `.review/weekly/this-week-DAY.md`.

Live: the page is the pinned issue titled `ReachKit this week`. Find it with `gh issue list --state open --search '"ReachKit this week" in:title' --json number`, then `gh issue edit <n> --body-file .review/weekly/this-week-DAY.md`; if there is none, the report says so. It is the only issue the run edits.

## 4. Report

Write `.review/weekly/DAY.md`: the mode, the six outcomes and the deletion candidate (or none), each lens's findings with evidence (or "not read: why"), and the classification of each, ranked. Print its path and stop.

## 5. Plan the upkeep drafts

Only for a finding that is dead code, a flaky test, a slow check, bundle size or an outdated doc, that this run confirmed against `origin/main`, and that no open issue or pull request covers. Every other finding stays in the report. At most three, one cause each, the most useful first; none is a normal week.

Never plan one that changes a customer-facing word, a price, a migration, a paid path, a security setting, a rule or the agent files, or that would point at a security finding: the repository is public. The wrapper refuses any file its `allowed` line (`docs/ops/weekly.sh`) does not match, any file not on `main`, and any file in `.review/weekly/held-files.txt`.

Write each to `.review/weekly/draft-1.txt`, `draft-2.txt`, `draft-3.txt`. The first line is the kind: `dead-code`, `flaky-test`, `slow-check`, `bundle-size` or `outdated-doc`. Each further line is one path to change, 1 to 20 of them, with nothing else on the line. The reason and evidence go in the report, never in the plan: the wrapper writes the public text itself.

## Build one draft

For the second run the wrapper starts, in a fresh worktree of `origin/main`, with file tools only. `.review/draft.txt` names a kind of upkeep and the files to change. Find one clear case of that kind in those files, confirm it in the code that uses them, and make that one change. If there is none, change nothing. Change only those files; the wrapper refuses the build otherwise. Behaviour, customer-facing words, prices, paid calls and rules stay as they are. To delete a file, write it empty. Never skip, loosen or delete a test to make it pass. Then stop.
