// `ops_events`, against a live database: service_role writes and counts it, and no customer's session reaches it.
//
// A `db`-project suite (`scripts/live-schema-tests.mjs`), run against `scripts/db-substrate/` in CI's `schema · RLS` gate.
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { SETTINGS_READS_SQL } from "../../scripts/daily-check/settings-reads.mjs";
import { applyEnvFixture } from "../mail/env-fixture";
import { REST_URL, SERVICE_ROLE_KEY, loopbackFetch, psql, psqlRows } from "./substrate";

// Local, not `../stores`: that file would pull every store it mocks into the database job's reach.
let auth: Partial<import("@/lib/account/identity/auth").IdentityAuth> = {};
vi.mock(import("@/lib/account/identity/auth"), async (original) => ({ ...(await original()), identityAuth: () => auth as import("@/lib/account/identity/auth").IdentityAuth }));

const MIGRATIONS = path.resolve(import.meta.dirname, "../../supabase/migrations");
const APPLIED = readdirSync(MIGRATIONS).filter((file) => file.endsWith(".sql")).sort();

function run(sql: string): void {
  psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
}

function value(sql: string): string | undefined {
  return psqlRows(sql)[0]?.[0];
}

function resetSchema(): void {
  run("drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role;");
}

let events: typeof import("@/lib/ops/events");
let trigger: typeof import("@/lib/ops/trigger");
const SITE = "00000000-0000-4000-8000-0000000000b0";
const DOMAIN = "test-one.example.com";

beforeAll(async () => {
  applyEnvFixture();
  process.env.SUPABASE_URL = REST_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;
  globalThis.fetch = loopbackFetch as unknown as typeof fetch;
  events = await import("@/lib/ops/events");
  trigger = await import("@/lib/ops/trigger");
  resetSchema();
  // Supabase's own default, so the purge reaches every table as it does in production.
  run("alter default privileges in schema public grant all on tables to service_role;");
  for (const file of APPLIED) psql(["-v", "ON_ERROR_STOP=1", "-f", path.join(MIGRATIONS, file)]);
  run("NOTIFY pgrst, 'reload schema';");
  execFileSync("sleep", ["0.3"]); // PostgREST's schema-cache reload is async.
});

afterAll(() => {
  resetSchema();
});

describe("ops_events — the daily check's count of failed Settings reads", () => {
  it("service_role writes rows and the daily check's query counts them per read over 24 h and 7 d", () => {
    run(`set role service_role;
      insert into ops_events (kind, read, site_id, code) values
        ('settings_read_failed', 'pages', gen_random_uuid(), 'timeout'),
        ('settings_read_failed', 'pages', null, 'timeout'),
        ('settings_read_failed', 'billing', null, 'Error');
      insert into ops_events (at, kind, read, code) values
        (now() - interval '3 days', 'settings_read_failed', 'billing', 'timeout'),
        (now() - interval '8 days', 'settings_read_failed', 'billing', 'timeout');
      reset role;`);
    expect(psqlRows(SETTINGS_READS_SQL)).toEqual([
      ["pages", "2", "2"],
      ["billing", "1", "2"],
    ]);
  });

  it("refuses a code longer than 40 characters, so no message or stack is stored", () => {
    expect(() => run(`insert into ops_events (kind, read, code) values ('settings_read_failed', 'pages', repeat('x', 41));`)).toThrow();
  });

  it("no customer's session reaches it; only service_role holds a grant", () => {
    expect(value("select relrowsecurity from pg_class where relname = 'ops_events';")).toBe("t");
    expect(value("select count(*) from pg_policies where tablename = 'ops_events';")).toBe("0");
    for (const role of ["anon", "authenticated"]) {
      for (const privilege of ["select", "insert", "update", "delete"]) {
        expect(value(`select has_table_privilege('${role}', 'ops_events', '${privilege}');`)).toBe("f");
      }
      expect(value(`select has_any_column_privilege('${role}', 'ops_events', 'update');`)).toBe("f");
    }
    for (const column of ["read", "at"]) expect(value(`select has_column_privilege('service_role', 'ops_events', '${column}', 'update');`)).toBe("t");
  });

  it("a claim holds once per site and key, whatever date it is read for and however two runs race, through the service client", async () => {
    const [site, other] = [psqlRows("select gen_random_uuid();")[0]![0]!, psqlRows("select gen_random_uuid();")[0]![0]!];
    const claim = (siteId: string, key: string, read: string) => events.claimOpsEvent("week_recommitted", siteId, key, read);
    expect(await claim(site, "2026-11-02", "2026-11-09")).toBe(true);
    expect(await claim(site, "2026-11-02", "2026-11-06")).toBe(false);
    expect(await claim(other, "2026-11-02", "2026-11-06")).toBe(true);
    expect(await claim(site, "2026-11-09", "2026-11-10")).toBe(true);
    await events.releaseOpsEvent("week_recommitted", site, "2026-11-09");
    expect(await claim(site, "2026-11-09", "2026-11-10")).toBe(true);
    expect(value(`select count(*) from ops_events where kind = 'week_recommitted' and site_id = '${site}';`)).toBe("2");
    const raced = psqlRows("select gen_random_uuid();")[0]![0]!, rows = () => value(`select count(*) from ops_events where site_id = '${raced}';`);
    expect([(await Promise.all([claim(raced, "k", "a"), claim(raced, "k", "b")])).filter(Boolean).length, rows()]).toEqual([1, "1"]);
    await events.replaceOpsEvent("week_recommitted", raced, "k", "new");
    expect([rows(), value(`select read from ops_events where site_id = '${raced}';`)]).toEqual(["1", "new"]);
  });
});

