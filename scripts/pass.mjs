#!/usr/bin/env node
// scripts/pass.mjs — `npm run pass`. SPEC §6 (owner, D64, 2026-10-07, issue
// 1301): a stored pass is checked again without anyone pressing Measure.
//
// # Usage
//
//   npm run pass -- --site reachkit.app --replay <scanId>
//   npm run pass -- --site reachkit.app --replay <scanId> --live --cap-cents 30 --env-file ../../.env.local
//   npm run pass -- --site reachkit.app --replay <scanId> --keep      # leave the local database up
//
// `--replay <scanId>` takes a pass exported to `scripts/pass/snapshot/` (its
// first eight characters are enough) and runs the pass's own steps over it:
// which top-ten domains it sizes, the rival conclusion, the prompts that
// follow the rivals, the topics and their prune, and the health checks. It
// prints the rivals, the reads, the cost, the checks, the topics and the 25
// prompts, and exits 0 only when the acceptance list holds.
//
// # What it runs against
//
// The repository's own local database (`scripts/db-substrate/`), rebuilt
// from `supabase/migrations` and loaded with the snapshot, so every query
// the pass makes is the real one. Production is never contacted: the run
// holds no production key, and `--replay` holds no vendor key either. A
// vendor or model call the stored pass made is answered from its `fetches`
// row; one it did not make is refused, listed with what it would have cost,
// and left unmeasured — a replay costs 0¢.
//
// `--live` lets those refused calls through instead, on the keys in
// `--env-file`, until `--cap-cents` (default 30) is spent. Each paid call is
// written to the box's spend log (D57). The pass's own stages before its
// report — reading the site, asking the searches and the prompts — are not
// run in either mode: their results are the stored report.
//
// One database per worktree: a replay rebuilds it, so do not run one beside
// `vitest --project db` or the layout sweep in the same worktree.
import path from "node:path";
import process from "node:process";
import { bindings, loadTs, substrateDown, substrateUp } from "./local-run.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = argv.indexOf(name);
  return at === -1 || at + 1 >= argv.length ? fallback : argv[at + 1];
};

async function main() {
  const site = flag("--site", null);
  const scan = flag("--replay", null);
  if (site === null || scan === null) {
    throw new Error("Usage: npm run pass -- --site <domain> --replay <scanId> [--live --cap-cents <n> --env-file <path>] [--keep]");
  }
  const live = argv.includes("--live");
  bindings(live ? path.resolve(ROOT, flag("--env-file", ".env.local")) : null);
  substrateUp(ROOT);
  try {
    const { module: run, close } = await loadTs(ROOT, "/scripts/pass/run.ts");
    try {
      return await run.main({ root: ROOT, site, scan, live, capCents: Number(flag("--cap-cents", "30")) });
    } finally {
      await close();
    }
  } finally {
    if (!argv.includes("--keep")) substrateDown(ROOT);
  }
}

main().then(
  (code) => process.exit(code ?? 0),
  (error) => {
    console.error(String(error?.stack ?? error?.message ?? error));
    process.exit(1);
  }
);
