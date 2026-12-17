// The account purge cannot stop half way: every table referring to a table it empties is emptied first. The access gate's query runs on the same full schema.
import { readdirSync } from "node:fs";
import path from "node:path";
import { beforeAll, expect, it, vi } from "vitest";
import { stubEnv } from "../jobs/env-fixture";
import { applyEnvFixture } from "../mail/env-fixture";
import { loopbackFetch, psql, psqlRows, REST_URL, SERVICE_ROLE_KEY } from "./substrate";
applyEnvFixture();
const { PURGE_ORDER } = await import("@/lib/account/lifecycle/purge");
const MIGRATIONS = path.resolve(import.meta.dirname, "../../supabase/migrations");
beforeAll(() => {
  psql(["-c", "drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;"]);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) psql(["-v", "ON_ERROR_STOP=1", "-f", path.join(MIGRATIONS, file)]);
});
it("every table referring to a purged table is purged before it", () => {
  const at = (table = ""): number => PURGE_ORDER.findIndex((step) => step.table === table);
  const exempt = [
    // The free report a site was bought from belongs to no site, so the purge never deletes that scan.
    "sites_provisioned_from_scan_id_fkey",
    // The purge clears the links from scans outside the account; its own scans go in one statement by site.
    "scans_supersedes_scan_id_fkey", "scans_remeasure_of_fkey",
    // A merge names a page of the same site, and one statement deletes all of a site's pages.
    "publications_merged_into_fkey",
  ];
  const refs = psqlRows(`select conrelid::regclass::text, confrelid::regclass::text from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and conname not in ('${exempt.join("','")}');`);
  expect(refs.filter(([child, parent]) => at(parent) >= 0 && !(at(child) >= 0 && at(child) < at(parent)))).toEqual([]);
});
it("the access gate: the owner's account has access with its term over, a customer's in the same state has none, and the day's count agrees", async () => {
  psql(["-v", "ON_ERROR_STOP=1", "-c", "notify pgrst, 'reload schema';"]);
  const seed = (email: string, status: string, through: string, deleted = "null"): string => {
    const sql = `insert into users (email, plan_status, paid_through, deleted_at) values ('${email}', '${status}', now() + interval '${through}', ${deleted}) returning id;`;
    return psqlRows(`insert into sites (user_id, domain) values ('${psqlRows(sql)[0]![0]!}', 'example.com') returning id;`)[0]![0]!;
  };
  const cases: readonly [site: string, access: boolean][] = [
    [seed("The_Owner@example.com", "canceled", "-1 day"), true],
    [seed("second+owner@example.com", "past_due", "1 day"), true],
    [seed("gone@example.com", "canceled", "-1 day", "now()"), false],
    [seed("theXowner@example.com", "canceled", "-1 day"), false],
    [seed("founder@bakery.example", "canceled", "-1 day"), false],
    [seed("unpaid@bakery.example", "past_due", "1 day"), false],
    [seed("cancelled@bakery.example", "canceled", "1 day"), true],
    [seed("paying@saas.example", "active", "1 day"), true],
  ];

  stubEnv(false);
  vi.stubEnv("SUPABASE_URL", REST_URL);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY);
  vi.stubEnv("OWNER_EMAILS", "the_owner@example.com,second+owner@example.com,gone@example.com");
  vi.stubGlobal("fetch", loopbackFetch);
  try {
    const { accessCause, hasActiveAccess, payingSitesAt } = await import("@/lib/account/billing/gate");
    await vi.waitFor(async () => expect(await accessCause(cases[0]![0])).not.toBe("unreadable"), { timeout: 10_000, interval: 250 });
    for (const [index, [site, access]] of cases.entries()) expect(await hasActiveAccess(site), `case ${index}`).toBe(access);
    expect(await payingSitesAt(new Date())).toBe(cases.filter(([, access]) => access).length);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
