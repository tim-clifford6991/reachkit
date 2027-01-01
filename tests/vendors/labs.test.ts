// What each Labs call reserves, when it buys nothing, and a failed call is never a zero.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cappedCostContext,
  envelope,
  fakeCostContext,
  setEnvFixture,
  stubVendorFetch,
} from "./harness.ts";

let labs: typeof import("../../src/lib/vendors/dataforseo/labs.ts");
let constants: typeof import("../../src/lib/config/constants.ts");

beforeAll(async () => {
  setEnvFixture();
  labs = await import("../../src/lib/vendors/dataforseo/labs.ts");
  constants = await import("../../src/lib/config/constants.ts");
});

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const WINDOW = { min: 10, max: 1000, maxDifficulty: 30 };

/** One `ranked_keywords` item in the shape the vendor documents. */
function rankedItem(keyword: string, position: number, volume: number, url: string): unknown {
  return {
    keyword_data: { keyword, keyword_info: { search_volume: volume } },
    ranked_serp_element: { serp_item: { rank_group: position, url } },
  };
}

describe("BUILD §6.3 — rankedKeywords parses the vendor's own shape into RankedRow", () => {
  // ── issue #117 ──────────────────────────────────────────────────────────
  it("carries the vendor's own `total_count` beside the rows, uncapped by the row limit", async () => {
    stubVendorFetch(() =>
      envelope({
        total_count: 4231,
        items_count: 2,
        items: [rankedItem("crm software", 4, 1900, "https://example.com/crm"), rankedItem("best crm", 11, 480, "https://example.com/best")],
      })
    );
    const { ctx } = fakeCostContext();
    const result = await labs.rankedKeywords(ctx, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 100 });

    expect(result.kind).toBe("measured");
    if (result.kind !== "measured") throw new Error("unreachable");
    // The point of the issue: a total far above any row count this product
    // ever buys. Under `rows.length` the `far` band was unreachable.
    expect(result.value.total).toBe(4231);
    expect(result.value.rows).toHaveLength(2);
  });

  it("carries the title and snippet Google shows only where the listing is asked for, under its own cache key (issue 1387)", async () => {
    const item = {
      keyword_data: { keyword: "crm software", keyword_info: { search_volume: 1900 } },
      ranked_serp_element: { serp_item: { rank_group: 4, url: "https://example.com/crm", title: "Example CRM", description: "A CRM for small teams." } },
    };
    stubVendorFetch(() => envelope({ items: [item] }));
    const asked = { locale: { country: "US", language: "en" }, domain: "example.com", rows: 100 } as const;
    const plain = fakeCostContext();
    const listed = fakeCostContext();
    const without = await labs.rankedKeywords(plain.ctx, asked);
    const withListing = await labs.rankedKeywords(listed.ctx, { ...asked, listing: true });

    if (without.kind !== "measured" || withListing.kind !== "measured") throw new Error("unreachable");
    expect(without.value.rows[0]).toEqual({ keyword: "crm software", position: 4, searchVolume: 1900, url: "https://example.com/crm" });
    expect(withListing.value.rows[0]).toMatchObject({ title: "Example CRM", description: "A CRM for small teams." });
    expect(listed.calls[0]?.cacheKey).toBe(`${plain.calls[0]?.cacheKey}|listing`);
    expect(listed.ledgered).toEqual(plain.ledgered);
  });
});

describe("an empty answer is a site the keyword database does not hold, never a 0", () => {
  it.each([
    ["an empty items array", { items: [] }],
    ["a null items field", { items: null }],
    ["no items field at all", {}],
  ])("%s is not in the database, and billed", async (_name, result) => {
    stubVendorFetch(() => envelope(result));
    const { ctx, ledgered } = fakeCostContext();
    const measured = await labs.rankedKeywords(ctx, { locale: { country: "US", language: "en" }, domain: "cold-start.example", rows: 100 });

    expect(measured).toMatchObject({ kind: "unmeasured", because: "not_in_database" });
    // Billed: the vendor was reached and charged, so the ledger carries the
    // price whether or not the database holds the domain.
    expect(ledgered).toEqual([constants.PRICE_BOOK.RANKED_RIVAL_COST_C]);
  });
});

