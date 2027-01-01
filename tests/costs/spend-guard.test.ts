// tests/costs/spend-guard.test.ts — the product-wide daily ceiling inside
// the cost seam (issue #329, BUILD §6.5).
//
// `daily.test.ts` is the arithmetic; this file is what `withCostContext`
// does with it: which calls are refused, what `capHit()` says afterwards,
// what the pass is marked as, and that a ledger nobody can read spends
// nothing (issue #792).
//
// The `node` project with `@/lib/db`, the cache and the ledger write all
// mocked, the idiom `rollup.test.ts` establishes — so what is asserted is
// which vendor call was made and which row was written, which is exactly
// what a ceiling changes.
import "../generate/env";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CAPS, DAILY_PRODUCT_CEILING, SPEND_ALERT_AT } from "@/lib/config/constants";

const { rpcMock, readCacheMock, writeFetchRowMock, updates, scan } = vi.hoisted(() => {
  const scan: { rows: { cost_cents: number; site_id: null; domain?: string }[]; error: { message: string } | null } = { rows: [], error: null };
  const updates: Array<{ table: string; values: Record<string, unknown> }> = [];
  const rpcMock = vi.fn();
  return { rpcMock, readCacheMock: vi.fn(), writeFetchRowMock: vi.fn(), updates, scan };
});

vi.mock("@/lib/db", () => ({
  dbAdmin: () => ({
    rpc: rpcMock,
    from(table: string) {
      return {
        // Issue 885: every context reads the row it spends against when it
        // opens, for the site its per-site cap is charged to. These scans
        // carry none — this file is about the product's ceiling, and
        // `site-cap.test.ts` is about the site's.
        select() {
          return {
            eq: () => ({
              limit: async () => ({ data: scan.error === null ? scan.rows : null, error: scan.error }),
            }),
          };
        },
        update(values: Record<string, unknown>) {
          updates.push({ table, values });
          return { eq: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }) };
        },
      };
    },
  }),
}));
vi.mock("../../src/lib/costs/cache", () => ({ readCache: readCacheMock }));
vi.mock("../../src/lib/costs/ledger", () => ({ writeFetchRow: writeFetchRowMock }));

let withCostContext: typeof import("../../src/lib/costs/index").withCostContext;
let registerSpendAlertSink: typeof import("../../src/lib/costs/sinks").registerSpendAlertSink;
let registerPayingSiteCounter: typeof import("../../src/lib/costs/daily").registerPayingSiteCounter;

// No counter is registered here, so every day is the base day.
const CEILING = DAILY_PRODUCT_CEILING.baseC;
const WARN = CEILING * SPEND_ALERT_AT.warn;
const CTX = { scanId: "scan-1", policyVersion: 1 };

/** What the day's ledger already held when the pass opened; `null` makes
 *  the read fail. */
function ledgerHolds(cents: number | null): void {
  rpcMock.mockReset();
  // Free work's own share is `site-cap.test.ts`'s; here it has spent nothing.
  rpcMock.mockImplementation(async (fn: string) =>
    fn === "fetches_free_spend_since" ? { data: 0, error: null }
    : cents === null ? { data: null, error: { message: "stubbed read failure" } }
    : { data: cents, error: null }
  );
}

beforeEach(async () => {
  Object.assign(scan, { rows: [{ cost_cents: 0, site_id: null }], error: null });
  updates.length = 0;
  readCacheMock.mockReset();
  readCacheMock.mockResolvedValue(null);
  writeFetchRowMock.mockReset();
  writeFetchRowMock.mockResolvedValue(undefined);
  ledgerHolds(0);
  withCostContext = (await import("../../src/lib/costs/index")).withCostContext;
  ({ registerPayingSiteCounter } = await import("../../src/lib/costs/daily"));
  ({ registerSpendAlertSink } = await import("../../src/lib/costs/sinks"));
  registerSpendAlertSink(null);
  registerPayingSiteCounter(null);
});

