// src/lib/market/infer/read-terms.ts — a market's search terms, sized (SPEC §6): the brief proposes the candidates and the
// buyer's needs around them, and one keyword-overview call reads their volume and that of the market's brands and comparisons.
// What is done with them is `terms.ts`.
import type { Locale } from "@/lib/locale/locales";
import { withoutPlace } from "@/lib/locale/place";
import { z } from "zod";
import { JUDGED_SEARCHES_MAX } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import { withoutCategoryNames } from "@/lib/market/rivals/category-name";
import type { ProposedTerms } from "./brief";
import { demandOwed, mergeDemand } from "./demand";
import { candidateNeeds, candidateTerms, localTerms, searchedTerms } from "./terms";
import type { MarketConclusion } from "./types";

/**
 * The market's terms and its buyer's needs, sized: one keyword-overview call for every volume the market keeps, on the caller's money.
 * Unmeasured where it did not come back — the market then keeps what
 * it had, and the next pass asks again.
 */
export async function readMarketTerms(
  c: CostContext,
  a: { market: MarketConclusion; proposed: ProposedTerms; siteName: string | null; domain: string; at: Date; locale: Locale }
): Promise<Measured<Required<Pick<MarketConclusion, "terms" | "searchTerm" | "needs" | "termsAt" | "demand">>>> {
  const { market } = a;
  const place = a.locale.place;
  const brands = [a.siteName ?? "", a.domain.split(".")[0] ?? "", ...market.rivals.flatMap((r) => [r.name, r.domain.split(".")[0] ?? ""])];
  // Written for a city the site does not bear out, they are sized without it.
  const elsewhere = place === undefined ? a.proposed.place : null;
  const terms = a.proposed.terms.map((each) => (elsewhere === null ? each : { ...each, term: withoutPlace(each.term, elsewhere) }));
  const proposed = candidateTerms(terms, { brands, keep: market.terms ?? [] });
  const candidates = place === undefined ? proposed : localTerms(proposed, place);
  if (candidates.length === 0) return unmeasured("not_attempted", a.at);
  const needs = candidateNeeds(a.proposed.needs, { brands, names: [market.category, ...market.synonyms, ...proposed.map((x) => x.term)], place });

  const { keywordOverview } = await import("@/lib/vendors/dataforseo");
  // Read whole whatever its age, so the brands and the terms fall due together; a rival called by the category's words is no brand.
  const owed = demandOwed({ demand: market.demand, rivals: withoutCategoryNames(market.rivals, market, a.locale.language), domain: a.domain, siteName: a.siteName, at: a.at, language: a.locale.language, whole: true });
  const volumes = await keywordOverview(c, { keywords: [...[...candidates, ...needs].map((x) => x.term), ...owed.brands, ...owed.searches], locale: a.locale });
  if (volumes.kind === "unmeasured") return unmeasured(volumes.reason, volumes.at, volumes.because);
  const demand = mergeDemand({ demand: undefined, bought: owed.brands, searched: owed.searches, volumes: volumes.value, own: owed.own, at: a.at });
  return measured({ ...searchedTerms(candidates, volumes.value), needs: searchedTerms(needs, volumes.value).terms, termsAt: a.at.toISOString(), demand }, a.at);
}

// ── The searches a pass is about to measure, judged ───────────────────

const VERDICTS = ["on_market", "other_meaning", "other_market", "company_name"] as const;

export const SEARCHES_SCHEMA = z.strictObject({
  searches: z.array(z.strictObject({ search: z.string(), verdict: z.enum(VERDICTS) })).max(JUDGED_SEARCHES_MAX * 2),
});

export const SEARCHES_TASK = [
  "You judge Google searches against one market. A business is about to measure where it stands for each search, and a search that is not its market measures nothing.",
  "For each search under `searches`, answer one verdict, and answer for every search exactly as it is written.",
  "on_market: most people who type it want what this business sells, or are choosing among or learning about products that do its job.",
  "other_meaning: the phrase mostly means something else to the people who type it — a word or acronym that belongs to another field, or a broader subject where this market is a small part of what they want.",
  "other_market: they want a different kind of product or service — one on notOurMarket, or a service bought from an agency or a professional where this business sells a product (or the reverse).",
  "company_name: the search is the name of a company, a product or a website, typed to go there. A name beside another word (\"alternatives\", \"pricing\", \"vs\") is not this.",
  "Judge what the searcher wants, never how the business would like to be found. Where you cannot tell, answer on_market.",
].join(" ");

/**
 * The searches judged against the market (SPEC §6): the same judgement the terms call makes of a
 * term that mostly means something else, asked of the searches a pass selected. `true` where a
 * search is on the market. A search the answer left out is not judged.
 */
export async function judgeSearches(
  c: CostContext,
  a: { market: MarketConclusion; searches: readonly string[]; locale?: Locale }
): Promise<Measured<Record<string, boolean>>> {
  const at = new Date();
  const searches = [...new Set(a.searches.map((search) => search.toLowerCase().trim()))].filter(Boolean).slice(0, JUDGED_SEARCHES_MAX);
  if (searches.length === 0) return measured({}, at);
  const { market } = a;
  const answer = await llm(c, {
    site: "market-searches",
    input: {
      task: SEARCHES_TASK,
      fields: { searches: "one object {search, verdict} for each search given, in the order given" },
      market: {
        category: market.category,
        searchedAs: (market.terms ?? []).filter((t) => t.volume > 0 && t.polluted !== true).map((t) => t.term),
        buyer: market.buyer,
        job: market.job,
        notOurMarket: market.notOurMarket,
        rivals: market.rivals.map((r) => r.name),
      },
      searches,
    },
    schema: SEARCHES_SCHEMA,
    tier: "sonnet",
    ...(a.locale === undefined ? {} : { locale: a.locale }),
  });
  if (answer.kind === "unmeasured") return unmeasured(answer.reason, answer.at, answer.because);
  const asked = new Set(searches);
  const judged: Record<string, boolean> = {};
  for (const entry of answer.value.searches) {
    const search = entry.search.toLowerCase().trim();
    if (asked.has(search)) judged[search] = entry.verdict === "on_market";
  }
  return measured(judged, answer.at);
}
