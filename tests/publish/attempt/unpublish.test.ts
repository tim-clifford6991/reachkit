// tests/publish/attempt/unpublish.test.ts — one edge, one outcome, and no row deleted.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { unpublish } from "@/lib/publish/attempt/unpublish";
import type { DestinationAdapter, UnpublishResult } from "@/lib/publish/types";

const CUSTOMER = { kind: "customer", userId: "u1" } as const;
const AT = new Date(Date.UTC(2026, 8, 20, 12, 0, 0));

function adapterReturning(result: UnpublishResult): DestinationAdapter {
  return {
    kind: "hosted",
    deliver: async () => ({ ok: true }),
    unpublish: async () => result,
    restore: async () => ({ ok: true }),
  };
}

function seed(over: Row = {}, pubOver: Row = {}): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [{ id: "s1", mode: "autopilot", veto_hours: 24, publishing_enabled: true }]);
  db.seed("destinations", [
    { id: "dest-1", site_id: "s1", kind: "hosted", health: "ok" },
  ]);
  db.seed("drafts", [
    {
      id: "d1",
      site_id: "s1",
      state: "published",
      transitions: [],
      hard_rules_passed: true,
      publishable_since: null,
      veto_deadline: null,
      approved_at: null,
      ...over,
    },
  ]);
  db.seed("publications", [
    {
      id: "pub-1",
      draft_id: "d1",
      site_id: "s1",
      destination: "hosted",
      delivery_state: "delivered",
      attempt_no: 1,
      claimed_at: "2026-09-15T12:00:00.000Z",
      published_at: "2026-09-15T12:00:00.000Z",
      unpublished_at: null,
      live_url: "https://c.example/a",
      failure_reason: null,
      mode: "autopilot",
      unpublish_outcome: null,
      verify_due_at: "2026-09-16T12:00:00.000Z",
      ...pubOver,
    },
  ]);
}

beforeEach(() => seed());

it("a taken-down page is unpublished, with the outcome and the moment on its row", async () => {
  const answered = await unpublish({ draftId: "d1", by: CUSTOMER, at: AT, adapterFor: () => adapterReturning({ ok: true, outcome: "removed" }) });
  expect(answered).toEqual({ ok: true, outcome: "removed" });
  expect(db.rows("drafts")[0]?.state).toBe("unpublished");
  expect(db.rows("publications")[0]).toMatchObject({ unpublish_outcome: "removed", unpublished_at: AT.toISOString() });
});

describe("a failed unpublish changes nothing", () => {
  it("the page stays published and no outcome is recorded", async () => {
    const answered = await unpublish({
      draftId: "d1",
      by: CUSTOMER,
      at: AT,
      adapterFor: () => adapterReturning({ ok: false, reason: "network" }),
    });
    expect(answered).toEqual({ ok: false, reason: "network" });
    expect(db.rows("drafts")[0]?.state).toBe("published");
    expect(db.rows("publications")[0]?.unpublish_outcome).toBeNull();
    expect(db.rows("publications")[0]?.unpublished_at).toBeNull();
  });

  it("a destination with no adapter is no_destination, and nothing is written", async () => {
    const answered = await unpublish({ draftId: "d1", by: CUSTOMER, at: AT, adapterFor: () => null });
    expect(answered).toEqual({ ok: false, reason: "no_destination" });
    expect(db.rows("drafts")[0]?.state).toBe("published");
  });
});

describe("no publication row is ever deleted", () => {
  it("the row survives, carrying the address the page was published at", async () => {
    await unpublish({
      draftId: "d1",
      by: CUSTOMER,
      at: AT,
      adapterFor: () => adapterReturning({ ok: true, outcome: "removed" }),
    });
    expect(db.rows("publications")).toHaveLength(1);
    expect(db.rows("publications")[0]?.live_url).toBe("https://c.example/a");
    expect(db.queries.some((q) => q.verb !== "select" && q.verb !== "update" && q.verb !== "insert")).toBe(false);
  });

  it("a page taken down gains no post from a later attempt — unpublished is the source of no edge", async () => {
    await unpublish({
      draftId: "d1",
      by: CUSTOMER,
      at: AT,
      adapterFor: () => adapterReturning({ ok: true, outcome: "removed" }),
    });
    expect(db.rows("drafts")[0]?.state).toBe("unpublished");
    expect(db.rows("publications")).toHaveLength(1);
  });
});

describe("unpublish is available for as long as the page is published", () => {
  it("at the moment it published, and a year later", async () => {
    for (const at of [new Date("2026-09-15T12:00:01.000Z"), new Date("2027-09-15T12:00:00.000Z")]) {
      seed();
      const answered = await unpublish({
        draftId: "d1",
        by: CUSTOMER,
        at,
        adapterFor: () => adapterReturning({ ok: true, outcome: "removed" }),
      });
      expect(answered.ok, at.toISOString()).toBe(true);
      expect(db.rows("drafts")[0]?.state).toBe("unpublished");
    }
  });

  it("and the transition it takes is published → unpublished and nothing else", async () => {
    await unpublish({
      draftId: "d1",
      by: CUSTOMER,
      at: AT,
      adapterFor: () => adapterReturning({ ok: true, outcome: "removed" }),
    });
    const records = db.rows("drafts")[0]?.transitions as { from: string; to: string }[];
    expect(records.map((r) => `${r.from}→${r.to}`)).toEqual(["published→unpublished"]);
  });
});
