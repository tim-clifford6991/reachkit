// DESIGN *Pages Live detail* — the one order the tiles' lists share: the pages that bring the most visits and
// Google clicks, then the best placed, then the rest. Pure, from the rows the tiles are counted from.
import { googleRead } from "@/lib/measure/page-reading";
import type { PublishedPage } from "@/lib/measure/published";
import { MARK_RANK, type AiMark } from "./ai-mark";

/** Compares two pages, best first: 28-day visits, clicks, place, AI mark, impressions, newest live. A figure not read sorts as none. */
export function byImpact(visits: Readonly<Record<string, { n: number }>>, marks: ReadonlyMap<string, AiMark>): (a: PublishedPage, b: PublishedPage) => number {
  const figures = (page: PublishedPage): readonly number[] => {
    const google = googleRead(page.reading?.google);
    return [
      -(visits[page.id]?.n ?? 0),
      -(google?.clicks ?? 0),
      page.reading?.place?.value ?? Number.MAX_VALUE,
      MARK_RANK[marks.get(page.id) ?? "unchecked"],
      -(google?.impressions ?? 0),
      -page.publishedAt.getTime(),
    ];
  };
  return (a, b) => {
    const theirs = figures(b);
    return figures(a).reduce((sum, n, i) => sum || n - theirs[i]!, 0) || a.id.localeCompare(b.id);
  };
}
