// The account purge cannot stop half way: every table referring to a table it empties is emptied first, and nothing cascades. A date's one draft and the access gate's query, and the prune of re-score runs, run on the same full schema.
import { beforeAll, expect, it, vi } from "vitest";
import { stubEnv } from "../jobs/env-fixture";
import { applyEnvFixture } from "../mail/env-fixture";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY } from "./substrate";
applyEnvFixture();
const { PURGE_ORDER } = await import("@/lib/account/lifecycle/purge");
beforeAll(() => {
  resetSchema();
  applyMigrations();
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
it("no delete cascades: a customer's rows go in the purge's own order or not at all", () => {
  expect(psqlRows("select conname from pg_constraint where contype = 'f' and confdeltype = 'c' and connamespace = 'public'::regnamespace;")).toEqual([]);
});
it("a deleted customer's kept contact: no customer session reaches it, and it holds these four fields alone", () => {
  const value = (sql: string): string | undefined => psqlRows(sql)[0]?.[0];
  expect(value("select relrowsecurity from pg_class where relname = 'churned_contacts';")).toBe("t");
  expect(value("select count(*) from pg_policies where tablename = 'churned_contacts';")).toBe("0");
  for (const role of ["anon", "authenticated"]) {
    for (const privilege of ["select", "insert", "update", "delete"]) expect(value(`select has_table_privilege('${role}', 'churned_contacts', '${privilege}');`)).toBe("f");
  }
  expect(value("select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_name = 'churned_contacts';")).toBe("churned_at,email,name,reason");
});
it("a sealed sign-in link is out of every customer session's reach, its own account's too", () => {
  const value = (sql: string): string | undefined => psqlRows(sql)[0]?.[0];
  expect([value("select relrowsecurity from pg_class where oid = 'public.signin_links'::regclass;"), value("select count(*) from pg_policies where tablename = 'signin_links';")]).toEqual(["t", "0"]);
  for (const role of ["anon", "authenticated"]) {
    for (const privilege of ["select", "insert", "update", "delete", "truncate", "references", "trigger"]) expect(value(`select has_table_privilege('${role}', 'signin_links', '${privilege}');`)).toBe("f");
  }
  for (const privilege of ["select", "insert", "update", "delete"]) expect(value(`select has_table_privilege('service_role', 'signin_links', '${privilege}');`)).toBe("t");
  expect(value("select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'users' and column_name like 'signin_link%';")).toBe("0");
});
it("a date holds one draft whatever its state, dateless drafts are no duplicates, and a grounded passage is written once", () => {
  const add = (sql: string): string => psqlRows(`${sql} returning id;`)[0]![0]!;
  const user = add("insert into users (email, plan_status) values ('one-a-date@example.com', 'active')");
  const site = add(`insert into sites (user_id, domain) values ('${user}', 'one-a-date.example')`);
  const scan = add("insert into scans (domain, tier, status) values ('one-a-date.example', 'free', 'done')");
  const draft = (ref: string, state: string, date: string): string => {
    const topic = add(`insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, fit_band, effort, evidence, acceptance, status) values ('${site}', '${scan}', 'answer_page', 'write', 'query ${ref}', '${ref}', 'slug-${ref}', 'winnable', 0.50, '{"family":"write"}', '{"check":"${ref}"}', 'open')`);
    return add(`insert into drafts (opportunity_id, site_id, state, title, scheduled_for, grounded_fact) values ('${topic}', '${site}', '${state}', 't', ${date}, '{"passage":"One.","url":"https://a.example"}')`);
  };
  const first = draft("a", "skipped", "'2026-12-24'");
  expect(() => draft("b", "generating", "'2026-12-24'")).toThrow(/drafts_one_per_site_per_date/);
  draft("c", "generating", "null");
  draft("d", "generating", "null");
  expect(() => psql(["-v", "ON_ERROR_STOP=1", "-c", `update drafts set grounded_fact = '{"passage":"Two.","url":"https://a.example"}' where id = '${first}';`])).toThrow();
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
    const counted = cases.filter(([, access]) => access).length;
    expect(await payingSitesAt(new Date())).toBe(counted);
    // A test site has access and is never counted; the owner's own site, marked the same way, still is.
    const [[owner], [paying]] = [cases[0]!, cases.at(-1)!];
    psql(["-v", "ON_ERROR_STOP=1", "-c", `update sites set is_test = true where id in ('${owner}', '${paying}');`]);
    expect([await hasActiveAccess(paying), await payingSitesAt(new Date())]).toEqual([true, counted - 1]);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
it("the daily prune of re-score runs keeps the newest, one not finished, the guard's count and the deployed derivation's, however old", async () => {
  psql(["-v", "ON_ERROR_STOP=1", "-c", `insert into rescore_runs (summary, requested_at, finished_at, derivation, scans_unreadable) values ${[
    ["deployed", 90, "here", 0], ["gone", 80, "old", 0], ["unfinished", 70, "old", null], ["counted", 60, "old", 0], ["gone too", 50, "old", null], ["newest", 40, "old", null],
  ].map(([name, days, derivation, unreadable]) => `('${name}', now() - interval '${days} days', ${name === "unfinished" ? "null" : "now()"}, '${derivation}', ${unreadable})`).join(", ")};`, "-c", "notify pgrst, 'reload schema';"]);
  const left = () => psqlRows("select summary from rescore_runs order by summary;").flat();
  stubEnv(false);
  vi.stubEnv("SUPABASE_URL", REST_URL);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY);
  vi.stubGlobal("fetch", loopbackFetch);
  try {
    const { rescoreRunsPrune } = await import("@/lib/scan/derivation");
    await rescoreRunsPrune(new Date(), "here", false);
    expect(left()).toHaveLength(6);
    await vi.waitFor(() => rescoreRunsPrune(new Date(), "here", true), { timeout: 10_000, interval: 250 });
    expect(left()).toEqual(["counted", "deployed", "newest", "unfinished"]);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
