// tests/scan/weekly/movement.test.ts — the week before a week, and the market week's one claim.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../publish/harness";

const db = fakeDb();
db.uniqueIndexes.push({ table: "market_changes", columns: ["site_id", "week_start"] });
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { previousWeekStart } = await import("@/lib/scan/weekly/movement");

beforeEach(() => {
  db.reset();
});

describe("the previous week is the calendar week before, as a date", () => {
  it.each([
    ["2026-09-07", "2026-08-31"],
    ["2026-01-04", "2025-12-28"],
    ["2026-03-30", "2026-03-23"], // across a spring-forward weekend
  ])("%s → %s", (week, before) => {
    expect(previousWeekStart(week)).toBe(before);
  });
});

// The weekly market step claims its week before any spend: a second run of the week buys nothing.
it("claims a market week once, whichever pass asks", async () => {
  const { claimMarketWeek } = await import("@/lib/scan/weekly/store");
  const week = { siteId: "site-1", weekStart: "2026-11-23" };
  expect([await claimMarketWeek({ ...week, scanId: "monday" }), await claimMarketWeek({ ...week, scanId: "monday" }), await claimMarketWeek({ ...week, scanId: "another" })]).toEqual([true, false, false]);
});