describe("the box trigger: its own secret, the owner's daily caps, one send per claimed key", () => {
  const sent: string[] = [];
  const call = (body: object, secret: string | undefined, authorization = "Bearer s") =>
    trigger.boxTrigger({ authorization, secret, read: async () => JSON.stringify({ domain: DOMAIN, ...body }), now: new Date("2026-11-10T12:00:00Z"), send: async (_job, out) => void sent.push(...out.map((e) => e.key)) });
  const claims = () => value("select count(*) from ops_events where kind = 'box_trigger';");

  it("an unset or a wrong secret answers 401, claims nothing and sends nothing", async () => {
    run(`insert into users (email, plan_status) values ('owner@example.com', 'active'), ('customer@example.com', 'active');
      insert into sites (id, user_id, domain, timezone, is_test) select '${SITE}', id, '${DOMAIN}', 'UTC', false from users where email = 'owner@example.com';
      insert into sites (user_id, domain, timezone) select id, 'customer.example.com', 'UTC' from users where email = 'customer@example.com';`);
    expect((await call({ kind: "test" }, undefined)).status).toBe(401);
    expect((await call({ kind: "test" }, "s", "Bearer t")).status).toBe(401);
    expect([claims(), sent.length]).toEqual(["0", 0]);
  });

  it("a domain that is not a test site answers 409, claims nothing and sends nothing", async () => {
    for (const domain of ["customer.example.com", "unknown.example.com"]) expect(await call({ kind: "test", domain }, "s")).toMatchObject({ status: 409, body: { error: "not_a_test_site" } });
    expect([claims(), sent.length]).toEqual(["0", 0]);
  });

  it("with seven test writes claimed, two concurrent calls send one more and the ninth answers 429; a repeat of a held claim is refused, so its key is sent once", async () => {
    const write = () => call({ kind: "test", date: "2026-11-12" }, "s");
    for (let i = 0; i < 7; i++) expect((await write()).status).toBe(202);
    const pair = await Promise.all([write(), write()]);
    expect([pair.filter((answer) => answer.status === 202).length, sent.length, new Set(sent).size]).toEqual([1, 8, 8]);
    expect(await write()).toMatchObject({ status: 429, body: { kind: "test", count: 8, cap: 8 } });
    expect(value(`set role service_role; select box_trigger_claim('${SITE}', 'test:2026-11-12:1', '{}', '2026-11-11T12:00:00Z', 8);`)).toBe("held");
    expect(sent.filter((key) => key === `draft:${SITE}:2026-11-12:test:1`)).toHaveLength(1);
  });
});

