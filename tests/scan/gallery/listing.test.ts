// `free_scan_listing`, which the gallery and the landing's strip read, against a live, fully migrated schema.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyMigrations, psql, psqlRows, resetSchema } from "../../db/substrate";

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
  applyMigrations();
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
});
