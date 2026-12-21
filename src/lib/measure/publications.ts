// SPEC §4 — a site's pages ever published, read once per request: the tabs, the tiles and each page's ladder all count
// over these rows, so one screen never holds two answers about one page. A job reads afresh each time.
import { cache } from "react";
import { dbAdmin } from "@/lib/db";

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
    first_edited_at?: unknown;
    opportunities?: { acceptance: unknown; target_query: string | null; volume: number | null } | null;
  } | null;
  sites?: { language: string | null } | null;
}

const COLUMNS =
  "id, draft_id, live_url, destination, published_at, unpublished_at, search_reading, acceptance, " +
  "drafts(title, first_edited_at:meta->first_edited_at, opportunities(acceptance, target_query, volume)), sites(language)";

interface Read {
  data: PublicationRow[] | null;
  error: { message: string } | null;
}

interface Client {
  from(table: string): {
    select(columns: string): { eq(column: string, value: string): { not(column: string, operator: string, value: null): PromiseLike<Read> } };
  };
}

export const readPublications = cache(async (siteId: string): Promise<Read> =>
  (dbAdmin() as unknown as Client).from("publications").select(COLUMNS).eq("site_id", siteId).not("published_at", "is", null)
);
