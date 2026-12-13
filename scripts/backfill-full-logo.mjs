#!/usr/bin/env node
// scripts/backfill-full-logo.mjs — keeps the full brand logo of each listed site that has none yet, read off its
// stored home document with the capture the free scan uses. 0¢: no vendor, no model, no database key; it reads an
// export and prints SQL that sets only the `logo_full_*` columns, never the mark's.
//
// # Usage
//
//   node scripts/backfill-full-logo.mjs                            # prints the select
//   node scripts/backfill-full-logo.mjs --rows rows.json           # dry run: per site, kept with tone, or why not
//   node scripts/backfill-full-logo.mjs --rows rows.json --sql     # prints the guarded updates
//
// This box's Node has no type stripping, so the repo's own Vite loads the TypeScript, as `scripts/reslug.mjs` does.
import { readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { createServer } from "vite";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const argv = process.argv.slice(2);

// The newest home read is picked by id first, so only its payload is detoasted, once per listed domain.
const SELECT = [
  "select l.domain, p.site_name, coalesce(h.payload ->> 'html', h.payload -> 0 ->> 'html') as html",
  "  from free_scan_listing l",
  "  join site_profiles p on p.domain = l.domain and p.logo_full_image is null",
  "  cross join lateral (",
  "    select f.id from fetches f",
  "     where f.source = 'egress.safeFetch' and f.cache_key = 'https://' || l.domain || '/'",
  "       and f.created_at > now() - interval '30 days'",
  "     order by f.created_at desc limit 1",
  "  ) n",
  "  join fetches h on h.id = n.id",
  " order by l.domain;",
].join("\n");

// The egress layer logs each read to stdout; stdout carries only this script's table or SQL.
const print = console.log;
console.log = (...args) => console.error(...args);

const quoted = (text) => `'${text.replaceAll("'", "''")}'`;

async function main() {
  const at = argv.indexOf("--rows");
  if (at === -1 || at + 1 >= argv.length) {
    print(SELECT);
    return 0;
  }
  const rows = JSON.parse(readFileSync(argv[at + 1], "utf8"));
  if (!Array.isArray(rows)) throw new Error("--rows is a JSON array of the rows the select returned.");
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
    const judged = [];
    for (const row of rows) {
      const html = typeof row.html === "string" ? row.html : "";
      const verdict =
        html === ""
          ? { kept: null, reason: "no stored home document" }
          : await captureFullLogo({ html, homeUrl: `https://${row.domain}/`, company: row.site_name ?? row.domain, domain: row.domain });
      judged.push({ domain: row.domain, verdict });
    }
    const kept = judged.filter(({ verdict }) => verdict?.kept);
    if (!argv.includes("--sql")) {
      for (const { domain, verdict } of judged) {
        print([domain, verdict?.kept ? "kept" : "not kept", verdict?.reason ?? "unread in time", verdict?.kept?.tone ?? ""].join(" · "));
      }
      print(`rows read: ${rows.length}\nwould keep: ${kept.length}`);
      return 0;
    }
    // Guarded on the full logo's absence, so a second run writes nothing and a pass that kept one since is never overwritten.
    print("set statement_timeout = '5s';");
    for (let i = 0; i < kept.length; i += 100) {
      print("begin;");
      for (const { domain, verdict } of kept.slice(i, i + 100)) {
        const logo = verdict.kept;
        print(
          `update site_profiles set logo_full_image = decode('${logo.bytes.toString("hex")}', 'hex'), logo_full_type = ${quoted(logo.type)}, ` +
            `logo_full_source = ${quoted(logo.source)}, logo_full_tone = ${quoted(logo.tone)} where domain = ${quoted(domain)} and logo_full_image is null;`,
        );
      }
      print("commit;");
    }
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
