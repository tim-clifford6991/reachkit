// tests/costs/vendor-failure-row.test.ts — issue #504
//
// "A failed or unparseable DataForSEO call ledgers a null payload." The
// vendor path had #479's hole: `run()` answered `null` for a 5xx, a timeout
// or a result the parser did not know, `fetches.payload` is `not null`, and
// the insert's throw became the stage's reason. This suite drives every
// failure kind `src/lib/vendors/dataforseo/envelope.ts` names through the
// real vendor client, the real `withCostContext().recordFetch` and the real
// `writeFetchRow`, against the memory store (`fakeDb`), and asserts the row
// the insert was handed: the failure's own shape, never a null, at the cost
// the envelope's header states — 0 cents where DataForSEO refused the call
// (it does not bill a failed task), the reservation where the call may have
// run. The live column constraint itself is `fetches-schema.test.ts`'s.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../scan/run/harness";
import { envelope, setEnvFixture, stubVendorFetch, taskCreated, taskInQueue } from "../vendors/harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));
// The product-wide day ledger is `daily.test.ts`'s; here it is open and
// empty, so nothing but the failure decides what the row carries.
vi.mock("@/lib/costs/daily", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/lib/costs/daily")>()),
  openDayLedger: async () => ({ spentCents: () => 0, refresh: async () => {}, ceilingReached: () => false, add: () => {} }),
}));

setEnvFixture();
const { withCostContext, isVendorFailure } = await import("../../src/lib/costs");
const { registerVendorCreditSink } = await import("../../src/lib/costs/sinks");
const { isEmptyPayload, readCache } = await import("../../src/lib/costs/cache");
const { rankedKeywords } = await import("../../src/lib/vendors/dataforseo/labs");
const { serpOrganic } = await import("../../src/lib/vendors/dataforseo/serp");
const { callEndpoint, ledgered } = await import("../../src/lib/vendors/dataforseo/envelope");
const { PRICE_BOOK, VENDOR } = await import("../../src/lib/config/constants");
const { sizeRivals } = await import("../../src/lib/market/rivals/size");
const { withPurse } = await import("../../src/lib/scan/pass/sections");

const RANKED = "dataforseo_labs/google/ranked_keywords";
const SERP = "serp/google/organic";

function fetchInserts(): Record<string, unknown>[] {
  return db.queries.filter((q) => q.table === "fetches" && q.verb === "insert").map((q) => q.values ?? {});
}

async function inContext<T>(body: Parameters<typeof withCostContext<T>>[1]): Promise<T> {
  return withCostContext({ scanId: "scan-504", cap: "DEEP", policyVersion: 1, rollUp: "none" }, body);
}

/** A `fetch` that answers 200 with a body that is not JSON. */
function stubNonJsonBody(): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => {
        throw new SyntaxError("Unexpected token < in JSON at position 0");
      },
    }))
  );
}

