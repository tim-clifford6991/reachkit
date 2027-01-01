// A paid pass of a site whose home was not read: its market is never guessed (SPEC §6). The pass, the cost seam, the measurement and the
// store are the product's own; the site's server, the vendors, the model and Postgres are doubles.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type DbQuery } from "../run/harness";
import { PRICE_BOOK } from "../../../src/lib/config/constants";
import { briefAnswer, toolUseMessage } from "../../llm/fixtures";
import { asQueue, pollTheQueueAtOnce, type SeenRequest } from "../../vendors/harness";
import type { FetchOutcome, RobotsPolicy } from "../../../src/lib/egress/types";
import type { StoredReport } from "../../../src/lib/scan/report";
import { setSiteLocaleStore } from "../../stores";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

// ── The site's own server ───────────────────────────────────────────────

const READ_AT = new Date(Date.now() - 60 * 60 * 1000);
const challenge = (name: string): string =>
  readFileSync(path.join(__dirname, "../../measure/domain/fixtures/challenge", name), "utf8");

interface Served {
  status: number;
  headers: Record<string, string>;
  html: string;
}
/** What each site's protection answered the `reachkit-measure` reader on
 *  2026-10-10. Every address of the site is answered the same way. */
const PROTECTED: Readonly<Record<string, Served>> = {
  "sage.com": { status: 403, headers: { server: "cloudflare" }, html: challenge("cloudflare-block.sage.com.html") },
};
const READABLE: Served = {
  status: 200,
  headers: {},
  html: `<!doctype html><html lang="en"><head><title>Acme</title></head><body>
    <h1>User onboarding software for product teams</h1>
    <h2>What is user onboarding?</h2>
    <p>Onboarding is how a new user reaches their first success. Teams that guide the first
       session see 30% more activation in the first 7 days.</p></body></html>`,
};

let served: Served = READABLE;
vi.mock("@/lib/egress/safe-fetch", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  safeFetch: async (url: string): Promise<FetchOutcome> => ({
    ok: true,
    status: served.status,
    url,
    html: served.html,
    bytes: served.html.length,
    readAt: READ_AT,
    headers: served.headers,
  }),
}));
vi.mock("@/lib/egress/dns", () => ({ resolvesInDns: async () => true }));
vi.mock("@/lib/egress/robots", () => ({
  readRobots: async (origin: string): Promise<RobotsPolicy> => ({
    ok: true,
    origin,
    readAt: READ_AT,
    disallowsAll: false,
    disallowedAgents: {},
    sitemaps: [], absent: true,
  }),
}));

// ── The model ───────────────────────────────────────────────────────────

type ModelRequest = { messages: { content: string }[] };
/** A test's own answer to a model call. */
let scripted: ((input: string) => unknown | undefined) | null = null;

vi.mock("@anthropic-ai/sdk", () => {
  class ScriptedAnthropic {
    messages = {
      create: async (request: ModelRequest) => {
        const input = request.messages[0]?.content ?? "";
        const answer = scripted?.(input);
        if (answer === undefined) throw new Error("blocked-site-market: a model call with no scripted answer");
        return toolUseMessage(answer, 900, 220, input.includes('"keywords"') ? "question-phrasing" : "brief");
      },
    };
  }
  return { default: ScriptedAnthropic };
});

/** The phrasing as a double, for the cases that are not about the wording. */
function echoPhrasing(input: string): unknown | undefined {
  if (!input.includes('"keywords"')) return undefined;
  const asked = JSON.parse(input) as { keywords: { id: string; keyword: string }[] };
  return { questions: asked.keywords.map((row) => ({ id: row.id, text: `What is the best ${row.keyword}?` })) };
}

// ── DataForSEO ──────────────────────────────────────────────────────────

const envelope = (result: unknown): unknown => ({ tasks: [{ id: "task-double", status_code: 20000, status_message: "Ok.", result: [result] }] });
const labsRequests: { url: string; task: Record<string, unknown> }[] = [];
/** A test's own answer to a Labs request. */
let labsDouble: ((url: string, task: Record<string, unknown>) => unknown | undefined) | null = null;

/** Where every DataForSEO task of the pass was bought, in order. */
const boughtIn: { url: string; location: unknown }[] = [];

