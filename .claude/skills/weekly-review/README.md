# The weekly review's timer

The coordinator installs it on the box. The run is `SKILL.md`; this page is only how it is started. `docs/RUNBOOK.md` names it in one line beside `rk-hygiene.timer`:

> **The weekly review runs on Mondays** (owner, C7). `rk-weekly.timer` at 07:00 UTC, after the weekly pass, runs `/root/ops/reachkit/bin/weekly.sh`, which starts `claude -p` on this skill's `SKILL.md`, on the box's Claude subscription with read-only tools, then opens at most three upkeep drafts. Its report is `.review/weekly/<date>.md` in the main checkout; the log is `/root/ops/reachkit/log/weekly.log`.

The box runs an exact copy of `docs/ops/weekly.sh`. To install a change, copy it to `/root/ops/reachkit/bin/weekly.sh` with mode 755.

The review has no tool that writes to GitHub. The script republishes the page and, from 4 January 2027, opens the drafts. A plan is a kind from a fixed list and the paths to change. For each plan the script starts a second run in `.wt/weekly` with file tools only, then stages those paths alone, checks them, writes the title and body from a fixed text, pushes the branch and opens the draft. `--restricted` keeps every settings file and project skill out of both runs, so the tools the script names are all they have.

Every allowed command is read-only and written exactly as `SKILL.md` runs it. A prefix (`:*`) stays only where no option of that command writes a file or runs another program: `gh issue list`, `gh issue view`, `gh pr list` and `gh run list` only read, the runs call takes its date after `--jq` and that path has no write method, and `scripts/outcomes.mjs` refuses anything but two dates. A command the skill does not run is not on the list.

A dry run by hand: `bash /root/ops/reachkit/bin/weekly.sh dry-run`. It writes the report and the page, builds the drafts in the worktree, names them in the report, and changes nothing on GitHub.

`/etc/systemd/system/rk-weekly.service`:

```ini
[Unit]
Description=ReachKit weekly review
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=root
WorkingDirectory=/root/projects/reachkit
Environment=HOME=/root
Environment=PATH=/root/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/bin/env bash /root/ops/reachkit/bin/weekly.sh
StandardOutput=append:/root/ops/reachkit/log/weekly.log
StandardError=append:/root/ops/reachkit/log/weekly.log
```

`/etc/systemd/system/rk-weekly.timer`:

```ini
[Unit]
Description=ReachKit weekly review on Mondays at 07:00 UTC

[Timer]
OnCalendar=Mon *-*-* 07:00:00 UTC
Persistent=true
AccuracySec=1min
Unit=rk-weekly.service

[Install]
WantedBy=timers.target
```

Then `systemctl daemon-reload && systemctl enable --now rk-weekly.timer`.
