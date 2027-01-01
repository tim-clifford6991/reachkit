// tests/publish/attempt/update-target.test.ts — which address the day's asset
// publishes at: the slug a Write target proposed, or the page an Improve
// target already names.
//
// The discriminating assertion is the address itself: one that composed a
// fresh address would publish a second page beside the live one, and would
// pass any row that only read the delivery's `ok`.
import { describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { PUBLISH_VERIFY_DELAY_H } from "@/lib/config/constants";
import { publish } from "@/lib/publish/attempt";
import type { GuardDeps } from "@/lib/publish/machine";
import type { Actor } from "@/lib/publish/types";

const SYSTEM: Actor = { kind: "system", job: "publish/execute" };
const AT = new Date(Date.UTC(2026, 8, 15, 12, 0, 0));

/** A live page of ours on the host, as an Improve opportunity records it. */
const OWNED = "https://content.example.com/pricing";

function openDeps(over: Partial<GuardDeps> = {}): GuardDeps {
  return {
    claimRecheckOutstanding: async () => false,
    outstandingMatch: async () => null,
    reachKitStopped: async () => false,
    isPublishingOn: async () => true,
    hasCeilingRoom: async () => true,
    destinationWorking: async () => true,
    rule: { becomesPublishable: () => true },
    ...over,
  };
}

function seed(opportunity: Row, draft: Row = {}): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [
    {
      id: "s1",
      domain: "example.com",
      veto_hours: 24,
      publishing_enabled: true,
      timezone: "America/New_York",
    },
  ]);
  db.seed("destinations", [
    { id: "dest-1", site_id: "s1", kind: "hosted", health: "ok", hostname: "content.example.com", deleted_at: null },
  ]);
  db.seed("opportunities", [{ id: "o0", target_query: "pricing", family: "write" }, { id: "o1", target_query: "pricing", ...opportunity }]);
  db.seed("drafts", [
    {
      id: "d1",
      site_id: "s1",
      opportunity_id: "o1",
      state: "approved",
      title: "What our pricing answers",
      body_md: "# What our pricing answers",
      meta: {},
      transitions: [],
      hard_rules_passed: true,
      publishable_since: null,
      veto_deadline: null,
      ...draft,
    },
    { id: "d0", site_id: "s1", opportunity_id: "o0", state: "published", title: "Pricing", body_md: "# Pricing", meta: {}, transitions: [] },
  ]);
  db.seed("publications", [{ id: "pub-0", draft_id: "d0", site_id: "s1", destination: "hosted", delivery_state: "delivered", attempt_no: 1, live_url: OWNED, published_at: "2026-09-01T09:00:00.000Z", unpublished_at: null }]);
}

const IMPROVE: Row = { family: "improve", proposed_slug: null, target_ref: OWNED };
const WRITE: Row = { family: "write", proposed_slug: "best-widgets", target_ref: "best-widgets" };
const FIX: Row = { family: "fix", proposed_slug: null, target_ref: OWNED };

const pub = (): Row | undefined => db.rows("publications").find((row) => row.draft_id === "d1");

const deliverOnce = () => publish({ draftId: "d1", destination: "hosted", by: SYSTEM, at: AT, deps: openDeps() });

it("an update publishes at the page the opportunity already named, and is checked there in 24 hours", async () => {
  seed(IMPROVE);
  expect(await deliverOnce()).toMatchObject({ ok: true, liveUrl: OWNED });
  expect(pub()).toMatchObject({ live_url: OWNED, verify_due_at: new Date(AT.getTime() + PUBLISH_VERIFY_DELAY_H * 3600_000).toISOString() });
  expect(db.rows("publications").filter((row) => row.unpublished_at == null)).toHaveLength(1);
});

describe("the other two families address what they always did", () => {
  it("a Write target publishes at the slug it proposed, updating nothing", async () => {
    seed(WRITE);
    expect(await deliverOnce()).toMatchObject({ ok: true, liveUrl: "https://content.example.com/best-widgets" });
  });

  it("a Fix target publishes no asset: its URL is where a barrier was found", async () => {
    seed(FIX);
    expect(await deliverOnce()).toMatchObject({ ok: false, reason: "page_refused" });
  });
});

it("a vetoed update leaves the customer's live page exactly as it was", async () => {
  seed(IMPROVE, { state: "skipped" });
  expect((await deliverOnce()).ok).toBe(false);
  expect(db.rows("publications")).toEqual([expect.objectContaining({ id: "pub-0", unpublished_at: null })]);
});
