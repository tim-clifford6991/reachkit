// The owner's walk with a test customer, start to delete, on the real schema with the app's own code: only the mail
// vendor, Supabase Auth and the job platform are stood in for. Any other call off this box is a purchase, and is counted.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { SentMail } from "../journeys/harness";
import { applyEnvFixture } from "../mail/env-fixture";
import { acceptanceFor, writeEvidence } from "../ui/layout/seed-rows";
import { applyMigrations, loopbackFetch, psql, psqlRows, resetSchema, REST_URL, SERVICE_ROLE_KEY, reloadRestSchema } from "./substrate";

applyEnvFixture();
process.env.SUPABASE_URL = REST_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_ROLE_KEY;

const { jar, queued, bought, testValues, behind } = vi.hoisted(() => ({
  /** What an action leaves to run after its answer. */
  behind: [] as Promise<unknown>[],
  testValues: {} as Record<string, string>,
  jar: new Map<string, string>(),
  queued: [] as { job: string; data: Record<string, unknown>; at: Date | null; subject: boolean }[],
  bought: [] as string[],
}));

// The three test values, set or not as a test asks: every other binding is the fixture's.
vi.mock("@/lib/config/env", async (original) => {
  const real = await original<typeof import("@/lib/config/env")>();
  return { ...real, env: new Proxy(real.env, { get: (env, name) => testValues[String(name)] ?? Reflect.get(env, name) }) };
});
vi.mock("next/headers", async () => (await import("../journeys/harness")).nextHeaders(jar));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: (body: () => Promise<unknown>) => void behind.push(body()) }));
// A day whose free budget is used keeps every visitor's page, and not the test customer's.
vi.mock("@/lib/costs/daily", async (original) => ({ ...(await original<object>()), readFreeDaySpendCents: async () => 1_000_000 }));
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

/** Where a page or a press led: the address it sent the browser to, or "" where it stayed. */
async function led(press: Promise<unknown>): Promise<string> {
  const to = await press.then(() => "", (error: { digest?: string }) => {
    if (error.digest === undefined) throw error;
    return error.digest.startsWith("NEXT_REDIRECT") ? error.digest.split(";").slice(2, -2).join(";") : error.digest;
  });
  await Promise.all(behind.splice(0));
  return to;
}
const opens = async (step: "site" | "email", query: Record<string, string>): Promise<string> =>
  led((await (step === "site" ? import("@/app/(public)/first-page/page") : import("@/app/(public)/first-page/email/page"))).default({ searchParams: Promise.resolve(query) }));
/** Sends one of the flow's two forms, as the browser does. */
async function send(step: "website" | "email", typed: string, visitId = ""): Promise<string> {
  const { sendWebsite, sendEmailAddress } = await import("@/app/(public)/first-page/actions"), form = new FormData();
  form.set(step, typed);
  return led(step === "website" ? sendWebsite({}, form) : sendEmailAddress(visitId, {}, form));
}

