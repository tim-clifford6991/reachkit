// A saved country or language the current scan did not measure is pending until a pass measures it.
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

describe("a pending change is the difference between the two answers", () => {
  it("a changed country is one, a report naming none being the default's; one the pass read off the listing is none", () => {
    const kinds = (country: "GB" | "US", report: object) => pendingChanges({ declared: { ...declared, country }, measured: { ...measured, ...report } }).map((c) => c.kind);
    expect([kinds("GB", {}), kinds("US", {}), kinds("GB", { country: "GB" }), kinds("GB", { listingReads: "GB" })]).toEqual([["country"], [], [], []]);
    expect(pendingChanges({ declared: { ...declared, country: "DE", language: "en" }, measured: { ...measured, country: "DE", language: "de" } }).map((c) => c.kind)).toEqual(["language"]);
  });
});
