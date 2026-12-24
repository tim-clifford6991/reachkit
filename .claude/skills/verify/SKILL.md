---
name: verify
description: How to see a ReachKit change working end to end before calling it done or approving it - a screen, a job or a written page, a mail, or production after a deploy. Use when building or reviewing any of these.
---

# Verify a change

Look at the thing itself, not only its code. The rules are in `docs/PROCESS.md` rules 5, 6 and 8, `docs/DESIGN.md` and `docs/RUNBOOK.md`; this page says only where to look. Name what you looked at in the pull request or the `UX check`.

## A screen

The `no overflow · axe` job keeps full-page pictures of every screen it sweeps, with seeded data, at 390 and 1280, light and dark. They are kept 7 days and are there even when the sweep is red.

1. Find the run: `gh pr checks <n>`; its id is the number after `/runs/` in that job's link.
2. `gh run download <run id> -n screens -D <scratch dir>`
3. Files are `<route>-<width>px-<theme>.jpg`: `app-rivals-390px-dark.jpg`; the landing is `390px-light.jpg`. A seeded state or launch-offer arm is in the name. Read all four of each screen the change touches.
4. Read the screen's board next to them: the table in `docs/DESIGN.md` › Boards names it, and its drawing is `docs/design/boards/canvas/renders/<board>.jpg`. Where the row names a newer plate or ruling, that wins. Compare what the screen holds, never pixels.

For the screen before the change, download `screens` from the last `Nightly` run on `main` (`gh run list --workflow layout-nightly.yml`).

No artifact means the job found no path that can change a screen. A state the seed does not draw has no picture: say so, do not pass it from the code.

## A job or a written page

Replay stored data, 0¢: RUNBOOK §4 › *Checking a stored pass again*. `npm run page` and `--live` spend; rule 5 decides those.

## A mail

`npm run mail:samples` writes every kind and state to `.review/mails/`, as HTML and plain text. It sends nothing.

## Production, after a deploy

GET only: `curl -sS https://reachkit.app/<path>`. First check that the change is in the deployed commit: `/root/ops/reachkit/state/deploy-prod.sha`. Never submit a form, start a scan, or sign in as a customer.
