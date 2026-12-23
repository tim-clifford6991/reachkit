// SPEC §7: whether a site is new, and whether each rival a `vs` topic names answers, each at 0¢.
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import type { Opportunity } from "@/lib/opportunities";
import { opportunityStore } from "@/lib/opportunities/store";
import type { StoredReport } from "@/lib/scan/report";
import { targetSearches } from "./pipeline";
import { siteRulesOf } from "./pipeline/battery";
import { rivalsOnlyVersus } from "./pipeline/pack";
import { fetchBody } from "./pipeline/read-page";
import { writingMarket } from "./voice/market";
import type { SiteFacts } from "./store";

/** A site none of whose live pages of ours has stood the refresh floor (owner, 2026-11-18): its pages are short by
 *  nature, and its shortfall is not shown. A read that fails reads as an established site, which shows it. */
export async function newSite(siteId: string, at: Date): Promise<boolean> {
  const pages = await opportunityStore().refreshPages(siteId).catch(() => null);
  return pages !== null && !pages.some((page) => page.held !== "taken_down" && pastRefreshFloor(page.publishedAt, at));
}

/** R31's rivals of a `vs` topic, as its pack names them: the domains a page on it must read first-hand. */
export function versusRivals(site: SiteFacts, report: StoredReport, o: Pick<Opportunity, "targetQuery" | "absorbedQueries" | "title">): string[] {
  const market = site.market === undefined ? null : writingMarket({ site: { category: site.category, competitors: site.rivals, stored: site.market }, reportCategory: "" }).market;
  const business = { name: siteRulesOf(site, report).businessName, domain: site.domain, category: "", byline: null, voice: null, market, rivals: site.rivals };
  return rivalsOnlyVersus({ target: { searches: targetSearches(o), question: o.title ?? "" }, business }).map((rival) => rival.domain);
}

/** The pack's `rival_evidence` stop at 0¢, before a topic's research is bought: each rival a `vs` topic names answers. */
export async function rivalsAnswer(day: { site: SiteFacts; report: StoredReport }, topic: Opportunity): Promise<boolean> {
  return !(await Promise.all(versusRivals(day.site, day.report, topic).map((domain) => fetchBody(`https://${domain}/`)))).includes(null);
}