/** Our own site with two finished weeks and eight published articles, one corrected many times since, every word of it invented. */
async function seedOwnSite(): Promise<void> {
  const [{ assembleReport }, { fullSections, VERDICT }, { measured }] = await Promise.all([import("@/lib/scan/store"), import("../scan/report/fixtures"), import("@/lib/measure/measured")]);
  const user = one("insert into users (email, plan_status, paid_through) values ('owner@example.com', 'active', now() + interval '1 year') returning id;");
  const site = one(`insert into sites (user_id, domain, timezone, setup_completed_at, setup_released_at, setup_released_reason) values ('${user}', '${OWN}', 'Europe/Berlin', now(), now(), 'completed') returning id;`);
  // Its market changed since the older week, so moved by that week's age each date falls after today.
  const at = new Date(Date.now() - 86_400_000).toISOString(), rival = { domain: "example.com", name: "Rival", basis: "ranks", reason: "" };
  const market = { current: { category: "onboarding tools", buyer: "teams", job: "", synonyms: [], rivals: [rival] }, adoptedAt: at, rivalsCheckedAt: at, lastChange: { scanId: "s", at, category: null, added: [rival], dropped: [] } };
  run(`update sites set category = 'onboarding tools', competitors = '["example.com"]'::jsonb, market = '${JSON.stringify(market)}'::jsonb, tracked_prompts = '${JSON.stringify({ prompts: [{ kind: "search", text: "onboarding tools", addedAt: at }], rotations: [], rebuiltAt: at })}'::jsonb where id = '${site}';`);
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
      `insert into drafts (opportunity_id, site_id, state, title, body_md, meta, hard_rules_passed, claim_check, grounded_fact, scheduled_for) values ('${topic}', '${site}', 'published', 'Onboarding tools ${i}', 'A checklist gives each step an owner.\n\n## What to ask\n\nRead [our other guide](https://content.${OWN}/slug-1) first.', '{"metaDescription":"What to ask."}'::jsonb, true, '{"state":"passed","at":"2026-12-01T00:00:00.000Z","listHash":"our-own-list"}'::jsonb, ${i === 4 ? `'{"passage":"One plan covers every page.","url":"https://${OWN}/pricing"}'::jsonb` : "null"}, current_date - ${i + 1}) returning id;`
    );
    run(`insert into publications (draft_id, site_id, destination, live_url, published_at, delivery_state) values ('${draft}', '${site}', 'hosted', 'https://content.${OWN}/slug-${i}', now() - interval '${i + 1} days', 'delivered');`);
  }
  // Newer corrections of one live page, more than the articles read at once: each of the eight is still found.
  run(`insert into drafts (opportunity_id, site_id, state, title, body_md, meta, hard_rules_passed) select opportunity_id, site_id, state, title, body_md, '{"correction":{}}'::jsonb, true from drafts cross join generate_series(1, 43) where title = 'Onboarding tools 0';`);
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
  reloadRestSchema();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith("http://127.0.0.1")) bought.push(url);
    return loopbackFetch(input, init);
  });
  await (await import("../journeys/harness")).captureMail(inbox);
  await seedOwnSite();
  before = everything();
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

