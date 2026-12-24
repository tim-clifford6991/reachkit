// SPEC §4 (2026-10-07, issue 1319; 2026-10-15, issue 1457) — "A skeleton is
// the shape of the screen that arrives, on a phone and on a desktop."
//
// The layout classes of Overview, written once, as `setup/frame.ts` writes
// setup's (issue 1484). `(tabs)/(overview)/page.tsx` draws Overview with them and
// `(tabs)/(overview)/loading.tsx` draws the wait with them, so this week's pages are the
// same box before and after Overview arrives.
//
// `REGION` names the regions the layout gate measures twice — on the first
// paint and once Overview has arrived — at 390 and 1280
// (`tests/ui/layout/skeletons.test.ts`).

import { createLoader, parseAsBoolean, parseAsStringLiteral, type inferParserType } from "nuqs/server";

/** The screen: its parts join the layout's column. */
export const OVERVIEW = "contents";

/** The notices and the head. */
export const HEAD = "flex min-w-0 flex-col gap-6";

/** The Pages screen's head and its four cards, drawn alike while it loads. */
export const PAGES_HEAD = "flex min-w-0 flex-wrap items-end justify-between gap-x-4 gap-y-1";
export const PAGES_CARDS = "grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3";

/** `?all=true`: the one address a detail's *Show All* writes, read by the server and the control alike. */
export const SHOW_ALL = { all: parseAsBoolean.withDefault(false) };
export const loadShowAll = createLoader(SHOW_ALL);

/** The figures `/app/pages` can be ranked by, in the table's order; "impact" is the order the server sends. */
export const PAGE_COLUMNS = ["impressions", "clicks", "place", "visits", "read-by-ai", "published", "updated"] as const;
export type PageColumn = (typeof PAGE_COLUMNS)[number];
export type PageRank = "impact" | PageColumn;

/** `?rank=`, and the `?from=visits` older links carry for the same thing. */
export const PAGE_RANK = { rank: parseAsStringLiteral(["impact", ...PAGE_COLUMNS] as const), from: parseAsStringLiteral(["visits"] as const) };
export const loadRank = createLoader(PAGE_RANK);
export const rankOf = (asked: inferParserType<typeof PAGE_RANK>): PageRank => asked.rank ?? asked.from ?? "impact";

/** The rows a detail's list shows before *Show All*: 8 at `lg` and up, 5 below. */
export const ROWS = { lg: 8, below: 5 } as const;

/** Row `i`'s class: every row is drawn, and until *Show All* those past `ROWS` are hidden at the width they fall past. */
export function rowClass(i: number, all: boolean, table = false): string {
  return all || i < ROWS.below ? "" : i < ROWS.lg ? (table ? "hidden lg:table-row" : "hidden lg:block") : "hidden";
}

/** The regions the layout gate compares, by name. */
export const REGION = {
  week: "overview-week",
  tiles: "overview-tiles",
  detailTiles: "overview-detail-tiles",
} as const;

/** A filter chip on the Pages table, as the calm layer draws it
 *  (docs/DESIGN.md, 2026-09-24, #1063): a pill, and the chosen one solid ink
 *  — the Plan's stage filter wears the same classes. The chips are daisyUI
 *  `filter` radios, so `checked:` is the chosen state. */
export const FILTER_PILL =
  "btn btn-sm min-h-11 rounded-full border-base-300 bg-base-100 font-medium checked:border-base-content checked:bg-base-content checked:text-base-100";
