// BUILD §7, the Write family, from measured evidence only: at most one candidate per search, answer_page before
// comparison_page before keyword_page (strongest evidence first). format_page is never derived: no measurement states a page type.
import { WRITE_VOLUME_FLOOR_PER_MONTH } from "@/lib/config/constants";
import { ownOf, type Own } from "@/lib/host";
import { firstBusinessRow, isJobSearch, isOwnDomain, ownPlaceIn, registrableDomain, resolvedOf, type SourceReading } from "@/lib/market/rivals/domains";
import { measured } from "@/lib/measure/measured";
import { measuredLocale } from "@/lib/locale/locales";
import { localOfReport } from "@/lib/scan/cards";
import type { StoredReport } from "@/lib/scan/report";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import { rightSizedBand, smallestCount } from "../winnability/band";
import { difficultyFootprint, proofOf } from "../winnability/bars";
import { rankedCountsFor, type RankedCounts } from "../winnability/counts";
import { FAMILY_OF, noRejections, type Evidence, type OpportunityType, type TopicSource, type WriteRival } from "../types";
import { emptyDerivation, slugify, trendRead, type Candidate, type DerivationResult } from "./candidate";
import { targetFactsOf } from "./target";
import { brandOf } from "@/lib/market/questions/select";
import { ordinaryOf } from "@/lib/measure/drivers";
import { namesAnyBrand, sourceOf, writeTypeOf } from "./topics";

interface WriteInput {
  siteId: string;
  scanId: string;
  report: StoredReport;
  ownRanked: number;
  rankedCounts: RankedCounts;
  /** The concluded market's rivals, as registrable domains — they count as
   *  rivals an answer may cite beside the report's own. Absent reads as none. */
  marketRivals?: readonly string[];
  /** The brands a search may name (the site's and its rivals'), which make
   *  its source `product`. Absent reads as none. */
  brands?: readonly string[];
}

/** How a report tells a source from a business on its own searches. */
export function sourceReadingOf(report: Omit<StoredReport, "freePage">, rivals: Iterable<string> = []): SourceReading {
  return { local: localOfReport(report), sources: report.sources, rivals: [...rivals] };
}

/** Who holds a search (`firstBusinessRow`); `null` where only the customer and sources hold it. */
export function holderOf(serp: SerpResult, ownDomain: Own, reading: SourceReading, at: Date): WriteRival | null {
  const row = firstBusinessRow(serp.organic, ownDomain, reading);
  return row === undefined ? null : { domain: registrableDomain(row.domain) ?? row.domain, url: measured(row.url, at), position: measured(row.position, at) };
}

/** The rival cited by an AI answer that ignored the customer: the first
 *  cited domain that is one of the site's rivals. */
function citedRival(citedDomains: readonly string[], rivals: ReadonlySet<string>): string | null {
  for (const cited of citedDomains) {
    const domain = registrableDomain(cited) ?? cited;
    if (rivals.has(domain)) return domain;
  }
  return null;
}

function sourceFor(query: string, ignoredByTheAnswer: boolean, brands: readonly string[]): TopicSource {
  const worded = sourceOf(query, { brands });
  return ignoredByTheAnswer && worded !== "best_x" ? "ai_gap" : worded;
}

/**
 * The Write candidates one completed scan's evidence produces.
 *
 * Deterministic: no model call, no network, no clock. Every evidence value
 * is copied out of the report at construction — the value and its date —
 * so the day panel's explanation still reads correctly after the next
 * weekly scan has moved the numbers.
 */
