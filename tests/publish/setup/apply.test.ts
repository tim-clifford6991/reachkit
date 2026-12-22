// tests/publish/setup/apply.test.ts — BUILD §4.3, issue #36
//
// applySetupChoice(): two writes, one transaction, zero network calls, and
// never a fallback destination.
//
// The schema half — that `apply_setup_choice` exists, that it is one
// PL/pgSQL statement, that the deferred destination is written with an
// existing `health` value — moved to `schema.test.ts` when issue #6 added
// this feature's `LIVE_SCHEMA_TESTS` row (issue #78). It is asserted there
// against a live database instead of against the migration's text.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";
import { fakeDb, type FakeDb } from "../../scan/deep/fake-db";

applyEnvFixture();

let db: FakeDb = fakeDb();

vi.mock("@/lib/db", () => ({
  dbAdmin: () => db.client,
  db: () => db.client,
}));

/** The egress seam, stubbed to throw. Any DNS resolution, robots read or
 *  outbound byte from this path fails the suite rather than quietly
 *  slowing setup down. */
const egressReached = vi.fn(() => {
  throw new Error("applySetupChoice must make no network call");
});

vi.mock("@/lib/egress/dns", () => ({ resolvesInDns: egressReached }));
vi.mock("@/lib/egress/fetch", () => ({ safeFetch: egressReached }));

const { applySetupChoice } = await import("../../../src/lib/publish/setup/apply");

const SITE = "site-1";

beforeEach(() => {
  egressReached.mockClear();
  db = fakeDb({ sites: [{ id: SITE, mode: "copilot" }], destinations: [] });
});

describe("§4.3 — the mode and the destination are two writes in one transaction", () => {
  it("both land, from one call", async () => {
    const applied = await applySetupChoice({
      siteId: SITE,
      hostname: "content.example.com",
    });

    expect(applied).toEqual({ ok: true, destinationId: applied.destinationId, connected: false });
    // #476: setup takes no mode and always records autopilot.
    expect(db.tables.sites![0]!.mode).toBe("autopilot");
    expect(db.rpcCalls[0]!.args.p_mode).toBe("autopilot");
    expect(db.tables.destinations).toHaveLength(1);
    expect(db.tables.destinations![0]!.kind).toBe("hosted");
  });

  it("it is one round trip, so there is no instant at which one has landed and the other has not", async () => {
    await applySetupChoice({ siteId: SITE, hostname: "blog.example.com" });
    expect(db.rpcCalls).toHaveLength(1);
    expect(db.rpcCalls[0]!.fn).toBe("apply_setup_choice");
  });

  it("a site that does not exist is an error, never a half-applied setup", async () => {
    db = fakeDb({ sites: [], destinations: [] });
    await expect(
      applySetupChoice({ siteId: SITE, hostname: "content.example.com" })
    ).rejects.toThrow(/destination id/);
    expect(db.tables.destinations).toEqual([]);
  });
});

describe("a host another site claimed is a typed refusal, not an error (issue 608)", () => {
  const violation = {
    data: null,
    error: { message: 'duplicate key value violates unique constraint "destinations_one_live_hostname"' },
  };

  it("the hostname index's violation throws HostnameTakenError, carrying the host", async () => {
    db.rpc = (async () => violation) as unknown as typeof db.rpc;
    const { HostnameTakenError } = await import("@/lib/publish/destinations/hosted/label");
    const attempt = applySetupChoice({
      siteId: SITE,
      hostname: "blog.example.com",
    });
    await expect(attempt).rejects.toBeInstanceOf(HostnameTakenError);
    await expect(attempt).rejects.toMatchObject({ hostname: "blog.example.com" });
  });

  it("any other failure stays an ordinary error", async () => {
    db.rpc = (async () => ({ data: null, error: { message: "connection reset" } })) as unknown as typeof db.rpc;
    const { HostnameTakenError } = await import("@/lib/publish/destinations/hosted/label");
    const attempt = applySetupChoice({ siteId: SITE, hostname: "blog.example.com" });
    await expect(attempt).rejects.toThrow(/connection reset/);
    await expect(attempt).rejects.not.toBeInstanceOf(HostnameTakenError);
  });
});

describe("REQ-028 c4 — setup completes with no DNS set up", () => {
  it("zero network calls — the egress seam is never reached", async () => {
    await applySetupChoice({ siteId: SITE, hostname: "content.example.com" });
    expect(egressReached).not.toHaveBeenCalled();
  });
});
