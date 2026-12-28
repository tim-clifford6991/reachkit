#!/usr/bin/env node
// What a pull request changed, for `ci.yml`'s `what changed` job. Reads the
// changed paths on stdin, one per line, prints one line per path and the
// outputs, and appends the outputs to $GITHUB_OUTPUT when it is set.
//
// `code` (owner, 2026-09-24, #1053): false only when every path is under
// `docs/` or is markdown outside src/, tests/, supabase/, .github/ and
// scripts/. The list is of what may skip, so a path nobody thought of runs.
//
// `ui` (owner, 2026-10-18, #1525): true where a path can change what a screen
// renders or how the sweep measures it. False sends `no overflow · axe` to
// its reason line; the nightly run on `main` sweeps every screen anyway.
//
// `db` (owner C3, 2026-10-19): true where a path can change the migrated
// schema or the suite that asserts it. False skips `schema · RLS` at the job.
//
// `unit` (owner C1, 2026-10-19): `affected` runs the unit tests vitest's module
// graph links to the diff, plus every suite that reads the tree from disk;
// `full` runs every one, because a path below reaches tests through no import.
// The nightly run on `main` runs them all.
//
// `--related` prints what an affected unit run hands `vitest related`: the
// diff's paths, the suites that always run, every design suite, and every walker.
//
// An empty list runs everything.
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { LIVE_SCHEMA_TESTS } from "./live-schema-tests.mjs";

const UI = [
  /^src\/app\//,
  /^src\/ui\//,
  /^src\/lib\/presentation\//,
  // The src/lib modules whose output a screen puts on the page as it is: the
  // markdown, FAQ, byline and sources renderers, the hosted destination's
  // markup and JSON-LD, the templates that shape a page's body, and the mark.
  /^src\/lib\/publish\/render\//,
  /^src\/lib\/publish\/destinations\/hosted\//,
  /^src\/lib\/generate\/templates\//,
  /^src\/lib\/brand\//,
  // The React-to-HTML seam a hosted article and its 410 are served through.
  /^src\/lib\/mail\/shell\/render\.ts$/,
  /^src\/(middleware|proxy)\.ts$/,
  /\.css$/,
  /^public\//,
  /^next\.config\./,
  /^postcss\.config\./,
  /^vitest\.config\./,
  /^package(-lock)?\.json$/,
  /^tests\/ui\//,
  // The sweep itself: its setup, its data, and the job that runs it.
  /^supabase\/migrations\//,
  /^scripts\/db-substrate\//,
  /^\.github\/actions\/(deps|layout-suite|db-substrate|db-substrate-down)\//,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/ci-changes\.mjs$/,
];

const DB = [
  /^supabase\//,
  /^src\/lib\/db\//,
  /^tests\/db\//,
  /^scripts\/db-substrate\//,
  /\.sql$/,
  /^package(-lock)?\.json$/,
  /^vitest\.config\./,
  /^scripts\/live-schema-tests\.mjs$/,
  /^\.github\/workflows\//,
  /^\.github\/actions\/(deps|db-substrate)/,
  // What the live-schema suites import at run time; the test walks them.
  // The doors the test customer's walk goes through, from free scan to delete, and what stands in for its vendors.
  /^src\/(middleware|jobs\/(client|index)|app\/api\/(scan|setup)\/route)\.ts$/,
  /^src\/app\/\(hosted\)\/hosted-live\//,
  /^src\/app\/(\(public\)|api)\/first-page\//,
  // A corrected website: the save, the address it moves and what it leaves behind.
  /^src\/(app\/\(account\)\/setup\/(submit|_setup\/store)|lib\/(market\/changes\/(index|declared)|publish\/(setup\/free-host|publishable\/first)|opportunities\/leave-website))\.ts$/,
  /^src\/lib\/(test-customer\/|free-page\/|publish\/destinations\/|account\/(checkout\/(origin|session)|(identity|lifecycle)\/index|provisioning\/(provision|webhook|due-work)|stripe\/(client|mode))\.ts$|mail\/leads\/(capture|giveaway|report|store)\.ts$|market\/infer\/stored\.ts$)/,
  /^src\/lib\/(measure\/measured|scan\/(run|weekly\/(week|(cost|promise|visits)-week)))\.ts$/,
  /^tests\/(stores|mail\/leads\/send-mock|account\/(stripe-double|send-mock|identity\/fake-auth)|journeys\/harness|scan\/report\/fixtures)\.ts$/,
  /^src\/lib\/config\/((env|now|constants)\.ts$|constants\/)/,
  /^src\/lib\/opportunities\/(verdicts\/)?types\.ts$/,
  /^src\/lib\/(opportunities\/(client|row|store)|hot\/(offer|detect|timely))\.ts$/,
  /^src\/lib\/scan\/(derivation|store)\.ts$/,
  /^src\/lib\/ops\/(events|trigger|test-site)\.ts$/,
  /^src\/lib\/account\/((identity\/)?store|website)\.ts$/,
  /^scripts\/lib\/budgets\.mjs$/,
  /^src\/lib\/costs\/(index|daily|ledger)\.ts$/,
  /^src\/lib\/measure\/text-store\.ts$/,
  // The first page's steps: how the pass leaves them, and the press that closes them.
  /^src\/(lib\/scan\/deep\/(progress|notice)|app\/\(account\)\/app\/_shell\/(first-page-actions|onboarding))\.ts$/,
  /^src\/lib\/scan\/(admission|report|report-cache|free-scan-offer)\.ts$/,
  /^src\/lib\/scan\/(challenged|page-facts)\.ts$/,
  /^src\/lib\/publish\/attempt\/(unpublish|window)\.ts$/,
  /^src\/lib\/limits\//,
  /^src\/lib\/known-content\/store\.ts$/,
  /^src\/lib\/scan\/weekly\/(index|access|store|market-changes)\.ts$/,
  /^src\/lib\/generate\/test-draft\.ts$/,
  /^src\/lib\/account\/billing\/(index|gate|store)\.ts$/,
  /^src\/app\/\(account\)\/app\/(_session\/account|_overview\/business-(actions|check)|settings\/(provider|store|model))\.ts$/,
  /^src\/lib\/account\/lifecycle\/(purge|index|store)\.ts$/,
  /^src\/lib\/account\/identity\/auth\.ts$/,
  /^scripts\/daily-check\/(settings-reads|runway)\.mjs$/,
  /^scripts\/local-run\.mjs$/,
  /^tests\/ui\/layout\/seed-rows\.ts$/,
  /^tests\/(mail\/env-fixture|jobs\/env-fixture|opportunities\/env)\.ts$/,
];

