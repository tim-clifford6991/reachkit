// A pair is won only by the page that wins with the order swapped.
import "../generate/env";
import { describe, expect, it } from "vitest";
import { tally, type Reading } from "../../scripts/eval-content/judge";

describe("a pair read twice", () => {
  const reading = (order: [string, string], overall: string): Reading => ({
    order,
    criteria: { accuracy: { winner: null, why: "" }, adds: { winner: overall, why: "" }, intent: { winner: overall, why: "" }, editorial: { winner: overall, why: "" } },
    overall,
    why: "",
  });

  it("is won only by the page that wins in both orders", () => {
    expect(tally(["A", "B"], [reading(["A", "B"], "B"), reading(["B", "A"], "B")]).pick).toBe("B");
    expect(tally(["A", "B"], [reading(["A", "B"], "A"), reading(["B", "A"], "B")]).pick).toBeNull();
  });

  it("reports the share of decisions won, ties left out", () => {
    expect(tally(["A", "B"], [reading(["A", "B"], "B"), reading(["B", "A"], "B")]).winRate).toEqual({ A: 0, B: 1 });
  });
});
