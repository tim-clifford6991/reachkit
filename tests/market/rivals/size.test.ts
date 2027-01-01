// A rival's size is the vendor's own total, kept when a read fails, bought in one call.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRICE_BOOK } from "../../../src/lib/config/constants.ts";
import type { CostContext } from "../../../src/lib/costs/index.ts";
import type { Measured } from "../../../src/lib/measure/measured.ts";
import type { RankedResult } from "../../../src/lib/vendors/dataforseo/types.ts";

const { rankedMock } = vi.hoisted(() => ({ rankedMock: vi.fn() }));
vi.mock("@/lib/vendors/dataforseo", () => ({ rankedKeywords: rankedMock }));

let sizeRivals: typeof import("../../../src/lib/market/rivals/size.ts").sizeRivals;
type RivalSize = import("../../../src/lib/market/rivals/size.ts").RivalSize;

const AT = new Date("2026-09-06T00:00:00.000Z");
const EARLIER = new Date("2026-08-01T00:00:00.000Z");

beforeEach(async () => {
  rankedMock.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  ({ sizeRivals } = await import("../../../src/lib/market/rivals/size.ts"));
});

/** One `ranked_keywords` answer: `n` rows, and the vendor's own total.
 *
 *  `total` defaults to `null` — the vendor reported none — which is the
 *  case that falls back to the row count, so every assertion written
 *  before #117 still says what it said. A case about the total passes one.
 */
function rows(n: number, total: number | null = null): Measured<RankedResult> {
  const value: RankedResult = {
    rows: Array.from({ length: n }, (_, i) => ({
      keyword: `k${i}`,
      position: 1,
      searchVolume: 10,
      url: "https://rival.com/",
    })),
    total,
  };
  return n === 0 ? { kind: "zero", value, at: AT } : { kind: "measured", value, at: AT };
}

function failed(): Measured<RankedResult> {
  return { kind: "unmeasured", reason: "undeterminable", at: AT };
}

function fakeCostContext(): CostContext {
  return {
    cap: "DEEP",
    async recordFetch() {
      throw new Error("sizeRivals must reach the vendor through rankedKeywords(), never recordFetch directly");
    },
    capHit: () => false,
    spentCents: () => 0,
    degraded: () => false,
  };
}

describe('REQ-096 c4 — "the last measured band is shown with that earlier date and is never presented as a current measurement"', () => {
  const previous: RivalSize[] = [
    { domain: "stale.com", state: "sized", rankedCount: 40, band: "near", at: EARLIER, current: true },
  ];

  it("size/stale-carries-current-false — the failing rival keeps its earlier date; the others carry the new one", async () => {
    rankedMock.mockImplementation(async (_c: unknown, a: { domain: string }) =>
      a.domain === "stale.com" ? failed() : rows(9)
    );

    const out = await sizeRivals(fakeCostContext(), { locale: { country: "US", language: "en" },
      rivals: ["stale.com", "fresh.com"],
      ownRanked: 30,
      at: AT,
      previous,
    });
    const entries = out.kind === "unmeasured" ? [] : out.value;

    expect(entries[0]).toEqual({ ...previous[0], current: false });
    expect(entries[1]).toMatchObject({ domain: "fresh.com", state: "sized", at: AT, current: true });
  });
});

// ── issue #117: the count is the vendor's total, so `far` is reachable ─────
//
// Before this, a rival's count was the number of rows the call returned and
// was therefore capped at `PRICE_BOOK.RANKED_RIVAL_ROWS` (100). `far` needs
// a count above `max(RIVAL_SIZE_BANDS.middleFloor, middleMultiple × C)` —
// 500 at the floor — so no live rival could ever be banded `far`. These are the assertions that
// fail if `rankedCount` goes back to reading `rows.length`.
describe("REQ-096 c2 · BUILD §7 — a rival's size is the vendor's own total, not the page of rows bought", () => {
  it("size/far-is-reachable — a rival above the middle bar bands `far`", async () => {
    rankedMock.mockResolvedValueOnce(rows(PRICE_BOOK.RANKED_RIVAL_ROWS, 4231));
    const out = await sizeRivals(fakeCostContext(), { locale: { country: "US", language: "en" }, rivals: ["big.com"], ownRanked: 40, at: AT });

    const entry = (out.kind === "unmeasured" ? [] : out.value)[0] as Extract<RivalSize, { state: "sized" }>;
    expect(entry.band).toBe("far");
  });

  it("size/not-in-the-database — an empty answer is never a size, nor is a 0 an older pass stored", async () => {
    rankedMock.mockResolvedValueOnce({ kind: "unmeasured", reason: "undeterminable", because: "not_in_database", at: AT });
    const previous: RivalSize[] = [{ domain: "nothing.com", state: "sized", rankedCount: 0, countIs: "total", band: "near", at: AT, current: true }];
    const out = await sizeRivals(fakeCostContext(), { locale: { country: "US", language: "en" }, rivals: ["nothing.com"], ownRanked: 40, at: AT, previous });

    expect(out.kind === "unmeasured" ? [] : out.value).toEqual([{ domain: "nothing.com", state: "unsized" }]);
  });

  it("size/no-extra-rows-bought — the total costs nothing: one call, at the pinned row count", async () => {
    rankedMock.mockResolvedValueOnce(rows(PRICE_BOOK.RANKED_RIVAL_ROWS, 4231));
    await sizeRivals(fakeCostContext(), { locale: { country: "US", language: "en" }, rivals: ["big.com"], ownRanked: 40, at: AT });

    expect(rankedMock).toHaveBeenCalledTimes(1);
    expect(rankedMock.mock.calls[0]?.[1]).toEqual({
      domain: "big.com",
      rows: PRICE_BOOK.RANKED_RIVAL_ROWS,
      locale: { country: "US", language: "en" },
    });
  });
});