const FULL_UNIT = [
  /^package(-lock)?\.json$/,
  /^vitest\.config\./,
  /^scripts\/live-schema-tests\.mjs$/,
  /^tsconfig.*\.json$/,
  /^tests\/setup/,
  // Shared by many suites: a side-effect env import, and data read from disk.
  /^tests\/generate\/env\.ts$/,
  /(^|\/)fixtures\//,
  /^\.github\/(workflows\/ci\.yml$|actions\/deps\/)/,
  /^scripts\/ci-changes\.mjs$/,
];

// Suites that reach what they check through no import and no directory walk.
const ALWAYS = ["tests/config/ci-changes.test.ts"];

// Design suites read one fixed file (theme.css, document.tsx) that no import or WALK links.
function designSuites(root) {
  const dir = path.join(root, "tests/ui/design");
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".test.ts")).sort().map((f) => `tests/ui/design/${f}`) : [];
}

const WALK = /readdirSync|globSync|readdir\(|fs\.glob/;

// Test files and helpers that read the tree from disk, so no import links them
// to the files they check. The layout suite runs in its own gate.
export function walkers(root = process.cwd()) {
  return readdirSync(path.join(root, "tests"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.[cm]?[jt]sx?$/.test(e.name))
    .map((e) => path.relative(root, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
    .filter((f) => !f.startsWith("tests/ui/layout/") && WALK.test(readFileSync(path.join(root, f), "utf8")))
    .sort();
}

export function related(paths, root = process.cwd()) {
  const files = paths.map((p) => p.trim()).filter(Boolean);
  return [...new Set([...files, ...ALWAYS, ...designSuites(root), ...walkers(root)])];
}

export function classify(paths) {
  const files = paths.map((p) => p.trim()).filter(Boolean);
  const lines = [];
  let code = files.length === 0;
  let ui = files.length === 0;
  let db = files.length === 0;
  let full = files.length === 0;
  for (const f of files) {
    const isCode = /^(src|tests|supabase|\.github|scripts)\//.test(f) || !(/^docs\//.test(f) || /\.md$/.test(f));
    const isUi = UI.some((re) => re.test(f));
    const isDb = DB.some((re) => re.test(f)) || LIVE_SCHEMA_TESTS.includes(f);
    const isFull = FULL_UNIT.some((re) => re.test(f));
    code ||= isCode;
    ui ||= isUi;
    db ||= isDb;
    full ||= isFull;
    const tags = [isCode ? "code" : "docs", isUi ? "ui" : "  ", isDb ? "db" : "  ", isFull ? "full" : "    "];
    lines.push(`${tags.join("  ")}  ${f}`);
  }
  return { code, ui, db, unit: full ? "full" : "affected", lines };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const paths = readFileSync(0, "utf8").split("\n");
  if (process.argv[2] === "--related") {
    for (const f of related(paths)) console.log(f);
  } else {
    const { lines, ...outputs } = classify(paths);
    for (const line of lines) console.log(line);
    const out = Object.entries(outputs).map(([k, v]) => `${k}=${v}\n`).join("");
    process.stdout.write(out);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, out);
  }
}
