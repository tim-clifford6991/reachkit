// tests/scan/free/right-sized-suggestions.test.ts — issue 846
//
// An established category, through the real free pass: the route, the
// pipeline, the cost seam and its ledger, the market chain and selection
// are all real. DataForSEO is doubled at the global `fetch` its transport
// issues, and the double answers `keyword_suggestions` the way the vendor
// documents it: it applies the request's `filters` and `order_by`, then its
// `limit`. Without a filter it returns the seed's top rows by volume — the
// production scan of 2026-09-17 (848 ranked keywords, a category whose top
// suggestions are 165 000/mo) that bought fifty outsized rows and stored no
// question at all.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type DbQuery } from "../run/harness";
import { CAPS } from "../../../src/lib/config/constants";
import { toolUseMessage } from "../../llm/fixtures";
import type { FetchOutcome, RobotsPolicy } from "../../../src/lib/egress/types";
import type { StoredReport } from "../../../src/lib/scan/report";

const DOMAIN = "acme.com";
const OWN_RANKED = 848;
const CEILING = 8480; // max(300, 4 × 2120): its page at place 8 for a 2,120/mo search of its market

let scanId = "";
let run = 0;

const db = fakeDb();
vi.mock("@/lib/free-page/turn", async (original) => ({ ...(await original<object>()), flowOpen: () => false })); // The free page is closed.
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
vi.mock("next/server", () => ({
  after: (task: () => Promise<void>) => {
    void task();
  },
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

// ── The customer's own server ───────────────────────────────────────────

const HOME_HTML = `<!doctype html><html><head><title>Acme</title></head><body>
  <h1>Project management software for teams</h1>
  <h2>What is project management software?</h2>
  <p>One place for projects, tasks and client work. Teams that plan in one
     place ship 20% more on time, according to our 2026 survey of 900 teams.</p>
  <a href="/pricing">Pricing</a>
</body></html>`;

const PRICING_HTML = `<!doctype html><html><body><h1>Pricing</h1>
  <h2>What does it cost?</h2><p>One flat price of 99 euro per month, with
  unlimited users and a 30 day trial.</p></body></html>`;

const READ_AT = new Date(Date.now() - 60 * 60 * 1000);

vi.mock("@/lib/egress/safe-fetch", () => ({
  safeFetch: async (url: string): Promise<FetchOutcome> => {
    const html = url.includes("/pricing") ? PRICING_HTML : HOME_HTML;
    return { ok: true, status: 200, url, html, bytes: html.length, readAt: READ_AT, headers: {} };
  },
}));

vi.mock("@/lib/egress/robots", () => ({
  readRobots: async (origin: string): Promise<RobotsPolicy> => ({
    ok: true,
    origin,
    readAt: READ_AT,
    disallowsAll: false,
    disallowedAgents: {},
    sitemaps: [],
    absent: false,
  }),
}));

// ── Anthropic ───────────────────────────────────────────────────────────

const PROFILE_ANSWER = {
  category: "project management software",
  job: "run projects and client work in one place",
  offeringType: "saas",
  audienceTerms: ["teams", "agencies"],
  namedRivals: ["asana"],
  vocabulary: ["project management", "task management", "team collaboration"],
  brandTokens: ["acme"],
};

/** The profile call never answers, as photoai.com's did on 2026-12-09. */
let profileHangs = false;

vi.mock("@anthropic-ai/sdk", () => {
  class FakeAnthropic {
    messages = {
      create: async (request: { messages: { content: string }[] }) => {
        const input = request.messages[0]?.content ?? "";
        if (input.includes('"home"')) {
          if (profileHangs) return new Promise(() => undefined);
          return { content: [{ type: "text", text: JSON.stringify(PROFILE_ANSWER) }], usage: { input_tokens: 900, output_tokens: 220 } };
        }
        const answer = {
          questions: (JSON.parse(input) as { keywords: { id: string; keyword: string }[] }).keywords.map((row) => ({
            id: row.id,
            text: `What's the best ${row.keyword}?`,
          })),
        };
        return toolUseMessage(answer, 900, 220, "question-phrasing");
      },
    };
  }
  return { default: FakeAnthropic };
});

// ── DataForSEO ──────────────────────────────────────────────────────────

/** The seed's whole suggestion universe at the vendor: a head of outsized
 *  construction variants (the incident's rows), then a right-sized long
 *  tail the top-50 read never reached. */
const UNIVERSE: { keyword: string; volume: number; difficulty?: number }[] = [
  ...Array.from({ length: 28 }, (_, i) => ({ keyword: `construction project management software ${i + 1}`, volume: 165_000 })),
  { keyword: "construction project management software free", volume: 27_100 },
  { keyword: "project management software for construction", volume: 18_100 },
  { keyword: "construction project management software reviews", volume: 14_800 },
  { keyword: "construction project management software list", volume: 8_100 },
  ...Array.from({ length: 30 }, (_, i) => ({ keyword: `project management software ${i + 30_000}`, volume: 100_000 - i * 100 })),
  { keyword: "best project management software for agencies", volume: 2_400 },
  { keyword: "project management software pricing", volume: 1_900 },
  { keyword: "asana alternatives for project management", volume: 1_600 },
  { keyword: "project management software for small teams", volume: 1_300 },
  { keyword: "project management software comparison", volume: 1_000 },
  { keyword: "project management software for client work", volume: 880 },
  { keyword: "simple project management software", volume: 720 },
  { keyword: "project management software with time tracking", volume: 590 },
  { keyword: "project management software for marketing teams", volume: 480 },
  { keyword: "top project management software for startups", volume: 390 },
  { keyword: "project management software with client portal", volume: 320 },
  { keyword: "flat price project management software", volume: 260 },
  { keyword: "project management software for remote teams", volume: 210 },
  { keyword: "project management software unlimited users", volume: 170 },
];

type Condition = [string, string, number | null];
type Filter = Condition | (Filter | "and" | "or")[];

/** One `filters` expression, as the vendor documents it: a condition
 *  `[field, op, value]`, or conditions joined by "and" / "or", nested. */
function holds(row: { volume: number; difficulty?: number }, filter: Filter): boolean {
  if (typeof filter[0] === "string") {
    const [field, op, value] = filter as Condition;
    const actual = field === "keyword_info.search_volume" ? row.volume : field === "keyword_properties.keyword_difficulty" ? (row.difficulty ?? null) : undefined;
    expect(actual).not.toBe(undefined);
    if (op === "=") return actual === value;
    if (actual === null || value === null) return false;
    return op === ">=" ? actual! >= value : op === "<=" ? actual! <= value : false;
  }
  let result = holds(row, filter[0] as Filter);
  for (let i = 1; i < filter.length; i += 2) {
    const next = holds(row, filter[i + 1] as Filter);
    result = filter[i] === "or" ? result || next : result && next;
  }
  return result;
}

/** The vendor's documented behaviour for `filters` and a `field,desc`
 *  order: filter, order, then `limit`. */
function answerSuggestions(task: Record<string, unknown>): unknown[] {
  const filters = task.filters as Filter | undefined;
  const kept = UNIVERSE.filter((row) => filters === undefined || holds(row, filters));
  kept.sort((a, b) => b.volume - a.volume);
  return kept.slice(0, Number(task.limit)).map((row) => ({ keyword: row.keyword, keyword_info: { search_volume: row.volume } }));
}

function envelope(result: unknown): unknown {
  return { tasks: [{ id: "task-fixture", status_code: 20000, status_message: "Ok.", result: [result] }] };
}

const vendorRequests: { url: string; task: Record<string, unknown> }[] = [];

function vendorAnswer(url: string, task: Record<string, unknown>): unknown {
  if (url.includes("keyword_suggestions")) return envelope({ items: answerSuggestions(task) });
  if (url.includes("ranked_keywords")) {
    // The site's own footprint: a few rows bought, the vendor's total beside them.
    return envelope({
      total_count: OWN_RANKED,
      items: [
        {
          keyword_data: { keyword: "acme app", keyword_info: { search_volume: 40 } },
          ranked_serp_element: { serp_item: { rank_group: 1, url: `https://${DOMAIN}/` } },
        },
        {
          keyword_data: { keyword: "project management software for agencies", keyword_info: { search_volume: 2120 } },
          ranked_serp_element: { serp_item: { rank_group: 8, url: `https://${DOMAIN}/agencies` } },
        },
      ],
    });
  }
  return envelope({
    items: [
      { type: "organic", rank_group: 1, domain: "asana.com", url: "https://asana.com/", title: "Asana" },
      { type: "organic", rank_group: 2, domain: "monday.com", url: "https://monday.com/", title: "Monday" },
      { type: "ai_overview", asynchronous_ai_overview: true, references: [{ domain: "asana.com" }] },
    ],
  });
}

// ── The database ────────────────────────────────────────────────────────

function recordedLog(): unknown[] {
  const log: unknown[] = [];
  for (const call of db.rpcCalls) {
    if (call.fn !== "append_scan_stage_event" || call.args.p_scan_id !== scanId) continue;
    if (log.some((event) => typeof event === "object" && event !== null && "ending" in event)) break;
    log.push(call.args.p_event);
  }
  return log;
}

function answerQuery(query: DbQuery): unknown[] | null {
  if (query.verb !== "select") return null;
  if (query.table === "domain_blocks") return [];
  if (query.table === "fetches") return [];
  if (query.table !== "scans") return null;
  const columns = new Map(query.filters);
  if (columns.has("id")) return [{ id: scanId, status: "running", stopped_reason: null, stage_events: recordedLog() }];
  const claimed = db.queries.some((q) => q.table === "scans" && q.verb === "insert");
  if (claimed && columns.get("status") === "running" && columns.get("tier") === "free" && columns.has("domain")) {
    return [{ id: scanId, fromIncompleteRescan: false }];
  }
  return [];
}

const logLines: string[] = [];

beforeEach(() => {
  db.reset();
  vendorRequests.length = 0;
  logLines.length = 0;
  run += 1;
  profileHangs = false;
  scanId = `8468468${run}-8468-4846-8846-846846846846`;
  db.answer = answerQuery;
  db.singles.set("scans", { id: scanId });
  vi.spyOn(console, "log").mockImplementation((line: unknown) => {
    logLines.push(String(line));
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown[]) : [];
      const task = (body[0] ?? {}) as Record<string, unknown>;
      vendorRequests.push({ url, task });
      return { ok: true, status: 200, statusText: "OK", json: async () => vendorAnswer(url, task) };
    })
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function scan(): Promise<Record<string, unknown>> {
  const { POST } = await import("../../../src/app/api/scan/route");
  const { progress } = await import("../../../src/lib/scan/stages");
  const started = await POST(
    new Request("https://app.example.com/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${run}` },
      body: JSON.stringify({ value: DOMAIN }),
    })
  );
  expect(started.status).toBe(200);
  const { scanId: started_id } = (await started.json()) as { scanId: string };
  for await (const event of progress(started_id)) if ("ending" in event) break;
  const store = db.rpcCalls.find((c) => c.fn === "store_current_report");
  if (!store) throw new Error("the pass stored no report");
  return store.args;
}

describe("an established category buys its right-sized market, not its head (issue 846)", () => {
  it("the fixture is the incident: the seed's top 50 by volume hold no row under the ceiling", () => {
    const top = answerSuggestions({ limit: 50 });
    expect(top).toHaveLength(50);
    expect(top.every((row) => (row as { keyword_info: { search_volume: number } }).keyword_info.search_volume > CEILING)).toBe(true);
  });

  it("the free pass asks for the bands over 8480/mo and difficulty 59, stores questions, is not market_too_small, and spends inside the free cap", async () => {
    const stored = await scan();

    const suggestions = vendorRequests.filter((r) => r.url.includes("keyword_suggestions"));
    expect(suggestions.length).toBeGreaterThan(0);
    for (const request of suggestions) {
      expect(request.task.filters).toEqual([
        ["keyword_info.search_volume", ">=", 10],
        "and",
        [["keyword_properties.keyword_difficulty", "<=", 60], "or", ["keyword_properties.keyword_difficulty", "=", null]],
        "and",
        [["keyword_properties.keyword_difficulty", "<=", 60], "or", ["keyword_info.search_volume", "<=", 9600]],
      ]);
      expect(request.task.order_by).toEqual(["keyword_info.search_volume,desc"]);
    }

    const report = stored.p_report as { questions: { kind: string; value?: unknown[] } };
    expect(report.questions.kind).not.toBe("unmeasured");
    expect(report.questions.value?.length ?? 0).toBeGreaterThan(0);

    const passes = logLines.filter((line) => line.includes('"event":"scan_pass"'));
    expect(passes).toHaveLength(1);
    expect(passes[0]).not.toContain("market_too_small");

    const spent = db.queries
      .filter((q) => q.table === "fetches" && q.verb === "insert")
      .reduce((total, q) => total + Number(q.values?.cost_cents), 0);
    expect(spent).toBeLessThanOrEqual(CAPS.FREE_C);
    expect(Number(stored.p_cost_cents)).toBeLessThanOrEqual(CAPS.FREE_C);
  }, 30_000);
});

describe("a free pass whose market stage runs out before the profile answers", () => {
  it("is stored cut short with its site checks and score, so the visitor is offered a full re-scan at once", async () => {
    profileHangs = true;
    // The market stage's clock, run at once: the profile call it waits on never answers either way.
    const real = globalThis.setTimeout;
    vi.stubGlobal("setTimeout", ((fn: () => void, ms?: number) => real(fn, ms !== undefined && ms > 30_000 && ms <= 33_000 ? 0 : ms)) as unknown as typeof setTimeout);
    const { offersFreeScan } = await import("../../../src/lib/scan/free-scan-offer");
    const report = (await scan()).p_report as StoredReport;

    expect(report.market).toMatchObject({ kind: "unmeasured", reason: "not_attempted" });
    expect(report).toMatchObject({ complete: false, stoppedReason: "time_ceiling" });
    expect(report.siteIssues).not.toBeNull();
    expect(report.verdict.scoreAndBand.kind).toBe("measured");
    expect(offersFreeScan(report, new Date())).toEqual({ offers: true, because: "incomplete" });
    // The re-scan it admits, cut short too, is offered nothing further until the report is 7 days old (REQ-001 c14).
    expect([6, 7].map((d) => offersFreeScan({ ...report, fromIncompleteRescan: true }, new Date(new Date(report.verdict.measuredAt).getTime() + d * 86_400_000)))).toEqual([{ offers: false }, { offers: true, because: "age" }]);
  }, 30_000);
});
