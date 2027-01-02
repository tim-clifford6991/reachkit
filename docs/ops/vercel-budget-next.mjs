#!/usr/bin/env node
// Warns when the team's on-demand spend passes 50, 75 and 100 per cent of its budget: one [ops] issue a level, each
// billing cycle. It changes no Vercel setting: the amount and the pause are the owner's. `rk-vercel-budget.timer` runs it hourly.
// BUDGET_DRY='{"spend":61,"amount":80,"pause":false,"levels":[50]}' stands in for the read and the state, and prints the issue.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const SCOPE = "team_lFEcKlyuKD5risdEnak7iRIm";
const STATE = "/root/ops/reachkit/state/vercel-budget-next.json";
const LEVELS = [50, 75, 100];
const DRY = process.env.BUDGET_DRY ? JSON.parse(process.env.BUDGET_DRY) : null;

const log = (line) => console.log(`${new Date().toISOString()} ${line}`);
const once = () =>
  execFileSync("vercel", ["budgets", "inspect", "--format", "json", "--scope", SCOPE, "--non-interactive"], { encoding: "utf8" });

// Vercel can refuse one call while the CLI's login is renewed: ask once more after 20 s. A second refusal fails the unit.
function inspect() {
  try {
    return once();
  } catch (error) {
    log(`refused once, asking again: ${String(error.stderr || error.message).trim().split("\n").pop().slice(0, 160)}`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000);
    return once();
  }
}

function read() {
  if (DRY) return DRY;
  const raw = inspect();
  const { spend, budget } = JSON.parse(raw.slice(raw.indexOf("{")));
  return { spend: Number(spend?.currentSpend), amount: Number(budget?.amount), pause: budget?.pause === true };
}

function warnedLevels() {
  if (DRY) return DRY.levels ?? [];
  try {
    return JSON.parse(readFileSync(STATE, "utf8")).levels ?? [];
  } catch {
    return [];
  }
}

const { spend, amount, pause } = read();
if (!Number.isFinite(spend) || !(amount > 0)) {
  log("the spend or the budget could not be read");
  process.exit(2);
}

const reached = LEVELS.filter((level) => spend >= (amount * level) / 100);
// Spend falls only when a cycle starts, so a level it is under again may warn again.
let levels = warnedLevels().filter((level) => reached.includes(level));
if (reached.some((level) => !levels.includes(level))) {
  const title = `[ops] Vercel on-demand budget at ${Math.max(...reached)}%`;
  const body = [
    `On-demand spend is $${spend.toFixed(2)} of the $${amount} budget (${Math.floor((spend / amount) * 100)}%).`,
    pause
      ? "**The pause is on: at 100% every customer's website stops.** Turn it off in Vercel: Settings, Billing, Spend Management."
      : "The pause is off: every website stays up, and spend goes on past the budget.",
    "",
    "`npm run costs` on the box shows requests, transfer and CPU; `docs/RUNBOOK.md` §8, *Limits*, says what to raise.",
  ].join("\n");
  const args = ["issue", "create", "--repo", "tim-clifford6991/reachkit", "--title", title, "--body", body];
  try {
    if (DRY) console.log(`DRY gh ${args.join(" ")}`);
    else execFileSync("gh", args, { encoding: "utf8" });
    levels = reached;
    log(`warned: ${title}`);
  } catch (error) {
    log(`not warned, tried again next hour: ${String(error.message).slice(0, 200)}`);
  }
}
if (!DRY) writeFileSync(STATE, `${JSON.stringify({ spend, amount, pause, levels, at: new Date().toISOString() })}\n`);
log(`spend=${spend} amount=${amount} pause=${pause} warned=${levels.join(",") || "none"}`);