function vendor(request: SeenRequest): unknown {
  const task = request.task ?? {};
  boughtIn.push({ url: request.url, location: task.location_name });
  // The vendor's browser met the protection too: no page came back.
  if (request.url.includes("/on_page/")) return { tasks: [{ id: "task-double", status_code: 50000, status_message: "Internal Error.", result: null }] };
  if (request.url.includes("/dataforseo_labs/")) {
    labsRequests.push({ url: request.url, task });
    const doubled = labsDouble?.(request.url, task);
    if (doubled === undefined) throw new Error(`blocked-site-market: a Labs request with no answer: ${request.url}`);
    return doubled;
  }
  // A question's top ten, and an AI Overview over it: the site is in neither.
  return envelope({
    items: [
      { type: "organic", rank_group: 1, domain: "rival-one.example", url: "https://rival-one.example/", title: "Rival One" },
      { type: "organic", rank_group: 2, domain: "rival-two.example", url: "https://rival-two.example/", title: "Rival Two" },
      { type: "ai_overview", asynchronous_ai_overview: true, references: [{ domain: "rival-one.example" }] },
    ],
  });
}

// ── The database ────────────────────────────────────────────────────────

let scanId = "";
let pass = 0;

function answerQuery(query: DbQuery): unknown[] | null {
  if (query.verb !== "select") return null;
  if (query.table === "domain_blocks" || query.table === "fetches") return [];
  if (query.table !== "scans") return null;
  const columns = new Map(query.filters);
  if (columns.has("id")) return [{ id: scanId, status: "running", stopped_reason: null, stage_events: [] }];
  return [];
}

