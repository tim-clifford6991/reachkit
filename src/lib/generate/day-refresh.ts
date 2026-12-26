// SPEC §7: whether a site is new, at 0¢.
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import { opportunityStore } from "@/lib/opportunities/store";

/** A site none of whose live pages of ours has stood the refresh floor: its pages are short by
 * nature, and its shortfall is not shown. A read that fails reads as an established site, which
 * shows it. */
export async function newSite(siteId: string, at: Date): Promise<boolean> {
  const pages = await opportunityStore().refreshPages(siteId).catch(() => null);
  return pages !== null && !pages.some((page) => page.held !== "taken_down" && pastRefreshFloor(page.publishedAt, at));
}