/** One `recordFetch` whose vendor call is counted, so "no call was made"
 *  is asserted against the vendor rather than against the return value. */
function call(cost: import("../../src/lib/costs/index").CostContext, costCents: number, ran: string[]) {
  return cost.recordFetch({
    source: "vendor",
    cacheKey: "k",
    freshnessDays: 0,
    costCents,
    run: async () => {
      ran.push("vendor");
      return {};
    },
  });
}

/** Issue 715: the moment a cache hit's row was bought. Any instant will do
 *  — what is asserted is that the seam hands it back rather than dropping
 *  it, and that a call it actually made says `null` instead. */
const CACHED_AT = new Date("2026-09-18T08:30:00.000Z");

describe("the test customer buys nothing, and neither does a scan nobody can say is not its", () => {
  it.each([
    ["its scan", { rows: [{ cost_cents: 0, site_id: null, domain: "rk-0123456789abcdef.test" }] }],
    ["a scan that cannot be read", { error: { message: "down" } }],
    ["a scan that is gone, as after its delete", { rows: [] }],
  ])("%s: every kind of pass is refused every call, however often it is tried", async (_name, held) => {
    Object.assign(scan, held);
    const ran: string[] = [], got: unknown[] = [];
    for (const cap of ["FIRST_PAGE", "DEEP", "DRAFT"] as const) {
      await withCostContext({ ...CTX, cap, rollUp: "none" }, async (cost) => {
        for (const cents of [0, 1, 1]) got.push(await call(cost, cents, ran));
      });
    }
    expect(ran).toEqual([]);
    expect(got).toEqual(Array.from({ length: 9 }, () => ({ skipped: "cap" })));
    expect(writeFetchRowMock).not.toHaveBeenCalled();
  });
});

describe("a day that has reached its ceiling refuses new work, and holds the pass", () => {
  it("a paid pass with all of its own budget still spends nothing", async () => {
    ledgerHolds(CEILING);
    const ran: string[] = [];
    let refused: unknown;
    let hitAfter = false;

    await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
      refused = await call(cost, 1, ran);
      hitAfter = cost.capHit();
    });

    // The pass's own cap is 150¢ and it has spent nothing, so this refusal
    // is the day's and could be nothing else.
    expect(refused).toEqual({ skipped: "cap" });
    expect(ran).toEqual([]);
    expect(writeFetchRowMock).not.toHaveBeenCalled();
    // It holds: `capHit()` is true, so a multi-call step stops asking, and
    // the pass ends `degraded` with its report rather than failing.
    expect(hitAfter).toBe(true);
    expect(updates).toEqual([]);
  });

  it("a cache hit is still served: it reaches no vendor, so there is nothing for a ceiling to protect", async () => {
    ledgerHolds(CEILING);
    // Issue 715: a hit carries the moment the row it served was bought, so
    // a caller that must tell a reader an answer was reused has the date.
    readCacheMock.mockResolvedValue({ payload: { cached: true }, storedAt: CACHED_AT });
    let result: unknown;
    await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
      result = await call(cost, 1, []);
    });
    expect(result).toEqual({ payload: { cached: true }, fresh: false, costCents: 0, storedAt: CACHED_AT });
  });
});