export function writeCandidates(a: WriteInput): DerivationResult {
  const { report } = a;
  if (report.questions.kind === "unmeasured") return emptyDerivation();

  const at = report.verdict.measuredAt;
  const ownDomain = ownOf(report);
  const rivalDomains =
    report.rivals.kind === "unmeasured" ? [] : report.rivals.value.map((rival) => rival.domain);
  const answerRows = report.aiAnswers?.rows ?? [];
  const category = report.market.kind === "unmeasured" ? null : report.market.value.profile.category;
  const rivalSet = new Set(
    [...rivalDomains, ...(a.marketRivals ?? [])]
      .map((domain) => registrableDomain(domain) ?? domain)
      .filter((domain) => !isOwnDomain(domain, ownDomain))
  );
  const reading = sourceReadingOf(report, rivalSet);
  // A rival is named by its whole brand; one that is an ordinary word only by its address, so "how to make" is not make.com.
  const rivalNames = rivalDomains.map((domain) => (ordinaryOf(brandOf(domain)) === null ? brandOf(domain) : domain.replace(/\./g, " ")));

  const result: DerivationResult = {
    candidates: [],
    assessed: 0,
    rejected: noRejections(),
  };

  report.questions.value.forEach((question, index) => {
    const serpAt = report.serps[index];
    // A job seeker's search is not a buyer's, for any page.
    if (serpAt === undefined || serpAt.kind === "unmeasured" || isJobSearch(serpAt.value.organic, category)) return;
    const serp = serpAt.value;
    const query = question.search.keyword;
    const volume = measured(question.search.volume, at);

    result.assessed += 1;

    const topTen = smallestCount(rankedCountsFor(resolvedOf(serp.organic).map((row) => registrableDomain(row.domain) ?? row.domain), a.rankedCounts, at), at);
    // The search's own difficulty reads a top ten the counts could not. Right-sizing ranks and never drops (SPEC §6).
    const fitBand = rightSizedBand({ topTen, ownRanked: a.ownRanked, proven: proofOf(report), volume: question.search.volume, difficulty: question.search.difficulty ?? null });

    // A top ten made entirely of the customer's own pages is not a gap.
    if (serp.organic.every((row) => isOwnDomain(row.domain, ownDomain))) return;
    const rival = holderOf(serp, ownDomain, reading, at);

    // Every answer column the pass measured, not only the AI Overview
    // (issue 858): a long-tail search often has no Overview at all, while
    // ChatGPT and AI Mode — bought beside it on a paid pass — answer it and
    // name rivals. A stored row from before the engines has its cell alone.
    const row = answerRows[index];
    const answerCells = row === undefined ? [] : row.engines.length > 0 ? row.engines.map((engine) => engine.cell) : [row.cell];
    const answerRival = answerCells.flatMap((cell) => (cell.kind === "answered" && !cell.namesCustomer ? [citedRival(cell.citedDomains, rivalSet)] : [])).find((cited) => cited !== null) ?? null;
    const ignoredByTheAnswer = answerRival !== null;

    const customerAbsent = ownPlaceIn(serp.organic, ownDomain) === false;

    let type: OpportunityType | null = null;
    if (ignoredByTheAnswer) type = "answer_page";
    else if (customerAbsent && (writeTypeOf(query) === "comparison_page" || namesAnyBrand(query, rivalNames))) type = "comparison_page";
    // A search only directories and platforms hold is still the business's to win; its page then names no competitor.
    else if (customerAbsent && question.search.volume >= WRITE_VOLUME_FLOOR_PER_MONTH) type = "keyword_page";
    if (type === null) return;

    const evidence: Evidence = {
      family: "write",
      query,
      volume,
      rival,
      // What this page is optimising for, copied at creation (issue 867).
      target: targetFactsOf({
        difficulty: question.search.difficulty,
        footprint: difficultyFootprint(a.ownRanked, proofOf(report)),
        answerRow: row,
        at,
        topTen,
        band: fitBand,
      }),
      ...(answerRival !== null ? { win: { signal: "answer" as const, competitor: answerRival, absent: `an AI answer for "${query}" cites a rival and does not name the site` } } : {}),
      ...trendRead(question.search.trend, at),
    };
    result.candidates.push({
      siteId: a.siteId,
      scanId: a.scanId,
      type,
      family: FAMILY_OF[type],
      targetQuery: query,
      targetRef: slugify(query, measuredLocale(a.report).language),
      title: null,
      volume,
      evidence,
      acceptance:
        type === "answer_page"
          ? { form: "named_on", question: question.text }
          : { form: "top20", query },
      fitBand,
      // An AI-answer gap is the one source measured here; every other is
      // read off the search's own words. A category's "best X" stays one
      // whatever its answer cited (round 1 review, 2026-10-02): it ranks
      // last in its fit, and a gap must not lift it back to the front.
      source: sourceFor(query, ignoredByTheAnswer, a.brands ?? []),
    } satisfies Candidate);
  });

  return result;
}
