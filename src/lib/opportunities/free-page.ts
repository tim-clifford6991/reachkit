// SPEC §2 · §6 (issue 787) — the free report's one first page.
//
// The report offers the page the paid engine would write first, chosen from
// what the scan already measured. It spends nothing and calls no model: the
// candidates are `writeCandidates`' — the same Write derivation, which keeps
// an outsized search with its band; the one first page is never one.
//
// **The order.** A search that is only a rival's brand or own price last (the
// paid path drops it; here it stays only where nothing else is), then the
// owner's Write type order (`comparePrecedence`, 2026-09-15), the search's
// right-sized band and §7's points. The free path sizes no rival (§6.4), so
// its band is the demand band, the search against the site's own footprint; a
// paid report's band is the full one the derivation recorded.
//
// **One candidate per search, and the count is of those.** "Page 1 of N" is
// N searches with a page worth writing, never N rows for the same search.
import { localTo } from "@/lib/market/questions/measured";
import { brandOf } from "@/lib/market/questions/select";
import { isSourceRow } from "@/lib/market/rivals/domains";
import { fromStored } from "@/lib/presentation/generated";
import type { FreePageSection, StoredReport } from "@/lib/scan/report";
import { comparePrecedence } from "./cluster";
import type { Candidate } from "./derive/candidate";
import { rivalBrandOnly, rivalPriceOf } from "./derive/topics";
import { holderOf, sourceReadingOf, writeCandidates } from "./derive/write";
import { OUTSIZED, type Opportunity, type Winnability } from "./types";
import { pointsOf, volumeOrder } from "./rank/points";
import { demandBand } from "./winnability/band";
import { rankedCountsFromSizes } from "./winnability/counts";

const BAND_ORDER: Readonly<Record<Winnability, number>> = Object.freeze({ winnable: 0, reach: 1, "not-yet": 2 });

export interface FreePagePick {
  readonly candidate: Candidate;
  /** The question the page answers — its wording is the card's title. */
  readonly question: { readonly text: string };
  readonly total: number;
}

const volumeOf = (candidate: Candidate): number => (candidate.volume === null || candidate.volume.kind === "unmeasured" ? 0 : candidate.volume.value);

/** The right-sized Write targets the report measured, best first. Pure. */
export function rankedFreePages(report: Omit<StoredReport, "freePage">): Candidate[] {
  if (report.questions.kind === "unmeasured" || report.market.kind === "unmeasured") return [];
  const ownRanked = report.ownRanked.kind === "unmeasured" ? 0 : report.ownRanked.value;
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
      const unsized = candidate.evidence.family === "write" && candidate.evidence.target?.topTen !== undefined;
      const unread = !sized && candidate.type === "keyword_page" && unsized;
      const band: Winnability = sized || unread || (candidate.fitBand === OUTSIZED && !unsized) ? (candidate.fitBand ?? OUTSIZED) : demandBand({ volume: volumeOf(candidate), ownRanked });
      const { points } = pointsOf(candidate, { cited: new Set() });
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

function pickOf(report: Omit<StoredReport, "freePage">, candidate: Candidate | undefined, total: number): FreePagePick | null {
  if (candidate === undefined || report.questions.kind === "unmeasured") return null;
  const question = report.questions.value.find((q) => q.search.keyword === candidate.targetQuery);
  return question === undefined ? null : { candidate, question, total };
}

/** The stored pick while it is still a candidate, so a page already shown,
 *  mailed or written does not flip, and while the searches or the market it
 *  was read from are unmeasured; otherwise the best one, or none. Pure. */
export function currentFreePage(report: StoredReport): FreePageSection | null {
  if (report.questions.kind === "unmeasured" || report.market.kind === "unmeasured") return report.freePage;
  const ids = rankedFreePages(report).map((candidate) => freePageId(report.scanId, candidate.targetRef));
  return ids.includes(report.freePage?.opportunityId ?? "") ? report.freePage : freePageOf(report);
}

/** The re-score's rewrite of a stored free page: none while its pick stands. */
export function freePageChanges(report: StoredReport): { path: string[]; value: unknown }[] {
  const current = currentFreePage(report);
  return current === report.freePage ? [] : [{ path: ["freePage"], value: current }];
}

/** The picks in the order the free page is tried: the stored card first while it is still a candidate. Pure. */
export function freePagePicks(report: StoredReport): FreePagePick[] {
  const ranked = rankedFreePages(report);
  const stored = (candidate: Candidate) => freePageId(report.scanId, candidate.targetRef) === report.freePage?.opportunityId;
  return [...ranked.filter(stored), ...ranked.filter((candidate) => !stored(candidate))].flatMap((candidate) => pickOf(report, candidate, ranked.length) ?? []);
}

/** The best right-sized Write target as the report's card reads it, or `null`
 *  where it measured none. The id is the scan's and the slug's: a free report
 *  persists no opportunity row, and the card needs one identity per page. */
export function freePageOf(report: Omit<StoredReport, "freePage">, pick = freePagePicks({ ...report, freePage: null })[0]): FreePageSection | null {
  if (pick === undefined) return null;
  const { candidate } = pick;
  const evidence = candidate.evidence;
  return {
    opportunityId: freePageId(report.scanId, candidate.targetRef),
    title: fromStored("questions.wording", pick.question.text),
    slug: fromStored("opportunities.proposed_slug", candidate.targetRef),
    target: {
      keyword: candidate.targetQuery ?? "",
      volume: volumeOf(candidate),
    },
    beats: evidence.family === "write" ? (evidence.rival?.domain ?? null) : null,
    format: candidate.type,
    totalPages: pick.total,
  };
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
  return holderOf(serp.value, report.domain, reading, report.verdict.measuredAt)?.domain ?? null;
}

export function freePageId(scanId: string, slug: string): string {
  return `${scanId}:${slug}`;
}

/** The pick as the draft pipeline's steps read an opportunity: open, ready,
 *  unclustered, dated by the scan that measured it. */
export function freePageOpportunity(report: StoredReport, pick: FreePagePick): Opportunity {
  return {
    ...pick.candidate,
    id: freePageId(report.scanId, pick.candidate.targetRef),
    title: pick.question.text,
    status: "open",
    clusterKey: null,
    absorbedQueries: [],
    ready: true,
    unreadyReason: null,
    createdAt: report.verdict.measuredAt,
  };
}
