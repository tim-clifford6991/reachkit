#!/usr/bin/env node
// scripts/panel.mjs — `npm run panel`. SPEC §0 (owner, 2026-10-07, issue
// 1304): the customer panel, a fixed set of varied real businesses run
// through a paying site's first pass. Every change to market understanding,
// the knowledge base, rivals, terms, measured searches or topics passes it,
// not only reachkit.app, before the owner is asked to measure.
//
// # Usage
//
//   npm run panel -- --env-file ../../.env.local
//   npm run panel -- --env-file ../../.env.local --sites zunicafe.com,savvycal.com
//   npm run panel -- --env-file ../../.env.local --cap-cents 60
//   npm run panel -- --env-file ../../.env.local --continue --cap-cents 300   # run the sites today's run did not reach
//   npm run panel -- --recheck --date 2026-10-07                       # judge a stored run again: 0¢, no database
//   npm run panel -- --env-file ../../.env.local --keep     # leave the local database up
//   npm run panel -- --select --days 7                      # the scorecard's read-only export query
//   npm run panel -- --score pages.json --list              # the numbered links the owner marks good or bad
//   npm run panel -- --score pages.json --env-file ../../.env.local --marks marks.txt   # the scorecard, judge up to 40¢
//   npm run panel -- --score pages.json --no-judge          # the four counted questions only: 0¢, no key
//   npm run panel -- --same-question                        # the one same-question judgement over its kept answers: 0¢
//
// `--score` is `scripts/panel/score.ts`: no database, no row written.
//
// It runs live, up to `--cap-cents` (default 100) for the whole panel, and
// writes each paid call to the box's spend log (D57). It prints each site's
// checks as pass, FAIL or review, and writes the run to
// `.review/walk/panel/<date>.json` and `<date>.md`; `--recheck` reads the kept
// runs in `scripts/panel/runs/`. It exits 0 only when every site ran and no
// check failed. `--continue` keeps the sites that date's
// run already holds and counts their spend against the cap.
//
// # What it runs against
//
// The repository's own local database (`scripts/db-substrate/`), rebuilt
// from `supabase/migrations`. Of the env file it takes the two vendors' keys
// and nothing else, so the run holds no production key: nothing is written
// to production. `scripts/panel/run.ts` says what is run and what is kept.
//
// One database per worktree: a run rebuilds it, so do not run one beside
// `vitest --project db`, the layout sweep or `npm run pass` in the same
// worktree.
import path from "node:path";
import process from "node:process";
import { bindings, loadTs, substrateDown, substrateUp, vendorKeys } from "./local-run.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = argv.indexOf(name);
  return at === -1 || at + 1 >= argv.length ? fallback : argv[at + 1];
};

async function main() {
  if (argv.includes("--select") || argv.includes("--score")) return scorecard();
  if (argv.includes("--same-question")) return sameQuestion();
  const capCents = Number(flag("--cap-cents", "100"));
  if (!(capCents > 0)) throw new Error("--cap-cents takes a number of cents above 0.");
  const date = flag("--date", new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("--date takes YYYY-MM-DD.");
  const sites = (flag("--sites", "") ?? "").split(",").map((site) => site.trim()).filter(Boolean);

  const options = { root: ROOT, sites, capCents, date, resume: argv.includes("--continue"), recheck: argv.includes("--recheck") };

  bindings(options.recheck ? null : path.resolve(ROOT, flag("--env-file", ".env.local")));
  if (!options.recheck) substrateUp(ROOT);

  const { module: run, close } = await loadTs(ROOT, "/scripts/panel/run.ts");
  try {
    return options.recheck ? run.recheck(options) : await run.main(options);
  } finally {
    await close();
    if (!options.recheck && !argv.includes("--keep")) substrateDown(ROOT);
  }
}

async function sameQuestion() {
  const live = argv.includes("--live");
  bindings(null);
  if (live) Object.assign(process.env, vendorKeys(path.resolve(ROOT, flag("--env-file", ".env.local"))));
  const { module: replay, close } = await loadTs(ROOT, "/scripts/panel/same-question.ts");
  try {
    const sites = (flag("--sites", "") ?? "").split(",").filter(Boolean);
    return await replay.main({ live, sites: sites.length > 0 ? sites : replay.SITES, capCents: Number(flag("--cap-cents", "5")), asks: Number(flag("--asks", "2")) });
  } finally {
    await close();
  }
}

async function scorecard() {
  const judge = argv.includes("--score") && !argv.includes("--no-judge") && !argv.includes("--list");
  // No database, judged or not: the hosted render it draws through names one, so it is one that reaches nothing.
  bindings(null);
  if (judge) Object.assign(process.env, vendorKeys(path.resolve(ROOT, flag("--env-file", ".env.local"))));
  // The hosted article's own render draws the page; Next's font loader runs only inside Next, and no font is drawn here.
  const fonts = { find: /^next\/font\/local$/, replacement: path.join(ROOT, "scripts/panel/font.ts") };
  const { module: score, close } = await loadTs(ROOT, "/scripts/panel/score.ts", [fonts]);
  try {
    if (argv.includes("--select")) return void console.log(score.selectSql(Number(flag("--days", "7"))));
    const capCents = Number(flag("--cap-cents", "40"));
    if (!(capCents > 0)) throw new Error("--cap-cents takes a number of cents above 0.");
    return await score.score({ file: path.resolve(flag("--score", "")), capCents, judge, marks: flag("--marks", null), list: argv.includes("--list") });
  } finally {
    await close();
  }
}

main().then(
  (code) => process.exit(code ?? 0),
  (error) => {
    console.error(String(error?.stack ?? error?.message ?? error));
    process.exit(1);
  }
);
