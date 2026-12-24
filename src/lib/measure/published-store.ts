// SPEC §4 (owner, 2026-10-15, issue 1457) — one site's published pages,
// read from `publications`: published and not taken down, the predicate the
// hosted sitemap and Settings' count read. Overview reaches it through
// `content-provider.ts` at the call, and the Monday mail reads it the same way.
import { fromStored, renderGenerated } from "@/lib/presentation/generated";
import { pageTitle } from "@/lib/presentation/page-title";
import { readPublications, wentLiveAt, type PublicationRow } from "@/lib/measure/publications";
import { readLadders } from "@/lib/publish/reads/store";
import { listedName, standingAt, type PublishedPage } from "./published";

/** The pages, or `null` where they could not be read — never an empty
 *  list, which would say nothing was published. */
export async function readPublishedPages(siteId: string, at: Date = new Date()): Promise<readonly PublishedPage[] | null> {
  let read: { data: PublicationRow[] | null; error: { message: string } | null };
  try {
    read = await readPublications(siteId);
  } catch {
    return null;
  }
  if (read.error !== null || read.data === null) return null;
  // Issue 1553: each page's ladder. Pages whose ladder could not be read
  // are listed without one.
  const ladders = new Map((await readLadders(siteId).catch(() => null))?.map((row) => [row.publicationId, row]) ?? []);
  const pages: PublishedPage[] = [];
  const wentLive = wentLiveAt(read.data);
  for (const row of read.data) {
    if (row.published_at === null || !standingAt({ publishedAt: row.published_at, unpublishedAt: row.unpublished_at }, at)) continue;
    const publishedAt = new Date(wentLive(row));
    // A page with no stored title is named by its address; one with
    // neither cannot be listed, so it is counted nowhere.
    const stored = pageTitle(row.drafts?.title?.trim() ?? "", row.sites?.language);
    const title = listedName(stored, row.live_url);
    if (Number.isNaN(publishedAt.getTime()) || title === "") continue;
    // Model-written, so it is listed only with its label (ADR-012).
    const generated = fromStored("drafts.title", stored);
    const written =
      stored === ""
        ? null
        : renderGenerated(generated, { state: "written", pageId: row.id, title: generated, edited: typeof row.drafts?.first_edited_at === "string" });
    const ladder = ladders.get(row.id);
    pages.push({
      id: row.id,
      title: written?.text ?? title,
      ...(written === null ? {} : { titleLabel: written.label }),
      url: row.live_url,
      publishedAt,
      ...(typeof row.draft_id === "string" ? { draftId: row.draft_id } : {}),
      ...(ladder === undefined ? {} : { ladder: ladder.ladder, reading: ladder.reading }),
    });
  }
  return pages;
}
