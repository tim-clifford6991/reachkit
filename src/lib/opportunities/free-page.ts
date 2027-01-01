// The Write targets a report measured, best first (SPEC §2): what its buyers are read from, and whether a page a report was stored with still stands.
//
// The candidates are `writeCandidates`', the same derivation the paid engine plans from. A search that is only a rival's brand or own price
// comes last, then the owner's Write type order (`comparePrecedence`), the search's right-sized band and §7's points. A report that sized no
// rival takes the demand band, the search against the site's own footprint.
import { ownOf } from "@/lib/host";
import { localTo } from "@/lib/market/questions/measured";
import { brandOf } from "@/lib/market/questions/select";
import { isSourceRow } from "@/lib/market/rivals/domains";
import type { StoredReport } from "@/lib/scan/report";
import { comparePrecedence } from "./cluster";
import type { Candidate } from "./derive/candidate";
import { rivalBrandOnly, rivalPriceOf } from "./derive/topics";
import { holderOf, sourceReadingOf, writeCandidates } from "./derive/write";
import { OUTSIZED, type Winnability } from "./types";
import { pointsOf, volumeOrder } from "./rank/points";
import { demandBand } from "./winnability/band";
import { ownSizeOf, proofOf } from "./winnability/bars";
import { rankedCountsFromSizes } from "./winnability/counts";

const BAND_ORDER: Readonly<Record<Winnability, number>> = Object.freeze({ winnable: 0, reach: 1, "not-yet": 2 });

const volumeOf = (candidate: Candidate): number => (candidate.volume === null || candidate.volume.kind === "unmeasured" ? 0 : candidate.volume.value);

/** The right-sized Write targets the report measured, best first. Pure. */
export function rankedFreePages(report: Omit<StoredReport, "freePage">): Candidate[] {
  if (report.questions.kind === "unmeasured" || report.market.kind === "unmeasured") return [];
  const ownRanked = ownSizeOf(report.ownRanked, proofOf(report));
  // Rivals measured as none sized nothing, so the band is the demand band.
  const sized = report.rivalSizes.kind === "measured";
  const rankedCounts = rankedCountsFromSizes(
    report.rivalSizes.kind === "unmeasured" ? [] : report.rivalSizes.value,
    report.verdict.measuredAt
  );
  const { candidates } = writeCandidates({ siteId: "", scanId: report.scanId, report: { ...report, freePage: null }, ownRanked, rankedCounts });
  // Each rival by its domain, then its brand, so "rankscale ai" is rankscale.ai; an older stored profile may hold no brand tokens.
  const own = [brandOf(report.domain), ...(report.market.value.profile.brandTokens ?? [])].map((name) => name.toLowerCase());
  const rivals = report.rivals.kind === "unmeasured" ? [] : report.rivals.value.flatMap(({ domain }) => [{ name: domain, domain }, { name: brandOf(domain), domain }]);
  const rivalsOnly = (query: string | null): number => query !== null && (rivalBrandOnly(query, { market: null, own, rivals: rivals.map(({ name }) => name) }) || rivalPriceOf(query, { own, ownSearched: false, rivals }) !== null) ? 1 : 0;

  const ranked = candidates
    // The paid path's one "elsewhere" check (`neverMeasured`): a search for another place is not this business's.
    .filter(({ targetQuery }) => report.locale?.place === undefined || targetQuery === null || localTo(targetQuery, report.locale.place))
    .map((candidate) => {
      // A keyword page over a top ten no one sized is not offered, nor is an outsized search.
      const unsized = candidate.evidence.family === "write" && candidate.evidence.target?.topTen?.kind === "unmeasured";
      const band: Winnability = unsized && candidate.type === "keyword_page" ? OUTSIZED : sized || candidate.fitBand === OUTSIZED ? (candidate.fitBand ?? OUTSIZED) : demandBand({ volume: volumeOf(candidate), proven: proofOf(report) });
      const { points } = pointsOf(candidate);
      return { candidate, band, points, rival: rivalsOnly(candidate.targetQuery) };
    })
    .filter((entry) => entry.band !== "not-yet")
    .sort(
      (a, b) =>
        a.rival - b.rival || comparePrecedence(a.candidate, b.candidate) ||
        BAND_ORDER[a.band] - BAND_ORDER[b.band] ||
        b.points - a.points ||
        volumeOrder(b.candidate) - volumeOrder(a.candidate)
    );

  return ranked.map((entry) => entry.candidate);
}

/** The re-score's rewrite of a stored free page. It never picks one. A stored card stands while it is still a
 *  candidate, or while what it was read from is unmeasured, and one that is no longer a candidate becomes none. */
export function freePageChanges(report: StoredReport): { path: string[]; value: unknown }[] {
  const page = report.freePage;
  if (page === null || report.questions.kind === "unmeasured" || report.market.kind === "unmeasured") return [];
  return rankedFreePages(report).some((candidate) => freePageId(report.scanId, candidate.targetRef) === page.opportunityId) ? [] : [{ path: ["freePage"], value: null }];
}

/** The business holding a stored free page's search, read off its stored
 *  top ten by `holderOf`, as the missing pages read it; a stored holder with
 *  no stored top ten stands only where it is no source. */
export function beatsOf(report: StoredReport): string | null {
  const page = report.freePage;
  if (page === null || page.beats === null || report.questions.kind === "unmeasured") return null;
  const serp = report.serps[report.questions.value.findIndex((question) => question.search.keyword === page.target.keyword)];
  const reading = sourceReadingOf(report, report.rivals.kind === "unmeasured" ? [] : report.rivals.value.map((rival) => rival.domain));
  if (serp === undefined || serp.kind === "unmeasured") return isSourceRow({ domain: page.beats }, reading) ? null : page.beats;
  return holderOf(serp.value, ownOf(report), reading, report.verdict.measuredAt)?.domain ?? null;
}

function freePageId(scanId: string, slug: string): string {
  return `${scanId}:${slug}`;
}
