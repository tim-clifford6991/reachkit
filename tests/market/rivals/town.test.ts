// A town is a business's market only where it sells to that town: software with a footer address has none.
import { describe, expect, it } from "vitest";
import { profileTown, readsLocal } from "../../../src/lib/market/rivals/reach.ts";

describe("issue 1480 — the town a stored profile read is read the same way", () => {
  it("a town beside a reach beyond it, or software, is none", () => {
    expect(profileTown({ town: "Austin, Texas", reach: "international", kind: "software" })).toBe("");
    expect(profileTown({ town: "Austin, Texas", kind: "software" })).toBe("");
    expect(profileTown({ town: "Austin, Texas", reach: "local", kind: "local-service" })).toBe("Austin, Texas");
    expect(profileTown({ reach: "local" })).toBeUndefined();
  });

  it("so a stored CRM with a footer town is a national market for its rivals", () => {
    const serps = [{ organic: [{ position: 1, domain: "rival.com" }], localPack: [{ domain: "austin-agency.com" }], aiOverview: { present: false, referenceDomains: [] } }];
    expect(readsLocal({ measuredInTown: false, profile: { town: "Austin, Texas", reach: "international", kind: "software" }, schemaTypes: [], serps })).toBe(false);
    expect(readsLocal({ measuredInTown: false, profile: { town: "Austin, Texas", reach: "local", kind: "local-service" }, schemaTypes: [], serps })).toBe(true);
  });
});
