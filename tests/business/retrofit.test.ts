import { describe, expect, it } from "vitest";
import { kindOfProfile } from "../../src/lib/business/retrofit";

// Issue 1474 — a word that is a trade or a product ("builder") does not
// decide the kind alone, and an explicit signal weighs two readings.
describe("the category and the offering type are read together", () => {
  it.each([
    ["plumbing services", "residential plumbing repair", false, "local-service"],
    ["restaurant", "sit-down dining", false, "hospitality"],
    ["coffee shop", "independent café and bakery", false, "hospitality"],
    ["home builder", "custom homes", true, "local-service"],
    ["home builder", "custom homes", false, null],
    ["website builder", "SaaS platform", false, "software"],
    ["online form builder", "form builder with paid upgrades", false, null],
    ["accountants", "bookkeeping app", false, null],
  ] as const)("%s, %s, a town %s → %s", (category, offeringType, town, kind) => {
    expect(kindOfProfile(category, offeringType, town)).toBe(kind);
  });
});
