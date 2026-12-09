// `reportsCrossingBoundary` against a live schema: the maintenance tick's clears, and a repeated tick returns the same set.
// A `db`-project suite (`LIVE_SCHEMA_TESTS`).
import { readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { REST_URL, SERVICE_ROLE_KEY, loopbackFetch, psql } from "../db/substrate";
import "../opportunities/env";

const MIGRATIONS = path.resolve(import.meta.dirname, "../../supabase/migrations");
const NOW = new Date("2026-12-09T12:00:00.000Z");
const reset = () => psql(["-v", "ON_ERROR_STOP=1", "-c", "drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;"]);

function current(domain: string, ageMinutes: number): void {
  const at = new Date(NOW.getTime() - ageMinutes * 60_000).toISOString();
  const report = { version: 15, domain, complete: true, fromIncompleteRescan: false, market: { kind: "unmeasured" }, onPage: { kind: "unmeasured" }, ownRankedRows: [], correctionState: "none", verdict: { measuredAt: at } };
  psql(["-v", "ON_ERROR_STOP=1", "-c", `insert into scans (domain, tier, status, is_current, created_at, report) values ('${domain}', 'free', 'done', true, '${at}', '${JSON.stringify(report)}'::jsonb);`]);
}

beforeAll(async () => {
  Object.assign(process.env, { SUPABASE_URL: REST_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_ROLE_KEY });
  globalThis.fetch = loopbackFetch as unknown as typeof fetch;
  reset();
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort()) psql(["-v", "ON_ERROR_STOP=1", "-q", "-f", path.join(MIGRATIONS, file)]);
  current("crossed.example.org", 7 * 24 * 60 + 5);
  current("young.example.org", 6 * 24 * 60 + 23 * 60);
  psql(["-c", "NOTIFY pgrst, 'reload schema';"]);
  await new Promise((resolve) => setTimeout(resolve, 500));
}, 60_000);

afterAll(reset);

it("returns a report that crossed 7 days in the last two ticks, not one an hour short, and the same on a repeated tick", async () => {
  const { reportsCrossingBoundary } = await import("../../src/lib/scan/report-cache");
  expect(await reportsCrossingBoundary(NOW)).toEqual(["crossed.example.org"]);
  expect(await reportsCrossingBoundary(NOW)).toEqual(["crossed.example.org"]);
});
