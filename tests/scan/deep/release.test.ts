// tests/scan/deep/release.test.ts — BUILD §4.3, issue #36
//
// The release latch: four triggers, one monotonic write, no scheduled job.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, type FakeDb } from "./fake-db";

let db: FakeDb = fakeDb();

vi.mock("@/lib/db", () => ({
  dbAdmin: () => db.client,
  db: () => db.client,
}));

const { isReleased, releaseToApp } = await import(
  "../../../src/lib/scan/deep/release"
);
const { TIMING } = await import("../../../src/lib/config/constants");

const SITE = "site-1";
const SUBMITTED = new Date(Date.UTC(2026, 8, 6, 12, 0, 0));

function site(overrides: Record<string, unknown> = {}) {
  return {
    id: SITE,
    setup_completed_at: SUBMITTED.toISOString(),
    setup_released_at: null,
    setup_released_reason: null,
    ...overrides,
  };
}

beforeEach(() => {
  db = fakeDb({ sites: [site()] });
});

describe("REQ-029 c5 — a failure latches immediately, and the deadline latches on the read path", () => {
  it("a late pass-end cannot overwrite or clear an existing latch", async () => {
    const past = new Date(SUBMITTED.getTime() + TIMING.deepReleaseMin * 60_000);
    await isReleased(SITE, past); // latches 'deadline'

    const late = await releaseToApp({
      siteId: SITE,
      reason: "completed",
      now: new Date(past.getTime() + 60_000),
    });
    expect(late).toEqual({ releasedAt: past, reason: "deadline" });
    expect(db.tables.sites![0]!.setup_released_reason).toBe("deadline");
  });
});
