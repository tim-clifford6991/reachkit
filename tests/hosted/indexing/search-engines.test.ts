// tests/hosted/indexing/search-engines.test.ts — issue 1553, the SEO
// metrics review's R2.
//
// The weekly step for one site, through the real Search Console client with
// every vendor answered by fixtures: the host is verified by the meta method
// and its sitemap submitted, and each page's reading is stored. Without
// credentials nothing is asked and the reading still holds what ReachKit's own rows prove. A page the hub never accepted is announced
// once, and never twice. No suite calls Google.
import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../publish/harness";
import type { FetchOutcome, SafeFetchOpts } from "@/lib/egress";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { readSearchEngines, readWaitingPages } from "@/lib/publish/destinations/hosted/search-engines";
import { WEBSUB_HUB } from "@/lib/publish/destinations/hosted/announce";
import { searchVerificationOfSite } from "@/lib/publish/destinations/hosted/store";
import { googleStateOf } from "@/lib/measure/ladder";
import { googleRead, readingOf } from "@/lib/measure/page-reading";
import { stored as asStored, weekWith } from "../../measure/reading-fixture";

const NOW = new Date(Date.UTC(2026, 9, 19, 6, 0, 0));
const HOST = "content.example.com";
const SITE_URL = `https://${HOST}/`;
const OLD = `${SITE_URL}how-to-rank`;
const NEW = `${SITE_URL}onboarding-checklist`;
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const ACCOUNT = { client_email: "pool-1@reachkit.example", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };

function ok(body: unknown, status = 200): FetchOutcome {
  return { ok: true, status, url: "", html: body === null ? "" : JSON.stringify(body), bytes: 0, readAt: NOW, headers: {} };
}

let sent: { url: string; opts: SafeFetchOpts }[] = [];

/** Google, as its documentation answers. */
async function google(url: string, opts: SafeFetchOpts): Promise<FetchOutcome> {
  sent.push({ url, opts });
  if (url === "https://oauth2.googleapis.com/token") return ok({ access_token: "fixture-access", expires_in: 3600 });
  if (url.endsWith("/siteVerification/v1/token")) return ok({ method: "META", token: '<meta name="google-site-verification" content="g-fixture-token" />' });
  if (url.includes("/siteVerification/v1/webResource")) return ok({ id: SITE_URL, owners: [ACCOUNT.client_email] });
  if (url.endsWith("/searchAnalytics/query")) {
    // By page alone Google keeps the anonymised queries the page × query rows leave out.
    if (opts.body?.includes('"date"')) return ok({ rows: [{ keys: [OLD, "2026-10-12"], clicks: 2, impressions: 25, position: 40 }, { keys: [OLD.replace("//", "//www."), "2026-10-12"], clicks: 0, impressions: 15, position: 40 }] });
    return ok({
      rows: [
        { keys: [OLD, "How to  rank"], clicks: 1, impressions: 30, ctr: 0.03, position: 34.2 },
        { keys: [OLD, "ai overview ranking"], clicks: 0, impressions: 7, ctr: 0, position: 61 },
      ],
    });
  }
  if (url.endsWith("urlInspection/index:inspect")) {
    const inspected = JSON.parse(opts.body ?? "{}") as { inspectionUrl: string };
    return ok({
      inspectionResult: {
        indexStatusResult:
          inspected.inspectionUrl !== NEW
            ? { verdict: "PASS", coverageState: "Submitted and indexed", lastCrawlTime: "2026-10-12T03:00:00Z" }
            : { verdict: "NEUTRAL", coverageState: "URL is unknown to Google" },
      },
    });
  }
  if (opts.method === "PUT") return ok(null, 204);
  return ok({}, 404);
}

