#!/usr/bin/env node
// scripts/writing-test.mjs — five live articles against two new ways of writing them, unpublished.
//
//   node scripts/writing-test.mjs --out <dir> --stub              the whole run on made-up answers, 0¢
//   node scripts/writing-test.mjs --out <dir> --env-file <file>   the paid run, never past --cap-cents (500 at most)
//
// `<dir>` holds `snapshot.json` (the site's export, as `scripts/page/run.ts` reads one) and `live/<slug>.html`, today's
// articles. The run stops once after the drafts, for the planted faults (`plants.json`), and goes on when asked again:
// `--until research` stops before anything is written. `ledger.jsonl` and `calls/` keep what was spent and answered, so
// nothing is bought twice. Only the model's and the search vendor's keys are read from the env file, and any other outgoing write is refused.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createServer } from "vite";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const KEYS = ["ANTHROPIC_API_KEY", "DATAFORSEO_LOGIN", "DATAFORSEO_PASSWORD"];
const NOWHERE = "http://127.0.0.1:9";

const stub = argv.includes("--stub"), out = flag("--out", null), capCents = Number(flag("--cap-cents", "500"));
if (out === null || !(capCents > 0 && capCents <= 500)) throw new Error("Usage: node scripts/writing-test.mjs --out <dir> (--stub | --env-file <file>) [--cap-cents <1 to 500>]");

// The product's modules ask for every binding at load: all but the two vendors' point nowhere.
Object.assign(process.env, {
  SUPABASE_URL: NOWHERE, NEXT_PUBLIC_APP_URL: NOWHERE, HOSTED_EDGE_CNAME_TARGET: "none.invalid", MAIL_FROM: "none@example.invalid", OWNER_EMAILS: "none@example.invalid", KILL_SWITCH: "false", IP_HASH_SALT: "x".repeat(32),
  ...Object.fromEntries(["SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PRICE_ID", "STRIPE_LIST_PRICE_ID", "RESEND_API_KEY", ...KEYS].map((name) => [name, "none"])),
});
if (!stub) {
  const file = path.resolve(flag("--env-file", ".env.local"));
  for (const line of existsSync(file) ? readFileSync(file, "utf8").split("\n") : []) {
    const match = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match !== null && KEYS.includes(match[1])) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  for (const name of KEYS) if (process.env[name] === "none" || process.env[name].startsWith("PENDING")) throw new Error(`${name} is not set in ${file}.`);
}

const measuredText = path.join(ROOT, "scripts/page/measured-text.ts");
const server = await createServer({
  configFile: false,
  root: ROOT,
  appType: "custom",
  logLevel: "error",
  server: { middlewareMode: true, hmr: false, watch: null },
  resolve: { alias: [{ find: "@/lib/measure/text", replacement: measuredText }, { find: /^\.\/site-store$/, replacement: measuredText }, { find: /^@\//, replacement: `${path.join(ROOT, "src")}/` }] },
});
let code = 1;
try {
  const { main } = await server.ssrLoadModule("/scripts/writing-test/run.ts");
  code = await main({ root: ROOT, out: path.resolve(out), capCents, stub, until: flag("--until", null) });
} catch (error) {
  console.error(error);
} finally {
  await server.close();
}
process.exit(code);
