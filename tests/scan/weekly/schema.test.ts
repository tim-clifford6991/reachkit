// tests/scan/weekly/schema.test.ts — BUILD §11, REQ-065 c1 (issue #41)
//
// `scans.week_start` and the partial unique index that makes a second
// measurement of one site's week unrepresentable.
//
// **Promoted to a live-schema suite (issue #78, via #6).** This file used
// to assert the migration's *text* and record a hand-run transcript in the
// PR body, because `vitest.config.ts`'s `LIVE_SCHEMA_TESTS` — both the `db`
// project's `include` and the `node` project's `exclude` — was an owner
// file a feature PR could not add a row to. Issue #6 owns that file and
// adds the row: the same claims a person typed at `psql` are the
// assertions below, run every time CI runs.
//
// The behaviour that rests on the index — a second claim resolving to
// `already_measured` rather than a second measurement — is asserted
// against the module in `run.test.ts`, with the violation planted at the
// seam. This file is about the constraint itself.
//
// **Run this file with `--no-file-parallelism`** alongside the rest of the
// `db` project — every file in it resets and rebuilds the same physical
// `public` schema.
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { topicOf } from "../../../src/lib/db/topics";
import type { StoryOutcome } from "../../../src/lib/scan/weekly/market-changes";
import {
  REST_URL,
  psql,
  psqlRows,
  signJwt,
  loopbackFetch,
} from "../../db/substrate";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const MIGRATION_NAME = "20260906120000_scans_weekly.sql";
const MIGRATIONS = path.join(REPO_ROOT, "supabase/migrations");
const BASELINE_MIGRATION = path.join(MIGRATIONS, "00000000000001_baseline.sql");
const FLIP_MIGRATION = path.join(MIGRATIONS, "20260905120000_scans_current_flip.sql");
const FREEPATH_MIGRATION = path.join(MIGRATIONS, "00000000000005_scans_freepath.sql");
const CURRENT_MIGRATION = path.join(MIGRATIONS, "20260904110000_scans_current.sql");
const VERDICT_MIGRATION = path.join(MIGRATIONS, "20260904100000_scans_verdict.sql");
const WEEKLY_MIGRATION = path.join(MIGRATIONS, MIGRATION_NAME);
// The selection below reads two more columns than the index does:
// `sites.timezone` (whose Monday it is) and `users.paid_through` (ADR-050's
// gate). Both are applied so the whole four-predicate selection can run,
// not just the index it rests on.
const TIMEZONE_MIGRATION = path.join(MIGRATIONS, "00000000000004_sites_timezone_column.sql");
const SUBSCRIPTION_MIGRATION = path.join(MIGRATIONS, "20260906120000_users_subscription_columns.sql");
// The week's market changes are claimed on their own row; its policy reads `users.deleted_at`, which the RLS migration adds.
const RLS_MIGRATION = path.join(MIGRATIONS, "00000000000002_rls.sql");
const MARKET_MIGRATION = path.join(MIGRATIONS, "20261122200000_scans_market_changes.sql");
const OPS_MIGRATION = path.join(MIGRATIONS, "20261103150000_jobs_ops_events.sql");

/** One tuple-only row per line, `|`-separated columns — easy to split. */
/** Runs `sql` and returns whether it raised (never throws itself). */
function raises(sql: string): boolean {
  try {
    psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
    return false;
  } catch {
    return true;
  }
}

function resetSchema(): void {
  psql([
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    "drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;",
  ]);
}

let SITE_ID = "";

