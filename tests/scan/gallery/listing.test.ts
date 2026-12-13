// tests/scan/gallery/listing.test.ts — issue #1069
//
// SPEC §2 Gallery lists every report: every finished free scan is listed on
// `/scans` unless removed; a removed or refused site appears in neither the
// gallery nor the landing's strip. Both read `free_scan_listing`, so this is
// that view against a live, fully migrated schema.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { psql, psqlRows } from "../../db/substrate";

const MIGRATIONS = path.resolve(
  import.meta.dirname,
  "../../../supabase/migrations",
);

function resetSchema(): void {
  psql([
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    "drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;",
  ]);
}

function raises(sql: string): boolean {
  try {
    psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
    return false;
  } catch {
    return true;
  }
}

function report(category: string | null, score: number | null): string {
  const market =
    category === null
      ? { kind: "unmeasured" }
      : { kind: "measured", value: { profile: { category } } };
  const scoreAndBand =
    score === null
      ? { kind: "unmeasured", reason: "not_attempted", at: "2026-09-20T10:00:00Z" }
      : { kind: "measured", value: { score, band: "hard-to-find" }, at: "2026-09-20T10:00:00Z" };
  return JSON.stringify({ verdict: { scoreAndBand }, market });
}

/** A finished pass as `store_current_report` writes it: a report that is not `failed` becomes the domain's current one. */
function scan(a: {
  domain: string;
  score: number | null;
  finished: string;
  tier?: string;
  status?: string;
  stopped?: string;
  category?: string | null;
}): void {
  const failed = a.status === "failed";
  const body = failed
    ? "null"
    : `'${report(a.category === undefined ? "Bike repair" : a.category, a.score)}'::jsonb`;
  const flip = failed ? "" : `update scans set is_current = false where domain = '${a.domain}' and is_current;`;
  psql([
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `${flip}
     insert into scans (domain, tier, status, score, report, finished_at, stopped_reason, is_current)
     values ('${a.domain}', '${a.tier ?? "free"}', '${a.status ?? "done"}', ${a.score ?? "null"}, ${body},
             timestamptz '${a.finished}', '${a.stopped ?? "complete"}', ${!failed});`,
  ]);
}

function listing(): string[][] {
  return psqlRows(
    "select domain, company, coalesce(score::text, ''), coalesce(category, ''), has_logo from free_scan_listing order by domain;",
  );
}

beforeAll(() => {
  resetSchema();
  for (const name of readdirSync(MIGRATIONS)
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    psql(["-v", "ON_ERROR_STOP=1", "-f", path.join(MIGRATIONS, name)]);
  }
  scan({
    domain: "harbour.example",
    score: 30,
    finished: "2026-09-20T10:00:00Z",
  });
  scan({
    domain: "harbour.example",
    score: 47,
    finished: "2026-09-23T10:00:00Z",
  });
  scan({
    domain: "removed.example",
    score: 60,
    finished: "2026-09-23T10:00:00Z",
  });
  scan({
    domain: "unreadable.example",
    score: null,
    finished: "2026-09-23T10:00:00Z",
    status: "degraded",
    stopped: "site_unreadable",
    category: null,
  });
  scan({
    domain: "failed.example",
    score: null,
    finished: "2026-09-23T10:00:00Z",
    status: "failed",
    stopped: "failed",
  });
  // A free scan read 40; the weekly pass after it reads 33 and is what the report shows.
  scan({ domain: "moved.example", score: 40, finished: "2026-09-20T10:00:00Z" });
  scan({ domain: "moved.example", score: 33, finished: "2026-09-27T06:00:00Z", tier: "weekly" });
  // A scored free scan, then a deep pass a ceiling cut off before it scored.
  scan({ domain: "unscored.example", score: 52, finished: "2026-09-20T10:00:00Z" });
  scan({
    domain: "unscored.example",
    score: null,
    finished: "2026-09-26T10:00:00Z",
    tier: "deep",
    status: "degraded",
    stopped: "time_ceiling",
  });
  scan({
    domain: "cutoff.example",
    score: null,
    finished: "2026-09-22T10:00:00Z",
    status: "degraded",
    stopped: "time_ceiling",
    category: null,
  });
  psql([
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `insert into site_profiles (domain, site_name, logo_image, logo_type)
       values ('harbour.example', 'Harbour Bike Repair', '\\x89504e47'::bytea, 'image/png');
     insert into domain_blocks (domain, note) values ('removed.example', 'owner asked, 2026-09-24');`,
  ]);
});

afterAll(() => {
  resetSchema();
});