describe('BP-008 error behaviour — "A vendor error, a timeout or an unparseable payload returns `unmeasured` with its reason"', () => {
  it.each([
    [
      "a rejected fetch",
      () => {
        throw new Error("connect ECONNREFUSED 203.0.113.9:443");
      },
    ],
    ["a non-2xx response", () => ({ status: 502, statusText: "Bad Gateway" })],
    ["a task-level vendor error", () => envelope(undefined, 40501)],
    ["a completed task with no result", () => envelope(undefined, 20000)],
    ["a response carrying no task at all", () => ({})],
    ["a result whose items is not an array", () => envelope({ items: "not an array" })],
  ])("%s yields `unmeasured / undeterminable` and never throws", async (_name, answer) => {
    stubVendorFetch(answer as () => unknown);
    const { ctx } = fakeCostContext();
    const result = await labs.rankedKeywords(ctx, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 100 });

    expect(result.kind).toBe("unmeasured");
    if (result.kind !== "unmeasured") throw new Error("unreachable");
    expect(result.reason).toBe("undeterminable");
  });
});

describe("BUILD §6.5 — a cap-skipped call is `not_attempted` and never reaches the vendor", () => {
  it.each(["rankedKeywords", "keywordSuggestions"] as const)(
    "%s under a spent cap returns `unmeasured / not_attempted`",
    async (name) => {
      const stub = stubVendorFetch(() => envelope({ items: [] }));
      const { ctx } = cappedCostContext();
      const result =
        name === "rankedKeywords"
          ? await labs.rankedKeywords(ctx, { locale: { country: "US", language: "en" }, domain: "example.com", rows: 100 })
          : await labs.keywordSuggestions(ctx, { locale: { country: "US", language: "en" }, seed: "crm", rows: 50, volume: WINDOW });

      expect(result.kind).toBe("unmeasured");
      if (result.kind !== "unmeasured") throw new Error("unreachable");
      expect(result.reason).toBe("not_attempted");
      expect(stub.requests).toHaveLength(0);
    }
  );
});

describe("BUILD §6.1 price book — each call reserves the pinned price, read from constants.ts", () => {
  it.each([
    [100, "RANKED_RIVAL_COST_C"],
    [300, "RANKED_PAID_COST_C"],
  ] as const)("rankedKeywords @%i rows reserves PRICE_BOOK.%s", async (rows, pin) => {
    stubVendorFetch(() => envelope({ items: [] }));
    const { ctx, calls } = fakeCostContext();
    await labs.rankedKeywords(ctx, { locale: { country: "US", language: "en" }, domain: "example.com", rows });
    expect(calls[0]?.costCents).toBe(constants.PRICE_BOOK[pin]);
  });
});

describe("SPEC §6 (D49, issue 1270) — keywordOverview reads a list's search volume in one request", () => {
  it("asks once for the whole list, at a cent a request and a hundredth a keyword, and returns the rows the vendor holds", async () => {
    const stub = stubVendorFetch(() =>
      envelope({
        items: [
          { keyword: "ai seo", keyword_info: { search_volume: 6600 } },
          { keyword: "ai visibility tool", keyword_info: { search_volume: 1600 } },
        ],
      })
    );
    const { ctx, calls } = fakeCostContext();
    const result = await labs.keywordOverview(ctx, { locale: { country: "US", language: "en" }, keywords: ["AI SEO", "AI visibility tool", "AI discovery monitoring"] });

    expect(stub.tasks).toHaveLength(1);
    expect(stub.tasks[0]).toMatchObject({ keywords: ["ai discovery monitoring", "ai seo", "ai visibility tool"] });
    expect(calls[0]?.costCents).toBeCloseTo(1.03);
    if (result.kind !== "measured") throw new Error("unreachable");
    expect(result.value).toEqual([
      { keyword: "ai seo", searchVolume: 6600 },
      { keyword: "ai visibility tool", searchVolume: 1600 },
    ]);
  });
});

