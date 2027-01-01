// SPEC §4 — a site's pages ever published, read once per request: the tabs, the tiles and each page's reading all count
// over these rows, so one screen never holds two answers about one page. A job reads afresh each time.
import { cache } from "react";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { countedBy } from "@/lib/measure/published";
import { outsideOf } from "@/lib/publish/ceilings";

/** One page ever published; `unpublished_at` says whether it still stands. */
export interface PublicationRow {
  id: string;
  draft_id: string | null;
  live_url: string | null;
  destination: string | null;
  published_at: string;
  unpublished_at: string | null;
  search_reading: unknown;
  acceptance: unknown;
  drafts: {
    title: string | null;
    written?: unknown;
    first_edited_at?: unknown;
    scheduled_for?: string | null;
    transitions?: unknown;
    correction?: unknown;
    opportunities?: { acceptance: unknown; target_query: string | null } | null;
  } | null;
  sites?: { language: string | null } | null;
}

const COLUMNS =
  "id, draft_id, live_url, destination, published_at, unpublished_at, search_reading, acceptance, drafts(title, written:meta->pack->locale->language, first_edited_at:meta->first_edited_at, scheduled_for, transitions, correction:meta->correction, opportunities(acceptance, target_query)), sites(language)";

interface Read {
  data: PublicationRow[] | null;
  error: { message: string } | null;
}

export const readPublications = cache(async (siteId: string): Promise<Read> =>
  everyRow<PublicationRow, { message: string }>(() => dbAdmin().from("publications").select(COLUMNS).eq("site_id", siteId).not("published_at", "is", null).order("published_at").order("id"))
);

type Version = Pick<PublicationRow, "id" | "live_url" | "published_at">;
type StoredVersion = Version & Pick<PublicationRow, "unpublished_at"> & { drafts: Parameters<typeof outsideOf>[0] | null };
const newestFirst = (x: Version, y: Version): number => y.published_at.localeCompare(x.published_at);

/** The day's page a publication is or is a version of: the newest at its address, up to its own time, that is no
 *  correction, link or edit. Each version replaces the row before it, so that page's own row often no longer stands. */
function dayPageOf<R extends StoredVersion>(rows: readonly R[]): (row: Version) => R | undefined {
  const keyOf = (row: Version): string => countedBy({ id: row.id, url: row.live_url });
  const pages = new Map<string, R[]>();
  for (const row of rows.filter((each) => outsideOf(each.drafts ?? {}) === undefined).sort(newestFirst)) pages.set(keyOf(row), [...(pages.get(keyOf(row)) ?? []), row]);
  return (row) => pages.get(keyOf(row))?.find((page) => page.published_at <= row.published_at);
}

/** When the page a publication is a version of went live; its own time where that page is not stored. */
export function wentLiveAt(rows: readonly PublicationRow[]): (row: Version) => string {
  const pageOf = dayPageOf(rows);
  return (row) => pageOf(row)?.published_at ?? row.published_at;
}

/** The pages still live, newest first, one per address: `page` is the row that went live on its day, `standing` the version there
 *  now. A version whose page is not in `rows` is left out, so rows read from a day on hold every page of the days since. */
export function pagesLive<R extends StoredVersion>(rows: readonly R[]): { page: R; standing: R }[] {
  const pageOf = dayPageOf(rows);
  const live = new Map<R, R>();
  for (const standing of rows.filter((row) => row.unpublished_at === null).sort(newestFirst)) {
    const page = pageOf(standing);
    if (page !== undefined && !live.has(page)) live.set(page, standing);
  }
  return [...live].map(([page, standing]) => ({ page, standing })).sort((x, y) => newestFirst(x.page, y.page));
}

/** The page still live that went live last; `undefined` where none has. */
export const lastPageLive = (rows: readonly PublicationRow[]): PublicationRow | undefined => pagesLive(rows)[0]?.page;
