// tests/presentation/measured.test.ts
//
// WO-249's test plan (folded into WO-278 `## Test plan` under rule 2.6 —
// see WO-278 `## Consolidation`). REQ-004 criteria 2 (dash half), 3, 6, 7,
// 9 and 12, quoted verbatim in the work order's own `## Test plan` table.
import { describe, expect, it, vi } from "vitest";
import { renderMeasured } from "../../src/lib/presentation/measured.ts";
import { copy } from "../../src/lib/presentation/copy/index.ts";
import { measured, measuredZero, unmeasured, type Measured } from "../../src/lib/measure/measured.ts";

const AT = new Date("2026-09-04T00:00:00.000Z");

// A filled key with no slots — safe to pass as `unmeasuredLine` in tests
// that do not care about its content, and safe to resolve through copy()
// without throwing.
const FILLED_LINE_KEY = "stopped.work.line" as const;

// A subject for `renderMeasured`'s `what` option (WO-287) in tests that do
// not care about its content — it only needs to satisfy `unmeasuredLine`'s
// declared `{what}` slot when the real key is passed.
const WHAT = "the score";

describe(
  'REQ-004 c2 — "…one written line beside it names the one driver … Where the score could not be computed, criterion 3 governs the line instead." — measured · an unmeasured value renders the dash and nothing else',
  () => {
    it.each(["undeterminable", "not_attempted"] as const)(
      "reason=%s → text is the registry's dash, isDash is true",
      (reason) => {
        const result = renderMeasured(unmeasured<number>(reason, AT), {
          format: (v) => String(v),
          unmeasuredLine: FILLED_LINE_KEY,
          what: WHAT,
        });
        expect(result.text).toBe(copy("unmeasured.dash"));
        expect(result.isDash).toBe(true);
        // REQ-004's own dash character, resolved through the registry
        // rather than as a literal in this test.
        expect(result.text).toBe("—");
      }
    );
  }
);

describe(
  'REQ-004 c3 — "…the first module shows "—" in place of the score, shows no band word at all … carries one written line …" — measured · isDash is the branch, and the caller can suppress a band on it',
  () => {
    const format = (v: unknown) => JSON.stringify(v);
    type Case = { label: string; m: Measured<unknown> };
    const cases: Case[] = [
      { label: "measured(0)", m: measured(0, AT) },
      { label: "measured('')", m: measured("", AT) },
      { label: "measured([])", m: measured([], AT) },
      { label: "measured(false)", m: measured(false, AT) },
      { label: "measured({score:0})", m: measured({ score: 0 }, AT) },
      { label: "zero(0)", m: measuredZero(0, AT) },
      { label: "zero('')", m: measuredZero("", AT) },
      { label: "zero([])", m: measuredZero([], AT) },
      { label: "unmeasured/undeterminable", m: unmeasured("undeterminable", AT) },
      { label: "unmeasured/not_attempted", m: unmeasured("not_attempted", AT) },
    ];

    it.each(cases.map((c) => [c.label, c.m] as const))("%s → isDash === (kind === 'unmeasured')", (_label, m) => {
      const result = renderMeasured(m, { format, unmeasuredLine: FILLED_LINE_KEY, what: WHAT });
      expect(result.isDash).toBe(m.kind === "unmeasured");
      expect("line" in result).toBe(m.kind === "unmeasured");
    });
  }
);

describe(
  'REQ-004 c6 — "…every driver depending on it is recorded as "—" … one written line names which driver was missing or … names what could not be measured …" — measured · the line is the caller\'s key, resolved and never invented',
  () => {
    it("with a filled CopyKey, line equals copy(thatKey) exactly", () => {
      const result = renderMeasured(unmeasured<number>("undeterminable", AT), {
        format: (v) => String(v),
        unmeasuredLine: FILLED_LINE_KEY,
        what: WHAT,
      });
      expect(result.line).toBe(copy(FILLED_LINE_KEY));
    });

    // The two assertions this describe block previously carried here —
    // that `unmeasured.undeterminable` was owner-owed and that
    // `renderMeasured` threw naming it — no longer discriminate anything:
    // WO-287 fills that key, so the throw they asserted can no longer
    // happen. Their replacement lives in
    // `tests/presentation/copy/ruled-copy.test.ts` (`ruled-copy/unmeasured
    // · the undeterminable line names its subject`), which asserts the
    // filled key renders with its `{what}` slot substituted instead.
  }
);

