// SPEC §4 — the Content tile and the list it opens, in one shape.
//
// The pages published and still standing, newest first; how many went live
// in the last `CONTENT_RECENT_WEEKS` weeks; and the newest. One selector:
// Overview's Content tile, Plan's *Published* list and Settings' page count
// all read `contentOf`, so the tile's numbers are the list's rows.
//
// **This file is pure.** Reading the pages is `published-store.ts`'s.
import { CONTENT_RECENT_WEEKS } from "@/lib/config/constants";
import { addressOf, type PageReading } from "@/lib/measure/page-reading";
import { WEEK_MS } from "@/lib/scan/weekly/week";

export interface PublishedPage {
  id: string;
  title: string;
  /** `renderGenerated`'s label where `title` is the draft's own; absent where it is the address. */
  titleLabel?: string;
  /** The address it is live at, where the publish recorded one. */
  url: string | null;
  publishedAt: Date;
  /** The draft it is a version of, which *Take down* acts on. */
  draftId?: string;
  /** The stored weekly reading; `null` for a page never read. */
  reading?: PageReading | null;
}

/** A publication standing at `at`: published by then, not taken down by then. The live list and Pages Live's earlier weeks both count with it. */
export function standingAt(p: { publishedAt: Date | string; unpublishedAt: Date | string | null }, at: Date): boolean {
  const t = at.getTime();
  return new Date(p.publishedAt).getTime() <= t && (p.unpublishedAt === null || new Date(p.unpublishedAt).getTime() > t);
}

/** What a page is counted by: its address, or its own id where the publish recorded none; an address's versions are one page. */
export const countedBy = (p: { id: string; url: string | null }): string => (p.url === null ? p.id : addressOf(p.url));

/** The name a page is listed by: its stored title, else its address; "" is a page no list can name. */
export const listedName = (title: string | null | undefined, url: string | null): string => title?.trim() || url || "";

export interface PublishedRead {
  /** `null` where the pages could not be read — never an empty list,
   *  which would say nothing was published. */
  pages: readonly PublishedPage[] | null;
  /** The instant "the last four weeks" ends at. */
  now: Date;
}

export interface ContentModel {
  /** Every page published and not taken down, one per address, newest first. */
  pages: readonly PublishedPage[];
  /** Those published in the last `CONTENT_RECENT_WEEKS` weeks. */
  recent: readonly PublishedPage[];
  last: PublishedPage | null;
}

export function contentOf(read: PublishedRead): ContentModel | null {
  if (read.pages === null) return null;
  const newest = [...read.pages].sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime() || a.id.localeCompare(b.id));
  // A metadata fix, or a replacement whose read failed, can leave a second live row at an address: the newest is the page.
  const seen = new Set<string>();
  const pages = newest.filter((page) => !seen.has(countedBy(page)) && seen.add(countedBy(page)));
  const since = read.now.getTime() - CONTENT_RECENT_WEEKS * WEEK_MS;
  return {
    pages,
    recent: pages.filter((page) => page.publishedAt.getTime() > since && page.publishedAt <= read.now),
    last: pages[0] ?? null,
  };
}