describe("keywordSuggestions buys inside the right-sizing window (issue 846)", () => {
  it("the request for a site ranking for 848 with a proven search of 2120 filters difficulty to its ceiling, and volume only where no difficulty is known, and orders by volume, largest first", async () => {
    const { suggestionsWindow } = await import("../../src/lib/market/questions/market-set.ts");
    const stub = stubVendorFetch(() => envelope({ items: [] }));
    const { ctx } = fakeCostContext();
    await labs.keywordSuggestions(ctx, { locale: { country: "US", language: "en" }, seed: "project management software", rows: 50, volume: suggestionsWindow(848, { volume: 2120, count: 0 }) });

    expect(stub.tasks[0]).toMatchObject({
      keyword: "project management software",
      limit: 50,
      filters: [
        ["keyword_info.search_volume", ">=", 10],
        "and",
        [["keyword_properties.keyword_difficulty", "<=", 59], "or", ["keyword_properties.keyword_difficulty", "=", null]],
        "and",
        [["keyword_properties.keyword_difficulty", "<=", 59], "or", ["keyword_info.search_volume", "<=", 8480]],
      ],
      order_by: ["keyword_info.search_volume,desc"],
    });
  });

  it("a seed is bought once a market whatever the window, and each pass reads only its own; a full answer mostly past it is read past", async () => {
    const items = [{ keyword: "crm", keyword_info: { search_volume: 9000 }, keyword_properties: { keyword_difficulty: 38 } }, { keyword: "unsized crm", keyword_info: { search_volume: 900 } }, { keyword: "small crm", keyword_info: { search_volume: 700 } }];
    stubVendorFetch(() => envelope({ items }));
    const { ctx, calls } = fakeCostContext();
    const read = async (max: number, maxDifficulty: number) => {
      const got = await labs.keywordSuggestions(ctx, { locale: { country: "US", language: "en" }, seed: "crm", rows: 50, volume: { min: 10, max, maxDifficulty } });
      return got.kind === "unmeasured" ? null : got.value.map((row) => row.keyword);
    };
    expect(await read(1000, 33)).toEqual(["unsized crm", "small crm"]);
    // An easy search comes back however many search it; one of unknown difficulty over the limit does not.
    expect(await read(800, 41)).toEqual(["crm", "small crm"]);
    expect(new Set(calls.map((call) => call.cacheKey)).size).toBe(1);
    const row = (difficulty: number) => ({ keyword: "crm", searchVolume: 900, difficulty });
    const full = (hard: number) => Array.from({ length: 50 }, (_, i) => row(i < hard ? 90 : 20));
    expect([full(26), full(25), full(26).slice(1)].map((stored) => calls[0]?.unusable?.(stored))).toEqual([true, false, false]);
  });
});

// Type-level witnesses (checked by `npm run typecheck`, never executed) —
// the same convention `tests/vendors/never-list.test.ts` uses. Labs is
// live-only at the vendor, so admitting a `mode` would be a real defect.
{
  function _noLabsCallAdmitsAMode(): void {
    // @ts-expect-error — rankedKeywords admits no `mode`.
    void labs.rankedKeywords(null as never, { domain: "x", rows: 100, mode: "std" });
    // @ts-expect-error — keywordSuggestions admits no `mode`.
    void labs.keywordSuggestions(null as never, { seed: "x", rows: 50, volume: WINDOW, mode: "std" });
  }
  void _noLabsCallAdmitsAMode;

  function _rankedKeywordsAdmitsOnlyThePricedRowCounts(): void {
    // @ts-expect-error — 200 rows is not a price-book row.
    void labs.rankedKeywords(null as never, { domain: "x", rows: 200 });
  }
  void _rankedKeywordsAdmitsOnlyThePricedRowCounts;
}