describe("a day with headroom spends normally, until this pass takes the last of it", () => {
  it("the call under the ceiling runs and is ledgered", async () => {
    ledgerHolds(0);
    const ran: string[] = [];
    let result: unknown;
    await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
      result = await call(cost, 2, ran);
    });
    expect(ran).toEqual(["vendor"]);
    expect(result).toEqual({ payload: {}, fresh: true, costCents: 2, storedAt: null });
    expect(updates).toEqual([]);
  });

  it.each(["FIRST_PAGE", "DEEP", "WEEK", "DRAFT"] as const)(
    "%s — a call of exactly its CAPS value runs; one cent more is skipped",
    async (cap) => {
      const capValue = CAPS[`${cap}_C`];
      const ran: string[] = [];
      let exact: unknown;
      await withCostContext({ ...CTX, cap }, async (cost) => {
        exact = await call(cost, capValue, ran);
      });
      expect(exact).toEqual({ payload: {}, fresh: true, costCents: capValue, storedAt: null });

      let over: unknown;
      await withCostContext({ ...CTX, cap }, async (cost) => {
        over = await call(cost, capValue + 1, ran);
      });
      expect(over).toEqual({ skipped: "cap" });
      expect(ran).toEqual(["vendor"]);
    }
  );

  it("one pass can reach the ceiling on its own: the call that takes it lands, the next is refused", async () => {
    ledgerHolds(CEILING - 2);
    const ran: string[] = [];
    const outcomes: unknown[] = [];
    await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
      outcomes.push(await call(cost, 2, ran));
      outcomes.push(await call(cost, 2, ran));
    });
    expect(outcomes[0]).toEqual({ payload: {}, fresh: true, costCents: 2, storedAt: null });
    expect(outcomes[1]).toEqual({ skipped: "cap" });
    // Exactly one vendor call: money already spent is ledgered, and the
    // ceiling is never exceeded to finish outstanding work.
    expect(ran).toEqual(["vendor"]);
    expect(writeFetchRowMock).toHaveBeenCalledTimes(1);
  });

  it("the crossing is published once, with the figures the alert needs", async () => {
    const seen: Array<{ crossed: string; spentCents: number; ceilingCents: number }> = [];
    registerSpendAlertSink((a) => seen.push({ ...a }));
    ledgerHolds(WARN - 1);
    await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
      await call(cost, 1, []);
      await call(cost, 1, []);
    });
    expect(seen).toEqual([{ crossed: "warn", spentCents: WARN, ceilingCents: CEILING }]);
  });
});

describe("the day's ceiling outranks the pass's own cap, and is recorded as its own reason", () => {
  it("`cap_hit` names `daily_ceiling` when the day refused, and `scan_cap` when the pass did", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      ledgerHolds(CEILING);
      await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
        await call(cost, 1, []);
      });
      const dayLine = warned.mock.calls.map((c) => String(c[0])).find((l) => l.includes("cap_hit"));
      expect(dayLine).toBeDefined();
      expect(JSON.parse(dayLine as string)).toMatchObject({
        event: "cap_hit",
        reason: "daily_ceiling",
        cap: "DEEP",
        ceilingCents: CEILING,
      });

      warned.mockClear();
      ledgerHolds(0);
      await withCostContext({ ...CTX, cap: "FIRST_PAGE" }, async (cost) => {
        // 46¢ against the 45¢ first-page cap, on a day that has spent nothing.
        await call(cost, CAPS.FIRST_PAGE_C + 1, []);
      });
      const capLine = warned.mock.calls.map((c) => String(c[0])).find((l) => l.includes("cap_hit"));
      expect(JSON.parse(capLine as string)).toMatchObject({
        event: "cap_hit",
        reason: "scan_cap",
        cap: "FIRST_PAGE",
        ceilingCents: CAPS.FIRST_PAGE_C,
      });
    } finally {
      warned.mockRestore();
    }
  });

  it("one line per context, not one per skipped call — a twelve-call stage does not bury it", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      ledgerHolds(CEILING);
      await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
        for (let i = 0; i < 12; i += 1) await call(cost, 1, []);
      });
      const lines = warned.mock.calls.map((c) => String(c[0])).filter((l) => l.includes("cap_hit"));
      expect(lines).toHaveLength(1);
    } finally {
      warned.mockRestore();
    }
  });
});

