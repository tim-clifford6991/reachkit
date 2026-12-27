// The owner's walk with a test customer, start to delete, on the real schema with the app's own code: only the mail
// vendor, Supabase Auth and the job platform are stood in for. Any other call off this box is a purchase, and is counted.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SentMail } from "../journeys/harness";
import { applyEnvFixture } from "../mail/env-fixture";
import { acceptanceFor, writeEvidence } from "../ui/layout/seed-rows";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY } from "./substrate";

applyEnvFixture();
process.env.SUPABASE_URL = REST_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;

const { jar, queued, bought } = vi.hoisted(() => ({
  jar: new Map<string, string>(),
  queued: [] as { job: string; data: Record<string, unknown>; at: Date | null; subject: boolean }[],
  bought: [] as string[],
}));

vi.mock("next/headers", async () => (await import("../journeys/harness")).nextHeaders(jar));
vi.mock("next/cache", async () => (await import("../journeys/harness")).nextCache());
vi.mock("@/jobs/client", () => ({
  sendJobEvent: async (job: string, data: Record<string, unknown>, options: { at?: Date } = {}) => void queued.push({ job, data, at: options.at ?? null, subject: false }),
  sendSubjectEvents: async (job: string, events: { data: Record<string, unknown> }[]) => events.forEach(({ data }) => queued.push({ job, data, at: null, subject: true })),
}));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create: async () => (bought.push("anthropic"), Promise.reject(new Error("bought"))) };
  },
}));
// A page of ours is answered as a visitor's request would be: the middleware's rewrite, then the route it names.
vi.mock("@/lib/egress/safe-fetch", async (original) => ({
  ...(await original<object>()),
  safeFetch: async (url: string) => {
    const page = await served(url);
    return { ok: true, status: page.status, url, html: await page.text(), bytes: 1, readAt: new Date(), headers: Object.fromEntries(page.headers) };
  },
}));
vi.mock("@/lib/egress/robots", async () => (await import("../journeys/harness")).openRobots());

async function served(url: string): Promise<Response> {
  const [{ NextRequest }, { middleware }] = await Promise.all([import("next/server"), import("@/middleware")]);
  const through = (await middleware(new NextRequest(url)))!;
  const to = through.headers.get("x-middleware-rewrite");
  if (to === null) return new Response("", { status: 404 });
  const [, , host, hour, slug] = new URL(to).pathname.split("/");
  const { GET } = await import("@/app/(hosted)/hosted-live/[host]/[hour]/[slug]/route");
  const page = await GET(new Request(to), { params: Promise.resolve({ host: host!, hour: hour!, slug: slug! }) } as never);
  return new Response(await page.text(), { status: page.status, headers: { ...Object.fromEntries(page.headers), "x-robots-tag": through.headers.get("x-robots-tag") ?? "" } });
}

const OWN = "reachkit.app";
const inbox: SentMail[] = [];
const run = (sql: string): void => void psql(["-v", "ON_ERROR_STOP=1", "-c", sql]);
const one = (sql: string): string => psqlRows(sql)[0]![0]!;

