// tests/publish/destinations/adapters.test.ts — the destination the machine reads is the recorded row.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { destinationWorking } from "@/lib/publish/destinations";

beforeEach(() => {
  db.reset();
});

describe("the destination the machine reads is the recorded row, read fresh", () => {
  it("destinationWorking is health = 'ok' and nothing else", async () => {
    db.seed("destinations", [{ id: "dest-1", site_id: "s1", kind: "hosted", health: "ok" }]);
    expect(await destinationWorking("s1")).toBe(true);
  });

  it("an expired credential is not working — the queue holds", async () => {
    db.seed("destinations", [{ id: "dest-1", site_id: "s1", kind: "hosted", health: "expired" }]);
    expect(await destinationWorking("s1")).toBe(false);
  });

  it("a site with no destination at all is not working", async () => {
    db.seed("destinations", []);
    expect(await destinationWorking("s1")).toBe(false);
  });
});