beforeEach(() => {
  db.reset();
  labsRequests.length = 0;
  boughtIn.length = 0;
  scripted = null;
  labsDouble = null;
  served = READABLE;
  pass += 1;
  scanId = `1387138${pass % 10}-1387-4387-8387-13871387138${Math.floor(pass / 10)}`;
  db.answer = answerQuery;
  db.singles.set("scans", { id: scanId });
  pollTheQueueAtOnce(2000);
  const answer = asQueue(vendor);
  let index = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown[]) : [];
      const task = typeof body[0] === "object" && body[0] !== null ? (body[0] as Record<string, unknown>) : undefined;
      return { ok: true, status: 200, statusText: "OK", json: async () => answer({ url, method: init?.method ?? "GET", task }, index++) };
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const PASS_TIMEOUT_MS = 30_000;

describe("a paying site whose home was not read never stores a guessed market (SPEC §6, D66)", () => {
  type ListingRow = { url: string; title: string; description: string };
  const listingFixture = (name: string): ListingRow[] =>
    JSON.parse(readFileSync(path.join(__dirname, "../../locale/fixtures/listing", `${name}.json`), "utf8")) as ListingRow[];
  /** The ranked answer, as DataForSEO shapes it, holding these rows. */
  const rankedAnswer = (rows: readonly ListingRow[]): unknown =>
    envelope({
      total_count: rows.length,
      items_count: rows.length,
      items: rows.map((row, i) => ({
        keyword_data: { keyword: `search ${i}`, keyword_info: { search_volume: 1000 }, keyword_properties: { keyword_difficulty: 30 } },
        ranked_serp_element: { serp_item: { type: "organic", rank_group: i + 1, rank_absolute: i + 1, ...row } },
      })),
    });
  const failedTask = { tasks: [{ id: "task-double", status_code: 50000, status_message: "Internal Error.", result: null }] };

  /** A deep pass for a site, to the end of reading the site unless `whole`: what it stored as the site's market, and the locale every ranked read was bought in. */
  async function paidPass(
    domain: string,
    listing: readonly ListingRow[],
    whole = false,
    labs: (url: string) => unknown | undefined = (url) => (url.includes("ranked_keywords") ? rankedAnswer(listing) : failedTask)
  ): Promise<{ written: unknown[]; rankedIn: unknown[] }> {
    const written: unknown[] = [];
    setSiteLocaleStore({ read: async () => null, write: async (_site, locale) => void written.push(locale) });
    labsDouble = labs;
    // The row the paid pass adopts, claimed before it.
    db.answer = (query) =>
      query.table === "scans" && query.verb === "select" && new Map(query.filters).get("site_id") === "site-1797"
        ? [{ id: scanId, fromIncompleteRescan: false }]
        : query.table === "sites"
          ? [{ id: "site-1797", domain, category: null, competitors: [], tracked_prompts: null, market: null, country: null, language: null }] : answerQuery(query);
    const { runScan } = await import("../../../src/lib/scan/run");
    await runScan({
      domain,
      siteId: "site-1797",
      tier: "weekly", first: true,
      // The write is made as the site is read; nothing after it is this suite's.
      onStage: (stage) => {
        if (!whole && stage === "reading_access_rules") throw new Error("stop after reading the site");
      },
    });
    const rankedIn = labsRequests.filter((request) => request.url.includes("ranked_keywords")).map((request) => request.task.location_name);
    return { written, rankedIn };
  }

  it("a protected .com whose listing names no country makes no write", async () => {
    served = PROTECTED["sage.com"] as Served;
    const { written, rankedIn } = await paidPass("sage.com", listingFixture("software-saas"));
    expect(rankedIn).toEqual(["United States"]);
    expect(written).toEqual([]);
    const report = db.rpcCalls.find((call) => call.fn === "store_current_report")?.args.p_report as StoredReport | undefined;
    expect(report?.locale).toEqual({ country: "US", language: "en", basis: "default" });
  }, PASS_TIMEOUT_MS);

  it("a protected .com whose listing reads as the United Kingdom stores GB in English, never US", async () => {
    served = PROTECTED["sage.com"] as Served;
    const { written } = await paidPass("sage.com", listingFixture("local-service-trades-directory"));
    expect(written).toEqual([{ country: "GB", language: "en" }]);
  }, PASS_TIMEOUT_MS);

  /** A listing long enough for a market to be read from it: the fixture's rows, each page listed again. */
  const widened = (rows: readonly ListingRow[]): ListingRow[] =>
    Array.from({ length: 4 }, (_, n) => rows.map((row) => ({ ...row, url: `${row.url}?p=${n}` }))).flat();
  const TRADES_PROFILE = {
    category: "trades directory",
    job: "find a vetted local tradesperson",
    offeringType: "marketplace",
    audienceTerms: ["homeowners", "landlords"],
    namedRivals: [],
    vocabulary: ["electrician", "roofer", "boiler"],
    brandTokens: ["tradefinder"],
  };
  const TRADES = ["electrician", "roofer", "plumber", "boiler engineer", "plasterer", "carpenter", "gas engineer", "builder", "painter and decorator", "locksmith"];
  /** The market a trades directory is searched in: its ranked rows, and what each seed suggests. */
  const tradesMarket = (url: string): unknown | undefined =>
    url.includes("ranked_keywords")
      ? rankedAnswer(widened(listingFixture("local-service-trades-directory")))
      : url.includes("keyword_suggestions")
        ? envelope({
            items: TRADES.flatMap((trade, i) =>
              ["near me", "cost", "reviews"].map((tail, j) => ({
                keyword: `${trade} ${tail}`,
                keyword_info: { search_volume: 290 - i * 20 - j * 5 },
                keyword_properties: { keyword_difficulty: 20 },
              }))
            ),
          })
        : failedTask;
  const rankedBought = (): { url: string; location: unknown }[] => boughtIn.filter((row) => row.url.includes("ranked_keywords"));
  const rankedCents = (): number[] =>
    db.queries
      .filter((q) => q.table === "fetches" && q.verb === "insert" && String(q.values?.source).endsWith("ranked_keywords"))
      .map((q) => Number(q.values?.cost_cents));

  it("a paying protected .com whose listing reads as the United Kingdom is measured again there before anything else is bought (R11)", async () => {
    served = PROTECTED["sage.com"] as Served;
    scripted = (input) => echoPhrasing(input) ?? (input.includes('"evidence"') ? briefAnswer(TRADES_PROFILE) : undefined);
    const { written } = await paidPass("sage.com", widened(listingFixture("local-service-trades-directory")), true, tradesMarket);

    // One extra ranked read, in the listing's country, and every purchase after it there too.
    expect(rankedBought().map((row) => row.location)).toEqual(["United States", "United Kingdom"]);
    const after = boughtIn.slice(boughtIn.indexOf(rankedBought()[1]!) + 1);
    expect(new Set(after.map((row) => new URL(row.url).pathname.split("/")[2]))).toEqual(new Set(["dataforseo_labs", "serp", "ai_optimization"]));
    for (const row of after) expect(row.location).toBe("United Kingdom");
    expect(rankedCents()).toEqual([PRICE_BOOK.RANKED_PAID_COST_C, PRICE_BOOK.RANKED_PAID_COST_C]);
    expect(written).toEqual([{ country: "GB", language: "en" }]);
    const report = db.rpcCalls.find((call) => call.fn === "store_current_report")?.args.p_report as StoredReport | undefined;
    expect(report?.locale).toEqual({ country: "GB", language: "en" });
  }, PASS_TIMEOUT_MS);

  it("a paying pass whose listing agrees with the guess, or reads no country, buys no extra ranked read", async () => {
    served = PROTECTED["sage.com"] as Served;
    await paidPass("sage.com", listingFixture("local-service-us-plumber"));
    expect(rankedBought().map((row) => row.location)).toEqual(["United States"]);
    boughtIn.length = 0;
    labsRequests.length = 0;
    db.queries.length = 0;
    await paidPass("sage.com", listingFixture("software-saas"));
    expect(rankedBought().map((row) => row.location)).toEqual(["United States"]);
  }, PASS_TIMEOUT_MS);

  it("the same pass with its home read stores what it read, as before", async () => {
    served = READABLE;
    const { written } = await paidPass("sage.com", listingFixture("software-saas"));
    expect(written).toEqual([{ country: "US", language: "en" }]);
  }, PASS_TIMEOUT_MS);
});
