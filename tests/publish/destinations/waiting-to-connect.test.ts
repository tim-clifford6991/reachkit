// SPEC §5 — what a site still has to connect before any page publishes, read once for every screen from stored rows.
import { describe, expect, it, vi } from "vitest";
import { fakeDb, type Row } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

const { destinationWaitingToConnect } = await import("@/lib/publish/destinations");

const HOSTED = { kind: "hosted", hostname: "blog.acme.example", health_reason: null };

describe("destinationWaitingToConnect", () => {
  it.each<[string, Row | null, boolean]>([
    ["a hosted address waiting for its record", { ...HOSTED, hostname_state: "pending_dns", health: "expired" }, true],
    ["a hosted address the domain list never answered for", { ...HOSTED, hostname_state: null, health: "expired" }, true],
    ["a hosted address that is live", { ...HOSTED, hostname_state: "live", health: "ok" }, false],
    ["no destination at all", null, false],
  ])("%s", async (_, destination, waiting) => {
    db.reset();
    db.seed("destinations", destination === null ? [] : [{ id: "dest-1", site_id: "site-1", deleted_at: null, ...destination }]);
    expect(await destinationWaitingToConnect("site-1")).toBe(waiting);
  });
});