describe("the box trigger adds a test site", () => {
  it("refuses a customer's domain with nothing written; two concurrent calls leave one account, one site and one send", async () => {
    const sent: string[] = [], USER = "00000000-0000-4000-8000-0000000000c1";
    auth = { ensureUser: async () => ({ ok: true, userId: USER }) };
    const call = (domain: string) => trigger.boxTrigger({ authorization: "Bearer s", secret: "s", read: async () => JSON.stringify({ kind: "site", domain, country: "GB", zone: "Europe/London" }), now: new Date("2026-11-10T12:00:00Z"), send: async (_job, out) => void sent.push(...out.map((e) => e.key)) });
    expect(await call("customer.example.com")).toMatchObject({ status: 409, body: { error: "not_a_test_site" } });
    expect([value(`select count(*) from users where id = '${USER}';`), sent.length]).toEqual(["0", 0]);
    await Promise.all([call("new.example.com"), call("new.example.com")]);
    expect([value(`select count(*) from users where id = '${USER}';`), value("select count(*) from sites where domain = 'new.example.com' and is_test;"), sent]).toEqual(["1", "1", [`first:${value("select id from sites where domain = 'new.example.com';")}`]]);
  });

  it("forgets a test site through the purge, and refuses the owner's site and a customer's with nothing deleted; the account holds no other site", async () => {
    const gone: string[] = [], USER = "00000000-0000-4000-8000-0000000000c1", rows = () => [Number(value("select count(*) from users;")), Number(value("select count(*) from sites;"))];
    auth = { deleteUser: async (id: string) => (gone.push(id), { ok: true }) };
    const forget = (domain: string) => trigger.boxTrigger({ authorization: "Bearer s", secret: "s", read: async () => JSON.stringify({ kind: "forget", domain }), now: new Date("2026-11-10T12:00:00Z"), send: async () => {} });
    // One site an account (`sites_one_per_user`), so the purge reaches no site but the test site checked.
    expect(() => run(`insert into sites (user_id, domain) values ('${USER}', 'held.example.com');`)).toThrow(/sites_one_per_user/);
    const before = rows();
    expect([await forget(DOMAIN), await forget("customer.example.com")]).toMatchObject([{ status: 409, body: { error: "owner_site" } }, { status: 409, body: { error: "not_a_test_site" } }]);
    expect([rows(), gone]).toEqual([before, []]);
    expect(await forget("new.example.com")).toMatchObject({ status: 200 });
    expect([value(`select count(*) from users where id = '${USER}';`), value("select count(*) from sites where domain = 'new.example.com';"), rows(), gone]).toEqual(["0", "0", [before[0]! - 1, before[1]! - 1], [USER]]);
  });
});

describe("the test sites' shared day", () => {
  it("a test write starts only while its whole budget fits the shared 1,000¢ and leaves the product's day a page; one started at the product's last allowed moment still leaves the morning page DRAFT_C", async () => {
    const [{ CAPS, RUN_MAX_C }, { dayRefused }, { writeTestDraft }, daily] = await Promise.all([import("@/lib/config/constants"), import("@/lib/ops/test-site"), import("@/lib/generate/test-draft"), import("@/lib/costs/daily")]);
    const [two, third, now] = ["00000000-0000-4000-8000-0000000000b2", "00000000-0000-4000-8000-0000000000b3", new Date()];
    const spend = (site: string, cents: number) => run(`with s as (insert into scans (site_id, domain, tier, status) values ('${site}', 'x.example.com', 'weekly', 'done') returning id)
      insert into fetches (scan_id, source, cache_key, policy_version, cost_cents, reserved_cents, payload) select id, 'vendor', 'k', 1, ${cents}, ${cents}, '{}'::jsonb from s;`);
    run(`with u as (insert into users (id, email, plan_status) select v.id::uuid, v.id || '@example.com', 'active' from (values ('${two}'), ('${third}')) v(id) returning id) insert into sites (id, user_id, domain, is_test) select id, id, id || '.example.com', true from u;`);
    const shared = async () => (await Promise.all(value("select string_agg(id::text, ' ') from sites where is_test;")!.split(" ").map((id) => daily.readSiteDaySpendCents(id, now)))).reduce<number>((sum, cents) => sum + cents!, 0);
    // One paying site, as with reachkit.app alone: the product's day is 1,100¢, and it binds before the test day.
    daily.registerPayingSiteCounter(async () => 1);
    const ceiling = await daily.readDayCeilingCents(now);
    spend(SITE, ceiling - RUN_MAX_C.write - CAPS.DRAFT_C - (await daily.readDaySpendCents(now))!);
    expect([daily.siteCeilingReached(CAPS.DAILY_SITE_C), await dayRefused(third, now, RUN_MAX_C.write)]).toEqual([true, false]);
    // That run spends its whole budget, and the morning page still finds a full page in the product's day.
    spend(third, RUN_MAX_C.write);
    expect(ceiling - (await daily.readDaySpendCents(now))!).toBeGreaterThanOrEqual(CAPS.DRAFT_C);
    // A product day wide enough that only the test day refuses: a write starts at 750¢ shared and not one cent later.
    daily.registerPayingSiteCounter(async () => 20);
    spend(two, CAPS.TEST_DAY_C - RUN_MAX_C.write - (await shared()));
    expect(await dayRefused(third, now, RUN_MAX_C.write)).toBe(false);
    spend(two, 1);
    expect(await writeTestDraft({ siteId: third, publishDate: "2026-12-06", key: "k", now, step: (_name, body) => body() })).toEqual({ outcome: "spend_ceiling", draftId: null });
    expect(value(`select read::jsonb->>'cents' from ops_events where kind = 'draft_test' and site_id = '${third}';`)).toBe("0");
    daily.registerPayingSiteCounter(null);
  });
});

