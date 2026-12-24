// The keys `/app/pages`'s browser parts read; the route turns them into words, so no registry reaches the browser.
import type { CopyKey } from "@/lib/presentation/copy";
import type { PageColumn, PageRank } from "./frame";

export const COLUMN_KEY = {
  impressions: "pages.col.impressions",
  clicks: "pages.col.clicks",
  place: "pages.col.place",
  visits: "overview.tile.visits.name",
  "read-by-ai": "overview.tile.ai.name",
  published: "pages.col.published",
  updated: "pages.col.updated",
} as const satisfies Record<PageColumn, CopyKey>;

export const RANK_KEY = {
  impact: "pages.rank.by.impact",
  impressions: "pages.rank.by.impressions",
  clicks: "pages.rank.by.clicks",
  place: "pages.rank.by.place",
  visits: "pages.rank.by.visits",
  "read-by-ai": "pages.rank.by.read",
  published: "pages.rank.by.published",
  updated: "pages.rank.by.updated",
} as const satisfies Record<PageRank, CopyKey>;

export const OPENED_KEYS = [
  "pages.opened.impressions.title", "overview.tile.trend.label", "pages.col.impressions", "pages.opened.searches.title",
  "pages.opened.searches.shown", "pages.opened.searches.place", "pages.opened.visits.title", "pages.visits.early.sr", "pages.opened.answers.title",
  "pages.opened.open", "pages.opened.live",
] as const satisfies readonly CopyKey[];

export const TABLE_KEYS = [
  ...Object.values(COLUMN_KEY), ...Object.values(RANK_KEY),
  "unmeasured.dash", "overview.tile.due.sr", "overview.tile.trend.label", "overview.pages.caption", "overview.pages.col.page", "pages.filter.label",
  "pages.filter.all", "pages.filter.on", "pages.filter.not-yet", "pages.filter.unchecked", "pages.none.match", "pages.competitors",
  "pages.rank.label", "pages.ranked", "pages.rank.impact", "pages.find", "pages.total", "pages.total.one",
] as const satisfies readonly CopyKey[];
export type TableKey = (typeof TABLE_KEYS)[number];