function seed(): void {
  sent = [];
  db.reset();
  db.seed("destinations", [{ id: "dest-1", site_id: "s1", kind: "hosted", hostname: HOST, hostname_state: "live", deleted_at: null, search_verification: null }]);
  db.seed("publications", [
    // Published 2026-10-03, before issue 1511: never announced.
    { id: "pub-old", draft_id: "d-old", site_id: "s1", destination: "hosted", live_url: OLD, published_at: "2026-10-03T07:00:00.000Z", unpublished_at: null, announced_at: null, search_reading: null, acceptance: { form: "top20", query: "how to rank" } },
    { id: "pub-new", draft_id: "d-new", site_id: "s1", destination: "hosted", live_url: NEW, published_at: "2026-10-18T07:00:00.000Z", unpublished_at: null, announced_at: "2026-10-18T07:00:05.000Z", search_reading: null },
  ]);
  db.seed("scans", [
    {
      id: "scan-1",
      site_id: "s1",
      created_at: "2026-10-19T05:00:00.000Z",
      // pub-new's own question was answered with a link to it; pub-old's
      // own Google result does not hold it this week.
      report: asStored(
        weekWith({
          domain: HOST,
          asked: [
            { publicationId: "pub-new", liveUrl: NEW, search: "onboarding checklist", place: null, linked: true },
            { publicationId: "pub-old", liveUrl: OLD, search: "how to rank", place: null },
          ],
        })
      ),
    },
  ]);
  db.seed("publication_reads", [{ site_id: "s1", publication_id: "pub-new", day: "2026-10-18", engine: "google", kind: "crawl", hits: 2 }, { site_id: "s1", publication_id: "pub-new", day: "2026-10-18", engine: "chatgpt", kind: "index_fetch", hits: 3 }]);
}

const stored = (id: string) => readingOf(db.rows("publications").find((row) => row.id === id)?.search_reading);
const hub = () => sent.filter((request) => request.url === WEBSUB_HUB);