beforeEach(() => {
  db.reset();
  db.rows.set("scans", [{ cost_cents: 0 }]);
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("issue #504 — a failed vendor call is a row, never a null payload", () => {
  it.each([
    ["an HTTP 502", () => ({ status: 502, statusText: "Bad Gateway" }), "http_502", false],
    ["a task-level error code", () => envelope(undefined, 40501), "task_40501", false],
    [
      "a timeout",
      () => {
        throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      },
      "timeout",
      true,
    ],
    [
      "a dropped connection",
      () => {
        throw new Error("connect ECONNREFUSED 203.0.113.9:443");
      },
      "transport",
      true,
    ],
    ["a response carrying no task", () => ({}), "unparseable", true],
    ["a completed task with no result", () => envelope(undefined, 20000), "unparseable", true],
    ["a result whose shape the parser does not know", () => envelope({ items: "not an array" }), "unparseable", true],
  ] as const)("%s is ledgered as `%s`, billed: %s", async (_name, answer, kind, billed) => {
    stubVendorFetch(answer as () => unknown);
    const heard: unknown[] = [];
    const result = await inContext((c) =>
      rankedKeywords(c, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 50, onFailure: (f) => heard.push(f) })
    );

    expect(result).toMatchObject({ kind: "unmeasured", reason: "undeterminable" });
    const rows = fetchInserts();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.payload).not.toBeNull();
    expect(row.payload).toEqual({ vendorFailure: kind, endpoint: RANKED, billed });
    expect(isVendorFailure(row.payload)).toBe(true);
    expect(row).toMatchObject({ scan_id: "scan-504", source: RANKED });
    // DataForSEO does not bill a call it refused; one that may have run is
    // ledgered at what was reserved for it.
    expect(Number(row.reserved_cents)).toBeGreaterThan(0);
    expect(row.cost_cents).toBe(billed ? row.reserved_cents : 0);
    // The stage that asked is told the same failure the row carries.
    expect(heard).toEqual([row.payload]);
  });

  it("a 2xx body that is not JSON is `unparseable`, billed at the reservation", async () => {
    stubNonJsonBody();
    await inContext((c) => rankedKeywords(c, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 50 }));
    const row = fetchInserts()[0]!;
    expect(row.payload).toEqual({ vendorFailure: "unparseable", endpoint: RANKED, billed: true });
    expect(row.cost_cents).toBe(row.reserved_cents);
  });

  it("a standard-queue task still in the queue at the pinned deadline is `deadline`, billed — the post was charged", async () => {
    stubVendorFetch((_request, index) => (index === 0 ? taskCreated() : taskInQueue()));
    vi.useFakeTimers();
    const pending = inContext((c) =>
      serpOrganic(c, { locale: { country: "US", language: "en" },
        query: "best crm",
        mode: "std",
        loadAsyncAiOverview: false,
        scope: { site: "site-1" },
        freshnessDays: 30,
      })
    );
    await vi.advanceTimersByTimeAsync((VENDOR.stdQueueDeadlineMin + 1) * 60 * 1000);
    const result = await pending;

    expect(result).toMatchObject({ kind: "unmeasured", reason: "undeterminable" });
    const row = fetchInserts()[0]!;
    // The task's id stays on the row (#1160): it is paid for, the vendor
    // still answers it, and a later step reads it without buying it again.
    expect(row.payload).toEqual({ vendorFailure: "deadline", endpoint: SERP, billed: true, taskId: "task-id-fixture" });
    expect(row.cost_cents).toBe(row.reserved_cents);
  });
  it("a task the last ask left on the queue is read, not posted again, and its row is no longer failed spend", async () => {
    db.rows.set("fetches", [{ id: "row-held", created_at: new Date().toISOString(), payload: { vendorFailure: "deadline", endpoint: "serp/google/ai_mode", billed: true, taskId: "task-id-fixture" } }]); const vendor = stubVendorFetch(() => envelope({ items: [{ type: "ai_overview", markdown: "An answer.", references: [] }] })), result = await inContext(async (c) => (await import("../../src/lib/vendors/dataforseo/ai")).aiMode(c, { query: "best crm", mode: "std", scope: { site: "site-1" }, locale: { country: "US", language: "en" } }));
    expect([result.kind, vendor.requests.map((r) => r.method), fetchInserts(), db.queries.find((q) => q.verb === "update")]).toMatchObject(["measured", ["GET"], [], { filters: [["id", "row-held"]], values: { outcome: "ok" } }]);
  });

  it("a `task_post` the standard queue did not accept is its task code, unbilled", async () => {
    stubVendorFetch(() => envelope(undefined, 40501));
    await inContext((c) =>
      serpOrganic(c, { locale: { country: "US", language: "en" },
        query: "best crm",
        mode: "std",
        loadAsyncAiOverview: false,
        scope: { site: "site-1" },
        freshnessDays: 30,
      })
    );
    const row = fetchInserts()[0]!;
    expect(row.payload).toEqual({ vendorFailure: "task_40501", endpoint: SERP, billed: false });
    expect(row.cost_cents).toBe(0);
  });

  it("a failed task on a flagged SERP is not settled by the surcharge rule: unbilled is 0", async () => {
    stubVendorFetch(() => ({ status: 500, statusText: "Internal Server Error" }));
    await inContext((c) =>
      serpOrganic(c, { locale: { country: "US", language: "en" },
        query: "best crm",
        mode: "live",
        loadAsyncAiOverview: true,
        scope: { site: "site-1" },
        freshnessDays: 30,
      })
    );
    const row = fetchInserts()[0]!;
    expect(row.payload).toEqual({ vendorFailure: "http_500", endpoint: SERP, billed: false });
    expect(row.cost_cents).toBe(0);
  });

  it("a mode the endpoint has no surface for is `no_surface`, never sent and unbilled", async () => {
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    await inContext((c) =>
      ledgered(c, {
        source: "fixture/endpoint",
        cacheKey: "k",
        freshnessDays: 7,
        costCents: 1.2,
        fetch: () => callEndpoint({}, "live", { country: "US", language: "en" }, {}),
        parse: () => [],
      })
    );
    expect(stub.requests).toHaveLength(0);
    const row = fetchInserts()[0]!;
    expect(row.payload).toEqual({ vendorFailure: "no_surface", endpoint: "fixture/endpoint", billed: false });
    expect(row.cost_cents).toBe(0);
  });

  it("the vendor_call log line names the failure and its bill, never the request", async () => {
    const lines: Record<string, unknown>[] = [];
    vi.spyOn(console, "log").mockImplementation((line: unknown) => {
      if (typeof line === "string") lines.push(JSON.parse(line) as Record<string, unknown>);
    });
    stubVendorFetch(() => ({ status: 503, statusText: "Service Unavailable" }));
    await inContext((c) => rankedKeywords(c, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 50 }));
    expect(lines.filter((l) => l.event === "vendor_call")).toEqual([
      expect.objectContaining({ source: RANKED, outcome: "failed", failure: "http_503", billed: false, costCents: 0 }),
    ]);
  });
});