describe("issue #792 — a ledger nobody can read spends nothing", () => {
  it("the call is skipped, the pass holds `degraded`, and the log says the ledger was unreadable", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      ledgerHolds(null);
      const ran: string[] = [];
      let result: unknown;
      let hitAfter = false;
      await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
        result = await call(cost, 3, ran);
        hitAfter = cost.capHit();
      });
      expect(ran).toEqual([]);
      expect(result).toEqual({ skipped: "cap" });
      expect(hitAfter).toBe(true);
      expect(writeFetchRowMock).not.toHaveBeenCalled();
      expect(updates).toEqual([]);
      const events = warned.mock.calls.map((c) => JSON.parse(String(c[0])).event);
      expect(events).toContain("daily_spend_unreadable");
    } finally {
      warned.mockRestore();
    }
  });

  it("the day is read again before every paid call, so another pass's spend stops this one", async () => {
    // The pass opens on a day with room; before its second call another
    // pass has carried the day to the ceiling.
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: CEILING, error: null });
    rpcMock.mockResolvedValueOnce({ data: 0, error: null }); // the open
    rpcMock.mockResolvedValueOnce({ data: 0, error: null }); // before call 1
    const ran: string[] = [];
    let second: unknown;
    await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
      await call(cost, 1, ran);
      second = await call(cost, 1, ran);
    });
    expect(ran).toEqual(["vendor"]);
    expect(second).toEqual({ skipped: "cap" });
    expect(rpcMock).toHaveBeenCalledTimes(3);
  });

  it("a ledger that comes back is spent against again on the next call", async () => {
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({ data: 0, error: null });
    rpcMock.mockResolvedValueOnce({ data: 0, error: null }); // the open
    rpcMock.mockResolvedValueOnce({ data: null, error: { message: "stubbed read failure" } });
    const ran: string[] = [];
    const results: unknown[] = [];
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await withCostContext({ ...CTX, cap: "DEEP" }, async (cost) => {
      results.push(await call(cost, 1, ran));
      results.push(await call(cost, 1, ran));
    });
    expect(results[0]).toEqual({ skipped: "cap" });
    expect(results[1]).toMatchObject({ fresh: true, costCents: 1 });
    expect(ran).toEqual(["vendor"]);
  });
});

describe("the cap holds when several calls are in flight at once (issue #539)", () => {
  it("money that is spent but not yet ledgered is still counted against the cap", async () => {
    ledgerHolds(0);
    // The first call's ledger write is held open — exactly the window the
    // fan-out made the ordinary case: its vendor call has already returned,
    // its row has not landed yet.
    let releaseLedger: () => void = () => undefined;
    const ledgerHeld = new Promise<void>((resolve) => {
      releaseLedger = resolve;
    });
    let writes = 0;
    writeFetchRowMock.mockImplementation(async () => {
      writes += 1;
      if (writes === 1) await ledgerHeld;
    });

    const ran: string[] = [];
    let second: unknown;
    await withCostContext({ ...CTX, cap: "FIRST_PAGE" }, async (cost) => {
      const first = call(cost, CAPS.FIRST_PAGE_C, ran);
      // Let the first call get past its vendor call and into the held write.
      await new Promise((resolve) => setTimeout(resolve, 0));
      second = await call(cost, 1, ran);
      releaseLedger();
      await first;
    });

    // The whole cap is already spoken for, so the concurrent call never
    // reaches the vendor: the cap is checked against the money in flight,
    // not only against the money already written down.
    expect(second).toEqual({ skipped: "cap" });
    expect(ran).toEqual(["vendor"]);
  });
});

describe("the kill switch refuses every paid call at the seam", () => {
  it.each(["FIRST_PAGE", "DEEP", "WEEK", "DRAFT"] as const)("a %s context reaches no vendor and writes no fetches row", async (cap) => {
    vi.stubEnv("KILL_SWITCH", "true");
    vi.resetModules();
    const killed = (await import("../../src/lib/costs/index")).withCostContext;
    const ran: string[] = [];
    let refused: unknown;
    let hit = false;
    await killed({ ...CTX, cap }, async (cost) => {
      refused = await call(cost, 1, ran);
      hit = cost.capHit();
    });
    vi.unstubAllEnvs();
    vi.resetModules();
    expect(refused).toEqual({ skipped: "cap" });
    expect(hit).toBe(true);
    expect(ran).toEqual([]);
    expect(writeFetchRowMock).not.toHaveBeenCalled();
  });
});
