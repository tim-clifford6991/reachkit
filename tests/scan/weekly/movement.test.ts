import { beforeEach, expect, it, vi } from "vitest";
import { fakeDb } from "../../publish/harness";

const db = fakeDb();
db.uniqueIndexes.push({ table: "market_changes", columns: ["site_id", "week_start"] });
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

beforeEach(() => {
  db.reset();
});

// The weekly market step claims its week before any spend: a second run of the week buys nothing.
it("claims a market week once, whichever pass asks", async () => {
  const { claimMarketWeek } = await import("@/lib/scan/weekly/store");
  const week = { siteId: "site-1", weekStart: "2026-11-23" };
  expect([await claimMarketWeek({ ...week, scanId: "monday" }), await claimMarketWeek({ ...week, scanId: "monday" }), await claimMarketWeek({ ...week, scanId: "another" })]).toEqual([true, false, false]);
});
