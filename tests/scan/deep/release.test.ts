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

const { deadlineFrom, isReleased, releaseToApp } = await import(
  "../../../src/lib/scan/deep/release"
);
const RELEASE_REASONS = ["completed", "degraded", "failed", "deadline"] as const satisfies readonly import("../../../src/lib/scan/deep/release").ReleaseReason[];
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

describe("REQ-029 c2 — a completed pass releases the founder with no further action from them", () => {
  it("latches 'completed', and isReleased then reports it with no second write", async () => {
    const written = await releaseToApp({ siteId: SITE, reason: "completed", now: SUBMITTED });
    expect(written.reason).toBe("completed");

    const state = await isReleased(SITE, new Date(SUBMITTED.getTime() + 60_000));
    expect(state).toEqual({ released: true, at: written.releasedAt, reason: "completed" });
    expect(db.tables.sites![0]!.setup_released_at).toBe(SUBMITTED.toISOString());
  });
});

describe("§4.3 — a degraded pass still releases setup", () => {
  it("'degraded' latches on the identical path 'completed' does", async () => {
    const written = await releaseToApp({ siteId: SITE, reason: "degraded", now: SUBMITTED });
    expect(written.reason).toBe("degraded");
    expect((await isReleased(SITE, SUBMITTED)).released).toBe(true);
  });
});

describe("REQ-029 c5 — a failure latches immediately, and the deadline latches on the read path", () => {
  it("'failed' is written at once rather than waiting out the ten minutes", async () => {
    const at = new Date(SUBMITTED.getTime() + 5_000);
    const written = await releaseToApp({ siteId: SITE, reason: "failed", now: at });
    expect(written).toEqual({ releasedAt: at, reason: "failed" });
  });

  it("a pass that has not ended latches 'deadline' on the first read past the window, with no scheduled job", async () => {
    const inside = new Date(SUBMITTED.getTime() + (TIMING.deepReleaseMin - 1) * 60_000);
    expect(await isReleased(SITE, inside)).toEqual({
      released: false,
      deadlineAt: deadlineFrom(SUBMITTED),
    });
    expect(db.tables.sites![0]!.setup_released_at).toBeNull();

    // A week later, with nothing having run in between: the read itself
    // is the trigger.
    const muchLater = new Date(SUBMITTED.getTime() + 7 * 24 * 60 * 60_000);
    const state = await isReleased(SITE, muchLater);
    expect(state).toEqual({ released: true, at: muchLater, reason: "deadline" });
  });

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

describe("the latch is monotonic and idempotent — the first writer wins", () => {
  it("a second release of any reason reports the first one back", async () => {
    const first = await releaseToApp({ siteId: SITE, reason: "degraded", now: SUBMITTED });
    for (const reason of RELEASE_REASONS) {
      expect(await releaseToApp({ siteId: SITE, reason, now: new Date() })).toEqual(first);
    }
  });
});

describe("edges", () => {
  it("a founder who never submitted setup is unreleased, and no deadline has begun to run", async () => {
    db = fakeDb({ sites: [site({ setup_completed_at: null })] });
    const now = new Date(SUBMITTED.getTime() + 7 * 24 * 60 * 60_000);
    expect(await isReleased(SITE, now)).toEqual({ released: false, deadlineAt: deadlineFrom(now) });
    expect(db.tables.sites![0]!.setup_released_at).toBeNull();
  });

  it("a site that does not exist is an error, never a silent release", async () => {
    db = fakeDb({ sites: [] });
    await expect(isReleased(SITE)).rejects.toThrow(/no site/);
    await expect(releaseToApp({ siteId: SITE, reason: "failed" })).rejects.toThrow(/no site/);
  });
});