beforeAll(() => {
  resetSchema();
  // The flip migration replaces `store_current_report`, so the migrations
  // it is built on come with it; `week_start` is the last thing applied.
  for (const file of [
    BASELINE_MIGRATION,
    RLS_MIGRATION,
    TIMEZONE_MIGRATION,
    SUBSCRIPTION_MIGRATION,
    FREEPATH_MIGRATION,
    CURRENT_MIGRATION,
    VERDICT_MIGRATION,
    FLIP_MIGRATION,
    WEEKLY_MIGRATION,
    MARKET_MIGRATION,
    OPS_MIGRATION,
  ]) {
    psql(["-v", "ON_ERROR_STOP=1", "-f", file]);
  }
  const [user] = psqlRows(
    `insert into users (email, plan_status) values ('weekly@example.com', 'active') returning id;`
  );
  const [site] = psqlRows(
    `insert into sites (user_id, domain) values ('${user?.[0]}', 'weekly.example.com') returning id;`
  );
  SITE_ID = site?.[0] ?? "";
  if (!SITE_ID) throw new Error("fixture site insert returned no id");
});

afterAll(() => {
  resetSchema();
});

/** A claim, the shape the weekly runner writes: site, tier, week. */
function claim(opts: { tier: string; weekStart?: string | null; siteId?: string | null }): boolean {
  const { tier, weekStart = null, siteId = SITE_ID } = opts;
  return raises(
    `insert into scans (site_id, domain, tier, status, week_start) values (` +
      `${siteId === null ? "null" : `'${siteId}'`}, 'weekly.example.com', '${tier}', 'running', ` +
      `${weekStart === null ? "null" : `'${weekStart}'`});`
  );
}

describe("the week a scan belongs to is a calendar date on the row", () => {
  it("`week_start` is a `date`, never a timestamp", () => {
    const [row] = psqlRows(
      `select data_type from information_schema.columns where table_schema = 'public' and table_name = 'scans' and column_name = 'week_start';`
    );
    expect(row).toEqual(["date"]);
  });

  it("is nullable — a free scan has no site and no week, and a deep pass is not a week's measurement", () => {
    const [row] = psqlRows(
      `select is_nullable from information_schema.columns where table_schema = 'public' and table_name = 'scans' and column_name = 'week_start';`
    );
    expect(row).toEqual(["YES"]);
    expect(claim({ tier: "free", siteId: null })).toBe(false);
    expect(claim({ tier: "deep" })).toBe(false);
  });

  it("carries no default: a week is computed in the site's own zone, never by the server's clock", () => {
    const [row] = psqlRows(
      `select coalesce(column_default, 'no default') from information_schema.columns where table_schema = 'public' and table_name = 'scans' and column_name = 'week_start';`
    );
    expect(row).toEqual(["no default"]);
  });
});

describe("the index, not the schedule, is what makes it once a week (ADR-060)", () => {
  it("is unique over the pair, and partial on the weekly tier", () => {
    const [row] = psqlRows(
      `select indexdef from pg_indexes where schemaname = 'public' and indexname = 'scans_one_weekly_per_site_week';`
    );
    expect(row?.[0]).toMatch(
      /CREATE UNIQUE INDEX scans_one_weekly_per_site_week ON public\.scans USING btree \(site_id, week_start\) WHERE \(tier = 'weekly'::text\)/
    );
  });

  it("a second weekly claim for one site's week is refused, and the following week is not", () => {
    expect(claim({ tier: "weekly", weekStart: "2026-09-07" })).toBe(false);
    expect(claim({ tier: "weekly", weekStart: "2026-09-07" })).toBe(true);
    expect(claim({ tier: "weekly", weekStart: "2026-09-14" })).toBe(false);
    // A second run of the week's market changes finds its row and buys no second news search.
    const market = `insert into market_changes (site_id, week_start, scan_id) select site_id, week_start, id from scans where tier = 'weekly' and week_start = '2026-09-07';`;
    expect(raises(market)).toBe(false);
    expect(raises(market)).toBe(true);
    psql(["-c", "delete from market_changes;"]);
  });

  it("scopes to weekly, so a domain may still be scanned freely as often as §6.4 allows", () => {
    expect(claim({ tier: "free", siteId: null, weekStart: null })).toBe(false);
    expect(claim({ tier: "free", siteId: null, weekStart: null })).toBe(false);
    expect(claim({ tier: "deep", weekStart: "2026-09-07" })).toBe(false);
    expect(claim({ tier: "deep", weekStart: "2026-09-07" })).toBe(false);
  });

  it("adds no second index on week_start alone — every read of it is keyed by the site", () => {
    const onWeekStart = psqlRows(
      `select indexname from pg_indexes where schemaname = 'public' and tablename = 'scans' and indexdef like '%week_start%';`
    ).map(([name]) => name);
    expect(onWeekStart).toEqual(["scans_one_weekly_per_site_week"]);
  });
});

