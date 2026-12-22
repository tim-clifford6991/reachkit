// tests/scan/weekly/movement.test.ts — the week before a week, and the market week's one claim.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../../publish/harness";

const db = fakeDb();
db.uniqueIndexes.push({ table: "market_changes", columns: ["site_id", "week_start"] });
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { previousWeekStart } = await import("@/lib/scan/weekly");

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

// The weekly market step claims its week before any spend: a second run of the same pass buys nothing, an owner's re-run takes the week over.
it("claims a market week once per pass, and again for a re-run's own pass", async () => {
  const { claimMarketWeek } = await import("@/lib/scan/weekly/store");
  const week = { siteId: "site-1", weekStart: "2026-11-23" };
  expect([await claimMarketWeek({ ...week, scanId: "monday" }), await claimMarketWeek({ ...week, scanId: "monday" })]).toEqual([true, false]);
  expect([await claimMarketWeek({ ...week, scanId: "rerun" }), await claimMarketWeek({ ...week, scanId: "rerun" })]).toEqual([true, false]);
});