describe("issue 1553 — a live hosted host is verified, and each page's way to being found is stored", () => {
  beforeEach(seed);

  it("fixture answers verify the host by the meta method, submit its sitemap, and produce each page's reading", async () => {
    await readSearchEngines({
      siteId: "s1", scanId: "scan-1",
      now: NOW,
      deps: { accounts: [ACCOUNT], gscSend: google, announce: async () => ok({}) },
    });

    // The tokens the hosted index prints, and when each engine accepted it.
    expect(await searchVerificationOfSite("s1")).toBe("g-fixture-token");
    const verification = db.rows("destinations")[0]?.search_verification as Record<string, Record<string, string>>;
    expect(verification.google).toMatchObject({ account: ACCOUNT.client_email, verifiedAt: NOW.toISOString(), sitemapAt: NOW.toISOString() });
    expect(sent.some((r) => r.opts.method === "PUT" && r.url.endsWith(`/sitemaps/${encodeURIComponent(`${SITE_URL}sitemap.xml`)}`))).toBe(true);
    // The property added this pass is not measured yet: URL Inspection's facts are kept, and no figure is stored.
    expect(stored("pub-old")?.google).toEqual({ unread: "property_new", indexed: true, lastCrawl: "2026-10-12T03:00:00Z", coverageState: "Submitted and indexed" });

    await readSearchEngines({ siteId: "s1", scanId: "scan-1", now: new Date(NOW.getTime() + 5 * 86_400_000), deps: { accounts: [ACCOUNT], gscSend: google, announce: async () => ok({}) } });

    // The older page: indexed, shown 40 times by page alone, absent from its own result,
    // so Search Console's place 34 — and its own question's answer linked nobody.
    expect(stored("pub-old")).toMatchObject({ place: { value: 34, source: "gsc" }, linkedBy: [] });
    expect(googleRead(stored("pub-old")?.google)?.impressions).toBe(40);
    expect(googleStateOf(stored("pub-old"), false)).toMatchObject({ added: true, shown: true });
    expect(stored("pub-old")?.google).toMatchObject({ indexed: true, bestPlace: 34.2, bestQuery: "How to  rank", shownLately: true });
    // Google's two rows for the day, one per form of the address, are added.
    expect(db.rows("publications")[0]?.search_reading).toMatchObject({ google: { days: { "2026-10-12": 40 } } });
    expect(sent.some((r) => r.opts.body?.includes('"startDate":"2026-10-18","endDate":"2026-10-24"'))).toBe(true);
    // The newer page: Googlebot counted, unknown to Google, cited by AI.
    // An index crawler is not an AI app answering someone.
    expect(stored("pub-new")).toMatchObject({ aiReads: 0, reached: expect.not.objectContaining({ readByAi: expect.anything() }) });
    expect(stored("pub-new")).toMatchObject({ place: null, linkedBy: [expect.anything()] });
    expect(googleRead(stored("pub-new")?.google)?.impressions).toBe(0);
    expect(googleStateOf(stored("pub-new"), false)).toMatchObject({ added: false, shown: false });
  });

  it("without credentials it asks no engine, and the reading holds only what ReachKit's rows prove", async () => {
    db.rows("scans")[0]!.report = asStored(
      weekWith({
        domain: HOST,
        asked: [
          { publicationId: "pub-new", liveUrl: NEW, search: "onboarding checklist", place: null, linked: true },
          { publicationId: "pub-old", liveUrl: OLD, search: "how to rank", place: 7 },
        ],
      })
    );
    await readSearchEngines({ siteId: "s1", scanId: "scan-1", now: NOW, deps: { accounts: [], announce: async () => ok({}) } });

    expect(sent).toEqual([]);
    expect(db.rows("destinations")[0]?.search_verification).toBeNull();
    // Seen at 7 on its own result is indexed and placed; impressions are not drawn.
    expect(stored("pub-old")).toMatchObject({ place: { value: 7, source: "serp" }, linkedBy: [] });
    expect(googleStateOf(stored("pub-old"), false)).toMatchObject({ added: true, shown: true });
    expect(stored("pub-new")).toMatchObject({ place: null, linkedBy: [expect.anything()] });
    expect(googleStateOf(stored("pub-new"), false)).toMatchObject({ added: null, shown: null });
  });

  it("a host whose verification Google refuses stores the reason on each hosted page, and no impressions", async () => {
    const refusing = async (url: string, opts: SafeFetchOpts) => (url.includes("/webResource") ? ok({}, 403) : google(url, opts));
    await readSearchEngines({ siteId: "s1", scanId: "scan-1", now: NOW, deps: { accounts: [ACCOUNT], gscSend: refusing, announce: async () => ok({}) } });
    expect(db.rows("publications").find((row) => row.id === "pub-old")?.search_reading).toMatchObject({ google: { unread: "verify_refused" } });
  });

  it("a page the hub never accepted is announced once, and never twice", async () => {
    const send = async (url: string, opts: SafeFetchOpts): Promise<FetchOutcome> => {
      sent.push({ url, opts });
      return ok({}, 204);
    };
    const deps = { accounts: [], announce: send };

    await readSearchEngines({ siteId: "s1", scanId: "scan-1", now: NOW, deps });
    expect(sent.map((request) => request.url)).toEqual([WEBSUB_HUB, "https://api.indexnow.org/indexnow"]);
    expect(db.rows("publications").find((row) => row.id === "pub-old")?.announced_at).toBe(NOW.toISOString());

    await readSearchEngines({ siteId: "s1", scanId: "scan-1", now: new Date(NOW.getTime() + 7 * 86_400_000), deps });
    expect(hub()).toHaveLength(1);
  });

  it("a duplicate run writes each closed week once, and the trim drops only weeks older than 57", async () => {
    db.rows("publication_reads").push({ site_id: "s1", publication_id: "pub-old", day: "2026-10-05", engine: "google", kind: "referral", hits: 3 });
    // A version replaced on the Wednesday keeps that week's visits, and has no week after it.
    db.rows("publications").push({ id: "pub-was", site_id: "s1", destination: "hosted", live_url: NEW, published_at: "2026-10-06T07:00:00.000Z", unpublished_at: "2026-10-07T07:00:00.000Z" });
    db.rows("publication_reads").push({ site_id: "s1", publication_id: "pub-was", day: "2026-10-06", engine: "chatgpt", kind: "referral", hits: 2 });
    const aged = (week_start: string) => ({ publication_id: "pub-old", site_id: "s1", week_start, counts: {}, reading: null });
    db.seed("publication_weeks", [aged("2025-09-15"), aged("2025-09-08")]);
    const run = () => readSearchEngines({ siteId: "s1", scanId: "scan-1", now: NOW, deps: { accounts: [], announce: async () => ok({}) } });
    await run();
    const first = structuredClone(db.rows("publication_weeks"));
    await run();
    expect(db.rows("publication_weeks")).toEqual(first);
    expect(first.map((row) => `${row.publication_id} ${row.week_start}`).sort()).toEqual(["pub-new 2026-10-12", "pub-old 2025-09-15", "pub-old 2026-09-28", "pub-old 2026-10-05", "pub-old 2026-10-12", "pub-was 2026-10-05"]);
    expect(first.find((row) => row.publication_id === "pub-was")).toMatchObject({ counts: { "referral:chatgpt": 2 }, reading: null });
    expect(first.find((row) => row.publication_id === "pub-old" && row.week_start === "2026-10-05")?.counts).toEqual({ "referral:google": 3 });
    expect(first.find((row) => row.publication_id === "pub-new")).toMatchObject({ counts: { "crawl:google": 2 }, reading: { indexed: null, linkedBy: ["ai_overview"] } });
  });

  it("a waiting page is read daily: only Google's index fields change, a refusal changes nothing, and the weeks and the first indexed day stand", async () => {
    const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
    const raw = (id: string) => structuredClone(db.rows("publications").find((row) => row.id === id)!.search_reading) as Record<string, unknown> & { google: object };
    let state = { verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed" };
    const answering = async (url: string, opts: SafeFetchOpts) => (url.endsWith("index:inspect") ? (sent.push({ url, opts }), ok({ inspectionResult: { indexStatusResult: state } })) : google(url, opts));
    const weekly = (days: number, gscSend = answering) => readSearchEngines({ siteId: "s1", scanId: "scan-1", now: at(days), deps: { accounts: [ACCOUNT], gscSend, announce: async () => ok({}) } });
    const daily = async (days: number, gscSend: typeof google = answering) => {
      sent = [];
      await readWaitingPages({ siteId: "s1", now: at(days), deps: { accounts: [ACCOUNT], gscSend } });
      return sent.filter((r) => r.url.endsWith("index:inspect")).map((r) => (JSON.parse(r.opts.body!) as { inspectionUrl: string }).inspectionUrl);
    };
    await weekly(0, google);
    await weekly(7, google);
    const before = raw("pub-new");
    // As stored before any day was kept.
    delete (db.rows("publications")[0]!.search_reading as Record<string, unknown>).indexedOn;

    await daily(8, async (url, opts) => (url.endsWith("index:inspect") ? ok({}, 429) : google(url, opts)));
    expect(raw("pub-new")).toEqual(before);

    // The older page is known as indexed, so only the newer one is asked.
    expect(await daily(8)).toEqual([NEW]);
    expect(raw("pub-new")).toEqual({ ...before, google: { ...before.google, indexed: false, lastCrawl: null, coverageState: state.coverageState } });
    await weekly(14);
    expect(raw("pub-new")).toMatchObject({ unindexedWeeks: 1 });

    // A page with no weekly reading keeps only the daily facts, and is still not measured.
    db.rows("publications").push({ id: "pub-next", site_id: "s1", destination: "hosted", live_url: `${SITE_URL}next`, published_at: at(14).toISOString(), unpublished_at: null, announced_at: at(14).toISOString(), search_reading: null });
    state = { verdict: "PASS", coverageState: "Submitted and indexed" };
    await daily(15);
    expect(raw("pub-next")).toEqual({ google: { indexed: true, lastCrawl: null, coverageState: state.coverageState }, indexedOn: "2026-11-03" });
    expect(stored("pub-next")).toBeNull();
    expect(await daily(16)).toEqual([]);
    await weekly(21);
    expect(raw("pub-next")).toMatchObject({ at: at(21).toISOString(), indexedOn: "2026-11-03" });
    // Indexed before a day was kept, then dropped and back: unknown, never guessed.
    expect(raw("pub-old")).not.toHaveProperty("indexedOn");
  });

  it("at 6.2 s an answer 100 pages end inside the step, and a step out of time stores what it read, leaves the rest and asks them first the next time", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      let asked: string[] = [], inFlight = 0, most = 0;
      const slow = async (url: string, opts: SafeFetchOpts) => {
        if (!url.endsWith("index:inspect")) return google(url, opts);
        asked.push((JSON.parse(opts.body!) as { inspectionUrl: string }).inspectionUrl);
        most = Math.max(most, (inFlight += 1));
        await new Promise((resolve) => setTimeout(resolve, 6_200));
        inFlight -= 1;
        return ok({ inspectionResult: { indexStatusResult: { verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed" } } });
      };
      const deps = { accounts: [ACCOUNT], gscSend: slow, announce: async () => ok({}) };
      /** The seconds a step takes on the stand-in clock. */
      const seconds = async (run: () => Promise<void>): Promise<number> => {
        asked = [];
        const from = Date.now();
        let ended = false;
        const step = run().finally(() => (ended = true));
        while (!ended) {
          await new Promise((resolve) => setImmediate(resolve));
          await vi.advanceTimersToNextTimerAsync();
        }
        await step;
        return (Date.now() - from) / 1000;
      };
      const pages = (count: number) => db.seed("publications", Array.from({ length: count }, (_, n) => ({ id: `p-${n}`, site_id: "s1", destination: "hosted", live_url: `${SITE_URL}p-${n}`, published_at: "2026-10-18T07:00:00.000Z", unpublished_at: null, announced_at: "2026-10-18T07:00:05.000Z", search_reading: null })));
      const weekly = (days: number) => () => readSearchEngines({ siteId: "s1", now: new Date(NOW.getTime() + days * 86_400_000), deps });
      const daily = () => readWaitingPages({ siteId: "s1", now: NOW, deps });
      const unread = () => db.rows("publications").filter((row) => row.search_reading === null).map((row) => row.live_url as string);

      pages(100);
      expect(await seconds(weekly(0))).toBeCloseTo(124);
      expect([unread(), most]).toEqual([[], 5]);

      pages(200);
      expect(await seconds(weekly(7))).toBeLessThan(220);
      const left = unread();
      expect(left).toHaveLength(200 - asked.length);
      expect(left.length).toBeGreaterThan(0);
      await seconds(weekly(14));
      expect(asked.slice(0, left.length).sort()).toEqual([...left].sort());

      pages(200);
      expect(await seconds(daily)).toBeLessThan(220);
      const waiting = unread();
      expect(waiting).toHaveLength(200 - asked.length);
      expect(waiting.length).toBeGreaterThan(0);
      await seconds(daily);
      expect(asked.slice(0, waiting.length).sort()).toEqual([...waiting].sort());
    } finally {
      vi.useRealTimers();
    }
  });
});

// A founder's own Search Console, through the same client with Google answered by fixtures.
describe("a founder's own Google connection", () => {
  const TOKEN = "1//founder-refresh-token", DOMAIN = "cafe-aroma.example";
  const PAGE = `https://www.${DOMAIN}/menu`;
  type Answers = { sites?: FetchOutcome; token?: FetchOutcome; analytics?: FetchOutcome; profiles?: FetchOutcome; profile?: FetchOutcome };
  const MANAGE = "https://www.googleapis.com/auth/business.manage";
  const SITES = ok({ siteEntry: [{ siteUrl: `sc-domain:${DOMAIN}`, permissionLevel: "siteFullUser" }] });
  const founders = (answers: Answers = {}) => async (url: string, opts: SafeFetchOpts): Promise<FetchOutcome> => {
    sent.push({ url, opts });
    if (url.endsWith("/token")) return opts.body?.includes("authorization_code") ? ok({ refresh_token: TOKEN, scope: answers.profiles ? MANAGE : "https://www.googleapis.com/auth/webmasters.readonly" }) : (answers.token ?? ok({ access_token: "fixture-access", expires_in: 3600 }));
    if (url.includes("/accounts/-/locations?")) return answers.profiles ?? ok({});
    if (url.includes("categories:batchGet")) return ok({ categories: [{ serviceTypes: [{ serviceTypeId: "job:cake", displayName: "Cakes to order" }] }] });
    if (url.includes("/v1/locations/")) return answers.profile ?? ok({});
    if (url.endsWith("/sites")) return answers.sites ?? SITES;
    if (url.endsWith("/searchAnalytics/query")) return answers.analytics ?? ok({ rows: [{ keys: [PAGE, "brunch cafe"], impressions: 90, position: 14 }, { keys: [`https://content.${DOMAIN}/x`, "ours already"], impressions: 9, position: 3 }] });
    return ok({});
  };
  const row = (siteId = "s1", kind = "search_console") => db.rows("google_connections").find((one) => one.site_id === siteId && one.kind === kind)!;
  const revoked = () => sent.some((request) => request.url.endsWith("/revoke"));
  let logs: string[] = [];

  async function load(env: Record<string, string> = { GOOGLE_SEARCH_CONSOLE_OPEN: "true", GOOGLE_BUSINESS_PROFILE_OPEN: "true" }) {
    for (const [name, value] of Object.entries({ GOOGLE_OAUTH_CLIENT_ID: "client", GOOGLE_OAUTH_CLIENT_SECRET: "client-secret", ...env })) vi.stubEnv(name, value);
    vi.resetModules();
    return import("@/lib/google/connection");
  }
  type Engine = Awaited<ReturnType<typeof load>>;
  async function back(engine: Engine, answers: Answers = {}, more: Record<string, string> = { code: "one-time" }, by = "s1") {
    const href = new URL((await engine.startConnect({ siteId: "s1", kind: answers.profiles ? "business_profile" : "search_console", from: "setup", now: NOW }))!);
    const query = new URLSearchParams({ state: href.searchParams.get("state")!, ...more });
    const finish = (siteId: string) => engine.finishConnect({ siteId, domain: DOMAIN, query, now: NOW, send: founders(answers) });
    return { href, query, finish, said: await finish(by) };
  }
  const choose = (engine: Engine, id = `sc-domain:${DOMAIN}`, answers: Answers = {}) => engine.chooseEntry({ siteId: "s1", kind: answers.profiles ? "business_profile" : "search_console", domain: DOMAIN, id, now: NOW, send: founders(answers) });
  const monday = (engine: Engine, answers: Answers = {}, days = 7) => engine.readConnection({ siteId: "s1", domain: DOMAIN, now: new Date(NOW.getTime() + days * 86_400_000), send: founders(answers) });

  beforeEach(() => {
    sent = [];
    logs = [];
    db.reset();
    db.seed("users", [{ id: "u1", email: "founder@example.com" }]);
    db.seed("sites", [{ id: "s1", user_id: "u1" }, { id: "s2", user_id: "u2" }]);
    for (const level of ["log", "error", "warn"] as const) vi.spyOn(console, level).mockImplementation((...line) => void logs.push(line.join(" ")));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    expect(logs.join()).not.toMatch(/founder-refresh-token|fixture-access|client-secret|one-time/);
  });

  it("closed, it opens for the one account under review and asks neither Google nor the database for anyone", async () => {
    const closed = await load({});
    expect([closed.connectionsPossible("search_console"), closed.openFor("founder@example.com", "search_console")]).toEqual([false, false]);
    db.queries.length = 0;
    await monday(closed);
    expect([await closed.shownSearches("s1"), sent, db.queries]).toEqual([[], [], []]);
    const review = await load({ GOOGLE_REVIEW_ACCOUNT: "review@example.com" });
    expect([review.openFor("founder@example.com", "search_console"), review.openFor("Review@example.com", "search_console")]).toEqual([false, true]);
    const one = await load({ GOOGLE_SEARCH_CONSOLE_OPEN: "true" });
    expect([one.openFor("founder@example.com", "search_console"), one.openFor("founder@example.com", "business_profile")]).toEqual([true, false]);
  });

  it("asks for read-only access, keeps it sealed, and is finished once, by the founder who started it", async () => {
    const engine = await load();
    const other = await back(engine, {}, undefined, "s2");
    expect([other.said.answer, sent]).toEqual(["failed", []]);
    expect(other.href.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/webmasters.readonly");
    expect(other.href.searchParams.get("redirect_uri")).toMatch(/\/api\/google\/callback$/);
    expect(await other.finish("s1")).toEqual({ from: "setup", kind: "search_console", answer: "connected" });
    expect(row()).toMatchObject({ state: "connected", properties: [] });
    expect(JSON.stringify(db.rows("google_connections"))).not.toContain(TOKEN);
    expect((await other.finish("s1")).answer).toBe("failed");
    const late = await engine.startConnect({ siteId: "s1", kind: "search_console", from: "settings", now: new Date(NOW.getTime() - 3_600_000) });
    expect((await engine.finishConnect({ siteId: "s1", domain: DOMAIN, query: new URLSearchParams({ state: new URL(late!).searchParams.get("state")!, code: "one-time" }), now: NOW, send: founders() })).answer).toBe("failed");
  });

  it("keeps no access where it was declined, unanswered, empty or not this website's", async () => {
    const engine = await load();
    expect((await back(engine, {}, { error: "access_denied" })).said.answer).toBe("declined");
    for (const [answer, sites] of [["failed", ok({}, 500)], ["empty", ok({})], ["no-match", ok({ siteEntry: [{ siteUrl: `https://${DOMAIN}/`, permissionLevel: "siteUnverifiedUser" }, { siteUrl: "sc-domain:other.example", permissionLevel: "siteOwner" }] })]] as const) {
      sent = [];
      expect((await back(engine, { sites })).said.answer).toBe(answer);
      expect([row().sealed ?? null, revoked()]).toEqual([null, true]);
    }
    expect((await engine.standingOf("s1", "search_console")).state).toBe("no_match");
  });

  it("reads on Monday, is not measured where Google does not answer, and drops an access that ended", async () => {
    const engine = await load();
    await monday(engine);
    expect(sent).toEqual([]);
    await back(engine);
    sent = [];
    await monday(engine);
    expect([(await engine.standingOf("s1", "search_console")).state, sent]).toEqual(["choose", []]);
    await choose(engine);
    await monday(engine);
    expect(await engine.shownSearches("s1")).toEqual([{ query: "brunch cafe", impressions: 90, position: 14 }]);
    await monday(engine, { analytics: ok({}, 503) }, 14);
    expect([row().state, await engine.shownSearches("s1")]).toEqual(["connected", []]);
    await monday(engine, { token: ok({ error: "invalid_grant" }, 400) }, 21);
    expect(row()).toMatchObject({ state: "ended", sealed: null, reading: null });
  });

  const property = (siteUrl: string) => ({ siteUrl, permissionLevel: "siteOwner" });

  it("reads only the one property chosen of several, and refuses another website's and one Google does not list", async () => {
    const engine = await load(), [http, https] = [`http://${DOMAIN}/`, `https://${DOMAIN}/`];
    const several = { sites: ok({ siteEntry: ["sc-domain:other.example", http, https, `${https}blog/`].map(property) }) };
    await back(engine, several);
    expect(await engine.entriesToChoose({ siteId: "s1", kind: "search_console", domain: DOMAIN, now: NOW, send: founders(several) })).toMatchObject({ best: https, list: [{ id: https }, { id: http }, { why: "other" }, { why: "part" }] });
    for (const id of ["sc-domain:other.example", `${https}blog/`, `sc-domain:${DOMAIN}`]) expect(await choose(engine, id, several)).toBe(false);
    expect([row().properties, await choose(engine, http, several), row().properties]).toEqual([[], true, [http]]);
    sent = [];
    await monday(engine, several);
    expect(sent.filter((request) => request.url.endsWith("/query")).map((request) => request.url)).toEqual([expect.stringContaining(`/${encodeURIComponent(http)}/`)]);
  });

  it("asks again where the chosen property is gone, and takes no other", async () => {
    const engine = await load();
    await back(engine);
    await choose(engine);
    await monday(engine);
    sent = [];
    await monday(engine, { sites: ok({ siteEntry: [property(`https://${DOMAIN}/`)] }) }, 14);
    expect([(await engine.standingOf("s1", "search_console")).state, row().properties, await engine.shownSearches("s1"), sent.some((request) => request.url.endsWith("/query"))]).toEqual(["choose", [], [], false]);
  });

  it("disconnects by deleting the access, and ends the grant only where no other connection could rest on it", async () => {
    const engine = await load();
    await back(engine);
    db.seed("google_connections", [...db.rows("google_connections"), { site_id: "s2", kind: "search_console", state: "connected", sealed: "x" }]);
    expect([await engine.disconnect("s1", "search_console", founders()), row(), revoked()]).toEqual([true, undefined, false]);
    db.seed("google_connections", []);
    await back(engine);
    expect([await engine.disconnect("s1", "search_console", founders()), db.rows("google_connections"), revoked()]).toEqual([true, [], true]);
  });

  const shop = (id: string, websiteUri?: string) => ({ name: `locations/${id}`, title: "Café Aroma", storefrontAddress: { locality: "Leeds" }, ...(websiteUri === undefined ? {} : { websiteUri }) });
  const OURS = { profiles: ok({ locations: [shop("1", `https://www.${DOMAIN}/`), shop("2", "https://other.example")] }) };
  const PROFILE = ok({
    languageCode: "en",
    categories: { primaryCategory: { name: "categories/gcid:bakery" } },
    regularHours: { periods: [{ openDay: "FRIDAY", openTime: { hours: 18 }, closeDay: "SATURDAY", closeTime: { hours: 1, minutes: 30 } }, { openDay: "MONDAY", openTime: {}, closeDay: "TUESDAY", closeTime: {} }] },
    serviceArea: { places: { placeInfos: [{ placeName: "Leeds" }, { placeName: "York" }] } },
    serviceItems: [{ structuredServiceItem: { serviceTypeId: "job:cake" } }, { freeFormServiceItem: { label: { displayName: "Brunch" } } }, { structuredServiceItem: { serviceTypeId: "job:unnamed" } }],
  });
  const opening = async (answers: Answers) => (await import("@/lib/google/profile")).readProfile({ siteId: "s1", now: NOW, send: founders(answers) });

  it("sends a Business Profile nothing but a GET, from every call its client has", async () => {
    await load();
    const { profileClient } = await import("@/lib/vendors/gbp");
    const client = profileClient({ refreshToken: TOKEN, clientId: "client", clientSecret: "client-secret" }, founders({ ...OURS, profile: PROFILE }));
    for (const call of Object.values(client) as ((id: string) => Promise<unknown>)[]) await call("locations/1");
    const asked = sent.filter((request) => !request.url.endsWith("/token"));
    expect([asked.length, new Set(asked.map((request) => request.opts.method))]).toEqual([3, new Set(["GET"])]);
  });

  it("reads the chosen profile live, keeps nothing it says, and asks again where it is gone", async () => {
    const engine = await load();
    const { href, said } = await back(engine, OURS);
    expect([href.searchParams.get("scope"), said.kind, said.answer, row("s1", "business_profile").properties]).toEqual([MANAGE, "business_profile", "connected", []]);
    expect(await choose(engine, "locations/1", OURS)).toBe(true);
    expect(await opening({ profile: PROFILE })).toMatchObject({ hours: "Monday open 24 hours\nFriday 18:00–1:30", area: "Leeds, York", services: ["Cakes to order", "Brunch"] });
    const towns = Array.from({ length: 20 }, (_, n) => `Long Town Name ${n}`);
    const long = (await opening({ profile: ok({ serviceArea: { places: { placeInfos: towns.map((placeName) => ({ placeName })) } } }) })) as { area: string };
    expect([long.area.length <= 200, long.area]).toEqual([true, towns.slice(0, long.area.split(", ").length).join(", ")]);
    expect(JSON.stringify(db.rows("google_connections"))).not.toMatch(/Aroma|Leeds|Brunch|18:00/);
    expect([await opening({ profile: ok({}, 503) }), row("s1", "business_profile").state]).toEqual(["unread", "connected"]);
    expect([await opening({ profile: ok({}, 404) }), row("s1", "business_profile")]).toMatchObject([null, { state: "connected", properties: [] }]);
    await choose(engine, "locations/1", OURS);
    expect([await opening({ token: ok({ error: "invalid_grant" }, 400) }), row("s1", "business_profile")]).toMatchObject([null, { state: "ended", sealed: null }]);
  });

  it("asks which profile by the same choice, and keeps only one the account holds", async () => {
    const engine = await load();
    expect((await back(engine, { profiles: ok({}) })).said.answer).toBe("empty");
    const several = { profiles: ok({ locations: [shop("1"), shop("2")] }) };
    await back(engine, several);
    expect([(await engine.standingOf("s1", "business_profile")).state, await opening({ profile: PROFILE })]).toEqual(["choose", null]);
    expect([await choose(engine, "locations/9", several), await choose(engine, "locations/2", several), row("s1", "business_profile").properties]).toEqual([false, true, ["locations/2"]]);
  });

  it("keeps both kinds of access through two root changes while closed, still shown, and ends them", async () => {
    await back(await load(), OURS);
    await back(await load());
    const closed = { GOOGLE_SEARCH_CONSOLE_OPEN: "false", GOOGLE_BUSINESS_PROFILE_OPEN: "false" }, [first, second, third] = [process.env.IP_HASH_SALT!, "b".repeat(32), "c".repeat(32)];
    await (await load({ ...closed, IP_HASH_SALT: second, IP_HASH_SALT_PREVIOUS: first })).resealAll();
    sent = [];
    const engine = await load({ ...closed, IP_HASH_SALT: third, IP_HASH_SALT_PREVIOUS: second });
    expect([(await engine.standingOf("s1", "search_console")).state, (await engine.standingOf("s1", "business_profile")).state, sent]).toEqual(["choose", "choose", []]);
    // Ending the grant at Google takes the token itself, so it shows the access still opens.
    expect([await engine.disconnect("s1", "all", founders()), revoked()]).toEqual([true, true]);
  });

  it("ends one connection and leaves the other, and ends the grant only with the last", async () => {
    const engine = await load();
    await back(engine);
    await back(engine, OURS);
    expect([await engine.disconnect("s1", "business_profile", founders()), row().state, revoked()]).toEqual([true, "connected", false]);
    await back(engine, OURS);
    expect([await engine.disconnect("s1", "all", founders()), db.rows("google_connections"), revoked()]).toEqual([true, [], true]);
  });
});
