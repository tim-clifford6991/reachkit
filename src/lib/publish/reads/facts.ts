// SPEC §6 measure (d) — the *AI engines on your blog* card's facts. Here, not beside the card, because the Monday mail
// reads them too and `src/lib` never imports `src/app`. It buys nothing: rows the hosted route wrote, plus two site questions.
// Three reads, none per page. A failed count is `null`, never an empty window, so the screen never draws zeroes for it.
import { BLOG_READS_WINDOW_D } from "@/lib/config/constants";
import { AI_BLOG_ENGINES, BLOG_READS_RETENTION_W } from "@/lib/config/constants";
import { BLOG_READ_KINDS } from "@/lib/publish/reads/classify";
import { readPublications } from "@/lib/measure/publications";
import { liveDestinations } from "@/lib/publish/destinations/store";
import { readBlogReads } from "@/lib/publish/reads/store";
import { windowStartDay, type BlogReadsFacts } from "./model";

/** Does this site publish anywhere ReachKit serves? A WordPress site's visitors reach a server we cannot count on. */
async function hasHostedDestination(siteId: string): Promise<boolean> {
  return (await liveDestinations(siteId)).some((row) => row.kind === "hosted");
}

/** How many hosted pages are live; ids only. */
async function liveHostedPages(siteId: string): Promise<number> {
  const { data } = await readPublications(siteId);
  return (data ?? []).filter((row) => row.destination === "hosted" && row.unpublished_at === null).length;
}

export async function readBlogReadFacts(
  site: { siteId: string },
  at: Date,
  windowDays: number = BLOG_READS_WINDOW_D
): Promise<BlogReadsFacts> {
  const [hosted, livePages, rows] = await Promise.all([
    hasHostedDestination(site.siteId),
    liveHostedPages(site.siteId),
    readBlogReads({
      siteId: site.siteId,
      // This window and the one before, for the change, and every week kept, for the weekly reads.
      sinceDay: windowStartDay(at, Math.max(windowDays * 2, BLOG_READS_RETENTION_W * 7)),
      knownEngines: AI_BLOG_ENGINES,
      knownKinds: BLOG_READ_KINDS,
    }),
  ]);
  return { hosted, livePages, rows };
}