describe(
  'REQ-004 c7 — "…the value is recorded as a measured zero and, wherever the report shows that value, shown as 0 with its denominator — never as "—" …" — measured · a measured zero renders through format and is never a dash',
  () => {
    it.each([
      ["number", 0, (v: number) => `${v} of N`],
      ["string", "", (v: string) => `<empty:${v.length}>`],
      ["array", [] as number[], (v: number[]) => `<len:${v.length}>`],
    ] as const)("zero of a %s renders through format and carries no line", (_label, zeroValue, format) => {
      const result = renderMeasured(measuredZero(zeroValue as never, AT), {
        format: format as (v: never) => string,
        unmeasuredLine: FILLED_LINE_KEY,
        what: WHAT,
      });
      expect(result.text).toBe((format as (v: unknown) => string)(zeroValue));
      expect(result.isDash).toBe(false);
      expect("line" in result).toBe(false);
    });
  }
);

describe(
  'REQ-004 c9 — "…everything depending on it is recorded as "—" … one written line states it was not measured because the scan stopped early, and it is never shown or recorded as 0." — measured · a not_attempted value can never become 0',
  () => {
    it("text is the dash, isDash is true, text is never '0' or ''", () => {
      const result = renderMeasured(unmeasured<number>("not_attempted", AT), {
        format: (v) => String(v),
        unmeasuredLine: FILLED_LINE_KEY,
        what: WHAT,
      });
      expect(result.isDash).toBe(true);
      expect(result.text).not.toBe("0");
      expect(result.text).not.toBe("");
      expect(result.text).toBe(copy("unmeasured.dash"));
    });
  }
);

describe(
  'REQ-004 c12 — "…nothing stands in its place: no estimate, no interpolated value, no default, and no value carried over from an earlier scan of that domain …" — measured · nothing stands in an unmeasured value\'s place',
  () => {
    it("format is called exactly once on measured/zero, with m.value and no second argument; zero times on unmeasured", () => {
      const formatMeasured = vi.fn((v: number) => `${v}`);
      renderMeasured(measured(7, AT), { format: formatMeasured, unmeasuredLine: FILLED_LINE_KEY, what: WHAT });
      expect(formatMeasured).toHaveBeenCalledTimes(1);
      expect(formatMeasured).toHaveBeenCalledWith(7);

      const formatZero = vi.fn((v: number) => `${v}`);
      renderMeasured(measuredZero(0, AT), { format: formatZero, unmeasuredLine: FILLED_LINE_KEY, what: WHAT });
      expect(formatZero).toHaveBeenCalledTimes(1);
      expect(formatZero).toHaveBeenCalledWith(0);

      const formatUnmeasured = vi.fn((v: number) => `${v}`);
      renderMeasured(unmeasured<number>("undeterminable", AT), {
        format: formatUnmeasured,
        unmeasuredLine: FILLED_LINE_KEY,
        what: WHAT,
      });
      renderMeasured(unmeasured<number>("not_attempted", AT), {
        format: formatUnmeasured,
        unmeasuredLine: FILLED_LINE_KEY,
        what: WHAT,
      });
      expect(formatUnmeasured).not.toHaveBeenCalled();
    });

    it("renderMeasured called twice with identical arguments returns deep-equal results — no module-level mutable state", () => {
      const args = [
        measured(7, AT),
        { format: (v: number) => `${v}`, unmeasuredLine: FILLED_LINE_KEY, what: WHAT },
      ] as const;
      const a = renderMeasured(...args);
      const b = renderMeasured(...args);
      expect(a).toEqual(b);
    });
  }
);
