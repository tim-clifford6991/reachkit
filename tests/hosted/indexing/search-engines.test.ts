// tests/hosted/indexing/search-engines.test.ts — issue 1553, the SEO
// metrics review's R2.
//
// The weekly step for one site, through the real Search Console client with
// every vendor answered by fixtures: the host is verified by the meta method
// and its sitemap submitted, and each page's reading is stored. Without
// credentials nothing is asked and the reading still holds what ReachKit's own rows prove. A page the hub never accepted is announced
// once, and never twice. No suite calls Google.
import { generateKeyPairSync } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
