// SPEC §2 "Repeat and cool-down": whether a domain's current report earns a new free scan. The claim refuses on it and the report's control offers on it.
import { FREE_RESCAN_WINDOW_D, MARKET_REMEASURE_H } from "@/lib/config/constants";
import { BOT_PROTECTION } from "@/lib/measure/challenge";
import { HOME_WORDLESS } from "@/lib/measure/blank-page";
import type { StoredReport } from "./report";

/** The parts of the current report the rule reads. */
export type OfferFacts = Pick<StoredReport, "complete" | "fromIncompleteRescan" | "market" | "onPage" | "ownRankedRows"> & {
  verdict: Pick<StoredReport["verdict"], "measuredAt">;
};

export type FreeScanOffer = { offers: true; because: "new" | "market" | "incomplete" | "age" } | { offers: false };

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** First match wins; `null` is a domain with no current report. */
export function offersFreeScan(facts: OfferFacts | null, now: Date): FreeScanOffer {
  if (facts === null) return { offers: true, because: "new" };
  if (awaitsMarketFromSearch(facts, now)) return { offers: true, because: "market" };
  // The incomplete offer is made once and does not chain (REQ-001 c14); a re-scan cut short again waits out the age like any report.
  if (!facts.complete && !facts.fromIncompleteRescan) return { offers: true, because: "incomplete" };
  const days = Math.floor((now.getTime() - new Date(facts.verdict.measuredAt).getTime()) / MS_PER_DAY);
  return days >= FREE_RESCAN_WINDOW_D ? { offers: true, because: "age" } : { offers: false };
}

/** The first moment `offersFreeScan` offers this report a scan, read from that rule at each time it can turn. */
export function nextFreeScanAt(facts: OfferFacts): Date {
  const at = new Date(facts.verdict.measuredAt).getTime();
  const byAge = new Date(at + FREE_RESCAN_WINDOW_D * MS_PER_DAY);
  const byMarket = new Date(at + MARKET_REMEASURE_H * 3_600_000);
  return offersFreeScan(facts, byMarket).offers ? byMarket : byAge;
}

/** Whether a stored report is one this build would measure further, so it is not served inside the re-scan window: bot protection kept the reader off
 *  and no market was read from search, or the site ranks, its market was not read and the pass is a day old. One whose listing was too thin is served as any other. */
export function awaitsMarketFromSearch(report: OfferFacts, now: Date): boolean {
  if (report.market.kind !== "unmeasured") return false;
  // A market the re-score withdrew, read off a page that was not the site's words.
  if (report.market.because === BOT_PROTECTION || report.market.because === HOME_WORDLESS) return true;
  if (report.market.because !== undefined) return false;
  if (report.onPage.kind === "unmeasured" && report.onPage.because === BOT_PROTECTION) return true;
  // A site that ranks whose market a vendor or the model did not answer for is read from its ranked rows now, but re-measured at most once a day,
  // so a site that keeps failing costs at most one extra free pass a day.
  const ageMs = now.getTime() - new Date(report.verdict.measuredAt).getTime();
  return report.market.reason === "undeterminable" && report.ownRankedRows.length > 0 && ageMs >= MARKET_REMEASURE_H * 3_600_000;
}