/** Our own site with two finished weeks and eight published articles, every word of it invented. */
async function seedOwnSite(): Promise<void> {
  const [{ assembleReport }, { fullSections, VERDICT }, { measured }] = await Promise.all([import("@/lib/scan/store"), import("../scan/report/fixtures"), import("@/lib/measure/measured")]);
  const user = one("insert into users (email, plan_status, paid_through) values ('owner@example.com', 'active', now() + interval '1 year') returning id;");
  const site = one(`insert into sites (user_id, domain, timezone, setup_completed_at, setup_released_at, setup_released_reason) values ('${user}', '${OWN}', 'Europe/Berlin', now(), now(), 'completed') returning id;`);
  run(`insert into site_profiles (domain, site_name, pages_read) values ('${OWN}', 'Fixture', 12);`);
  let scan = "";
  for (const [weeksAgo, score] of [[2, 40], [1, 49]] as const) {
    const measuredAt = new Date(Date.now() - weeksAgo * 7 * 86_400_000);
    const report = assembleReport({ ...fullSections(), domain: OWN as never, tier: "weekly", verdict: { ...VERDICT, domain: OWN as never, measuredAt, scoreAndBand: measured({ score, band: "hard-to-find" }, measuredAt) } });
    scan = one(`insert into scans (site_id, domain, tier, status, score, week_start, created_at, report, cost_cents) values ('${site}', '${OWN}', 'weekly', 'done', ${score}, '${measuredAt.toISOString().slice(0, 10)}', '${measuredAt.toISOString()}', '${JSON.stringify({ ...report, stoppedReason: "complete" }).replaceAll("'", "''")}'::jsonb, 90) returning id;`);
  }
  for (let i = 0; i < 8; i += 1) {
    const topic = one(
      `insert into opportunities (site_id, scan_id, type, family, target_query, target_ref, proposed_slug, title, volume, fit_band, effort, evidence, acceptance, status, ready, unready_reason) values ('${site}', '${scan}', 'answer_page', 'write', 'onboarding tools ${i}', 'target-${i}', 'slug-${i}', 'Onboarding tools ${i}', ${100 + i}, 'winnable', 0.2, '${writeEvidence(i)}'::jsonb, '${acceptanceFor(i)}'::jsonb, 'done', true, null) returning id;`
    );
    const draft = one(
      `insert into drafts (opportunity_id, site_id, state, title, body_md, meta, hard_rules_passed, claim_check, scheduled_for) values ('${topic}', '${site}', 'published', 'Onboarding tools ${i}', 'A checklist gives each step an owner.\n\n## What to ask\n\nRead [our other guide](https://content.${OWN}/slug-1) first.', '{"metaDescription":"What to ask."}'::jsonb, true, '{"state":"passed","at":"2026-12-01T00:00:00.000Z","listHash":"our-own-list"}'::jsonb, current_date - ${i + 1}) returning id;`
    );
    run(`insert into publications (draft_id, site_id, destination, live_url, published_at, delivery_state) values ('${draft}', '${site}', 'hosted', 'https://content.${OWN}/slug-${i}', now() - interval '${i + 1} days', 'delivered');`);
  }
}

/** Every table's rows, as one hash a table. */
const everything = (): Record<string, string> => Object.fromEntries(psqlRows("select tablename from pg_tables where schemaname = 'public' order by 1;").map(([table]) => [table, one(`select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '') from ${table} t;`)]));

/** Runs what the job platform holds, as it would: each queued event by its own job, with `after` each of its steps. */
async function runJobs(after?: (step: string) => Promise<void>): Promise<void> {
  const { jobs } = await import("@/jobs");
  for (let event = queued.shift(); event !== undefined; event = queued.shift()) {
    const { job, data, subject, at } = event;
    expect(at, `${job} waits at the platform`).toBeNull(); // a delete could not take it back
    const definition = jobs.find(({ id }) => id === job)!;
    await (subject ? definition.perSubject! : definition.run)({ data, now: new Date(), step: async (name, body) => {
      const said = JSON.parse(JSON.stringify((await body()) ?? null));
      return (await after?.(name), said);
    } });
  }
}

let before: Record<string, string>;

beforeAll(async () => {
  resetSchema();
  applyMigrations();
  // The hosted project's default privileges let the service role delete from every table; a plain Postgres states none.
  for (const [table] of psqlRows("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not has_table_privilege('service_role', oid, 'delete');")) run(`grant select, delete on ${table} to service_role;`);
  run("notify pgrst, 'reload schema';");
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith("http://127.0.0.1")) bought.push(url);
    return loopbackFetch(input, init);
  });
  await (await import("../journeys/harness")).captureMail(inbox);
  await seedOwnSite();
  const { dbAdmin } = await import("@/lib/db");
  await vi.waitFor(async () => expect((await dbAdmin().from("sites").select("id")).error).toBeNull(), { timeout: 10_000, interval: 250 });
  before = everything();
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

