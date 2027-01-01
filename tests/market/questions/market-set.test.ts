// What the market's searches cost to buy, and a failed buy is never read as an empty market.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VENDOR } from "../../../src/lib/config/constants.ts";
import type { CostContext } from "../../../src/lib/costs/index.ts";
import type { Measured } from "../../../src/lib/measure/measured.ts";
import type { SuggestionRow } from "../../../src/lib/market/questions/market-set.ts";

const { suggestionsMock } = vi.hoisted(() => ({ suggestionsMock: vi.fn() }));
vi.mock("@/lib/vendors/dataforseo", () => ({ keywordSuggestions: suggestionsMock }));

let deriveMarketSet: typeof import("../../../src/lib/market/questions/market-set.ts").deriveMarketSet;

beforeEach(async () => {
  suggestionsMock.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  ({ deriveMarketSet } = await import("../../../src/lib/market/questions/market-set.ts"));
});

const AT = new Date("2026-09-05T00:00:00.000Z");

interface VendorRow {
  keyword: string;
  searchVolume: number;
}

function vendorRows(...rows: [string, number][]): Measured<VendorRow[]> {
  return { kind: "measured", at: AT, value: rows.map(([keyword, searchVolume]) => ({ keyword, searchVolume })) };
}

function fakeCostContext(): CostContext {
  return {
    cap: "WEEK",
    async recordFetch() {
      throw new Error("deriveMarketSet must call keywordSuggestions(), not CostContext.recordFetch directly");
    },
    capHit: () => false,
    spentCents: () => 0,
    degraded: () => false,
  };
}

describe("deriveMarketSet — the vendor's rows, and only the vendor's rows", () => {
  it("buys through keywordSuggestions() at the pinned row count, one seed at a time, with the caller's own CostContext", async () => {
    suggestionsMock.mockResolvedValue(vendorRows(["a", 100]));
    const c = fakeCostContext();

    await deriveMarketSet(c, { locale: { country: "US", language: "en" }, seeds: ["seed one", "seed two"], ownRanked: 0, proven: { volume: 0, count: 0 } });

    expect(suggestionsMock).toHaveBeenCalledTimes(2);
    const volume = { min: 10, max: 300, maxDifficulty: 30 };
    expect(suggestionsMock.mock.calls[0]).toEqual([c, { seed: "seed one", rows: VENDOR.suggestionsRows, volume, locale: { country: "US", language: "en" } }]);
    expect(suggestionsMock.mock.calls[1]).toEqual([c, { seed: "seed two", rows: VENDOR.suggestionsRows, volume, locale: { country: "US", language: "en" } }]);
  });
});

describe("deriveMarketSet — every purchase asks for the site's right-sizing window (issue 846)", () => {
  it("a site whose biggest proven search is 320 buys between the lowest volume step and 4 times it, 10 to 1280/mo", async () => {
    suggestionsMock.mockResolvedValue(vendorRows(["a", 100]));

    await deriveMarketSet(fakeCostContext(), { locale: { country: "US", language: "en" }, seeds: ["project management software", "project management"], ownRanked: 848, proven: { volume: 320, count: 0 } });

    for (const call of suggestionsMock.mock.calls) expect(call[1]).toMatchObject({ volume: { min: 10, max: 1280 } });
  });
});

describe("deriveMarketSet — the cold-start law: an empty market is a measurement", () => {
  it("no seeds spends nothing and returns zero — a domain with no vocabulary still completes the step", async () => {
    const result = await deriveMarketSet(fakeCostContext(), { locale: { country: "US", language: "en" }, seeds: [], ownRanked: 0, proven: { volume: 0, count: 0 } });

    expect(suggestionsMock).not.toHaveBeenCalled();
    expect(result.kind).toBe("zero");
    expect((result as { value: SuggestionRow[] }).value).toEqual([]);
  });
});

describe("deriveMarketSet — the fold across seeds", () => {
  it("every seed unmeasured is unmeasured — never zero, which would claim an empty market was measured", async () => {
    suggestionsMock
      .mockResolvedValueOnce({ kind: "unmeasured", at: AT, reason: "not_attempted" })
      .mockResolvedValueOnce({ kind: "unmeasured", at: AT, reason: "undeterminable" });

    const result = await deriveMarketSet(fakeCostContext(), { locale: { country: "US", language: "en" }, seeds: ["one", "two"], ownRanked: 0, proven: { volume: 0, count: 0 } });

    // BP-024 decision 3: `undeterminable` outranks `not_attempted`.
    expect(result).toEqual({ kind: "unmeasured", at: AT, reason: "undeterminable" });
  });
});
