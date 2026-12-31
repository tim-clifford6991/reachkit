// tests/market/changes/pending.test.ts — BUILD §4.7, REQ-071, ADR-030
//
// Pending is a computation, and this is where that is proved.
//
// The mutation these rows kill: a pending change that survives the pass
// that resolved it (it cannot — there is no state to survive).
import { describe, expect, it } from "vitest";
import { applyEnvFixture } from "../../mail/env-fixture";

applyEnvFixture();

const { pendingChanges } = await import("@/lib/market/changes/pending");

const declared: { domain: string; category: string | null; rivals: readonly string[] } = {
  domain: "acme.com",
  category: "project management software",
  rivals: ["asana.com", "monday.com"],
};

const measured: {
  domain: string;
  category: string | null;
  rivals: readonly string[];
  at: Date;
  scanId: string;
} = {
  domain: "acme.com",
  category: "project management software",
  rivals: ["asana.com", "monday.com"],
  at: new Date("2026-09-07T10:00:00.000Z"),
  scanId: "scan-1",
};

function pending(over: { declared?: Partial<typeof declared>; measured?: Partial<typeof measured> | null }) {
  return pendingChanges({
    declared: { ...declared, ...over.declared },
    measured: over.measured === null ? null : { ...measured, ...over.measured },
  });
}

describe("a pending change is the difference between the two answers", () => {
  it("two answers that agree are nothing pending", () => {
    expect(pending({})).toEqual([]);
  });

  it("a changed domain is one pending change, carrying both values", () => {
    const changes = pending({ declared: { domain: "newname.com" } });
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      kind: "domain",
      declared: "newname.com",
      measured: "acme.com",
    });
  });

  it("a changed country is one, a report naming none being the default's; one the pass read off the listing is none", () => {
    const kinds = (country: "GB" | "US", report: object) => pendingChanges({ declared: { ...declared, country }, measured: { ...measured, ...report } }).map((c) => c.kind);
    expect([kinds("GB", {}), kinds("US", {}), kinds("GB", { country: "GB" }), kinds("GB", { listingReads: "GB" })]).toEqual([["country"], [], [], []]);
    expect(pendingChanges({ declared: { ...declared, country: "DE", language: "en" }, measured: { ...measured, country: "DE", language: "de" } }).map((c) => c.kind)).toEqual(["language"]);
  });

  it("a changed category is one, and a changed rival set is one", () => {
    expect(pending({ declared: { category: "agency work" } }).map((c) => c.kind)).toEqual([
      "category",
    ]);
    expect(pending({ declared: { rivals: ["asana.com"] } }).map((c) => c.kind)).toEqual(["rivals"]);
  });

  it("all three at once are three", () => {
    const changes = pending({
      declared: { domain: "newname.com", category: "agency work", rivals: [] },
    });
    expect(changes.map((c) => c.kind)).toEqual(["domain", "category", "rivals"]);
  });

  it("**it clears itself**: once the pass has measured the new answers, nothing is pending", () => {
    // ADR-030 point 4, asserted. No transition ran and no row was deleted —
    // the new scan is current and the difference is gone.
    const changes = pendingChanges({
      declared: { ...declared, category: "agency work" },
      measured: { ...measured, category: "agency work", scanId: "scan-2" },
    });
    expect(changes).toEqual([]);
  });

  it("a site with nothing measured yet has nothing pending, not three changes", () => {
    // Between setup and the first pass there is no old answer for the new
    // one to differ from.
    expect(pending({ measured: null })).toEqual([]);
  });

  it("a category nobody has named is not a change away from one", () => {
    expect(pending({ declared: { category: null }, measured: { category: null } })).toEqual([]);
    expect(pending({ measured: { category: null } })).toEqual([]);
  });

  it("reordering the rival set is not a change — the set is what a pass compares", () => {
    expect(pending({ declared: { rivals: ["monday.com", "asana.com"] } })).toEqual([]);
  });

  it("removing the last rival is a change (REQ-071 c16)", () => {
    expect(pending({ declared: { rivals: [] } }).map((c) => c.kind)).toEqual(["rivals"]);
  });
});
