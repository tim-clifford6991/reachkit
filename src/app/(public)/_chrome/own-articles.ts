// SPEC §1 ReachKit's own articles — read from the stored live publications of
// ReachKit's own site, at the address each answers at now, never a typed one.
//
// No such site or no live page draws no link; a failed read draws the kept ones.
// A page rendered per request reads it at most once an hour, or after a publish
// or a takedown clears its tag; a static page reads it once, at build.
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { everyRow } from "@/lib/db/rows";
import { tags } from "@/lib/publish/destinations/hosted/cache";
import { LADDER_SLOTS } from "@/lib/account/offer/launch";
import { HOSTED_SUBDOMAIN_LABEL, PREVIEW_HOST_SUFFIX } from "@/lib/config/constants";
import { PRICE_SLOT } from "../_library/product";
import { INDEX_PATH } from "@/app/(hosted)/hosted-page/[[...slug]]/chrome";

export interface OwnArticles {
  /** The content host's index. */
  index: string;
  /** Every live article: the kept ones first, then those Google has not indexed, then the rest, each newest first. Titles are drawn through `priced`. */
  articles: readonly { title: string; url: string }[];
}

// By the stored host, which exactly one live destination holds.
const HOST = `${HOSTED_SUBDOMAIN_LABEL}.${PREVIEW_HOST_SUFFIX}`;
export const INDEX = `https://${HOST}${INDEX_PATH}`;

/** Google already follows these links, so they stay while the article is live. The titles are drawn only when the read fails. */
const KEPT: readonly { slug: string; title: string }[] = [
  { slug: "best-ai-search-visibility-tools", title: "Best AI Search Visibility Tools for Founders (2026)" },
  { slug: "ai-search-monitoring-for-founders-and-business-owners", title: `AI Search Monitoring: Up to 7 Pages a Week for ${PRICE_SLOT} a Month` },
  { slug: "ai-citation-tracking-for-founders-and-business-owners", title: "AI Citation Tracking for Founders: Track Brand Mentions and Links" },
  { slug: "profound-ai-visibility-tool", title: "Profound Alternatives: How to Choose an AI Visibility Tool" },
  { slug: "analyze-ai-alternatives", title: "Choosing an Analyze AI Alternative for Your Budget" },
  { slug: "otterly-alternatives", title: "Otterly Alternatives Compared: Peec AI, Profound and ReachKit" },
  { slug: "how-do-i-get-my-business-mentioned-in-chatgpt-answers", title: "What Gets a Business Mentioned in ChatGPT Answers" },
];

/** The live publications Google's stored reading says are indexed; `null`, which leaves the newest first, when the read fails. */
async function indexedPages(siteId: string): Promise<Set<string> | null> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await everyRow(() =>
    dbAdmin()
      .from("publications")
      .select("id")
      .eq("site_id", siteId)
      .eq("destination", "hosted")
      .is("unpublished_at", null)
      .eq("search_reading->google->>indexed", "true")
      .order("id")
  );
  if (error === null) return new Set(data.map((row) => row.id));
  console.error(error);
  return null;
}

async function read(): Promise<OwnArticles | null> {
  // Imported here, not at the top: the database client checks its
  // environment when it loads, and the public pages render without one.
  const { hostedSiteForHostname, livePagesForSite } = await import("@/lib/publish/destinations/hosted/store");
  const site = await hostedSiteForHostname(HOST);
  if (site === null) return null;
  const pages = await livePagesForSite(site.siteId, site.host);
  if (pages.length === 0) return null;
  const indexed = await indexedPages(site.siteId);
  // Google finds a page through links from pages it already crawls, so an article keeps its place until Google has it.
  const place = (page: (typeof pages)[number]): number => {
    const kept = KEPT.findIndex(({ slug }) => slug === page.slug);
    if (kept !== -1) return kept;
    return indexed === null || indexed.has(page.publicationId) ? KEPT.length + 1 : KEPT.length;
  };
  const articles = [...pages]
    .sort((a, b) => place(a) - place(b) || b.firstPublishedAt.getTime() - a.firstPublishedAt.getTime())
    // A live title may still state the launch price after the sale, until its article is corrected.
    .map((page) => ({ title: page.title.replaceAll(LADDER_SLOTS.launchPrice, PRICE_SLOT), url: page.liveUrl }));
  return { index: INDEX, articles };
}

// The data cache outlives a deploy, so a changed shape takes a new key.
const cachedRead = unstable_cache(read, ["own-articles-kept-then-unindexed"], { revalidate: 3600, tags: [tags.ownArticles] });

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
