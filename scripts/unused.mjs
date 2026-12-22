#!/usr/bin/env node
// Fails on an unused file, export or dependency that scripts/unused-baseline.json does not list.
// The baseline only shrinks: `npm run unused -- --write` drops what is no longer unused and adds nothing.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = "scripts/unused-baseline.json";
const KINDS = { files: "file", dependencies: "dependency", devDependencies: "dependency", exports: "export", types: "type" };

function run(cmd, args) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

const knip = run("node_modules/.bin/knip", ["--reporter", "json", "--no-exit-code"]);
if (knip.status !== 0) {
  console.error(`unused: knip did not run (${knip.stderr?.trim() || knip.error?.message || knip.status})`);
  process.exit(1);
}

// { "src/a.ts": ["export foo", "type Bar"] }
const found = {};
for (const issue of JSON.parse(knip.stdout).issues) {
  const names = Object.entries(KINDS).flatMap(([key, kind]) => (issue[key] ?? []).map(({ name }) => (kind === "file" ? kind : `${kind} ${name}`)));
  if (names.length) found[issue.file] = names.sort();
}

/** What `a` lists and `b` does not, in `a`'s shape. */
function minus(a, b) {
  return Object.fromEntries(Object.entries(a).map(([file, names]) => [file, names.filter((n) => !b[file]?.includes(n))]).filter(([, names]) => names.length));
}
const flat = (list) => Object.entries(list).flatMap(([file, names]) => names.map((name) => `${file}: ${name}`));

let baseline = JSON.parse(readFileSync(path.join(ROOT, BASELINE), "utf8"));
const gone = minus(baseline, found);
if (process.argv.includes("--write")) {
  baseline = minus(baseline, gone);
  // One file a line, so two pull requests that shrink different files merge.
  writeFileSync(path.join(ROOT, BASELINE), `{\n${Object.entries(baseline).map(([file, names]) => `  ${JSON.stringify(file)}: ${JSON.stringify(names)}`).join(",\n")}\n}\n`);
} else if (Object.keys(gone).length) {
  console.log(`unused: ${flat(gone).length} baseline entries are no longer unused; drop them with npm run unused -- --write`);
}

// In CI the checkout is the merge commit, so HEAD^1 is the base it merges into.
const base = run("git", ["show", `HEAD^1:${BASELINE}`]);
const added = base.status === 0 ? flat(minus(baseline, JSON.parse(base.stdout))) : [];
const fresh = flat(minus(found, baseline));
for (const line of fresh) console.error(`unused: ${line}`);
for (const line of added) console.error(`unused: ${BASELINE} adds ${line}; it only shrinks`);
if (fresh.length) console.error("unused: delete it, or drop the export keyword where only its own file uses it.");
if (fresh.length || added.length) process.exit(1);
console.log(`unused: nothing new; ${flat(baseline).length} in the baseline`);
