// The setup screen's progress stands until the first page is written, and its tab stops asking.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { fakeDb, type FakeDb } from "./fake-db";

applyEnvFixture();

let db: FakeDb = fakeDb();

vi.mock("@/lib/db", () => ({
  dbAdmin: () => db.client,
  db: () => db.client,
}));

const { firstPageWritten, markSteps, passProgressFor } = await import("../../../src/lib/scan/deep/progress");
const { pageLeft } = await import("../../../src/lib/scan/weekly/first");
const { TIMING } = await import("../../../src/lib/config/constants");

const SITE = "site-1";
const SUBMITTED = new Date(Date.UTC(2026, 8, 6, 12, 0, 0));
const PAST = new Date(SUBMITTED.getTime() + (TIMING.deepReleaseMin + 1) * 60_000);

function site(overrides: Record<string, unknown> = {}) {
  return {
    id: SITE,
    setup_completed_at: SUBMITTED.toISOString(),
    setup_released_at: null,
    setup_released_reason: null,
    setup_stage: null,
    setup_stage_times: {},
    ...overrides,
  };
}

beforeEach(() => {
  db = fakeDb({ sites: [site()] });
});

describe("the first page's steps stand until it is written", () => {
  const minutes = (n: number) => new Date(SUBMITTED.getTime() + n * 60_000);

  it("a first pass the deadline released is still the first pass until its bound, and a later re-check is not", async () => {
    const began = (at: Date) => ({ setup_stage: "writing_first_draft", setup_stage_times: { reading_your_site: at.toISOString() } });
    db = fakeDb({ sites: [site(began(minutes(1)))], scans: [] });
    expect(await passProgressFor(SITE, PAST)).toMatchObject({ running: true, stage: "writing_first_draft" });
    expect(db.tables.sites![0]!.setup_released_reason).toBe("deadline");
    expect(await passProgressFor(SITE, minutes(1 + TIMING.weeklyPassEndsWithinS / 60))).toEqual({ running: false, degraded: true });
    Object.assign(db.tables.sites![0]!, began(minutes(60)));
    expect(await passProgressFor(SITE, minutes(61))).toEqual({ running: false, degraded: true });
  });

  it("a page waiting for late research is still being written, for a day, and is finished by the run that writes it", async () => {
    db = fakeDb({ sites: [site({ setup_step: null })] });
    expect(["generate:vendor_funds;topic:t", "error:TypeError: x", "generate:no_opportunity;tried:t=step_failed:write", "not-selected"].map((why) => pageLeft({ degraded: `first-draft:${why}` }))).toEqual(["waiting", "waiting", null, null]);
    await markSteps({ siteId: SITE, as: pageLeft({ degraded: "first-draft:generate:research_pending;topic:t" })!, remeasure: false });
    Object.assign(db.tables.sites![0]!, { setup_released_at: minutes(5).toISOString(), setup_released_reason: "completed" });
    expect(await passProgressFor(SITE, minutes(300))).toEqual({ running: true, waiting: true, stage: "writing_first_draft", enteredAt: {} });
    expect(await passProgressFor(SITE, minutes(5 + 24 * 60))).toEqual({ running: false, degraded: false, steps: "unwritten" });
    await firstPageWritten(SITE);
    expect(await passProgressFor(SITE, minutes(300))).toEqual({ running: false, degraded: false, steps: "finished" });
  });
});

describe("the tab's one reader", () => {
  it("asks once a minute while only the page is to come, and stops asking once the pass ended", async () => {
    const { watchPass } = await import("../../../src/app/(account)/setup/_setup/usePassStage");
    const waiting = { running: true, waiting: true, stage: "writing_first_draft", enteredAt: {} };
    let said: object = waiting, asked = 0;
    vi.useFakeTimers();
    vi.stubGlobal("document", { hidden: false, addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("fetch", async () => (asked++, Response.json(said)));
    const leave = watchPass({ done: 3, since: null, began: null, ended: false }, () => {});
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(asked).toBe(11);
    said = { running: false, degraded: false, steps: "finished" };
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(asked).toBe(12);
    leave();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
