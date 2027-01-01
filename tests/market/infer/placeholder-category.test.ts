// SPEC §2 A placeholder names nothing. gusto.com's scan once stored `<UNKNOWN>` as its category.
import "../../generate/env";
import { describe, expect, it } from "vitest";
import { isPlaceholder } from "@/lib/measure/placeholder";

describe("a placeholder is never a category", () => {
  it("reads a stand-in as none and a real category as one", () => {
    for (const text of ["<UNKNOWN>", "Unknown", "N/A", "none", "", "  ", "<not stated>"]) expect(isPlaceholder(text), text).toBe(true);
    for (const text of ["Payroll software", "Unknown Pleasures merchandise", "B2B <-> B2C marketplaces"]) expect(isPlaceholder(text), text).toBe(false);
  });
});
