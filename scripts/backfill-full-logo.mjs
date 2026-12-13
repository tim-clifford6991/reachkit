#!/usr/bin/env node
// scripts/backfill-full-logo.mjs — keeps the full brand logo of each listed site that has none yet, read live off its
// home page with the read and the capture the free scan uses. 0¢: no vendor, no model, no database key; it takes an
// export of names and writes SQL that sets only the `logo_full_*` columns, never the mark's.
//
// # Usage
//
//   node scripts/backfill-full-logo.mjs                                  # prints the select
//   node scripts/backfill-full-logo.mjs --rows rows.json                 # dry run: per site, kept with tone, or why not
//   node scripts/backfill-full-logo.mjs --rows rows.json --only a.com,b.com --limit 5
//   node scripts/backfill-full-logo.mjs --rows rows.json --sql <dir>     # writes numbered files of guarded updates
//
// This box's Node has no type stripping, so the repo's own Vite loads the TypeScript, as `scripts/reslug.mjs` does.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createServer } from "vite";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const argv = process.argv.slice(2);
const flag = (name) => {
  const at = argv.indexOf(name);
  return at === -1 || at + 1 >= argv.length ? null : argv[at + 1];
};

const SELECT =
  "select domain, site_name from free_scan_listing l join site_profiles p using (domain) where p.logo_full_image is null order by domain;";
// Half the connector's limit, so each file applies by hand in one paste.
const FILE_MAX_BYTES = 1_000_000;
const OPEN = "set statement_timeout = '5s';\nbegin;\n";
const CLOSE = "commit;\n";

// The egress layer logs each read to stdout; stdout carries only this script's table.
const print = console.log;
console.log = (...args) => console.error(...args);

const quoted = (text) => `'${text.replaceAll("'", "''")}'`;

async function main() {
  const file = flag("--rows");
  if (file === null) {
    print(SELECT);
    return 0;
  }
  let rows = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(rows)) throw new Error("--rows is a JSON array of the rows the select returned.");
  const only = flag("--only");
  if (only !== null) {
    const wanted = new Set(only.split(",").map((domain) => domain.trim()));
    rows = rows.filter((row) => wanted.has(row.domain));
  }
  const limit = flag("--limit");
  if (limit !== null) rows = rows.slice(0, Number(limit));
  const server = await createServer({
    configFile: false,
    root: ROOT,
    appType: "custom",
    logLevel: "error",
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    resolve: { alias: [{ find: /^@\//, replacement: `${path.join(ROOT, "src")}/` }] },
  });
  try {
    const { captureFullLogo } = await server.ssrLoadModule("/src/lib/site-profile/full-logo.ts");
    const { safeFetch } = await server.ssrLoadModule("/src/lib/egress/safe-fetch.ts");
    const { OWN_FETCH_OPTS } = await server.ssrLoadModule("/src/lib/measure/own-fetch.ts");
    const kept = [];
    let unread = 0;
    // One site at a time: politeness to each site outweighs speed over a couple of hundred.
    for (const row of rows) {
      const homeUrl = `https://${row.domain}/`;
      // A test row carries its page, because the egress policy refuses the loopback a test site would live on.
      const read = typeof row.html === "string" ? { ok: true, status: 200, html: row.html } : await safeFetch(homeUrl, OWN_FETCH_OPTS);
      if (!read.ok || read.status !== 200) {
        unread += 1;
        print([row.domain, "not read", read.ok ? `status ${read.status}` : `${read.reason}${read.status ? ` ${read.status}` : ""}`].join(" · "));
        continue;
      }
      const verdict = await captureFullLogo({ html: read.html, homeUrl, company: row.site_name ?? row.domain, domain: row.domain });
      const logo = verdict?.kept;
      if (logo) kept.push({ domain: row.domain, logo });
      print(
        [
          row.domain,
          ...(logo
            ? ["kept", logo.tone, logo.source.endsWith("#inline-svg") ? "inline svg" : logo.source, `${logo.bytes.length} bytes`]
            : ["not kept", verdict?.reason ?? "unread in time"]),
        ].join(" · "),
      );
    }
    print(`read ${rows.length - unread} · kept ${kept.length} · not kept ${rows.length - unread - kept.length} · not read ${unread}`);
    const dir = flag("--sql");
    if (dir === null) return 0;
    // Guarded on the full logo's absence, so a second apply writes nothing and a logo kept since is never overwritten.
    const statements = kept.map(
      ({ domain, logo }) =>
        `update site_profiles set logo_full_image = decode('${logo.bytes.toString("hex")}', 'hex'), logo_full_type = ${quoted(logo.type)}, ` +
        `logo_full_source = ${quoted(logo.source)}, logo_full_tone = ${quoted(logo.tone)} where domain = ${quoted(domain)} and logo_full_image is null;\n`,
    );
    const files = [];
    for (const statement of statements) {
      const last = files.at(-1);
      if (last && Buffer.byteLength(OPEN + last.join("") + statement + CLOSE) <= FILE_MAX_BYTES) last.push(statement);
      else files.push([statement]);
    }
    mkdirSync(dir, { recursive: true });
    files.forEach((held, i) => {
      const name = path.join(dir, `backfill-full-logo-${String(i + 1).padStart(3, "0")}.sql`);
      const text = OPEN + held.join("") + CLOSE;
      writeFileSync(name, text);
      print(`${name} · ${Buffer.byteLength(text)} bytes`);
    });
    return 0;
  } finally {
    await server.close();
  }
}

main().then(
  (code) => process.exit(code ?? 0),
  (error) => {
    console.error(String(error?.message ?? error));
    process.exit(1);
  },
);
