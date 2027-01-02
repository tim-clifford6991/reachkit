# Process

Delivered means a stranger goes from landing to the free page, pays, sets up, and sees a page live on their own domain, with real copy, unaided. Merged is not delivered.

This page and `docs/SPEC.md` are the only rules. An owner ruling counts once it is written in one of them. Where both are silent, choose what helps the stranger most, say so on the issue in one line, and go on.

## Current

### 1. Rules and rulings

A ruling edits its one row in `docs/SPEC.md` in the pull request that needs it. The newer ruling wins and the old one is deleted.
Only the five `block` rows of SPEC §0 may stop a topic or a page, each checked in one place. A sixth needs the owner.

### 2. The queue

The coordinator reads a requirement against the live application and writes it as an issue: one outcome, its cause, what it deletes, the SPEC rows it replaces, and how it is proved.
The order of work is the coordinator's newest order comment on #2513. `urgent` goes first; `Post Launch` waits.
Other findings go in one comment a day on #2513.
Once live, the change is read once against its outcome: reached, short or worse. Short or worse gets one more try.

### 3. Space and the one loop

One issue, one worktree, one pull request. The coordinator delegates; the agent chooses how to work and may start subagents.
Start an agent with `space.sh reachkit <issue> [role]`. It works in `.wt/issue-<N>`; the main checkout stays on `main`. Keep 2,500 MB of memory free.

### 4. Merge and deploy

Four gates block a merge: `typecheck · lint · unit`, `audit`, `schema · RLS`, `no overflow · axe`. There is no fifth.
Green means merge, with one exception: a paid path, a job or a migration first needs release QA's GO on that commit.
`rk-deployer` ships `main` once a day, after 00:00 UTC, and checks production. A deploy by hand is the owner's call. None runs between 07:30 and 08:30 UTC. Roll forward only.
`scripts/hygiene.mjs` runs inside `audit`; when `main` is red it opens one `[hygiene]` issue.

### 5. Spend

0¢ by default. New spend needs the owner's yes, with the calls and the cap. Use stored results first. Report what was spent. Spend inside the existing caps on a change with release QA's GO, and a test write on a test site through the box trigger, need no question.

### 6. Tests

Write a test only for money, data loss, a job that runs twice, or a bug that reached production. Prove everything else in the pull request: a replay, a before and after, or the live check.
Never test copy, markup or styling, and never mock our own code beyond the database, the ledger, a vendor or the model.
**Where checks run.** GitHub Actions runs the gates. On the box run only eslint and the one test file you edit. `heavy.sh` is for when CI is down, or for release QA to check two pull requests together.

### 7. Owner, copy and gates

Only the owner decides: new spend, a cap, a vendor, a price, legal wording, a production write or migration, a brand choice without precedent, and what only they can supply. Ask in a few short sentences: result, decision, evidence. Never ask a blocking question at night; batch them.
**Copy sells first.** Before payment, lead with what the buyer gets. Everything said is true. A limit is said once, in the FAQ or the Terms. Never ship `TODO(copy)`. The pull request lists each new or changed string.

### 8. UX review

A new screen or flow gets one ux-designer read when the coordinator asks for it, before it is built or of the built change. It names blocking defects only. No other change waits for a UX read. Owner-only screens need none.

### Coherence

A pull request body has `Root cause`, `Change`, `Deletes`, `Conditions` and `Overlaps`. Name the four parents #1454, #1127, #1457 and #1458 with `Refs`, never Closes.

| Parent | Surface | Condition | Check |
|---|---|---|---|
| #1458 | public | A ranked URL does not 404 | tests/app/library/old-paths.test.ts |