it("walks from the website to the win-back mail and leaves nothing, with nothing bought and our own site untouched", async () => {
  const { startTestCustomer, nextStep, readWalk, deleteTestCustomer } = await import("@/lib/test-customer/walk");
  const { sendSubjectEvents } = await import("@/jobs/client");
  const walk = async () => (await readWalk(new Date()))!;
  const go = async (step: string): Promise<void> => {
    expect((await walk()).next?.step).toBe(step);
    expect(await nextStep(step, new Date(), sendSubjectEvents)).toBe(true);
  };

  const { addAuthUser, fakeIdentityAuth, newFakeAuth, signedInCookie } = await import("../account/identity/fake-auth");
  const auth = newFakeAuth();
  (await import("../stores")).setIdentityAuth(fakeIdentityAuth(auth));

  const made = (await startTestCustomer())!;
  expect(await startTestCustomer()).toBeNull();
  /** While its page or a scan is made nothing can be deleted, and a dead run frees it. */
  const held = async (waiting: string): Promise<void> => {
    expect(await walk()).toMatchObject({ waiting, next: null, runsUntil: expect.any(Date) });
    expect(await deleteTestCustomer(new Date())).toBe(false);
    const dead = (await readWalk(new Date(Date.now() + 4 * 3_600_000)))!;
    expect(dead.waiting).not.toBe(waiting);
    expect(dead.runsUntil).toBeNull();
  };
  /** Runs the queued scan and answers the steps after which Delete is open: for the account as it stands, its plan ended, and deleted in Settings. */
  const openDuring = async (): Promise<string[]> => {
    const open: string[] = [], stamp = (columns: string) => run(`update users set (cancelled_at, deleted_at) = (${columns}) where email = '${address}';`);
    await runJobs(async (step) => {
      for (const [state, columns] of [["", "null, null"], [" ended", "now(), null"], [" deleted", "null, now()"]] as const) {
        stamp(columns);
        if ((await walk()).runsUntil === null) open.push(step + state);
        else expect(await deleteTestCustomer(new Date())).toBe(false);
      }
      stamp("null, null");
    });
    return open;
  };
  // No visitor can scan it, and no card is taken for it.
  const [{ POST: scanDoor }, { SiteBody }, { resolveOrigin }] = await Promise.all([import("@/app/api/scan/route"), import("@/lib/ops/test-site"), import("@/lib/account/checkout/origin")]);
  const asked = await scanDoor(new Request("https://reachkit.example/api/scan", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: JSON.stringify({ value: made.domain }) }));
  expect(await asked.text()).toMatch(/no_public_suffix|first-page/);
  const site = (domain: string) => SiteBody.safeParse({ kind: "site", domain, country: "DE", zone: "Europe/Berlin" }).success;
  expect([site("bakery-fixture.com"), site(made.domain)]).toEqual([true, false]);
  for (const origin of [{ kind: "report" }, { kind: "first-page", email: null, title: "A page" }] as const) expect(await resolveOrigin({ ...origin, scanId: made.scanId })).toMatchObject({ ok: false });

  // Anybody opens the form; a website nobody can have is refused and stores nothing, one that only looks like the test customer's included.
  const { address } = await walk();
  const counted = () => one("select count(*) from scans;"), scans = counted();
  for (const other of ["rk-0123456789abcdef.test", "bakery.example"]) expect([await opens("site", { website: other }), await send("website", other), counted()]).toEqual(["", "", scans]);
  const { enterWebsite, giveEmail } = await import("@/lib/free-page/visit");
  expect(await enterWebsite({ typed: "rk-0123456789abcdef.test", network: "n" as never, ref: null, cameFrom: null })).toEqual({ kind: "refused", because: "no_public_suffix" });

  // The website and the one address, past every network's limit and on a day whose free budget is used.
  expect(await walk()).toMatchObject({ waiting: "website", opensCheckout: false });
  expect(await opens("site", { website: made.domain })).toBe("");
  const visitId = (await send("website", made.domain)).split("visit=")[1]!;
  expect(await opens("email", { visit: visitId })).toBe("");
  for (const [typed, because] of [["stranger@bakery.example", "not_test_address"], ["stranger", "invalid"]] as const) expect(await giveEmail({ visitId, typed, network: "n" as never })).toEqual({ kind: "refused", because });
  const link = await send("email", address, visitId), leadId = /first-page\/([0-9a-f-]{36})\?m=/.exec(link)![1]!;
  const asks = async () => (await (await import("@/app/api/first-page/[leadId]/route")).GET(new Request(`https://reachkit.example/api/first-page/${leadId}`), { params: Promise.resolve({ leadId }) } as never)).status;
  expect([await asks(), one("select count(*) from rate_limits;")]).toEqual([200, "0"]);
  await held("page");
  await runJobs();
  const free = one(`select free_page_title from scans where domain = '${made.domain}' and free_page_state = 'written';`);
  expect(one(`select cost_cents || ' ' || (first_page->'page'->>'bodyMarkdown' like '%A checklist gives each step an owner.%') from scans where domain = '${made.domain}' and free_page_state = 'written';`)).toBe("0.0000 true");
  let presses = 0;
  for (; (await walk()).next?.step === "lead_mail"; presses += 1) await go("lead_mail");
  // The three notes, the second telling the page's one later question, so no weekly mail is left; the press after them ends them.
  expect([presses, (await walk()).mails.filter(({ kind }) => kind === "nurture").length]).toEqual([4, 3]);

  // The account, and setup through its own door.
  addAuthUser(auth, { id: crypto.randomUUID(), email: address });
  await go("open_account");
  expect((await walk()).opensCheckout).toBeNull();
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
  // It cannot be turned into a real business, nor a real customer's site into it.
  const { readSiteMarket, writeSiteMarket } = await import("@/lib/market/infer/stored");
  await expect(writeSiteMarket(siteId, { domain: "bakery.example" } as never)).rejects.toThrow();
  await expect(writeSiteMarket(one(`select id from sites where domain = '${OWN}';`), { domain: made.domain } as never)).rejects.toThrow();
  expect(await (await import("@/lib/account/identity")).beginEmailChange(userId, "stranger@bakery.example")).toMatchObject({ ok: false });
  // Saving the website finishes setup and starts the first scan, and nothing can be deleted until it releases the customer.
  await setup({ step: "finish", domain: made.domain, timezone });
  await held("first_scan");
  const open = await openDuring();
  expect(open.slice(0, open.indexOf("release"))).toEqual([]);
  // Setup asked for neither, and the check left both, as a first conclusion no mail announces.
  expect(await readSiteMarket(siteId)).toMatchObject({ category: "onboarding tools", competitors: ["example.com"], stored: { current: { category: "onboarding tools", rivals: [{ domain: "example.com" }] }, lastChange: null } });

  // The customer answers for the market shown and no other account's, and is not asked again.
  const [{ readBusinessCheck }, { confirmBusiness }] = await Promise.all([import("@/app/(account)/app/_overview/business-check"), import("@/app/(account)/app/_overview/business-actions")]);
  const shown = (await readBusinessCheck())!;
  expect(await confirmBusiness(one(`select market->>'adoptedAt' from sites where domain = '${OWN}';`))).toBe(false);
  expect([await readBusinessCheck(), await confirmBusiness(shown.adoptedAt), await readBusinessCheck()]).toEqual([shown, true, null]);
  expect(psqlRows("select domain from sites where market ? 'confirmedAt';")).toEqual([[made.domain]]);

  // The first page's steps stand as completed until its own customer closes them; no later check opens them again.
  const { firstPageWritten, markSteps, passProgressFor } = await import("@/lib/scan/deep/progress"), { closeFirstPageSteps } = await import("@/app/(account)/app/_shell/first-page-actions");
  const steps = async () => (await passProgressFor(siteId)).steps, own = one("select id from users where email = 'owner@example.com';");
  expect(await steps()).toBe("finished");
  // As left by a pass whose research came late: the hourly run that writes the page finishes them.
  run(`update sites set setup_step = 'first_page_waiting' where id = '${siteId}';`);
  expect(await passProgressFor(siteId)).toMatchObject({ running: true, waiting: true });
  await firstPageWritten(siteId);
  expect(await steps()).toBe("finished");
  addAuthUser(auth, { id: own, email: "owner@example.com" });
  jar.set(name, signedInCookie(auth, own).split("=")[1]!);
  expect([await closeFirstPageSteps(), await steps()]).toEqual([true, "finished"]);
  jar.set(name, value);
  expect([await closeFirstPageSteps(), await steps()]).toEqual([true, "closed"]);
  for (const remeasure of [true, false]) await markSteps({ siteId, as: "finished", remeasure });
  expect([await steps(), one(`select setup_step from sites where id = '${siteId}';`)]).toEqual(["closed", "first_page_closed"]);
  // A later check a ceiling stopped is not told as the first one, which completed.
  const { readReleaseNotice } = await import("@/app/(account)/app/_shell/onboarding"), { releaseNotice } = await import("@/lib/scan/deep/notice");
  const ended = (reason: string) => run(`update scans set report = jsonb_set(report, '{stoppedReason}', '"${reason}"') where site_id = '${siteId}' and report is not null;`);
  ended("time_ceiling");
  expect([(await releaseNotice({ siteId, domain: made.domain }))?.key, await readReleaseNotice()]).toEqual(["setup.release.incomplete", null]);
  ended("complete");

  // An unlisted page is asked about twice, a day apart, as a customer's blocked page is.
  for (const step of ["publish", "live_check", "live_check"]) await go(step);
  // Its first page stands on the day it went live, as its week was planned from.
  expect(one(`select scheduled_for = (now() at time zone '${timezone}')::date from drafts where site_id = '${siteId}' and state = 'published';`)).toBe("t");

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
  expect(kinds.filter((kind) => kind !== "nurture")).toEqual(["first-page", "magic-link", "setup-reminder", "setup-reminder", "draft-ready", "published", expect.any(String), expect.any(String), expect.any(String)]);
  expect(inbox).toHaveLength(kinds.length);
  expect(inbox.flatMap((mail) => mail.to).filter((to) => to !== address)).toEqual([]);

  // The first page live is the free one, read before the account.
  expect(one(`select d.title from publications p join drafts d on d.id = p.draft_id where p.site_id = '${siteId}' order by p.published_at limit 1;`)).toBe(free);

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
  // Its account is gone, and so are its pages: its address answers as any other.
  jar.clear();
  expect([await opens("site", { website: made.domain }), await opens("email", { visit: visitId }), await send("website", made.domain), await asks()]).toEqual(["", "/first-page", "", 404]);
  expect((await served(liveUrl)).status).toBe(404);
  // A first scan still queued at the delete finds no account and writes nothing.
  queued.push({ job: "weekly/refresh", data: { siteId, domain: made.domain, first: true }, at: null, subject: true });
  await runJobs();
  expect([queued, bought]).toEqual([[], []]);
  // The hashed counts of a changed address's limit name nobody and are swept within two days.
  expect(everything()).toEqual({ ...before, rate_limits: expect.any(String) });
}, 240_000);

