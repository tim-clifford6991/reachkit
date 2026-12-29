// SPEC §7: what a day's write needs settled first: whether the site is new, and that its stored facts are the site's own today.
import { withCostContext } from "@/lib/costs";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import { opportunityStore } from "@/lib/opportunities/store";
import { generateStore } from "./store";

/** A cache generation of its own: under a pass's, Monday's crawl would be served this read and miss what changed after it. */
const FACTS_POLICY_VERSION = 0;

/** A site none of whose live pages of ours has stood the refresh floor: its pages are short by
 * nature, and its shortfall is not shown. A read that fails reads as an established site, which
 * shows it. */
export async function newSite(siteId: string, at: Date): Promise<boolean> {
  const pages = await opportunityStore().refreshPages(siteId).catch(() => null);
  return pages !== null && !pages.some((page) => page.held !== "taken_down" && pastRefreshFloor(page.publishedAt, at));
}

/** Reads the business's pages again before the day's write, on the draft's cap; the cents it spent, which the date's later
 *  topics count. Never throws: a site that cannot be read is written from the facts it has. */
export async function refreshDayFacts(siteId: string): Promise<number> {
  try {
    const store = generateStore(), [site, report] = await Promise.all([store.siteFacts(siteId), store.latestReport(siteId)]);
    if (site === null || report === null || isTestCustomer(site.domain)) return 0;
    const { refreshKnowledge } = await import("@/lib/site-profile/knowledge/refresh");
    return await withCostContext({ scanId: report.scanId, cap: "DRAFT", policyVersion: FACTS_POLICY_VERSION, rollUp: "none" }, async (cost) => {
      await refreshKnowledge(cost, { siteId, domain: site.domain }).catch((error: unknown) => unread(siteId, error));
      return cost.spentCents();
    });
  } catch (error) {
    unread(siteId, error);
    return 0;
  }
}

const unread = (siteId: string, error: unknown): void => console.warn(JSON.stringify({ event: "site_facts_not_refreshed", siteId, because: error instanceof Error ? error.message : String(error) }));
