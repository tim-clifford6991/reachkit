// tests/publish/destinations/adapters.test.ts — the destination the machine reads is the recorded row.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeDb } from "../harness";

const db = fakeDb();
vi.mock("@/lib/db", () => ({ dbAdmin: () => db.client, db: () => db.client }));

import { destinationOf, destinationWorking } from "@/lib/publish/destinations";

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

  it("destinationOf finds the site's row of that kind, and nothing of another site's", async () => {
    db.seed("destinations", [
      { id: "dest-1", site_id: "s1", kind: "hosted", health: "ok" },
      { id: "dest-2", site_id: "s2", kind: "hosted", health: "ok" },
    ]);
    expect(await destinationOf("s1", "hosted")).toMatchObject({ id: "dest-1" });
    expect(await destinationOf("s3", "hosted")).toBeNull();
  });
});
