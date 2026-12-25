// BUILD §2.5 — the band words a verdict chip speaks.
//
// The band and severity handle→CopyKey maps. Every value here is a CopyKey; no string a person
// reads lives in this file. `CopyKey` is a type-only import — this module contributes no runtime
// edge into the copy registry and cannot be the reason a surface pulls the whole copy table in.
// Imports nothing from `src/lib/config/`: the boundaries a score is banded against are
// `SCORE_BAND_BOUNDS`; this file holds only the words a banded handle renders as.
import type { CopyKey } from "./copy/index.ts";

/** The winnability band words. An annotation, not `satisfies` — totality over the handle union is
 * the property that matters here, and a missing or a fourth handle is a compile error at the
 * `Record<>`. */
export const BAND_LABELS: {
  winnability: Record<"winnable" | "reach" | "not-yet", CopyKey>;
} = {
  winnability: {
    winnable: "band.winnability.winnable",
    reach: "band.winnability.reach",
    // Deliberate asymmetry, not smoothed: the handle is 'not-yet', hyphenated; the CopyKey is
    // camel-cased 'notYet'; the rendered term is "Not yet", unhyphenated. All three are correct in
    // their own place.
    "not-yet": "band.winnability.notYet",
  },
};

/** The four words, transcribed, never chosen — the order `BUILD.md` §5 states: invisible,
 * hard-to-find, findable, dominant. No boundary and no number here: `SCORE_BAND_BOUNDS` holds
 * the four boundaries, this map holds the four words. */
export const SCORE_BANDS: Record<"invisible" | "hard-to-find" | "findable" | "dominant", CopyKey> = {
  invisible: "band.score.invisible",
  "hard-to-find": "band.score.hard-to-find",
  findable: "band.score.findable",
  dominant: "band.score.dominant",
};

/** The three levels, ascending in the count: index 0 is the level a problem measured at 0 carries,
 * index 2 the most severe, so "the larger count never carries the lower severity" is a property of
 * the tuple's order. Not keyed by the handle — consumers index it by ordinal through the
 * handle→index map (low: 0, mid: 1, high: 2), so `SEVERITY['low']` is a compile error by design. */
export const SEVERITY: readonly [CopyKey, CopyKey, CopyKey] = [
  "severity.low",
  "severity.mid",
  "severity.high",
] as const;

/** The bars the report shows: Readiness, Content, Google and AI — or `presence`, both halves at
 * once, where a stored report did not keep them. Declared here, beside the lines it names, so a
 * screen that speaks a bar loads no measurement module. */
export type ShownFactor = "foundations" | "answerability" | "google" | "ai" | "presence";

/** Same shape as `SCORE_BANDS`: a handle becomes a `CopyKey` and nothing else. Each bar the report shows has a short title ("Biggest gap:
 * Answers questions") and one line under it. */
export const LIMITING_LINES: Readonly<Record<ShownFactor, { title: CopyKey; line: CopyKey }>> = {
  foundations: { title: "verdict.limiting.foundations", line: "verdict.limiting.foundations.line" },
  answerability: { title: "verdict.limiting.answerability", line: "verdict.limiting.answerability.line" },
  google: { title: "verdict.limiting.google", line: "verdict.limiting.google.line" },
  ai: { title: "verdict.limiting.ai", line: "verdict.limiting.ai.line" },
  presence: { title: "verdict.limiting.presence", line: "verdict.limiting.presence.line" },
};
