// A pending change is the saved answer against the one the current scan measured under.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, scan, site } from "./harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { declaredAnswers, measuredAnswers } =
  await import("@/lib/market/changes/declared");
// Issue 866: the comparison that could not fire until a pass
// recorded the category it measured under. Real, not doubled — the question
// is whether the two reads now differ when the founder changes a category.
const { pendingChanges } = await import("@/lib/market/changes/pending");

beforeEach(() => {
  db.reset();
  db.seed("sites", [site()]);
  db.seed("scans", [scan()]);
});

describe("the measured answers — what the numbers on screen were measured against", () => {
  it("the *current* scan and no other — a superseded scan is not what the screen shows", async () => {
    db.seed("scans", [
      scan({ id: "old", is_current: false, domain: "old.test", created_at: "2026-08-01T06:00:00.000Z" }),
      scan({ id: "now", is_current: true }),
    ]);
    await expect(measuredAnswers("site-1")).resolves.toMatchObject({
      scanId: "now",
      domain: "acme.test",
    });
  });
});

describe("issue 866 — the category a pass measured under is the pass's own record", () => {
  it("a changed category is pending until a pass has adopted it", async () => {
    // The whole of fault 2 in one row: the founder's new category against
    // the category the current scan measured under.
    db.rows("sites")[0]!.category = "bookkeeping software";
    const pending = pendingChanges({
      declared: await declaredAnswers("site-1"),
      measured: await measuredAnswers("site-1"),
    });
    expect(pending.map((change) => change.kind)).toEqual(["category"]);
  });
});
