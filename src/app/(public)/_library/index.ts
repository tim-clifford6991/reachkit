// The articles, read by the routes, the sitemap, the RSS feed and llms.txt. Each address is looked
// up here, so a slug the data does not hold is a 404 rather than an empty page.
import type { CopyKey } from "@/lib/presentation/copy";
import { CHECKERS } from "./compare/checkers";
import { OTHERS } from "./compare/others";
import { SERVICES } from "./compare/services";
import { SUITES } from "./compare/suites";
import { ANSWERS } from "./answers";
import { TEARDOWNS } from "./teardowns";
import type { Answer, Comparison, ComparisonGroup, Job, Teardown } from "./types";

export type { Answer, Cell, Comparison, ComparisonGroup, Job, Source, Teardown } from "./types";
export { ANSWERS, TEARDOWNS };

export const COMPARISONS: readonly Comparison[] = [...SERVICES, ...SUITES, ...CHECKERS, ...OTHERS];

/** The index's sections, in the order it draws them: each one's name and its line. */
export const COMPARISON_GROUPS: readonly { group: ComparisonGroup; name: CopyKey; line: CopyKey }[] = [
  { group: "ai", name: "compare.group.ai", line: "compare.group.ai.line" },
  { group: "suite", name: "compare.group.suite", line: "compare.group.suite.line" },
  { group: "checker", name: "compare.group.checker", line: "compare.group.checker.line" },
  { group: "competitors", name: "compare.group.competitors", line: "compare.group.competitors.line" },
  { group: "audience", name: "compare.group.audience", line: "compare.group.audience.line" },
  { group: "data", name: "compare.group.data", line: "compare.group.data.line" },
  { group: "service", name: "compare.group.service", line: "compare.group.service.line" },
];

/** The five jobs a page takes, in the order a tool page lists them. */
export const JOBS: readonly Job[] = ["choose", "facts", "write", "live", "results"];

/** A card's two lines: what the other tool is, then what ReachKit does. */
export function cardLines(summary: string): { them: string; us: string } {
  const at = summary.indexOf(". ReachKit ");
  return at === -1 ? { them: summary, us: "" } : { them: summary.slice(0, at + 1), us: summary.slice(at + 2) };
}

export function comparisonOf(slug: string): Comparison | undefined {
  return COMPARISONS.find((c) => c.slug === slug);
}

export function teardownOf(slug: string): Teardown | undefined {
  return TEARDOWNS.find((t) => t.slug === slug);
}

/** How many pages of its kind an article links at its foot. */
const NEXT_SHOWN = 4;

/** The pages to read next, from the page after this one and round again, so none is left without links in. */
function nextOf<T extends { readonly name: string }>(all: readonly T[], here: T, kindOf: (item: T) => number): T[] {
  const byKind = [...all].sort((a, b) => kindOf(a) - kindOf(b));
  const at = byKind.indexOf(here);
  // The same company's other tool first, then the same kind, then the kinds after it.
  const far = (item: T): number => {
    if (item.name.startsWith(here.name) || here.name.startsWith(item.name)) return 0;
    return kindOf(item) === kindOf(here) ? 1 : 2;
  };
  return [...byKind.slice(at + 1), ...byKind.slice(0, at)].sort((a, b) => far(a) - far(b)).slice(0, NEXT_SHOWN);
}

export function nextComparisons(here: Comparison): Comparison[] {
  return nextOf(COMPARISONS, here, (c) => COMPARISON_GROUPS.findIndex((g) => g.group === c.group));
}

/** A product read on the App Store is a phone app; the rest are tools for work. */
export function nextTeardowns(here: Teardown): Teardown[] {
  return nextOf(TEARDOWNS, here, (t) => (t.sources.some((s) => s.href.startsWith("https://apps.apple.com/")) ? 0 : 1));
}

export function answerOf(slug: string): Answer | undefined {
  return ANSWERS.find((a) => a.slug === slug);
}

/** `2026-10-15` → `15 October 2026`, in the reader's English, on any clock. */
export function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
