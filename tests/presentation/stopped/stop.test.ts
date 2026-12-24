// tests/presentation/stopped/stop.test.ts — BUILD §6.5, §11, REQ-092
// criteria 1, 2, 4, 6, 8
//
// The shape. REQ-092 criterion 8 — "it names no internal cause: no cap or
// spend amount, no error text and no system status detail appears anywhere
// in it" — is decided here by there being nothing in `WorkStop` to leak,
// and criteria 2 and 4 by neither of its two unions having an absent arm.
import { describe, expect, it } from "vitest";
import { stopCause } from "@/lib/presentation/stopped";
import { type StopShape } from "@/lib/presentation/stopped/stop";

describe("REQ-092 c1, issue 841 — stopCause classifies the two real stops and only those", () => {
  const rows: { capHit: boolean; killSwitch: boolean; expected: StopShape | null }[] = [
    { capHit: false, killSwitch: false, expected: null },
    { capHit: true, killSwitch: false, expected: "spend-ceiling" },
    { capHit: false, killSwitch: true, expected: "halted" },
    { capHit: true, killSwitch: true, expected: "halted" },
  ];

  it.each(rows)("capHit=$capHit killSwitch=$killSwitch → $expected", ({ expected, ...facts }) => {
    expect(stopCause(facts)).toBe(expected);
  });

  it("a pass's own outcome is not an input: a degraded or failed run cannot make a stop", () => {
    // @ts-expect-error — `lastRun` is no longer a fact a stop is read from.
    expect(stopCause({ capHit: false, killSwitch: false, lastRun: "degraded" })).toBeNull();
  });
});