// The production build of the live demo failed here: ReachKit's own site under the demo's nil user.
it("the live demo's settings make no read keyed on its user, so neither notify nor card is unread and the month is counted", async () => {
  const [settings, { readsLanded }] = await Promise.all([import("@/app/(account)/app/settings/provider"), import("@/app/(account)/app/settings/model")]);
  const site = "00000000-0000-4000-8000-0000000000d1";
  run(`with u as (insert into users (email, plan_status) values ('demo-owner@example.org', 'active') returning id) insert into sites (id, user_id, domain, timezone) select '${site}', id, 'bakery.example.org', 'UTC' from u;`);
  const nil = "00000000-0000-0000-0000-000000000000";
  vi.doMock("@/lib/account/identity/session", async (original) => ({ ...(await original<typeof import("@/lib/account/identity/session")>()), pageAccount: async () => ({ userId: nil, site: { id: site, user_id: nil, domain: "bakery.example.org", created_at: new Date().toISOString(), timezone: "UTC", setup_completed_at: null } }) }));
  expect(readsLanded(await settings.readSettings(), "notify", "card").notifications.filter((row) => row.kind === "draft-ready" && row.on)).toEqual([]);
  expect((await settings.readMonthGot()).got).not.toBeNull();
  vi.doUnmock("@/lib/account/identity/session");
});

// A `_` in an address was a wildcard: a payer's stamp stopped another person's mails, and a sign-in could find their account.
it("a purchase stamps its own report's leads and its payer's, and no `_` or `%` reaches another person's lead, account or address", async () => {
  const [{ supabaseAccountStore }, { supabaseIdentityStore }] = await Promise.all([import("@/lib/account/store"), import("@/lib/account/identity/store")]);
  const scan = (n: number) => `00000000-0000-4000-8000-0000000000c${n}`;
  run(`insert into scans (id, domain, tier, status) select ('00000000-0000-4000-8000-0000000000c' || n)::uuid, 'x.example', 'free', 'done' from generate_series(1, 5) n;
    insert into leads (scan_id, email, domain) values ('${scan(1)}', 'Same@cafe.example', 'x.example'), ('${scan(2)}', 'scanner@plumber.example', 'x.example'), ('${scan(3)}', 'SCANNER@plumber.example', 'x.example'), ('${scan(4)}', 'a_b@bakery.example', 'x.example'), ('${scan(5)}', 'axb@bakery.example', 'x.example');
    insert into users (email, plan_status) values ('axb@bakery.example', 'active');`);
  const store = supabaseAccountStore();
  const at = new Date();
  expect(await store.stampLeadConverted({ email: "same@cafe.example", scanId: scan(1) }, at)).toEqual({ ok: true, stamped: 1 });
  expect(await store.stampLeadConverted({ email: "payer@saas.example", scanId: scan(2) }, at)).toEqual({ ok: true, stamped: 2 });
  expect(await store.stampLeadConverted({ email: "a_b@bakery.example", scanId: null }, at)).toEqual({ ok: true, stamped: 1 });
  expect(psqlRows("select email from leads where converted_at is null;")).toEqual([["axb@bakery.example"]]);
  for (const [address, found] of [["a_b@bakery.example", false], ["a%b@bakery.example", false], ["AxB@bakery.example", true]] as const) {
    expect(((await store.accountByEmail(address)) as { account: unknown }).account !== null).toBe(found);
    expect(await supabaseIdentityStore().addressTaken(address, { userId: "asking", lapsedAt: at })).toMatchObject({ ok: true, taken: found });
  }
});
