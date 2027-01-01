// tests/publish/attempt/take-down.test.ts — SPEC §7 (issue 1532, R9): the
// customer stops one live page, its topic is dropped for good, and a hosted
// page can be put back within 7 days on the same publication rows.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb, installTransitionRpc, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { putBack, takeDown } from "@/lib/publish/attempt/take-down";
import { pageRecordFor } from "@/lib/publish/record";
import { listHash } from "@/lib/generate/claims/hash";
import type { DestinationAdapter, RestoreResult, TransitionRecord, UnpublishResult } from "@/lib/publish/types";

const AT = new Date("2026-10-18T12:00:00.000Z");
const DAY = 86_400_000;
const URL_A = "https://blog.c.example/a";
const REPLACED_AT = "2026-10-01T09:00:00.000Z";

function adapter(unpublished: UnpublishResult, restored: RestoreResult = { ok: true }) {
  const calls = { unpublish: [] as string[], restore: [] as string[] };
  const a: DestinationAdapter = {
    kind: "hosted",
    deliver: async () => ({ ok: true }),
    unpublish: async (pub) => {
      calls.unpublish.push(pub.id);
      return unpublished;
    },
    restore: async (pub) => {
      calls.restore.push(pub.id);
      return restored;
    },
  };
  return { adapterFor: () => a, calls };
}

function publication(id: string, draftId: string, over: Row = {}): Row {
  return {
    id,
    draft_id: draftId,
    site_id: "s1",
    destination: "hosted",
    delivery_state: "delivered",
    attempt_no: 1,
    claimed_at: "2026-09-01T09:00:00.000Z",
    published_at: "2026-09-01T09:00:00.000Z",
    unpublished_at: null,
    live_url: URL_A,
    unpublish_outcome: null,
    verify_due_at: null,
    ...over,
  };
}

function draft(id: string, over: Row = {}): Row {
  return { id, site_id: "s1", state: "published", transitions: [], hard_rules_passed: true, opportunity_id: null, claim_check: { state: "passed", listHash: listHash([]), at: REPLACED_AT }, ...over };
}

function seed(): void {
  db.reset();
  installTransitionRpc(db);
  db.seed("sites", [{ id: "s1", veto_hours: 24, publishing_enabled: true }]);
  db.seed("destinations", [
    { id: "dest-1", site_id: "s1", kind: "hosted", health: "ok", hostname: "blog.c.example", hostname_state: "live", deleted_at: null },
  ]);
  // The page at A and the older version it replaced as it went live; a
  // second page at B; and a refresh of A written and not yet out.
  db.seed("drafts", [
    draft("d-new", { opportunity_id: "o-refresh-done" }),
    draft("d-old", { opportunity_id: "o-write" }),
    draft("d-other"),
    draft("d-pending", { state: "in_review", opportunity_id: "o-refresh-open" }),
  ]);
  db.seed("publications", [
    publication("p-new", "d-new", { published_at: "2026-10-01T09:00:00.000Z" }),
    publication("p-old", "d-old", { unpublished_at: REPLACED_AT, unpublish_outcome: "replaced" }),
    publication("p-other", "d-other", { live_url: "https://blog.c.example/b" }),
  ]);
  db.seed("opportunities", [
    { id: "o-write", site_id: "s1", type: "write_page", family: "write", target_ref: "a", status: "done", rest_until: null },
    { id: "o-refresh-done", site_id: "s1", type: "refresh_page", family: "improve", target_ref: URL_A, status: "queued", rest_until: null },
    { id: "o-refresh-open", site_id: "s1", type: "refresh_page", family: "improve", target_ref: URL_A, status: "queued", rest_until: null },
  ]);
}

const pub = (id: string) => db.rows("publications").find((row) => row.id === id)!;
const draftRow = (id: string) => db.rows("drafts").find((row) => row.id === id)!;
const opportunity = (id: string) => db.rows("opportunities").find((row) => row.id === id)!;
const moves = (id: string) => draftRow(id).transitions as TransitionRecord[];