it("walks from the free scan to the win-back mail and leaves nothing, with nothing bought and our own site untouched", async () => {
  const { startTestCustomer, nextStep, readWalk, deleteTestCustomer } = await import("@/lib/test-customer/walk");
  const [{ sendSubjectEvents }, { runScan }] = await Promise.all([import("@/jobs/client"), import("@/lib/scan/run")]);
  const walk = async () => (await readWalk(new Date()))!;
  const go = async (step: string): Promise<void> => {
    expect((await walk()).next?.step).toBe(step);
    expect(await nextStep(step, new Date(), sendSubjectEvents)).toBe(true);
  };

  // The free scan.
  const made = (await startTestCustomer())!;
  expect(await startTestCustomer()).toBeNull();
  /** While a scan runs nothing can be deleted, and a dead run frees it. */
  const held = async (waiting: string): Promise<void> => {
    expect(await walk()).toMatchObject({ waiting, next: null, runsUntil: expect.any(Date) });
    expect(await deleteTestCustomer(new Date())).toBe(false);
    expect((await readWalk(new Date(Date.now() + 4 * 3_600_000)))!.runsUntil).toBeNull();
  };
  /** Runs the queued scan and answers the steps after which Delete is open: for the account as it stands, its plan ended, and deleted in Settings. */
  const openDuring = async (midway?: (step: string) => Promise<void>): Promise<string[]> => {
    const open: string[] = [], stamp = (columns: string) => run(`update users set (cancelled_at, deleted_at) = (${columns}) where email = '${address}';`);
    await runJobs(async (step) => {
      for (const [state, columns] of [["", "null, null"], [" ended", "now(), null"], [" deleted", "null, now()"]] as const) {
        stamp(columns);
        if ((await walk()).runsUntil === null) open.push(step + state);
        else expect(await deleteTestCustomer(new Date())).toBe(false);
      }
      stamp("null, null");
      await midway?.(step);
    });
    return open;
  };
  await held("scan");
  await runScan({ ...made, tier: "free" } as never);
  expect(one(`select status || ' ' || score || ' ' || cost_cents from scans where id = '${made.scanId}';`)).toBe("done 40 0.0000");

  // No visitor can ask for its scan again, and no card is taken for it.
  const [{ POST: scanDoor }, { SiteBody }, { resolveOrigin }] = await Promise.all([import("@/app/api/scan/route"), import("@/lib/ops/test-site"), import("@/lib/account/checkout/origin")]);
  const asked = await scanDoor(new Request("https://reachkit.example/api/scan", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify({ value: made.domain }) }));
  expect(await asked.text()).toContain("no_public_suffix");
  const site = (domain: string) => SiteBody.safeParse({ kind: "site", domain, country: "DE", zone: "Europe/Berlin" }).success;
  expect([site("bakery-fixture.com"), site(made.domain)]).toEqual([true, false]);
  expect(await resolveOrigin({ kind: "report", scanId: made.scanId })).toMatchObject({ ok: false });

  // A visitor's address on the report.
  const { captureLead } = await import("@/lib/mail/leads/capture");
  const { address } = await walk();
  expect(await captureLead({ scanId: made.scanId, email: "stranger@bakery.example", network: "n" as never })).toMatchObject({ captured: false });
  expect(await captureLead({ scanId: made.scanId, email: address, network: "n" as never })).toMatchObject({ captured: true });
  await runJobs();
  await go("lead_page");
  while ((await walk()).next?.step === "lead_mail") await go("lead_mail");

  // The account, and setup through its own door.
  const { addAuthUser, fakeIdentityAuth, newFakeAuth, signedInCookie } = await import("../account/identity/fake-auth");
  const auth = newFakeAuth();
  addAuthUser(auth, { id: crypto.randomUUID(), email: address });
  (await import("../stores")).setIdentityAuth(fakeIdentityAuth(auth));
  await go("open_account");
  const userId = one(`select id from users where email = '${address}';`);
  const siteId = one(`select id from sites where user_id = '${userId}';`);
  expect(await (await import("@/lib/account/billing/gate")).payingSitesAt(new Date())).toBe(1);
  const [name, value] = signedInCookie(auth, userId).split("=") as [string, string];
  jar.set(name, value);
  for (let i = 0; i < 2 && (await walk()).next?.step === "setup_reminder"; i += 1) await go("setup_reminder");

  const { POST } = await import("@/app/api/setup/route");
  const setup = async (body: object) => {
    const answer = await POST(new Request("https://reachkit.example/api/setup", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), undefined as never);
    expect([answer.status, await answer.json()]).toEqual([200, expect.objectContaining({ ok: true })]);
  };
  // In a Monday's first hours a zone's week has not begun, and another's has.
  const timezone = (await import("@/lib/scan/weekly/week")).weekHasBegun({ at: new Date(), zone: "Europe/Berlin" }) ? "Europe/Berlin" : "Pacific/Auckland";
  const market = { category: "onboarding software", competitors: ["appcues.com"], voiceText: "Plain.", timezone };
  // It cannot be turned into a real business, nor a real customer's site into it.
  const { writeSiteMarket } = await import("@/lib/market/infer/stored");
  await expect(writeSiteMarket(siteId, { domain: "bakery.example" } as never)).rejects.toThrow();
  await expect(writeSiteMarket(one(`select id from sites where domain = '${OWN}';`), { domain: made.domain } as never)).rejects.toThrow();
  expect(await (await import("@/lib/account/identity")).beginEmailChange(userId, "stranger@bakery.example")).toMatchObject({ ok: false });
  await setup({ step: "site", domain: made.domain });
  await setup({ step: "check", ...market, lists: {} });
  // The first scan starts here, and setup is finished while it runs.
  const open = await openDuring(async (step) => {
    if (step !== "first-week-research") return;
    expect(await walk()).toMatchObject({ next: { step: "setup_reminder" }, runsUntil: expect.any(Date) });
    await setup({ domain: made.domain, ...market, destination: { kind: "hosted", label: "content" } });
    await held("first_scan");
  });
  // Before the scan has a row and once it has released the customer, never between.
  expect(open.slice(0, open.indexOf("release"))).toEqual(["site-before", "site-before ended", "site-before deleted"]);

  // An unlisted page is asked about twice, a day apart, as a customer's blocked page is.
  for (const step of ["publish", "live_check", "live_check"]) await go(step);

  // In a Monday's first hours the press is refused with the hour. Two presses at once, and a third, move the dates by one week.
  const { nextDueAfter, WEEK_MS } = await import("@/lib/scan/weekly/week");
  const begins = nextDueAfter({ at: new Date(), zone: timezone }), early = new Date(+begins - 60_000);
  expect(await readWalk(early)).toMatchObject({ waiting: "week", next: null, weekBegins: begins, runsUntil: null });
  expect(await nextStep("monday", early, sendSubjectEvents)).toBe(false);
  const opened = () => Date.parse(one(`select created_at from sites where id = '${siteId}';`)), wasOpened = opened(), press = () => nextStep("monday", new Date(), sendSubjectEvents);
  expect([...(await Promise.all([press(), press()])).sort(), await press()]).toEqual([false, true, false]);
  expect([Math.round((wasOpened - opened()) / 1000), queued.length]).toEqual([WEEK_MS / 1000, 1]);
  await held("weekly_scan");
  // Its last write is the mail it owes.
  expect((await openDuring()).filter((step) => !/^(mail-owed|hot)-/.test(step))).toEqual([]);

  // The owner's weekly figures leave it out.
  const [{ readPromiseWeek }, { readVisitsWeek }, { readCostWeek }, { mondayOf }] = await Promise.all([import("@/lib/scan/weekly/promise-week"), import("@/lib/scan/weekly/visits-week"), import("@/lib/scan/weekly/cost-week"), import("@/lib/scan/weekly/week")]);
  const week = mondayOf(new Date().toISOString().slice(0, 10));
  expect(JSON.stringify([await readPromiseWeek(week, week), await readVisitsWeek(week), await readCostWeek(week)])).not.toContain(made.domain);
  for (const step of ["monday_mail", "end_access", "winback"]) await go(step);

  const kinds = (await walk()).mails.map(({ kind }) => kind);
  expect(kinds.filter((kind) => kind !== "nurture")).toEqual(["report", "first-page", "magic-link", "setup-reminder", "setup-reminder", "account", "account", "draft-ready", "published", expect.any(String), expect.any(String), expect.any(String)]);
  expect(inbox).toHaveLength(kinds.length);
  expect(inbox.flatMap((mail) => mail.to).filter((to) => to !== address)).toEqual([]);

  // The live page: the article under the hidden address, kept from search engines, with no address of ours in it.
  const liveUrl = one(`select live_url from publications where site_id = '${siteId}';`);
  expect(liveUrl.startsWith("https://reachkit.example/test-page/")).toBe(true);
  const page = await served(liveUrl), html = await page.text();
  expect([page.status, page.headers.get("x-robots-tag")]).toEqual([200, "noindex, nofollow"]);
  expect(html).toContain("A checklist gives each step an owner.");
  expect(html).not.toContain(OWN);
  expect(new Set([...html.matchAll(/(?:href|src)="(\/[^"]*)/g)].map(([, path]) => path!.split("/")[1]))).toEqual(new Set(["test-page"]));
  expect(await deleteTestCustomer(new Date())).toBe(true);
  expect(await readWalk(new Date())).toBeNull();
  // Its account is gone, and so is its page.
  expect((await served(liveUrl)).status).toBe(404);
  // A first scan still queued at the delete finds no account and writes nothing.
  queued.push({ job: "weekly/refresh", data: { siteId, domain: made.domain, first: true }, at: null, subject: true });
  await runJobs();
  expect([queued, bought]).toEqual([[], []]);
  // The hashed counts of the lead form's limits name nobody and are swept within two days.
  expect(everything()).toEqual({ ...before, rate_limits: expect.any(String) });
}, 240_000);
