# Process

Speed to a working MVP is the measure. Delivered means a stranger completes landing → scan → pay → onboard → a page on their domain, live, with real copy (`README.md`).

This page and `docs/SPEC.md` are the only record of the rules. An owner ruling binds from the commit that writes it into the SPEC row or the rule here that it governs. The issues where rulings were given (#2722, #2513, #2299 and the issue each answered) are history: no agent reads them for a rule, and nothing in them outranks this repository. How the rules got here is in git.

## Current

### 1. Rules and rulings

`docs/SPEC.md` holds one table of current rules per section (owner C7, 2026-11-08): `name | block/warn | outcome protected | ruling`. An owner ruling edits its row, with the date and the ruling, in the same pull request; no decision file is added. Each ruling in force is stated once, in one or two plain sentences; a superseded one is deleted, and where two conflict the newer wins. The verdict (rule 2) names any older SPEC row a requirement supersedes, and its pull request edits or deletes that row.

A rule may stop a topic or a page for five reasons only, the five `block` rows of `docs/SPEC.md` §0 (owner, 2026-11-23): a duplicate of a live or planned page; not a buyer's search for what the business sells; a claim no stored source supports; harm (the law, a platform's terms, or the customer's no); a spend or volume cap. Each reason is checked once, where the pipeline needs it; every other rule is a ranking weight or is deleted. A sixth reason needs an owner ruling, and an incident fix never adds one. An issue or pull request that adds or changes a check that can stop a topic or a page names, under Conditions, the reason it enforces and the one check it extends. `blockRules` in `scripts/budgets.json` is 5 for §0 and 0 elsewhere, and `scripts/hygiene.mjs` fails any other count. `bytes` there caps the size of `docs/SPEC.md` and `.claude/agents`; each figure only goes down.

### 2. The queue

The queue is the wave table in #2513, which holds the queue and the day's grouped findings and states no rule. Labels decide order, with `urgent` and `now` before everything else; `Post Launch` is not started (owner 2026-11-06 and 2026-11-09; D5's held performance issues are now Post Launch, except #2478, which is un-parked). The GitHub milestone is not a queue.

**One outcome.** An issue states one outcome a stranger can do afterwards, the cause, what it deletes, the SPEC rows the pull request replaces, and how it is proved. Related findings are that one issue, not a set. A finding is logged, not filed. Once a day the coordinator groups the day's findings by cause in one comment on #2513. Only the one outcome that most helps the stranger becomes an issue. The rest wait. Do not file an audit. Do not open an issue, a worktree, or a session for work that already has a worktree or a pull request. A change to what a page says, how a topic ranks, or which claim passes is tested on ReachKit's own site (owner, 2026-12-31). Conditions and their proofs live in the issue and close with it. SPEC changes only when an outcome changes. The coordinator session takes a requirement whole. The session that decides does not also implement. It reads the requirement against the application as it is live now, and the issue states in full what changes, what follows from it, and what it depends on. It writes the issue or issues and lines them up. Once the change is live it checks the whole requirement against production, and that it still serves `README.md` and SPEC §0. Where this page is silent, the most logical answer for the stranger decides (owner, 2027-01-02). After a change is live, one reading judges it against the outcome sentence on its issue: reached, short, or worse. Short or worse allows one sharpen of that same path, and other paths continue. After that sharpen is read, the path is free.

### 3. Space and the one loop

One issue, one worktree, one pull request. The coordinator session delegates: each issue goes to an agent in its own tab. How that agent does the work is its own choice; it may start subagents or a group of agents. The one outcome, the gates, the spend rule and the box limits of this page hold for all of them (owner, 2027-01-02). The coordinator's loop is its handover file and its watcher in `/root/ops/reachkit/coordinator/` (owner, 2026-11-08, 2026-11-22 and 2027-01-02). It starts the next eligible issue from #2513's queue, starts `release-qa` on a green `risk:*` pull request and `ux-designer` on a built UI pull request, and removes merged worktrees; it reads #2513 and does not copy its dependencies.

Anything written for the owner is a few short sentences: the result, the decision needed, and the evidence (owner, 2026-12-20).

A session is started with `space.sh reachkit <issue> [role]` in the Herdr workspace `reachkit`, one tab per issue. The engineer works in `/root/projects/reachkit/.wt/issue-<N>`, branched from `origin/main`, and stops at one pull request or one comment. The checkout at `/root/projects/reachkit` stays on `main`. A worktree is removed when its pull request merges. The agent roles are the files in `.claude/agents/`. A decision is the coordinator's. These roles are not started: copywriter, seo-master, commercialization, customer-success, growth-marketing, architect, strategist (owner, 2026-12-20). engineer, release-qa, daily-check, product-manager, and ux-designer remain. The coordinator starts an engineer for each ready issue that has no worktree, while `free -m` available stays at or above 2,500 MB and nothing on the box is running a typecheck or a test suite. One engineer's tab per issue. Tabs edit different files. There is no fixed headcount (owner, 2026-12-28). It starts release-qa on a green risk pull request, and ux-designer for blocking defects on a built UI pull request. It does not start a session to fill free memory.

- The coordinator clears its session after each finished batch, and at the latest after the nightly deploy and after the Monday run; the next session goes on from the handover file (owner, 2027-01-02).
- A checker's tab closes once its verdict is posted, and an engineer's tab once its pull request is merged and its worktree is clean (owner, 2027-01-02).

Two agents are scheduled, both 0¢. The first is the Monday weekly review, `.claude/skills/weekly-review/`, which files no issues: its findings go to the owner in its report (owner, 2026-11-23). From Monday 4 January 2027 it may also open at most three draft pull requests a week, one cause each, for dead code, flaky tests, slow checks, bundle size and outdated docs; its report lists them, and none is marked ready, armed or merged without the approvals rule 4 asks of any pull request (owner, 2026-12-24). Agents run on Opus; the coordinator uses a stronger model only where a decision needs it (owner, 2026-12-06). The second is the daily check, `.claude/agents/daily-check.md`, read-only, run by `rk-daily-check.timer`.

### 4. Merge and deploy

| Gate | Blocks merge? |
|---|---|
| `typecheck · lint · unit` | **Yes** |
| `audit` (SPEC, code and tests agree; `scripts/hygiene.mjs`; runtime `npm audit`) | **Yes** |
| `schema · RLS` (live Postgres) | **Yes** |
| `no overflow · axe` (390 / 768 / 1280, light and dark) | **Yes**, success with a reason where no screen can change |

An ordinary pull request is opened as a draft (rule 6, Where checks run), marked ready once its gates are green, and armed then (`gh pr merge <n> --auto --squash --delete-branch`); GitHub squashes it when the four gates pass. A pull request labelled `risk:paid`, `risk:migration` or `risk:job`, or one that adds a migration, is never armed by its engineer; release QA arms it with `--match-head-commit <sha>` in the same step as its GO comment on that SHA (owner, 2026-11-08). An expand-only migration is applied by hand before the deploy whose code reads it (`docs/RUNBOOK.md` §9), by the coordinator after the owner's OK, which is batched and never asked as a blocking question at night (owner, 2026-11-21 and 2026-11-27). A reviewed pull request merges at any hour; the one guard is no production deploy between 07:30 and 08:30 UTC, while the publish and the daily write run (owner, 2026-11-22). `rk-deployer` ships `main` to production once per UTC day, with no dev build or dev check in front (owner, 2026-11-25), then runs the production check, which is the PASS; the coordinator may hand-deploy after a reviewed merge, one deploy per night's merges (`docs/RUNBOOK.md` §1). Release QA returns PASS or FAIL only for a migration, a job, a paid path or a red check. Roll forward only.

`scripts/hygiene.mjs` runs inside `audit`, and nightly and on `rk-hygiene.timer` it opens or comments on one `[hygiene]` issue when it is red. A file over 600 lines or a folder over its cap may only shrink.

### 5. Spend

0¢ by default. A paid vendor or model call needs the owner's comment on that issue naming the calls and the cap (owner, 2026-11-08, #2543). A spend line inside the existing caps on a pull request with release QA's GO needs no question and is reported afterwards in one line; a cap change, a new vendor or a new kind of paid call is always the owner's (owner, 2026-11-21). On a test site the coordinator may send a test write through the box trigger, inside its daily caps (`docs/RUNBOOK.md`; owner, 2026-11-27). Answer from stored rows and replays first; the pull request reports what was spent.

### 6. Tests

The speed-first test policy (owner, 2026-11-08):

- A test is required only for money (checkout, webhooks, the paid check, cost caps), data loss (delete, unpublish, migrations, database access rules), one duplicate-run case per production job, and one case for a bug that reached production.
- Everything else is proven in the pull request body: a free replay of stored scans, a golden diff, one case added to an existing journey, or the production check after deploy. A change to what a page says is proven by the page scorecard before and after, in place of a proof table per condition: the owner's seven questions of ReachKit's own newest written pages (owner, 2026-12-06 and 2026-12-31).
- A test may stand in for the database, the cost ledger, a vendor or the model, and for nothing else of ours. Never write a test that renders markup or checks copy, icons or styling, reads `src` or `docs` as text, or pins a ruling number.
- Test lines changed are at most a third of `src` lines changed. A pull request without money in it adds zero test lines.

**Where checks run.** The repository is public, so GitHub Actions minutes are free and unlimited, and nothing that CI can run is run on the box (owner, 2026-11-21, #3134). An engineer opens the pull request early as a draft (`gh pr create --draft`), pushes, and lets the four gates prove the change, watching them in the same turn (`gh pr checks <n> --watch`); a red gate is fixed and pushed before the engineer stops. On the box an engineer runs only eslint on the changed files and the single unit test file being edited (`npm run test:unit -- <file>`): no local typecheck, `next build`, layout suite, db suite, full unit suite or `scripts/hygiene.mjs`. `bash /root/ops/reachkit/bin/heavy.sh` is the exception path, used only while CI is down, to reproduce a failure that happens only in CI, or for release QA to check two open pull requests merged together, which no CI run sees. When the gates are green the draft is marked ready (`gh pr ready <n>`) and armed as rule 4 says. Every other page links here rather than restating this.

### 7. Owner, copy and gates

- `blocked-on-owner` is not built around. What this page, SPEC or DESIGN answers is decided, with its basis recorded on the issue. The owner is asked only for new spend or a price, a legal promise, a production write or a migration, a brand choice with no precedent, something only the owner can supply, or a gate this page reserves (owner, 2026-11-20). Anything else the pages do not answer, the session decides, records the basis on the issue in one line, and carries on; the owner reverses it in one line (owner, 2026-12-06).
- Never ship `TODO(copy)` (#759): draft the string in the voice of `src/lib/presentation/copy/keys/` and name every new or changed string in the pull request body.
- **Copy sells first** (owner, 2026-12-04). Every surface a stranger meets before paying exists to make them want to start: the landing, the report, pricing, how-it-works, the offer line, and the nurture and win-back mails. Lead with what they get. Everything said is true. A caveat, a condition, a limit or a list of what ReachKit does not do never sits in a selling position; a limit a buyer must know is said once, in the FAQ or the Terms. A line that reads as a reason not to start is a defect. The issue carries every string a visitor or customer reads, written in that decision; no second role invents one (owner, 2026-12-20).
- One standing OK needs no question and is reported afterwards in one line (owner, 2026-11-21 and 2026-12-06): a deploy that switches a reviewed job back on after release QA's GO and a measured load, watched for a day.
- Never a fifth gate.
- Agents at once: one decision session, and one engineer per ready issue that has no worktree, while available memory stays at or above 2,500 MB and no typecheck or test suite is running on the box. There is no fixed headcount. A free tab is not a reason to start a session (owner, 2026-12-28).

### 8. UX review before a UI build

- An issue that adds a new screen or flow a person sees gets a **ux-designer** review before an engineer builds it; one that only alters wording or an existing component does not, and the verdict says which (owner, 2026-12-06).
- A screen only the owner can see (for example `/app/free-pages` and other owner-only keys and boards) needs no UX review.
- The product manager copies the ux-designer's conditions into the issue as a comment headed `UX review`. Until that comment exists the issue is not Ready.
- A pull request that changes a screen, dialog, mail, public page or customer-facing wording also gets a ux-designer read of the built change (390 and 1280, the strings as built) before merge, labelled or not; the read is a PR comment headed `UX check`, and until it exists the pull request is not armed (owner, 2026-11-20). It is one pass: the designer names blocking defects only and never asks for a test, and a non-blocking note goes to one follow-up issue. These two are the only UX checkpoints (owner, 2026-11-23).
- The pull request lists those conditions under Conditions, and its body says it meets each one with its proof.
- The automatic half is the daisyUI include-list check from #2711: it fails when `src/**/*.tsx` uses a daisyUI component that `src/ui/tailwind.css`'s `include:` leaves out. It runs inside the existing gates; it is not a fifth gate.

### Coherence

A pull request body has `Root cause`, `Change`, `Deletes`, `Conditions` and `Overlaps`; `audit` fails one missing or empty, and `none` is a real answer.

| Parent | Surface | Condition | Check |
|---|---|---|---|
| #1458 | public | A ranked URL does not 404 | tests/app/library/old-paths.test.ts |

`#1454` (scan), `#1127` (content) and `#1457` (app) have no row: the weekly review reads them, and they stay open. A pull request names any of the four parents with `Refs #n`, never Closes, and `scripts/hygiene.mjs` fails while a parent with a row here is closed.