beforeEach(() => seed());

describe("take down: the live version at the address, through unpublish() as the customer", () => {
  it("hosted: the live version leaves the live set and the one it replaced stops with it, no row is deleted, the address is announced once", async () => {
    const hosted = adapter({ ok: true, outcome: "removed" });
    const sent: string[] = [];
    const result = await takeDown({
      draftId: "d-new",
      userId: "u1",
      at: AT,
      deps: { adapterFor: hosted.adapterFor, announce: async (url) => (sent.push(url), { ok: true, status: 200 } as never) },
    });

    expect(result).toEqual({ ok: true });
    expect(db.rows("publications")).toHaveLength(3);
    expect(pub("p-new").unpublished_at).toBe(AT.toISOString());
    expect(pub("p-old")).toMatchObject({ unpublished_at: REPLACED_AT, unpublish_outcome: "replaced" });
    expect(pub("p-other").unpublished_at).toBeNull();
    for (const id of ["d-new", "d-old"]) {
      expect(draftRow(id).state).toBe("unpublished");
      expect(moves(id).at(-1)).toMatchObject({ from: "published", to: "unpublished", actor: { kind: "customer", userId: "u1" }, reason: "take_down" });
    }
    expect(sent.filter((url) => url.includes("pubsubhubbub"))).toHaveLength(1);
  });

  it("two versions left live at the address both go down, and put back brings back only the newest", async () => {
    Object.assign(pub("p-old"), { unpublished_at: null, unpublish_outcome: null });
    const deps = { ...adapter({ ok: true, outcome: "removed" }), announce: async () => ({ ok: true, status: 200 }) as never };
    const liveAtA = () => db.rows("publications").filter((row) => row.live_url === URL_A && row.unpublished_at === null).map((row) => row.id);
    expect(await takeDown({ draftId: "d-new", userId: "u1", at: AT, deps })).toEqual({ ok: true });
    expect([liveAtA(), draftRow("d-new").state, draftRow("d-old").state]).toEqual([[], "unpublished", "unpublished"]);
    expect(await putBack({ draftId: "d-new", userId: "u1", at: AT, deps })).toEqual({ ok: true });
    expect(liveAtA()).toEqual(["p-new"]);
  });

  it("afterwards: its topic is dropped for good, and a refresh of it that has not gone out is stopped", async () => {
    await takeDown({ draftId: "d-new", userId: "u1", at: AT, deps: { ...adapter({ ok: true, outcome: "removed" }), announce: async () => ({ ok: true, status: 200 }) as never } });
    for (const id of ["o-write", "o-refresh-done"]) {
      expect(opportunity(id)).toMatchObject({ status: "dismissed", stopped: true, rest_until: null });
    }
    expect(draftRow("d-pending").state).toBe("skipped");
  });

  it("a page that is not live is refused and nothing is written", async () => {
    expect(await takeDown({ draftId: "d-pending", userId: "u1", at: AT })).toEqual({ ok: false, refused: "not_live" });
    expect(db.rows("publications").filter((row) => row.unpublished_at !== null).map((row) => row.id)).toEqual(["p-old"]);
  });
});

describe("a read that fails is never an answer", () => {
  const deps = { ...adapter({ ok: true, outcome: "removed" }), announce: async () => ({ ok: true, status: 200 }) as never };
  const press = { draftId: "d-new", userId: "u1", at: AT, deps };

  it.each(["publications", "drafts"])("Stop answers failed where %s cannot be read, and the next press finishes", async (table) => {
    db.unreadable.add(table);
    expect(await takeDown(press)).toEqual({ ok: false, refused: "failed" });
    db.unreadable.clear();
    expect(await takeDown(press)).toEqual({ ok: true });
    expect([draftRow("d-new").state, draftRow("d-old").state]).toEqual(["unpublished", "unpublished"]);
  });

  it.each(["publications", "drafts"])("Put back answers failed where %s cannot be read", async (table) => {
    await takeDown(press);
    db.unreadable.add(table);
    expect(await putBack(press)).toEqual({ ok: false, refused: "failed" });
    expect(pub("p-new").unpublished_at).not.toBeNull();
  });
});

