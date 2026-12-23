// BUILD §2 — ADR-093's three bands, as types; the breakpoints are `design/tokens.md` §2b's.

// ── Layout (ADR-093). Three bands, closed; a fourth is an ADR, not a query. ──
export const BANDS = ["compact", "medium", "wide"] as const;
export type Band = (typeof BANDS)[number];

/** What this surface does in one band. No optional member: a surface that has
 *  nothing to say at a band says so with `same-as-below`, which is a decision
 *  someone made rather than a field someone forgot. */
export type Arm =
  | { kind: "same-as-below" }
  | { kind: "columns"; count: 1 | 2 | 3 }
  | { kind: "declared"; note: string };