describe("free_scan_listing — what the gallery and the strip may show", () => {
  it("lists each finished free scan once, at its newest reading, under the name the site gives itself", () => {
    const rows = listing();
    expect(rows).toContainEqual([
      "harbour.example",
      "Harbour Bike Repair",
      "47",
      "Bike repair",
      "t",
    ]);
    expect(
      rows.filter(([domain]) => domain === "harbour.example"),
    ).toHaveLength(1);
  });

  it("lists a scan a ceiling cut off, without a score, under its domain", () => {
    expect(listing()).toContainEqual([
      "cutoff.example",
      "cutoff.example",
      "",
      "",
      "f",
    ]);
  });

  it("never lists a removed, an unreadable or a failed site", () => {
    const domains = listing().map(([domain]) => domain);
    expect(domains).toEqual(["cutoff.example", "harbour.example", "moved.example", "unscored.example"]);
  });

  it("states, for every card, the score of the report its address shows, including one a later scan moved", () => {
    const current = new Map(
      psqlRows("select domain, report #>> '{verdict,scoreAndBand,value,score}' from scans where is_current;").map(([domain, score]) => [domain, score === "" ? null : Number(score)]),
    );
    const cards = listing().map(([domain, , score]) => [domain, score === "" ? null : Number(score)] as const);
    expect(cards.length).toBeGreaterThan(0);
    for (const [domain, score] of cards) expect(score, domain).toBe(current.get(domain!) ?? null);
    expect(cards).toContainEqual(["moved.example", 33]);
  });

  it("states no score, never 0 and never the free scan's, where the scan the report shows reached none", () => {
    expect(listing()).toContainEqual(["unscored.example", "unscored.example", "", "Bike repair", "f"]);
  });

  it("reads its category from the stored column, never by unpacking a report", () => {
    const [definition] = psqlRows(
      "select regexp_replace(pg_get_viewdef('free_scan_listing'::regclass), '\\s+', ' ', 'g');",
    ).flat();
    expect(definition).toContain("listing_category");
    expect(definition).not.toContain("report #>>");
  });

  it("stores the category the report holds, on every kind of report", () => {
    const old =
      "nullif(btrim(report #>> '{market,value,profile,category}'), '')";
    const blank = (category: string) =>
      `'${JSON.stringify({ verdict: { scoreAndBand: { kind: "unmeasured" } }, market: { kind: "measured", value: { profile: { category } } } })}'::jsonb`;
    psql([
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `insert into scans (domain, tier, status, report) values
         ('blank.example', 'free', 'running', ${blank("")}),
         ('spaces.example', 'free', 'running', ${blank("   ")}),
         ('padded.example', 'free', 'running', ${blank("  Plumbing ")}),
         ('empty.example', 'free', 'running', null);`,
    ]);
    const rows = psqlRows(
      `select domain, coalesce(listing_category, '<null>'), coalesce(${old}, '<null>') from scans order by domain, created_at;`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(10);
    for (const [, stored, derived] of rows) expect(stored).toBe(derived);
    const byDomain = new Map(rows.map(([d, stored]) => [d, stored]));
    expect(byDomain.get("harbour.example")).toBe("Bike repair");
    expect(byDomain.get("cutoff.example")).toBe("<null>");
    expect(byDomain.get("failed.example")).toBe("<null>");
    expect(byDomain.get("blank.example")).toBe("<null>");
    expect(byDomain.get("spaces.example")).toBe("<null>");
    expect(byDomain.get("padded.example")).toBe("Plumbing");
    expect(byDomain.get("empty.example")).toBe("<null>");
  });

  it("is not readable by a visitor's role, only by the server's", () => {
    expect(
      raises(
        "begin; set local role anon; select * from free_scan_listing; commit;",
      ),
    ).toBe(true);
    expect(
      raises(
        "begin; set local role service_role; select * from free_scan_listing; commit;",
      ),
    ).toBe(false);
  });

  it("keeps a stored logo small and of a picture type it can be served as", () => {
    expect(
      raises(
        "update site_profiles set logo_type = 'text/html' where domain = 'harbour.example';",
      ),
    ).toBe(true);
    expect(
      raises(
        "update site_profiles set logo_image = decode(repeat('00', 70000), 'hex') where domain = 'harbour.example';",
      ),
    ).toBe(true);
    expect(
      raises(
        "update site_profiles set logo_type = null where domain = 'harbour.example';",
      ),
    ).toBe(true);
  });

  it("the full-logo backfill keeps a logo beside the mark without touching its bytes, and a second run writes nothing", () => {
    const where = "from site_profiles where domain = 'harbour.example';";
    const mark = (): string[][] => psqlRows(`select encode(logo_image, 'hex'), logo_type, coalesce(logo_source, '') ${where}`);
    const before = mark();
    const dir = mkdtempSync(path.join(tmpdir(), "full-logo-"));
    const rows = path.join(dir, "rows.json");
    const svg = '<svg viewBox="0 0 40 10"><title>Harbour</title><rect width="40" height="10"/></svg>';
    writeFileSync(rows, JSON.stringify([{ domain: "harbour.example", site_name: "Harbour Bike Repair", html: `<header><a href="/">${svg}</a></header>` }]));
    const out = path.join(dir, "sql");
    execFileSync("node", [path.resolve(MIGRATIONS, "../../scripts/backfill-full-logo.mjs"), "--rows", rows, "--sql", out]);
    const apply = (): void => readdirSync(out).sort().forEach((file) => psql(["-v", "ON_ERROR_STOP=1", "-f", path.join(out, file)]));
    apply();
    const once = psqlRows(`select xmin, logo_full_tone ${where}`);
    apply();
    expect(mark()).toEqual(before);
    expect(once[0]?.[1]).toBe("dark");
    expect(psqlRows(`select xmin, logo_full_tone ${where}`)).toEqual(once);
  }, 60_000);
});
