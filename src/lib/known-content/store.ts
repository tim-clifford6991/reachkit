// SPEC §7 — the pages a site already has, each by its title and address. Every read takes a site id, so nothing here can
// reach another customer's pages.
import { KNOWN_CONTENT } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import type { InventoryRow } from "@/lib/site-profile/types";
import { isOurPage, readOurPages } from "./ours";

/** One live page a new page may link to: ReachKit's own, or the customer's as the crawl read it. */
export interface KnownPage {
  source: "reachkit" | "site";
  url: string;
  title: string;
  publishedAt: Date | null;
}

/** The pages this site has live: ReachKit's, newest first, then the crawl's `inventory`. Throws where ours cannot be
 *  told from the customer's. */
export async function knownPagesOf(siteId: string, inventory: readonly InventoryRow[]): Promise<KnownPage[]> {
  const [live, ours] = await Promise.all([
    dbAdmin()
      .from("publications")
      .select("live_url, published_at, drafts(title)")
      .eq("site_id", siteId)
      .not("published_at", "is", null)
      .not("live_url", "is", null)
      .is("unpublished_at", null)
      .order("published_at", { ascending: false }),
    readOurPages({ siteId }),
  ]);
  if (live.error) throw new Error(`known content: reading publications for ${siteId}: ${live.error.message}`);
  // One entry per address, its first: a refresh leaves older versions at one address, and the newest is the page.
  const pages = new Map<string, KnownPage>();
  const add = (page: KnownPage) => void (page.title === "" || page.url === "" || pages.has(page.url) || pages.set(page.url, page));
  for (const row of live.data ?? []) {
    add({ source: "reachkit", url: row.live_url ?? "", title: (row.drafts?.title ?? "").trim(), publishedAt: row.published_at === null ? null : new Date(row.published_at) });
  }
  for (const row of inventory.slice(0, KNOWN_CONTENT.INVENTORY_MAX)) {
    if (!isOurPage(ours, row.url)) add({ source: "site", url: row.url.trim(), title: (row.h1.trim() || row.title.trim()).replace(/\s+/g, " "), publishedAt: null });
  }
  return [...pages.values()];
}

/**
 * Every live page ReachKit wrote for this site, as it is served: its address now, its title and its
 * body. One page per address — an update is a later publication at the same one, and the newest is
 * the page. What the site link map reads.
 */
export async function readOurLiveBodies(
  siteId: string
): Promise<{ url: string; title: string; markdown: string; publishedAt: Date }[]> {
  const live = await dbAdmin()
    .from("publications")
    .select("live_url, published_at, drafts(title, body_md)")
    .eq("site_id", siteId)
    .not("published_at", "is", null)
    .not("live_url", "is", null)
    .is("unpublished_at", null)
    .order("published_at", { ascending: false });
  if (live.error) throw new Error(`known content: reading live pages for ${siteId}: ${live.error.message}`);

  const pages = new Map<string, { url: string; title: string; markdown: string; publishedAt: Date }>();
  for (const row of live.data ?? []) {
    const draft = Array.isArray(row.drafts) ? row.drafts[0] : row.drafts;
    if (row.live_url === null || row.published_at === null || draft === null || draft === undefined) continue;
    const url = row.live_url;
    const page = { url, title: (draft.title ?? "").trim(), markdown: draft.body_md ?? "", publishedAt: new Date(row.published_at) };
    if (!pages.has(url)) pages.set(url, page);
  }
  return [...pages.values()];
}

/** The site's own domain — the address the crawl's reading is keyed by, and
 *  the one host a link candidate may be on. `null` for a site id that names
 *  no row. */
export async function siteDomainOf(siteId: string): Promise<string | null> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select("domain")
    .eq("id", siteId)
    .limit(1);
  if (error) throw new Error(`known content: reading site ${siteId}: ${error.message}`);
  const domain = data?.[0]?.domain ?? null;
  return domain === null || domain.trim() === "" ? null : domain;
}