describe("the week is written once and never recomputed", () => {
  it("the migration adds no writer of its own — the claim insert is the only one", () => {
    const touching = psqlRows(
      `select tgname from pg_trigger t where t.tgrelid = 'public.scans'::regclass and not t.tgisinternal ` +
        `and pg_get_triggerdef(t.oid) like '%week_start%';`
    );
    expect(touching).toEqual([]);
  });

  it("the report-storing function does not touch week_start, so storing a report cannot move a week", () => {
    // Asked as a boolean rather than as the body itself: `prosrc` spans
    // lines and carries `|`, which `psqlRows` splits on.
    const [row] = psqlRows(
      `select count(*), bool_or(p.prosrc like '%week_start%') from pg_proc p ` +
        `join pg_namespace n on n.oid = p.pronamespace ` +
        `where n.nspname = 'public' and p.proname = 'store_current_report';`
    );
    expect(row).toEqual(["1", "f"]);
  });
});

describe("the file is named for the topic that owns it", () => {
  it("resolves to the `scans` topic and to exactly one owner", () => {
    expect(topicOf(MIGRATION_NAME)).toEqual({ token: "scans", owner: "BP-012" });
  });
});

// ── The selection, through the gate billing registers (issue #180) ─────────
//
// The four predicates `dueSites` applies, run against the live schema: a
// stated zone, the site-local Monday hour, no row for the week it is in,
// and **active access**. The fourth is ADR-050's, asked of billing's gate. The
// gate reaches `users.paid_through` through `sites.user_id`, which is why
// this suite applies the subscription columns above; nothing here writes a
// second expression of "active".
//
// **`fetch` is replaced with a loopback-only stand-in**, exactly as
// `tests/db/rls.test.ts` documents: `tests/setup.ts` refuses the real
// globals process-wide, `db()`/`dbAdmin()` take no `fetch` hook, and the
// regex is what keeps this from becoming a general network allowance.

function keyFor(role: string): string {
  return signJwt({ role, iss: "supabase", exp: Math.floor(Date.now() / 1000) + 3600 });
}

const ENV_FIXTURE: Record<string, string> = {
  REST_URL,
  SUPABASE_ANON_KEY: keyFor("anon"),
  SUPABASE_SERVICE_ROLE_KEY: keyFor("service_role"),
  STRIPE_SECRET_KEY: "sk_test_fixture",
  STRIPE_WEBHOOK_SECRET: "whsec_fixture",
  STRIPE_PRICE_ID: "price_fixture",
  STRIPE_LIST_PRICE_ID: "price_list_fixture",
  RESEND_API_KEY: "re_fixture",
  MAIL_FROM: "hello@reachkit.example",
  DATAFORSEO_LOGIN: "dfs-login-fixture",
  DATAFORSEO_PASSWORD: "dfs-password-fixture",
  ANTHROPIC_API_KEY: "sk-ant-fixture",
  IP_HASH_SALT: "salt-fixture-salt-fixture-salt-fixture",
  KILL_SWITCH: "false",
  OWNER_EMAILS: "owner@example.com",
  NEXT_PUBLIC_APP_URL: "https://app.example.com",
  HOSTED_EDGE_CNAME_TARGET: "content.example.com",
};

/** A Monday at 06:00 in the site's own zone — `isWeeklyDue`'s hour. */
const MONDAY_0600_UTC = new Date("2026-08-31T06:00:00.000Z");
const ZONE = "UTC";