it("is paid for with Stripe's test card, and each Stripe mode reaches its own accounts and no other", async () => {
  const [{ startTestCustomer, readWalk, deleteTestCustomer }, { newStripeDouble, stripeDouble, subscriptionDouble }, { setStripe, setTestStripe, setIdentityAuth }, { addAuthUser, fakeIdentityAuth, newFakeAuth }, { default: Stripe }, { handleStripeWebhook }, billing, { provisionFromPayment }, { env }] = await Promise.all([
    import("@/lib/test-customer/walk"), import("../account/stripe-double"), import("../stores"), import("../account/identity/fake-auth"), import("stripe"), import("@/lib/account/provisioning/webhook"), import("@/lib/account/billing"), import("@/lib/account/provisioning/provision"), import("@/lib/config/env"),
  ]);
  const auth = newFakeAuth();
  const identity: ReturnType<typeof fakeIdentityAuth> = { ...fakeIdentityAuth(auth), ensureUser: async (email) => ({ ok: true, userId: (auth.users.find((u) => u.email === email.toLowerCase()) ?? addAuthUser(auth, { id: crypto.randomUUID(), email })).id }) };
  setIdentityAuth(identity);
  // Two Stripes, each checking a signature as Stripe's own code does.
  const real = newStripeDouble(), test = { ...newStripeDouble(), sessionPrefix: "cs_test_" };
  const signed = (state: typeof real) => ({ ...stripeDouble(state), webhooks: Stripe.webhooks }) as never;
  setStripe(signed(real));
  const testVendor = signed(test) as { subscriptions: Record<"cancel" | "retrieve", (id: string) => Promise<unknown>> };
  setTestStripe(testVendor as never);
  const webhook = async (mode: "main" | "test", type: string, object: object, livemode = mode === "main", secret = mode === "main" ? env.STRIPE_WEBHOOK_SECRET : "whsec_test") => {
    const payload = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, object: "event", type, livemode, data: { object } });
    return (await handleStripeWebhook(Buffer.from(payload), Stripe.webhooks.generateTestHeaderString({ payload, secret }), mode)).handled;
  };
  const users = (email: string) => psqlRows(`select u::text from users u where email = '${email}';`)[0]?.[0] ?? "";
  const walk = async () => (await readWalk(new Date()))!;
  const monthOn = new Date(Date.now() + 30 * 86_400_000);
  const pay = (id: string, state: typeof real, a: { email: string; key: string; livemode: boolean }) => {
    const subscription = { ...subscriptionDouble({ id: `sub_${a.key}`, customer: `cus_${a.key}`, periodEnd: monthOn, price: { id: "price", unit_amount: 7900, startedAt: new Date() } }), livemode: a.livemode, discounts: [{ source: { coupon: { id: "launch-offer", amount_off: 3000 } } }] };
    for (const vendor of [real, test]) {
      vendor.subscriptions.set(`sub_${a.key}`, subscription);
      vendor.paidFor.set(`pi_${a.key}`, `sub_${a.key}`);
    }
    state.sessions.set(id, { metadata: {}, created: Date.now() / 1000, ...state.sessions.get(id), id, status: "complete", livemode: a.livemode, customer: `cus_${a.key}`, subscription, customer_details: { email: a.email } });
  };

  // A real customer, opened by a live payment at the normal address.
  pay("cs_live_1", real, { email: "founder@bakery.example", key: "live", livemode: true });
  expect(await webhook("main", "checkout.session.completed", { id: "cs_live_1" })).toBe(true);
  const customer = users("founder@bakery.example");
  expect(customer).toContain("cs_live_1");
  const start = async () => {
    const { domain } = (await startTestCustomer())!;
    const visitId = (await send("website", domain)).split("visit=")[1]!;
    const leadId = /first-page\/([0-9a-f-]{36})/.exec(await send("email", (await walk()).address, visitId))![1]!;
    await runJobs();
    // Its follow-up mails have all gone.
    run(`update leads set sequence_state = 'finished' where id = '${leadId}';`);
    return { domain, scanId: visitId, press: async () => led((await import("@/app/(public)/first-page/actions")).startFreePage(leadId, new FormData())) };
  };
  // A visitor's page is paid for in live mode alone, whichever origin asks.
  const { createCheckoutSession } = await import("@/lib/account/checkout/session");
  const visitor = one("insert into scans (domain, tier, status) values ('bakery.example', 'first_page', 'done') returning id;"), returnTo = `${env.NEXT_PUBLIC_APP_URL}/pricing`;
  const asked = { scanId: visitor, email: "anna@bakery.example", title: "Cakes" };
  expect(await createCheckoutSession({ origin: { kind: "test", ...asked }, returnTo })).toMatchObject({ ok: false });
  expect(await createCheckoutSession({ origin: { kind: "first-page", ...asked }, returnTo })).toMatchObject({ ok: true, sessionId: expect.stringMatching(/^(?!cs_test_)/) });
  run(`delete from scans where id = '${visitor}';`);
  expect([real.created.length, test.created.length]).toEqual([1, 0]);
  const standing = everything();
  const made = await start(), { address } = await walk();

  // Missing values are named, and a live key is not a test key.
  expect(await walk()).toMatchObject({ next: { step: "open_account" }, missing: ["STRIPE_TEST_SECRET_KEY", "STRIPE_TEST_LIST_PRICE_ID", "STRIPE_TEST_WEBHOOK_SECRET"] });
  Object.assign(testValues, { STRIPE_TEST_SECRET_KEY: "sk_live_x", STRIPE_TEST_LIST_PRICE_ID: "price_list_fixture", STRIPE_TEST_WEBHOOK_SECRET: "whsec_test" });
  expect((await walk()).missing).toEqual(["STRIPE_TEST_SECRET_KEY"]);
  testValues.STRIPE_TEST_SECRET_KEY = "sk_test_x";
  expect((await walk()).opensCheckout).toBe(true);

  // No checkout at another price than the real one.
  const { coupon, listPrice } = test;
  for (const [wrong, state] of [[{ coupon: null }, "coupon"], [{ listPrice: { ...listPrice, unit_amount: 100 } }, "price"]] as const) {
    Object.assign(test, wrong);
    expect((await walk()).payment).toEqual({ state });
    expect(await made.press()).toContain("checkout=");
    Object.assign(test, { coupon, listPrice });
  }
  // A live Price's ID in the test slot is none of the test mode's.
  testValues.STRIPE_TEST_LIST_PRICE_ID = "price_of_live_mode";
  expect((await walk()).payment).toEqual({ state: "price" });
  await made.press();
  testValues.STRIPE_TEST_LIST_PRICE_ID = "price_list_fixture";
  expect(test.created).toEqual([]);
  // The free page's own button, pressed twice, opens one checkout, and never a live one.
  expect(await createCheckoutSession({ origin: { kind: "first-page", scanId: made.scanId, email: null, title: "A page" }, returnTo })).toMatchObject({ ok: false });
  expect([await made.press(), await made.press()]).toEqual([expect.stringContaining("cs_test_1"), expect.stringContaining("cs_test_1")]);
  expect(test.created).toEqual([expect.objectContaining({ customer_email: address, line_items: [{ price: "price_list_fixture", quantity: 1 }], discounts: [{ coupon: "launch-offer" }], metadata: { originKind: "test", scanId: made.scanId } })]);
  expect((await walk()).payment).toEqual({ state: "open", url: expect.stringContaining("cs_test_1") });

  // A checkout nobody started here, a wrong secret, an event Stripe calls live, another payer: nothing opens.
  pay("cs_test_other", test, { email: address, key: "other", livemode: false });
  expect(await webhook("test", "checkout.session.completed", { id: "cs_test_other" })).toBe(true);
  expect((await provisionFromPayment("cs_test_other")).created).toBe(false);
  pay("cs_test_1", test, { email: "stranger@bakery.example", key: "t", livemode: false });
  await webhook("test", "checkout.session.completed", { id: "cs_test_1" });
  pay("cs_test_1", test, { email: address, key: "t", livemode: false });
  expect(await webhook("test", "checkout.session.completed", { id: "cs_test_1" }, false, env.STRIPE_WEBHOOK_SECRET)).toBe(false);
  await webhook("test", "checkout.session.completed", { id: "cs_test_1" }, true);
  // A real card at its address buys nothing: that subscription is cancelled at once.
  pay("cs_live_2", real, { email: address, key: "again", livemode: true });
  await webhook("main", "checkout.session.completed", { id: "cs_live_2" });
  expect([users(address), users("stranger@bakery.example"), users("founder@bakery.example"), real.cancelled, test.cancelled]).toEqual(["", "", customer, ["sub_again"], []]);

  // Paid: the account a payment opens, counted nowhere.
  for (let i = 0; i < 2; i += 1) await webhook("test", "checkout.session.completed", { id: "cs_test_1" });
  const userId = one(`select id from users where email = '${address}' and plan_status = 'active' and stripe_subscription_id = 'sub_t' and paid_through > now() + interval '29 days';`);
  expect(one(`select domain || ' ' || is_test from sites where user_id = '${userId}';`)).toBe(`${made.domain} true`);
  expect([one("select count(*) from offer_spots;"), one("select count(*) from ops_events where kind = 'owner-digest' and read = 'paid';"), await (await import("@/lib/account/billing/gate")).payingSitesAt(new Date())]).toEqual(["1", "1", 2]);
  expect([await billing.planOfUser(userId), await billing.portalLink(userId, `${env.NEXT_PUBLIC_APP_URL}/app/settings`)]).toMatchObject([{ cents: 4900, launch: true }, { ok: true }]);
  expect([test.portalSessions.length, real.portalSessions.length]).toEqual([1, 0]);

  // Every kind of event at the wrong address, and one said to be of the other mode, changes neither account.
  const paidUser = users(address);
  const events = (key: string) => [
    ["customer.subscription.deleted", { ...test.subscriptions.get(`sub_${key}`), status: "canceled" }],
    ["invoice.paid", { parent: { type: "subscription_details", subscription_details: { subscription: `sub_${key}` } }, lines: { data: [{ period: { end: monthOn.getTime() / 1000 + 9e6 } }] } }],
    ["charge.refunded", { refunded: true, customer: `cus_${key}`, payment_intent: `pi_${key}` }],
    ["charge.dispute.created", { charge: { customer: `cus_${key}`, payment_intent: `pi_${key}` } }],
  ] as const;
  for (const [type, object] of events("live")) await webhook("test", type, object);
  for (const [type, object] of events("t")) for (const [mode, livemode] of [["main", true], ["main", false], ["test", true]] as const) await webhook(mode, type, object, livemode);
  expect([users("founder@bakery.example"), users(address), real.cancelled, test.cancelled]).toEqual([customer, paidUser, ["sub_again"], []]);

  // Cancelled in the portal, then refunded: access ends, and no checkout of the customer's own opens.
  test.subscriptions.set("sub_t", { ...test.subscriptions.get("sub_t"), cancel_at: monthOn.getTime() / 1000 });
  await webhook("test", "customer.subscription.updated", test.subscriptions.get("sub_t")!);
  expect(one(`select cancelled_at is not null and paid_through > now() from users where id = '${userId}';`)).toBe("t");
  await webhook("test", ...events("t")[2]);
  expect([one(`select plan_status || ' ' || (paid_through <= now()) from users where id = '${userId}';`), test.cancelled]).toEqual(["canceled true", ["sub_t"]]);
  expect(await billing.startAgain(userId, `${env.NEXT_PUBLIC_APP_URL}/app/settings`)).toEqual({ kind: "failed" });
  expect([test.created.length, real.created.length]).toEqual([1, 1]);

  // Deleted with nothing left to renew, a payment whose event comes during the delete included; a later one finds nobody.
  expect(await deleteTestCustomer(new Date())).toBe(true);
  await (await start()).press();
  const late = (await walk()).address;
  pay("cs_test_2", test, { email: late, key: "untold", livemode: false });
  expect((await walk()).payment).toEqual({ state: "paid" });
  const { cancel } = testVendor.subscriptions;
  let opened = "";
  testVendor.subscriptions.cancel = async (id) => {
    await webhook("test", "checkout.session.completed", { id: "cs_test_2" });
    opened ||= users(late);
    return cancel(id);
  };
  expect(await deleteTestCustomer(new Date())).toBe(true);
  expect(opened).toContain("cs_test_2");
  expect(test.cancelled).toContain("sub_untold");
  await webhook("test", "checkout.session.completed", { id: "cs_test_2" });

  // A payment event past its checks when the delete begins, whose account is written once the scan row has gone.
  await (await start()).press();
  const last = (await walk()).address, fetched = globalThis.fetch;
  pay("cs_test_3", test, { email: last, key: "last", livemode: false });
  // 1: past its checks. 2: the scan row has gone. 3: the account is written, and its site is not. 4: deleted.
  let stage = 0;
  const reached = (wanted: number) => vi.waitFor(() => expect(stage).toBeGreaterThanOrEqual(wanted), 30_000);
  setIdentityAuth({ ...identity, ensureUser: async (email) => ((stage = 1), await reached(2), identity.ensureUser(email)) });
  testVendor.subscriptions.retrieve = async () => ((stage = 3), await reached(4), Promise.reject(new Error("down")));
  const event = expect(webhook("test", "checkout.session.completed", { id: "cs_test_3" })).rejects.toThrow("redelivered");
  await reached(1);
  vi.stubGlobal("fetch", async (...asked: Parameters<typeof fetch>) => {
    const answer = await fetched(...asked);
    if (stage === 1 && asked[1]?.method === "DELETE" && String(asked[0]).includes("/scans?domain=")) {
      stage = 2;
      await reached(3);
      opened = users(last);
    }
    return answer;
  });
  expect(await deleteTestCustomer(new Date())).toBe(true);
  vi.stubGlobal("fetch", fetched);
  expect([opened, users(last)]).toEqual([expect.stringContaining("cs_test_3"), ""]);
  stage = 4;
  await event;

  // A Stripe that does not answer stops the delete; a checkout it no longer holds does not.
  await (await start()).press();
  test.sessionRetrieveError = new Error("down");
  await expect(deleteTestCustomer(new Date())).rejects.toThrow("down");
  test.sessionRetrieveError = null;
  test.sessions.clear();
  expect((await walk()).payment).toEqual({ state: "ready" });
  expect(await deleteTestCustomer(new Date())).toBe(true);
  expect(users("founder@bakery.example")).toBe(customer);
  expect(everything()).toEqual({ ...standing, rate_limits: expect.any(String), ops_events: expect.any(String), job_error_mails: expect.any(String) });
  // Of all that, only the real card's payment was the owner's to hear of.
  expect(psqlRows("select job_id, error_name from job_error_mails where job_id in ('payment-dispute', 'refund-by-hand', 'cancelled', 'card-failed');")).toEqual([["refund-by-hand", "cs_live_2"]]);
  expect([one("select count(*) from ops_events where kind = 'test_checkout';"), bought]).toEqual(["0", []]);
}, 240_000);
