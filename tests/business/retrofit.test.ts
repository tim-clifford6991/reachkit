import { describe, expect, it } from "vitest";
import { kindNamedBy } from "../../src/lib/business/retrofit";

// A word that is a trade or a product ("builder") does not decide the kind alone.
describe("the kind a stored category names", () => {
  it.each([
    ["plumbing services", "local-service"],
    ["restaurant", "hospitality"],
    ["coffee shop", "hospitality"],
    ["software for restaurants", "software"],
    ["home builder", null],
    ["on-site builder", "local-service"],
    ["in-store app builder", null],
    ["accountants", "professional-services"],
  ] as const)("%s → %s", (category, kind) => {
    expect(kindNamedBy(category)).toBe(kind);
  });
});
