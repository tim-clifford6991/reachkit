// A take-down or publish whose row write fails is not reported done, the draft does not move, and a later try finishes it.
import { describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { publish } from "@/lib/publish/attempt";
import { settleStaleClaims } from "@/lib/publish/attempt/stale";
import { putBack, takeDown } from "@/lib/publish/attempt/take-down";
import { unpublish } from "@/lib/publish/attempt/unpublish";
import { listHash } from "@/lib/generate/claims/hash";
import type { GuardDeps } from "@/lib/publish/machine";
import type { Actor, DestinationAdapter } from "@/lib/publish/types";

const BY: Actor = { kind: "system", job: "publish/execute" };
const AT = new Date(Date.UTC(2026, 10, 20, 12, 0, 0));
const URL = "https://blog.c.example/p";
const deps = { claimRecheckOutstanding: async () => false, outstandingMatch: async () => null, reachKitStopped: async () => false, isPublishingOn: async () => true, hasCeilingRoom: async () => true, destinationWorking: async () => true, rule: { becomesPublishable: () => true } } satisfies GuardDeps;
const adapter: DestinationAdapter = {
  kind: "hosted",
  deliver: async () => ({ ok: true, liveUrl: URL }),
  unpublish: async () => ({ ok: true, outcome: "removed" }),
  restore: async () => ({ ok: true }),
};

function seed(state: string, published: boolean): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [{ id: "s1", veto_hours: 24, publishing_enabled: true }]);
  db.seed("destinations", [{ id: "dest-1", site_id: "s1", kind: "hosted", health: "ok", deleted_at: null }]);
  db.seed("opportunities", [{ id: "o1", family: "write", type: "keyword_page", proposed_slug: "p" }]);
  db.seed("drafts", [{ id: "d1", site_id: "s1", opportunity_id: "o1", state, title: "P", body_md: "", meta: {}, transitions: [], hard_rules_passed: true, publishable_since: null, veto_deadline: null, claim_check: { state: "passed", listHash: listHash([]), at: AT.toISOString() } }]);
  // A failed row on another destination sits first, so a take-down that reads "the first one" acts on the wrong page.
  db.seed("publications", [
    { id: "pub-old", draft_id: "d1", site_id: "s1", destination: "retired", delivery_state: "failed", attempt_no: 3, published_at: null, unpublished_at: null, live_url: null },
    ...(published ? [{ id: "pub-1", draft_id: "d1", site_id: "s1", destination: "hosted", delivery_state: "delivered", attempt_no: 1, published_at: "2026-11-01T12:00:00.000Z", unpublished_at: null, live_url: URL }] : []),
  ]);
}

const live = () => db.rows("publications").find((row) => row.destination === "hosted");

describe("an outcome that could not be recorded is never reported as done", () => {
  it.each([
    { name: "take-down", state: "published", published: true, run: () => unpublish({ draftId: "d1", by: { kind: "customer", userId: "u1" }, at: AT, adapterFor: () => adapter, deps }), done: "unpublished", recorded: { unpublished_at: AT.toISOString(), unpublish_outcome: "removed" } },
    { name: "publish", state: "approved", published: false, run: () => publish({ draftId: "d1", destination: "hosted", by: BY, at: AT, adapterFor: () => adapter, deps }), done: "published", recorded: { delivery_state: "delivered", live_url: URL } },
  ])("$name: refused while the row cannot be written, finished by the next try", async ({ state, published, run, done, recorded }) => {
    seed(state, published);
    db.unwritable.add("publications");
    expect((await run()).ok).toBe(false);
    expect(db.rows("drafts").some((row) => row.state !== done)).toBe(true);
    expect(live()?.delivery_state ?? null).not.toBe(published ? "failed" : "delivered");

    db.unwritable.clear();
    // A publish whose failure went unwritten too stays `publishing`, which only the hourly stale sweep picks up.
    if (!published) expect([await settleStaleClaims(new Date(AT.getTime() + 3_600_000)), db.rows("drafts")[0]?.state]).toEqual([1, "failed"]);
    expect((await run()).ok).toBe(true);
    expect(db.rows("drafts")[0]?.state).toBe(done);
    for (const row of db.rows("publications").filter((each) => each.published_at !== null)) expect(row).toMatchObject(recorded);
    expect(db.rows("publications").find((row) => row.id === "pub-old")).toMatchObject({ unpublished_at: null, delivery_state: "failed" });
  });

  it("put back: refused while the row cannot be written, and live on the next try", async () => {
    seed("published", true);
    const by = { draftId: "d1", userId: "u1", at: AT, deps: { adapterFor: () => adapter, announce: async () => ({ ok: true, status: 200 }) as never } };
    expect(await takeDown(by)).toEqual({ ok: true });
    db.unwritable.add("publications");
    expect(await putBack(by)).toEqual({ ok: false, refused: "failed" });
    expect(db.rows("drafts")[0]?.state).toBe("unpublished");
    db.unwritable.clear();
    expect(await putBack(by)).toEqual({ ok: true });
    expect([db.rows("drafts")[0]?.state, live()?.unpublished_at]).toEqual(["published", null]);
  });

  it("a new version whose older one could not be read is not live beside it, and the next try replaces it", async () => {
    seed("approved", false);
    db.rows("drafts")[0]!.meta = { correction: { at: URL } };
    db.rows("publications").push({ id: "pub-0", draft_id: "d0", site_id: "s1", destination: "hosted", delivery_state: "delivered", attempt_no: 1, published_at: "2026-11-01T12:00:00.000Z", unpublished_at: null, live_url: URL });
    const unread: DestinationAdapter = { ...adapter, deliver: async () => (db.unreadable.add("publications"), { ok: true, liveUrl: URL }) };
    const run = (use: DestinationAdapter) => publish({ draftId: "d1", destination: "hosted", by: BY, at: AT, adapterFor: () => use, deps });
    const liveNow = () => db.rows("publications").filter((row) => row.published_at != null && row.unpublished_at == null).map((row) => row.draft_id);
    expect(await run(unread)).toMatchObject({ ok: false, reason: "network" });
    db.unreadable.clear();
    expect(liveNow()).toEqual(["d0"]);
    expect((await run(adapter)).ok).toBe(true);
    expect(liveNow()).toEqual(["d1"]);
  });
});