// The vendor's documented envelope for a refusal for lack of credit
// (https://docs.dataforseo.com/v3/appendix/errors/): on the task, and at
// the top level with no task at all.
const fundsFixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../vendors/fixtures/${name}.json`, import.meta.url), "utf8"));

describe("a refusal for lack of credit is named and never billed", () => {
  it.each([
    ["HTTP 402", "http_402", () => ({ status: 402, statusText: "Payment Required" })],
    ["a task-level 40210", "task_40210", () => fundsFixture("funds-refused-task")],
    ["a top-level 40210 with no task", "task_40210", () => fundsFixture("funds-refused-top-level")],
    ["a top-level 40200 with no task", "task_40200", () => ({ ...(fundsFixture("funds-refused-top-level") as object), status_code: 40200, status_message: "Payment Required." })],
  ] as const)("%s is ledgered at 0¢ as `%s`", async (_name, kind, answer) => {
    stubVendorFetch(answer as () => unknown);
    const result = await inContext((c) => rankedKeywords(c, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 50 }));

    expect(result).toMatchObject({ kind: "unmeasured", reason: "undeterminable" });
    const row = fetchInserts()[0]!;
    expect(row.payload).toEqual({ vendorFailure: kind, endpoint: RANKED, billed: false, funds: true });
    expect(Number(row.reserved_cents)).toBeGreaterThan(0);
    expect(row.cost_cents).toBe(0);
  });

  it("a refused `task_post` is 0¢ too, and the run logs vendor_funds_refused once however many calls it refused", async () => {
    const warned: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((line: unknown) => void warned.push(String(line)));
    const told: string[] = [];
    registerVendorCreditSink((vendor) => void told.push(vendor));
    stubVendorFetch(() => fundsFixture("funds-refused-top-level"));
    const serp = (query: string) => (c: Parameters<typeof serpOrganic>[0]) =>
      serpOrganic(c, { locale: { country: "US", language: "en" }, query, mode: "std", loadAsyncAiOverview: false, scope: { site: "site-1" }, freshnessDays: 30 });
    const results = await inContext(async (c) => [await serp("best crm")(c), await serp("crm pricing")(c), c.fundsRefused?.()]);

    expect(results.slice(0, 2)).toEqual([expect.objectContaining({ kind: "unmeasured" }), expect.objectContaining({ kind: "unmeasured" })]);
    expect(results[2]).toBe(true);
    expect(fetchInserts().map((row) => row.cost_cents)).toEqual([0, 0]);
    expect(warned.filter((line) => line.includes('"vendor_funds_refused"'))).toHaveLength(1);
    registerVendorCreditSink(null);
    expect(told).toEqual(["DataForSEO"]);
  });

  it("a top-level 50001 is the vendor's own fault, not funds: it stays an ordinary unparseable answer", async () => {
    stubVendorFetch(() => ({ ...(fundsFixture("funds-refused-top-level") as object), status_code: 50001, status_message: "Error while checking the balance." }));
    await inContext((c) => rankedKeywords(c, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 50 }));
    const row = fetchInserts()[0]!;
    expect(row.payload).toEqual({ vendorFailure: "unparseable", endpoint: RANKED, billed: true });
  });
});

describe('BUILD §6.4, "no negative cache" — a ledgered vendor failure is never served back', () => {
  const failure = { vendorFailure: "http_502", endpoint: RANKED, billed: false };

  it("the failure shape is the zero-result shape to the cache", () => {
    expect(isEmptyPayload(failure)).toBe(true);
    expect(isEmptyPayload({ ...failure, vendorFailure: "unparseable", billed: true })).toBe(true);
  });

  it("a window holding only a failure is a miss, so the next scan buys the call again", async () => {
    db.rows.set("fetches", [{ payload: failure }]);
    const hit = await readCache({ source: RANKED, cacheKey: "k", policyVersion: 1, freshnessDays: 7 });
    expect(hit).toBeNull();
  });

  it("an empty own ranked read is bought once in a weekly pass, and again by the next pass", async () => {
    const vendor = stubVendorFetch(() => envelope({ items: [] }));
    db.answer = (q) => (q.table !== "fetches" || q.verb !== "select" ? null : fetchInserts().filter((row) => q.filters.every(([column, value]) => column === "created_at" || row[column] === value)));
    const pass = (scanId: string) =>
      withCostContext({ scanId, cap: "WEEK", policyVersion: 1, rollUp: "none" }, (c) => rankedKeywords(c, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 300, windowDays: 0 }));
    expect([(await pass("week-1")).kind, (await pass("week-1")).kind, vendor.requests.length]).toEqual(["unmeasured", "unmeasured", 1]);
    await pass("week-2");
    expect(vendor.requests).toHaveLength(2);
  });

  it("a week's one rival purchase: the empty rival is not bought again, and the cached ones are sized after it is spent", async () => {
    const vendor = stubVendorFetch(() => envelope({ items: [] }));
    const at = new Date();
    const answer = { rows: [{ keyword: "crm", position: 3, searchVolume: 100, url: "https://a.example/" }], total: 40 };
    db.answer = (q) => {
      if (q.table !== "fetches" || q.verb !== "select") return null;
      const key = String(q.filters.find(([column]) => column === "cache_key")?.[1]);
      return /^[ab]\.example\|/.test(key) ? [{ payload: answer, created_at: at.toISOString() }] : fetchInserts().filter((row) => row.cache_key === key);
    };
    const week = (rivals: string[]) =>
      withCostContext({ scanId: "week-1", cap: "WEEK", policyVersion: 1, rollUp: "none" }, (c) => sizeRivals(withPurse(c, PRICE_BOOK.RANKED_RIVAL_COST_C), { rivals, ownRanked: 40, at, locale: { country: "US", language: "en" } }));
    const sized = await week(["empty.example", "a.example", "b.example"]);
    expect(sized.kind === "unmeasured" ? [] : sized.value.map((r) => r.state === "sized" && r.current)).toEqual([false, true, true]);
    await week(["empty.example", "new.example", "over.example"]);
    expect(vendor.tasks.map((task) => task.target)).toEqual(["empty.example", "new.example"]);
  });

  it("an answer bought before the failure is found past it", async () => {
    const answer = { rows: [{ keyword: "crm", position: 3, volume: 100, url: "https://example.com/" }], total: 1 };
    db.rows.set("fetches", [{ payload: failure }, { payload: answer }]);
    const hit = await readCache({ source: RANKED, cacheKey: "k", policyVersion: 1, freshnessDays: 7 });
    // Issue 715: the hit is the payload and the moment the row it came
    // from was bought — the date the free report's "reused from" mark is
    // read off, which is a fact of the row and of nothing else.
    expect(hit?.payload).toEqual(answer);
    expect(hit?.storedAt).toBeInstanceOf(Date);
  });
});
