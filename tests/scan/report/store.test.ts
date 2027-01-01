// What a pass stores: its spend whole, and the public pointer only for a free pass that produced a report.
import { beforeEach, describe, expect, it, vi } from "vitest";
import "../run/harness";

const rpc = vi.fn(async () => ({ error: null as { message: string } | null }));
const from = vi.fn();

vi.mock("@/lib/db", () => ({
  dbAdmin: () => ({ rpc, from }),
  db: () => ({ rpc, from }),
}));

const { storeCurrentReport } = await import("../../../src/lib/scan/store");
const { assembleReport } = await import("../../../src/lib/scan/store");
const { fullSections, unreachedSections, AT } = await import("./fixtures");

beforeEach(() => {
  rpc.mockClear();
  rpc.mockResolvedValue({ error: null });
  from.mockClear();
});

function argsOfLastCall(): Record<string, unknown> {
  const call = rpc.mock.calls.at(-1) as unknown as [string, Record<string, unknown>];
  return call[1];
}

describe("a failed pass changes nothing a reader can see", () => {
  it("never asks for the pointer to move", async () => {
    const result = await storeCurrentReport({
      siteId: "site-1",
      report: assembleReport(unreachedSections({ stoppedReason: "failed" })),
      drivers: DRIVERS,
      degraded: false,
      costCents: 2,
    });
    expect(argsOfLastCall().p_make_current).toBe(false);
    expect(result.status).toBe("failed");
  });

  it("a ceiling that read nothing, or a pass refused for funds, is stored failed; one that read the site is degraded", async () => {
    for (const [sections, failed, status] of [[unreachedSections, false, "failed"], [fullSections, true, "failed"], [fullSections, false, "degraded"]] as const) {
      const report = assembleReport(sections({ stoppedReason: "spend_ceiling" }));
      const result = await storeCurrentReport({ siteId: "site-1", report, drivers: DRIVERS, degraded: false, ...(failed ? { failed } : {}), costCents: 4 });
      expect(result.status).toBe(status);
    }
  });
});

describe("the row the pass writes", () => {
  it("a paid pass never takes the public pointer", async () => {
    await storeCurrentReport({ siteId: "site-1", report: { ...assembleReport(fullSections()), tier: "weekly" }, drivers: DRIVERS, degraded: false, costCents: 6 });
    expect(argsOfLastCall().p_make_current).toBe(false);
  });

  it("ledgers the money the pass spent, to the fraction of a cent it spent (issue #449)", async () => {
    // `scans.cost_cents` and `store_current_report`'s parameter are
    // `numeric(12,4)`, so the settled
    // figure goes through whole. It used to be rounded **up** to the next
    // integer cent, which made the roll-up disagree with the `fetches`
    // rows it summarises — 6.3¢ spent, 7¢ recorded.
    await storeCurrentReport({ siteId: "site-1", report: assembleReport(fullSections()), drivers: DRIVERS, degraded: false, costCents: 6.3 });
    expect(argsOfLastCall().p_cost_cents).toBe(6.3);
  });

  it("raises when the transaction did not commit — never reports a store that did not happen", async () => {
    rpc.mockResolvedValue({ error: { message: "deadlock detected" } });
    await expect(
      storeCurrentReport({ siteId: "site-1", report: assembleReport(fullSections()), drivers: DRIVERS, degraded: false, costCents: 6 })
    ).rejects.toThrow(/deadlock detected/);
  });
});

const DRIVERS = {
  foundations: { kind: "measured" as const, value: 40, at: AT },
  answerability: { kind: "measured" as const, value: 30, at: AT },
  searchPresence: { kind: "zero" as const, value: 0, at: AT },
  aiPresence: { kind: "zero" as const, value: 1, at: AT },
};
