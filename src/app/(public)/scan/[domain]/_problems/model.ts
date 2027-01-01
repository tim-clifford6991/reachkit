// SPEC §9 — the blocked-readers problem, counted and with its fix. No JSX and no string a person reads: the rendering is `cards.tsx`'s.
//
// Severity is a step function of the count alone, by `SEVERITY_THRESHOLDS`, so the larger count never carries the lower one.
import { SEVERITY_THRESHOLDS } from "@/lib/config/constants";
import { mapMeasured, measured, measuredZero, type Measured } from "@/lib/measure/measured";
import type { StoredReport } from "@/lib/scan/report";

export { missingPagesOf, type MissingPage } from "@/lib/scan/buyers";

/** What the method says how to do by hand, one section each. */
export type ProblemName = "blocked_readers" | "missing_pages";

/** Ordered, internal. The three words are `BANDS_COPY`'s `severity.*` and
 *  are the owner's; no word appears in this file. */
export type Severity = "low" | "mid" | "high";

/** `SEVERITY` (`src/lib/presentation/bands.ts`) is a `readonly [CopyKey,
 *  CopyKey, CopyKey]` **ascending in the count**, so it is indexed by
 *  ordinal and never keyed by the handle string. This map is the one
 *  place that ordering is written down. */
export const SEVERITY_INDEX: Readonly<Record<Severity, 0 | 1 | 2>> = Object.freeze({
  low: 0,
  mid: 1,
  high: 2,
});

/** The order the method's sections render in. */
export const PROBLEM_ORDER: readonly [ProblemName, ProblemName] = Object.freeze(["blocked_readers", "missing_pages"]);

/** Lines exist on exactly one arm, so a card can neither show a founder
 *  lines they should not paste nor omit them when they are needed. */
export type Fix =
  | { kind: "none_needed" } // a measured zero
  | { kind: "unknown" } // unmeasured, either reason
  | { kind: "paste"; lines: readonly string[] };

export interface ProblemCard {
  count: Measured<number>;
  severity: Measured<Severity>;
  fix: Fix;
}

/** A measured zero is `low`, never unmeasured. */
function severityOf(count: Measured<number>): Measured<Severity> {
  const { mid, high } = SEVERITY_THRESHOLDS.blocked_readers;
  return mapMeasured(count, (n) => (n >= high ? "high" : n >= mid ? "mid" : "low"));
}

/** SPEC §9: the blocked-readers card states the check's own count — answer readers the access rules
 * block, plus pages a snippet control hides — and those pages. A report whose check did not run
 * falls back to the verdict's count of readers. */
export function answerReadersOf(report: StoredReport): { count: Measured<number>; snippetPages: readonly string[] } {
  const issue = report.siteIssues?.issues.find((i) => i.check === "ai_readers_blocked");
  if (issue === undefined || !issue.ran) return { count: report.verdict.blockedReaders, snippetPages: [] };
  const at = report.verdict.measuredAt;
  return {
    count: issue.count === 0 ? measuredZero(0, at) : measured(issue.count, at),
    snippetPages: issue.pages ?? [],
  };
}

/** The card, with the lines that unblock the readers, which its caller composes. */
export function blockedReadersCard(report: StoredReport, lines: readonly string[]): ProblemCard {
  const { count } = answerReadersOf(report);
  const fix: Fix = count.kind === "unmeasured" ? { kind: "unknown" } : count.kind === "zero" ? { kind: "none_needed" } : { kind: "paste", lines };
  return { count, severity: severityOf(count), fix };
}