describe("put back: the same version at the same address, through the state machine, for 7 days", () => {
  async function takenDownAt(at: Date, from = "d-new"): Promise<ReturnType<typeof adapter>> {
    seed();
    const destination = adapter({ ok: true, outcome: "removed" });
    await takeDown({ draftId: from, userId: "u1", at, deps: { adapterFor: destination.adapterFor, announce: async () => ({ ok: true, status: 200 }) as never } });
    return destination;
  }

  it("six days later, from the version it replaced: the one row taken down is live again and both drafts take unpublished → published", async () => {
    const hosted = await takenDownAt(new Date(AT.getTime() - 6 * DAY), "d-old");
    expect((await pageRecordFor("d-old", AT))?.unpublishOutcome).toBe("removed");
    const result = await putBack({ draftId: "d-old", userId: "u1", at: AT, deps: { adapterFor: hosted.adapterFor, announce: async () => ({ ok: true, status: 200 }) as never } });

    expect(result).toEqual({ ok: true });
    expect(db.rows("publications").filter((row) => row.live_url === URL_A && row.unpublished_at === null).map((row) => row.id)).toEqual(["p-new"]);
    expect(pub("p-old")).toMatchObject({ unpublished_at: REPLACED_AT, unpublish_outcome: "replaced" });
    for (const d of ["d-new", "d-old"]) {
      expect(draftRow(d).state).toBe("published");
      expect(moves(d).map((move) => move.reason)).toEqual(["take_down", "put_back"]);
    }
    expect(opportunity("o-write")).toMatchObject({ status: "dismissed", stopped: true });
  });

  it("a claim put on the never-claim list since: the destination is never asked, the page stays down, and the entry is named", async () => {
    const hosted = await takenDownAt(new Date(AT.getTime() - DAY));
    Object.assign(db.rows("sites")[0]!, { do_not_claim: ["HIPAA compliant"] });
    draftRow("d-new").body_md = "We are HIPAA compliant.";
    expect(await putBack({ draftId: "d-new", userId: "u1", at: AT, deps: { adapterFor: hosted.adapterFor } })).toEqual({ ok: false, refused: "claim_recheck", matchedEntry: "HIPAA compliant" });
    expect([hosted.calls.restore, pub("p-new").unpublished_at === null, draftRow("d-new").state]).toEqual([[], false, "unpublished"]);
  });

  it("eight days later it is refused, and the page stays down", async () => {
    const hosted = await takenDownAt(new Date(AT.getTime() - 8 * DAY));
    expect(await putBack({ draftId: "d-new", userId: "u1", at: AT, deps: { adapterFor: hosted.adapterFor } })).toEqual({ ok: false, refused: "not_open" });
    expect(pub("p-new").unpublished_at).not.toBeNull();
    expect(draftRow("d-new").state).toBe("unpublished");
  });

  it("a destination that refuses leaves the page down", async () => {
    await takenDownAt(new Date(AT.getTime() - DAY));
    const refusing = adapter({ ok: true, outcome: "removed" }, { ok: false, reason: "destination_unavailable" });
    const result = await putBack({ draftId: "d-new", userId: "u1", at: AT, deps: { adapterFor: refusing.adapterFor } });
    expect(result).toEqual({ ok: false, refused: "failed" });
    expect(refusing.calls.restore).toEqual(["p-new"]);
    expect(pub("p-new").unpublished_at).not.toBeNull();
    expect(draftRow("d-new").state).toBe("unpublished");
  });
});
