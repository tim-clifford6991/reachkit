// SPEC §1 ReachKit's own articles — read from the stored live publications of
// ReachKit's own site, at the address each answers at now, never a typed one.
//
// No such site or no live page draws no link; a failed read draws the kept ones.
// A page rendered per request reads it at most once an hour, or after a publish
// or a takedown clears its tag; a static page reads it once, at build.
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { tags } from "@/lib/publish/destinations/hosted/cache";
import { HOSTED_SUBDOMAIN_LABEL, PREVIEW_HOST_SUFFIX } from "@/lib/config/constants";
import { INDEX_PATH } from "@/app/(hosted)/hosted-page/[[...slug]]/chrome";

export interface OwnArticles {
  /** The content host's index. */
  index: string;
  /** Every live article: the kept ones first, then the newest. */
  articles: readonly { title: string; url: string }[];
}

// By the stored host, which exactly one live destination holds.
const HOST = `${HOSTED_SUBDOMAIN_LABEL}.${PREVIEW_HOST_SUFFIX}`;
const INDEX = `https://${HOST}${INDEX_PATH}`;

/** Google already follows these links, so they stay while the article is live. The titles are drawn only when the read fails. */
const KEPT: readonly { slug: string; title: string }[] = [
  { slug: "best-ai-search-visibility-tools", title: "Best AI Search Visibility Tools for Founders (2026)" },
  { slug: "ai-search-monitoring-for-founders-and-business-owners", title: "AI Search Monitoring: Up to 7 Pages a Week for €49 a Month" },
  { slug: "ai-citation-tracking-for-founders-and-business-owners", title: "AI Citation Tracking for Founders: Track Brand Mentions and Links" },
  { slug: "profound-ai-visibility-tool", title: "Profound Alternatives: How to Choose an AI Visibility Tool" },
  { slug: "analyze-ai-alternatives", title: "Choosing an Analyze AI Alternative for Your Budget" },
  { slug: "otterly-alternatives", title: "Otterly Alternatives Compared: Peec AI, Profound and ReachKit" },
  { slug: "how-do-i-get-my-business-mentioned-in-chatgpt-answers", title: "What Gets a Business Mentioned in ChatGPT Answers" },
];

async function read(): Promise<OwnArticles | null> {
  // Imported here, not at the top: the database client checks its
  // environment when it loads, and the public pages render without one.
  const { hostedSiteForHostname, livePagesForSite } = await import("@/lib/publish/destinations/hosted/store");
  const site = await hostedSiteForHostname(HOST);
  if (site === null) return null;
  const pages = await livePagesForSite(site.siteId, site.host);
  if (pages.length === 0) return null;
  const place = (slug: string): number => KEPT.findIndex((kept) => kept.slug === slug) + 1 || Infinity;
  const articles = [...pages]
    .sort((a, b) => (place(a.slug) === place(b.slug) ? b.firstPublishedAt.getTime() - a.firstPublishedAt.getTime() : place(a.slug) - place(b.slug)))
    .map((page) => ({ title: page.title, url: page.liveUrl }));
  return { index: INDEX, articles };
}

// The data cache outlives a deploy, so a changed shape takes a new key.
const cachedRead = unstable_cache(read, ["own-articles-kept-then-newest"], { revalidate: 3600, tags: [tags.ownArticles] });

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
    // The links are not the page's job: a failed read never costs the page they sit on.
    console.error(error);
    return { index: INDEX, articles: KEPT.map(({ slug, title }) => ({ title, url: `https://${HOST}/${slug}` })) };
  }
});
