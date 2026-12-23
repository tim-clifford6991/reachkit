// SPEC §1 ReachKit's own articles — read from the stored live publications of
// ReachKit's own site, at the address each answers at now, never a typed one.
//
// Nothing stored, nothing linked: no such site, no live page or a failed read
// draws no link. A page rendered per request reads it at most once an hour, or
// after a publish or a takedown clears its tag; a static page reads it once, at build.
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { tags } from "@/lib/publish/destinations/hosted/cache";
import { HOSTED_SUBDOMAIN_LABEL, PREVIEW_HOST_SUFFIX } from "@/lib/config/constants";
import { INDEX_PATH } from "@/app/(hosted)/hosted-page/[[...slug]]/chrome";

export interface OwnArticles {
  /** The content host's index. */
  index: string;
  /** Every live article: the ones Google showed searchers most come first, then the newest. */
  articles: readonly { title: string; url: string }[];
}

async function read(): Promise<OwnArticles | null> {
  // Imported here, not at the top: the database client checks its
  // environment when it loads, and the public pages render without one.
  const { hostedSiteForHostname, livePagesForSite } = await import("@/lib/publish/destinations/hosted/store");
  const { shownBySlug } = await import("@/lib/publish/reads/weeks");
  // By the stored host, which exactly one live destination holds.
  const site = await hostedSiteForHostname(`${HOSTED_SUBDOMAIN_LABEL}.${PREVIEW_HOST_SUFFIX}`);
  if (site === null) return null;
  const [pages, shown] = await Promise.all([livePagesForSite(site.siteId, site.host), shownBySlug(site.siteId)]);
  if (pages.length === 0) return null;
  const articles = [...pages]
    .sort((a, b) => (shown.get(b.slug) ?? 0) - (shown.get(a.slug) ?? 0) || b.firstPublishedAt.getTime() - a.firstPublishedAt.getTime())
    .map((page) => ({ title: page.title, url: page.liveUrl }));
  return { index: `https://${site.host}${INDEX_PATH}`, articles };
}

// The data cache outlives a deploy, so a changed shape takes a new key.
const cachedRead = unstable_cache(read, ["own-articles-by-shown"], { revalidate: 3600, tags: [tags.ownArticles] });

async function readCached(): Promise<OwnArticles | null> {
  if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return read();
  try {
    return await cachedRead();
  } catch (error) {
    // Outside a Next request there is no data cache to hold it, so the read runs uncached.
    if (!(error instanceof Error && error.message.includes("incrementalCache missing"))) throw error;
    return read();
  }
}

export const readOwnArticles = cache(async (): Promise<OwnArticles | null> => {
  try {
    return await readCached();
  } catch (error) {
    // The links are not the page's job: a failed read drops them, never the
    // page they sit on.
    console.error(error);
    return null;
  }
});
