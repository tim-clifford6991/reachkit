// src/lib/market/infer/read-terms.ts — a market's search terms, bought (SPEC §6): one model call
// proposes the candidates and the buyer's needs around them, and one keyword-overview call reads
// their volume and that of the market's brands and comparisons. What is done with them is `terms.ts`.
import type { Locale, Place } from "@/lib/locale/locales";
import { z } from "zod";
import { JUDGED_SEARCHES_MAX, MARKET_TERMS } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import { withoutCategoryNames } from "@/lib/market/rivals/category-name";
import { demandOwed, mergeDemand } from "./demand";
import { candidateNeeds, candidateTerms, localTerms, searchedTerms } from "./terms";
import type { MarketConclusion } from "./types";

const atMost = <T extends z.ZodType>(max: number, item: T) =>
  z.preprocess((value) => (Array.isArray(value) && value.length > max ? value.slice(0, max) : value), z.array(item).max(max));

export const TERMS_SCHEMA = z.strictObject({
  terms: atMost(MARKET_TERMS.MAX, z.strictObject({ term: z.string(), otherMeaning: z.boolean() })),
  needs: atMost(MARKET_TERMS.NEEDS, z.string()),
});

export const TERMS_TASK = [
  "You list the search terms with the most monthly Google searches for the market given.",
  "The market's category and synonyms are labels taken from one company's own copy and may be invented: do not repeat one unless it is what the industry really calls this. Start from what you know of the industry: the names analysts, vendors and trade press use for this category, each acronym spelled out, and the short head terms a buyer types when they shop for it. Most of the list is those established names, 2 or 3 words each, with and without a word like \"tool\" or \"software\". At most three are the outcome in a buyer's own words (for a project-tracking market: \"track team tasks\").",
  "Every term is on this market: a buyer who types it wants what this business sells. Never a term for a market on notOurMarket, never a company or product name, never a question, and no year.",
  "Write each term as a sentence would: lower case, with only acronyms and product names of search engines or assistants in capitals (\"CRM software\", \"email marketing for Shopify\").",
  "otherMeaning is true where most people typing that exact phrase want something else — a bare acronym or a word that belongs to another field.",
  "`needs` are a separate list, not terms for this market: what else this buyer has to solve around what the business sells, before, beside or after buying it. Each is a different task or worry of that buyer, which the business knows from its own work, in the two to four words the buyer types into Google about it. Never what the business sells or a part of it, nor how to find, order, book or visit a seller of it, such as opening hours or delivery; what it costs, or which kind to choose, is a need. Never a name of the category, a product, a company or a place, and never two wordings of one need.",
].join(" ");

/** What the terms call is told beside its task where the business serves one place (SPEC §6). */
export function localTermsInstruction(place: Place): string {
  return `This business serves ${place.name} and nowhere else, so its buyers search for the service and the place. Write every term as a buyer in ${place.name} types it: the service, then the place ("plumber austin", "emergency plumber austin tx", "bäckerei düsseldorf"). Never a term without the place, and never "near me". List the services this business is hired for, the most searched first; "tool" and "software" belong to no term here. \`needs\` are written without the place.`;
}

export const TERMS_FIELDS = Object.freeze({
  terms: `up to ${MARKET_TERMS.MAX} objects {term, otherMeaning}, the most searched first`,
  needs: `up to ${MARKET_TERMS.NEEDS} short searches, the most searched first`,
});

/**
 * The market's terms and its buyer's needs, read: one model call for the candidates and one
 * keyword-overview call for every volume the market keeps, both on the caller's money.
 * Unmeasured where either did not come back — the market then keeps what
 * it had, and the next pass asks again.
 */
export async function readMarketTerms(
  c: CostContext,
  a: { market: MarketConclusion; siteName: string | null; domain: string; at: Date; locale: Locale }
): Promise<Measured<Required<Pick<MarketConclusion, "terms" | "searchTerm" | "needs" | "termsAt" | "demand">>>> {
  const { market } = a;
  const place = a.locale.place;
  const answer = await llm(c, {
    site: "market-terms",
    input: {
      task: place === undefined ? TERMS_TASK : `${TERMS_TASK} ${localTermsInstruction(place)}`,
      fields: TERMS_FIELDS,
      market: {
        category: market.category,
        synonyms: market.synonyms,
        buyer: market.buyer,
        job: market.job,
        notOurMarket: market.notOurMarket,
        rivals: market.rivals.map((r) => ({ name: r.name, reason: r.reason })),
      },
    },
    schema: TERMS_SCHEMA,
    tier: "sonnet",
    locale: a.locale,
  });
  if (answer.kind === "unmeasured") return unmeasured(answer.reason, answer.at, answer.because);
  const brands = [a.siteName ?? "", a.domain.split(".")[0] ?? "", ...market.rivals.flatMap((r) => [r.name, r.domain.split(".")[0] ?? ""])];
  const proposed = candidateTerms(answer.value.terms, { brands, keep: market.terms ?? [] });
  const candidates = place === undefined ? proposed : localTerms(proposed, place);
  if (candidates.length === 0) return unmeasured("not_attempted", a.at);
  const needs = candidateNeeds(answer.value.needs, { brands, names: [market.category, ...market.synonyms, ...proposed.map((x) => x.term)], place });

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
