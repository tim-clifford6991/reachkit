// SPEC §7 (2026-09-20, #928) — keeping the known-content index true, every
// Monday before the weekly pass derives.
//
// **Each source is written on its own.** One source failing must never empty
// the index, because an empty index answers "nothing is covered" to every
// question asked of it, which is the one wrong answer this rule cannot
// afford: last Monday's reading is a better answer than none.
//
// **It never throws.** A weekly pass measuring a market should not fail
// because an index could not be refreshed. What could not be read is logged
// as its own line and the pass goes on with the reading it already had.
import { KNOWN_CONTENT } from "@/lib/config/constants";
import type { InventoryRow } from "@/lib/site-profile/types";
import { readKnownContent, readOurPages, writeKnownSource } from "./store";
import type { KnownPage, KnownSource } from "./types";

/** What one refresh did, per source, for the log and for the caller that
 *  wants to say how many pages it knows about. */
export interface KnownRefresh {
  reachkit: number | null;
  site: number | null;
}

/** The crawl's reading of the main site, as the index holds it. Bounded by
 *  #928's own cap: a hundred pages is what the rule was written against,
 *  and a site with three thousand is a crawl we do not hold in this table. */
export function inventoryPages(inventory: readonly InventoryRow[]): KnownPage[] {
  const seen = new Set<string>();
  const pages: KnownPage[] = [];
  for (const row of inventory) {
    const title = (row.h1.trim() || row.title.trim()).replace(/\s+/g, " ");
    const url = row.url.trim();
    if (title === "" || url === "" || seen.has(url)) continue;
    seen.add(url);
    pages.push({
      source: "site",
      ref: url,
      url,
      title,
      headings: [],
      live: true,
      publishedAt: null,
    });
    if (pages.length >= KNOWN_CONTENT.INVENTORY_MAX) break;
  }
  return pages;
}

/** One source, written; `null` where it could not be read. Swallowed on
 *  purpose — see this file's header. */
async function write(
  siteId: string,
  source: KnownSource,
  read: () => Promise<readonly KnownPage[]>
): Promise<number | null> {
  try {
    const pages = await read();
    await writeKnownSource({ siteId, source, pages });
    return pages.length;
  } catch (error) {
    console.log(
      JSON.stringify({ event: "known_content_not_refreshed", siteId, source, detail: String(error) })
    );
    return null;
  }
}

/** Re-reads what this site already has; `inventory` is the crawl the weekly pass has just read. */
export async function refreshKnownContent(a: { siteId: string; inventory: readonly InventoryRow[] }): Promise<KnownRefresh> {
  const reachkit = await write(a.siteId, "reachkit", () => readOurPages(a.siteId));
  // A page ReachKit wrote is a `reachkit` row and never a `site` one (SPEC §5,
  // 2026-10-15, issue 1456). Where ours cannot be read, `site` is not written
  // and what it held stands.
  const site = await write(a.siteId, "site", async () => {
    const { readOurPages: readOurs, isOurPage } = await import("./ours");
    const ours = await readOurs({ siteId: a.siteId });
    return inventoryPages(a.inventory).filter((page) => page.url === null || !isOurPage(ours, page.url));
  });
  return { reachkit, site };
}

/** What the site knows, after the refresh — the read every other caller
 *  makes. Re-exported here so a caller that refreshes and then reads does
 *  not import two modules to do it. */
export { readKnownContent };