describe("ADR-050 · issue #180 — the weekly selection decides who pays, through billing's gate", () => {
  let dueSites: (typeof import("../../../src/lib/scan/weekly"))["dueSites"];

  beforeAll(async () => {
    for (const [key, value] of Object.entries(ENV_FIXTURE)) process.env[key] = value;
    globalThis.fetch = loopbackFetch as unknown as typeof fetch;
    // Imported after `process.env` is populated: `env.ts` parses at module
    // load, so `@/lib/db` cannot be reached before the bindings exist.
    ({ dueSites } = await import("../../../src/lib/scan/weekly"));
  });

  /** One site with a stated zone, whose owner's access runs to `paidThrough`. */
  function givenSite(name: string, paidThrough: string): string {
    const [user] = psqlRows(
      `insert into users (email, plan_status, paid_through) values ('${name}@example.com', 'active', '${paidThrough}') returning id;`
    );
    const [site] = psqlRows(
      `insert into sites (user_id, domain, timezone) values ('${user?.[0]}', '${name}.example.com', '${ZONE}') returning id;`
    );
    return site?.[0] ?? "";
  }

  function clearRows(): void {
    psql(["-v", "ON_ERROR_STOP=1", "-c", "delete from scans; delete from sites; delete from users;"]);
  }

  it("selects a paying site and refuses one whose access has ended", async () => {
    clearRows();
    const paying = givenSite("paying", "2026-12-31T00:00:00Z");
    givenSite("ended", "2026-01-01T00:00:00Z");
    const due = await dueSites(MONDAY_0600_UTC);
    expect(due.map((site) => site.siteId)).toEqual([paying]);
    expect(due[0]).toMatchObject({ domain: "paying.example.com", zone: ZONE, weekStart: "2026-08-31" });
  });

  it("a cancelled customer inside their paid month is still selected — ADR-050 reads one column", async () => {
    clearRows();
    // `plan_status` and `cancelled_at` are on the row precisely so this
    // holds: the gate reads neither (REQ-076 c3).
    const [user] = psqlRows(
      `insert into users (email, plan_status, paid_through, cancelled_at) values ` +
        `('cancelled@example.com', 'canceled', '2026-12-31T00:00:00Z', now()) returning id;`
    );
    const [site] = psqlRows(
      `insert into sites (user_id, domain, timezone) values ('${user?.[0]}', 'cancelled.example.com', '${ZONE}') returning id;`
    );
    expect((await dueSites(MONDAY_0600_UTC)).map((s) => s.siteId)).toEqual([site?.[0]]);
  });

  it("a week already measured is not selected again, and the gate is still what decided it", async () => {
    clearRows();
    const paying = givenSite("paying", "2026-12-31T00:00:00Z");
    expect(await dueSites(MONDAY_0600_UTC)).toHaveLength(1);

    psql([
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `insert into scans (site_id, domain, tier, status, week_start) values ` +
        `('${paying}', 'paying.example.com', 'weekly', 'done', '2026-08-31');`,
    ]);
    expect(await dueSites(MONDAY_0600_UTC)).toEqual([]);
  });

  it("a site with no stated zone is never selected, whoever is paying for it", async () => {
    clearRows();
    const [user] = psqlRows(
      `insert into users (email, plan_status, paid_through) values ('nozone@example.com', 'active', '2026-12-31T00:00:00Z') returning id;`
    );
    psql([
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      `insert into sites (user_id, domain) values ('${user?.[0]}', 'nozone.example.com');`,
    ]);
    expect(await dueSites(MONDAY_0600_UTC)).toEqual([]);
  });

  it("a re-run whose news read finds nothing keeps the week's change, and its pass row holds each story's outcome", async () => {
    clearRows();
    const site = givenSite("market", "2026-12-31T00:00:00Z"), week = { siteId: site, weekStart: "2026-11-23", now: new Date("2026-11-27T08:00:00Z") };
    const scan = () => psqlRows(`insert into scans (site_id, domain, tier, status) values ('${site}', 'market.example.com', 'weekly', 'done') returning id;`)[0]![0]!;
    const [monday, rerun] = [scan(), scan()];
    // PostgREST reads the tables this suite applied only once its schema cache reloads.
    psql(["-c", "NOTIFY pgrst, 'reload schema';"]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const { claimMarketWeek } = await import("../../../src/lib/scan/weekly/store");
    const { storeWeek } = await import("../../../src/lib/scan/weekly/market-changes");
    const claims = ["a.com", "b.com"].map((host) => ({ url: `https://${host}/x`, publisher: host, publishedAt: "2026-11-24", quote: "Acme 5 ships today." }));
    const held = { title: "Acme 5 ships", names: "Acme 5", reportedOn: "2026-11-24", words: ["acme", "5", "ships"], claims };
    expect(await claimMarketWeek({ ...week, scanId: monday })).toBe(true);
    await storeWeek({ ...week, scanId: monday, now: new Date("2026-11-24T08:00:00Z") }, { changes: [held], stories: [{ title: held.title, publishers: ["a.com", "b.com"], names: "Acme 5", outcome: "change" }] });
    expect(await claimMarketWeek({ ...week, scanId: rerun })).toBe(true);
    const stories = [{ title: "Acme 5 ships", outcome: "not_our_market" }, { title: "Acme rivals", outcome: "one_source" }, { title: "Acme 6", outcome: "cap" }].map((s) => ({ ...s, publishers: ["a.com"], names: null })) as StoryOutcome[];
    expect(await storeWeek({ ...week, scanId: rerun }, { changes: [], stories: [...stories] })).toBe(1);
    const [changes] = psqlRows(`select changes from market_changes where site_id = '${site}' and week_start = '2026-11-23';`)[0]!;
    expect((JSON.parse(changes!) as { title: string; firstSeen: string }[]).map((c) => [c.title, c.firstSeen])).toEqual([["Acme 5 ships", "2026-11-24"]]);
    const [read] = psqlRows(`select read from ops_events where kind = 'market_changes_pass' and code = '${rerun}';`)[0]!;
    expect((JSON.parse(read!) as { stories: unknown[] }).stories).toEqual(stories);
    psql(["-c", "delete from market_changes; delete from ops_events;"]);
  });

  it("a story that names nothing is still the week's change, its event named by its title and its row ranked at most a fortnight's", async () => {
    clearRows();
    const site = givenSite("weak", "2026-12-31T00:00:00Z"), now = new Date("2026-11-27T00:00:00Z");
    const scanId = psqlRows(`insert into scans (site_id, domain, tier, status) values ('${site}', 'weak.example.com', 'weekly', 'done') returning id;`)[0]![0]!;
    const { storeWeek } = await import("../../../src/lib/scan/weekly/market-changes"), { readHotEvents } = await import("../../../src/lib/hot/detect");
    await (await import("../../../src/lib/scan/weekly/store")).claimMarketWeek({ siteId: site, weekStart: "2026-11-23", scanId });
    const { hotRow } = await import("../../../src/lib/hot/offer"), { timelyOf } = await import("../../../src/lib/hot/timely");
    const claims = ["a.com", "b.com"].map((host) => ({ url: `https://${host}/s`, publisher: host, publishedAt: "2026-11-24", quote: "AI answers cut clicks by 40%." }));
    const change = { title: "AI answers cut clicks by 40%, a study finds", names: null, weak: "not_named" as const, reportedOn: "2026-11-24", words: ["ai", "answers", "clicks", "study"], claims };
    await storeWeek({ siteId: site, weekStart: "2026-11-23", now, scanId }, { changes: [change], stories: [] });
    const events = await readHotEvents(site, "2026-11-27");
    expect(events.map((e) => [e.event, e.weak])).toEqual([[change.title, "not_named"]]);
    const angle = { search: "ai answers clicks", title: null, angle: null, fact: null, fit: null, changes: true, angles: [] };
    const row = hotRow({ siteId: site, scanId, language: "en", angle, event: events[0]!, reason: { ...events[0]!, detectedOn: "2026-11-27" }, now });
    expect(timelyOf({ evidence: row.evidence }, new Date("2026-11-27T00:00:00Z"))).toBe(2);
    psql(["-c", "delete from market_changes; delete from ops_events;"]);
  });
});
