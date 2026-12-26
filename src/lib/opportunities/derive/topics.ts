// SPEC §6 *Topics by business fit*: where a topic comes from, and the write targets a pass proposes from the business outward.
// Pure. `sourceOf` reads a search's own words, never `ai_gap`, which only a measured answer claims (`write.ts`, `market/competitor-wins.ts`).
// `proposedTopics` are the searches beside the twelve measured; the one fit judgement writes down only those at fit 3.
import { PRICE_FILLER, SHAPES, languagePack } from "@/lib/locale/language";
import { measuredLocale, type Language } from "@/lib/locale/locales";
import { ASKED_TOPICS } from "@/lib/config/constants";
import { comparisonsOf, ownSearched } from "@/lib/market/infer/demand";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { placeOf } from "@/lib/locale/place";
import { placelessSeeds } from "@/lib/market/questions/offerings";
import { brandOf, classifyIntent, ownBrandTokens, passesRelevanceGuard } from "@/lib/market/questions/select";
import { isCategoryName } from "@/lib/market/rivals/category-name";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { comparisonName, malformedSearch, thingsNamed } from "@/lib/market/questions/well-formed";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import type { StoredReport } from "@/lib/scan/report";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { queryKey } from "../cluster";
import { letters, spelledAlike } from "@/lib/spelling";
import { FAMILY_OF, type Evidence, type ReadTrend, type TopicSource } from "../types";
import { searchBand } from "../winnability/band";
import { difficultyFootprint, proofOf } from "../winnability/bars";
import { slugify, trendRead, type Candidate } from "./candidate";
import { targetFactsOf } from "./target";

/** A "vs" that also asks for alternatives, a price or an integration is anchored on a product by those words. */
const COMPARISON_ONLY_BY_NAME = new RegExp(`${SHAPES.alternatives.source}|${SHAPES.price.source}`, "u");

/** A search or a name as these rules compare it: lower case, punctuation to spaces. Its letters
 * stay as they are written: "Zuni Café" is "zuni café", never "zuni caf", in every topic it names. */
function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

/** Accents folded, for telling whether a name is said: a buyer types "zuni cafe" for Zuni Café. */
function folded(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
}

function names(text: string, brands: readonly string[]): boolean {
  const padded = ` ${folded(text)} `;
  return brands.some((brand) => brand.length > 2 && padded.includes(` ${folded(brand)} `));
}

/**
 * The source of a search that no answer measured: `product` where it names the site or a rival, or
 * is a comparison, a price or an integration; `best_x` for a category's "best" or "top" list;
 * `problem` for a how, a why or a pain; otherwise `category`. A "vs" between two category terms
 * names no product ("aeo vs geo") and is `category`: it asks what two things are, and no product is
 * its subject. `products` are the other products a pass read a brand volume for, which a "vs" may
 * name too.
 */
export function sourceOf(query: string, a: { brands: readonly string[]; products?: readonly string[] }): Exclude<TopicSource, "ai_gap"> {
  const text = normalise(query);
  if (names(text, a.brands.map(normalise))) return "product";
  if (SHAPES.best.test(text)) return "best_x";
  if (SHAPES.versus.test(text) && !COMPARISON_ONLY_BY_NAME.test(text) && !names(text, (a.products ?? []).map(normalise))) {
    return "category";
  }
  if (SHAPES.product.test(text)) return "product";
  if (SHAPES.problem.test(text)) return "problem";
  return "category";
}

/**
 * SPEC §6: a rival's own price is a topic only as a comparison. Where `query` asks nothing but what
 * one rival costs, the rival it names and the comparison that stands in for it ("reachkit vs
 * meltwater pricing"; `null` where the site has no name to set against it, or its brand is not
 * searched — the rival's alternatives page, where the rival is searched, then carries its price).
 * `null` for every other search — the site's own price and a comparison that already names both
 * included.
 */
export function rivalPriceOf(
  query: string,
  a: { own: readonly string[]; ownSearched: boolean; rivals: readonly { name: string; domain: string }[]; language?: Language }
): { rival: string; comparison: string | null } | null {
  const text = normalise(query);
  if (!SHAPES.price.test(text) || SHAPES.comparison.test(text) || names(text, a.own)) return null;
  for (const rival of a.rivals) {
    const name = normalise(rival.name);
    if (name.length <= 2 || !` ${text} `.includes(` ${name} `)) continue;
    const rest = ` ${text} `.replace(` ${name} `, " ").trim().split(" ").filter((word) => !PRICE_FILLER.has(word));
    if (rest.length > 0) return null;
    const product = a.ownSearched ? (a.own[0] ?? null) : null;
    const pack = languagePack(a.language ?? "en");
    return { rival: rival.domain, comparison: product === null ? null : pack.priceSearch(pack.versusSearch(product, name)) };
  }
  return null;
}

const MARKET_SUFFIX = /\s+(?:tools?|software|platforms?|apps?|systems?)$/;

/**
 * SPEC §6: why a topic is no longer relevant to the market in force, or `null` where it still is.
 * `former_rival`: it names a product a pass read as a rival and did not keep, known by its brand-volume keyword; judged
 * only where the volumes were read and the market holds rivals. `not_our_market`: it uses a `notOurMarket` phrase, or
 * that phrase without its closing "software" or "tools" where two words are left; one word alone would take "geo vs seo".
 */
export function noLongerRelevant(
  query: string,
  a: { market: MarketConclusion | null; own: readonly string[] }
): "former_rival" | "not_our_market" | null {
  if (a.market === null) return null;
  const text = normalise(query);
  for (const contrast of a.market.notOurMarket) {
    const phrase = normalise(contrast);
    const head = phrase.replace(MARKET_SUFFIX, "");
    const terms = [phrase, ...(head.includes(" ") ? [head] : [])].filter((term) => term.length > 2);
    if (names(text, terms)) return "not_our_market";
  }
  if (a.market.demand === undefined || a.market.rivals.length === 0) return null;
  const held = new Set(
    a.market.rivals.flatMap((rival) => [rival.name, brandOf(rival.domain), ...(rival.searchNames ?? [])].map(normalise))
  );
  const own = new Set(a.own.map(normalise));
  const former = Object.keys(a.market.demand.brands)
    .map(normalise)
    .filter((brand) => !held.has(brand) && !own.has(brand));
  return names(text, former) ? "former_rival" : null;
}

/** Whether a search names a rival set against anything but the business: "peec ai vs omnius", never "aeo vs geo". */
export function rivalsCompared(query: string, a: { own: readonly string[]; rivals: readonly string[] }): boolean {
  const text = normalise(query);
  return SHAPES.versus.test(text) && !names(text, a.own) && names(text, a.rivals.map(normalise));
}

/**
 * SPEC §6: a search comparing rivals gives way to the business against one of them: a rival it names, else another, the
 * one the stored results and answers show most first. One already compared in `held` is passed over; with each compared,
 * the page is a rival's alternatives.
 */
export function standInsFor(
  compared: readonly string[],
  a: { report: StoredReport; market: MarketConclusion | null; own: readonly string[]; held: readonly string[]; language: Language }
): { query: string; rival: string; inPlaceOf: string }[] {
  const product = a.own[0], pack = languagePack(a.language);
  if (product === undefined) return [];
  const shown = a.report.rivals.kind === "unmeasured" ? [] : a.report.rivals.value, met = new Map(shown.map((rival) => [rival.domain, rival.score]));
  const rivals = (a.market?.rivals ?? shown.map(({ domain }) => ({ domain, name: brandOf(domain) })))
    .flatMap((rival) => { const name = comparisonName(rival); return name === null ? [] : [{ name, domain: rival.domain }]; })
    .sort((x, y) => (met.get(y.domain) ?? 0) - (met.get(x.domain) ?? 0));
  const held = a.held.map(normalise), says = (text: string, name: string) => names(text, [normalise(name)]);
  // A page naming two rivals compares those, whatever site name its title ends on.
  const sets = (text: string, name: string) => SHAPES.versus.test(text) && names(text, a.own) && says(text, name) && rivals.filter((rival) => says(text, rival.name)).length === 1;
  return compared.flatMap((search) => {
    const named = (rival: { name: string }) => Number(says(normalise(search), rival.name));
    const order = [...rivals].sort((x, y) => named(y) - named(x));
    const against = order.find(({ name }) => !held.some((text) => sets(text, name)));
    const rival = against ?? order.find(({ name }) => !held.includes(normalise(pack.alternativesSearch(name))));
    if (rival === undefined) return [];
    const query = against === undefined ? pack.alternativesSearch(rival.name) : pack.versusSearch(product, rival.name);
    held.push(normalise(query));
    return [{ query, rival: rival.domain, inPlaceOf: search }];
  });
}

/** Whether a search's own results show it is one company's name: it holds none of the market's words, its first result
 *  is the home page of a site whose address spells it, and no other site there has it in its address, as a trade's do. */
function namesItsFirstResult(query: string, market: MarketConclusion | null, topTen: readonly { domain: string; url: string }[]): boolean {
  const first = topTen[0], name = letters(query), own = registrableDomain(first?.domain ?? "");
  if (market === null || first === undefined || own === null || name.length < 3 || ![brandOf(own), own].some((spelt) => spelledAlike(spelt, query))) return false;
  const home = /^https?:\/\/[^/]+(?:\/[a-z]{2}(?:-[a-z]{2})?)?\/?$/i.test(first.url);
  const words = [market.category, ...market.synonyms, market.job, ...(market.terms ?? []).map((term) => term.term)].flatMap((text) => text.split(/\s+/)).map(letters).filter((word) => word.length > 3);
  return home && !words.some((word) => name.includes(word) || word.includes(name)) && !topTen.some((row) => registrableDomain(row.domain) !== own && letters(row.domain).includes(name));
}

/** Whether a search is only another company's name, which is navigational, or sets rivals against each other: no page of
 *  this business answers it. A name beside anything else ("otterly pricing") is another search. Names are the rivals'
 *  search names, the read brands, and the one its own top ten shows it to be. */
export function rivalBrandOnly(
  query: string,
  a: { market: MarketConclusion | null; own: readonly string[]; rivals: readonly string[]; topTen?: readonly { domain: string; url: string }[] | undefined }
): boolean {
  const text = normalise(query);
  if (text === "" || a.own.includes(text)) return false;
  const brands = new Set(a.rivals.map(normalise));
  for (const rival of a.market?.rivals ?? []) {
    for (const name of [rival.name, rival.domain, brandOf(rival.domain), ...(rival.searchNames ?? [])]) brands.add(normalise(name));
  }
  for (const keyword of Object.keys(a.market?.demand?.brands ?? {})) brands.add(normalise(keyword));
  return brands.has(text) || namesItsFirstResult(text, a.market, a.topTen ?? []) || rivalsCompared(text, { own: a.own, rivals: [...brands] });
}

/** The products a search names, as one comparable string: two searches worded alike are one question only where they
 *  name the same products, as a buyer leaving one product is not a buyer leaving another. */
export function productsNamed(query: string, a: { market: MarketConclusion | null; rivals: readonly string[] }): string {
  const text = ` ${normalise(query)} `;
  const brands = new Set(a.rivals.map(normalise));
  for (const rival of a.market?.rivals ?? []) {
    for (const name of [rival.name, brandOf(rival.domain), ...(rival.searchNames ?? [])]) brands.add(normalise(name));
  }
  for (const keyword of Object.keys(a.market?.demand?.brands ?? {})) brands.add(normalise(keyword));
  // The first word of a name is the product ("otterly ai" is Otterly).
  const named = [...brands].filter((brand) => brand.length > 2 && text.includes(` ${brand} `)).map((brand) => brand.split(" ")[0]!);
  return [...new Set(named)].sort().join(" ");
}

export function rivalNamesOf(a: { report: StoredReport; market: MarketConclusion | null }): { name: string; domain: string }[] {
  const concluded = (a.market?.rivals ?? []).flatMap(({ name, domain }) => [{ name, domain }, { name: brandOf(domain), domain }]);
  const read = a.report.rivals.kind === "unmeasured" ? [] : a.report.rivals.value.map(({ domain }) => ({ name: brandOf(domain), domain }));
  return [...concluded, ...read];
}

/** A search the pass proposes, before its fit is known. */
export interface ProposedTopic {
  query: string;
  source: TopicSource;
  /** The demand the pass read for it, where its market set carried the search; `null` where nothing measured it. */
  volume: number | null;
  /** The vendor's difficulty for it, where a rival's ranked row carried one. */
  difficulty?: number | null;
  /** The rival the search names, where it names one. */
  rival: string | null;
  /** Where buyers were seen asking it: the search whose SERP showed it and when that SERP was bought. */
  asked?: { term: string; serpAt: Date; newSince?: Date };
  /** The trend the market set read for it, where the vendor gave one. */
  trend?: Omit<ReadTrend, "at">;
  /** A search ReachKit composed from the market's own words (`composedSearches`), not one anyone
   * was seen typing. */
  composed?: true;
  /** The search comparing rivals this one stands in for. */
  inPlaceOf?: string;
  /** Composed from a further line the business sells. */
  offering?: true;
  /** The competitor's page an AI answer linked, which proposed it. */
  cited?: string;
  /** The tracked prompt whose answer gave a competitor and not the site (`market/competitor-wins.ts`). */
  prompt?: { id: string; text: string };
  win?: Extract<Evidence, { family: "write" }>["win"];
}

/** A phrase from the market as a search would carry it: one line, no closing
 *  punctuation, and short enough to be something a buyer types. */
function phrase(text: string, maxWords: number): string | null {
  const cleaned = text.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
  if (cleaned === "") return null;
  return cleaned.split(" ").length > maxWords ? null : cleaned.toLowerCase();
}

/** The brands a search may name: the site's own tokens and each rival's name and domain label. */
export function brandsOf(a: {
  report: StoredReport;
  market: MarketConclusion | null;
}): { own: string[]; rivals: string[] } {
  const profile = a.report.market.kind === "unmeasured" ? null : a.report.market.value.profile;
  const own = profile === null ? [] : [...ownBrandTokens(profile)];
  const label = brandOf(a.report.domain);
  // A domain named for its trade (treppenlift.de) does not make every search for the trade one for the business.
  const trade = profile !== null && isCategoryName(label, { category: profile.category, synonyms: [...profile.vocabulary, profile.offeringType] }, profile.language ?? "en");
  if (!trade) own.push(label);
  const rivals = rivalNamesOf(a).map((rival) => rival.name);
  const clean = (list: string[]) => [...new Set(list.map(normalise).filter((b) => b.length > 2))];
  return { own: clean(own), rivals: clean(rivals) };
}

/** Whether `text` names `brand`, as these rules compare names. */
export function namesBrand(text: string, brand: string): boolean {
  return names(normalise(text), [normalise(brand)]);
}

/** One SERP the site's research read for what buyers ask beside it: its search, its "People also
 * ask" and its related searches. */
export interface AskedBeside {
  term: string;
  peopleAlsoAsk: readonly string[];
  related: readonly string[];
  /** When the SERP was bought. Absent where the reader did not say. */
  at?: Date;
}

/** A "People also ask" question or a related search, as a topic: the search it was seen beside and
 * when that SERP was bought. */
export interface AskedTopic {
  query: string;
  term: string;
  serpAt: Date;
  /** The latest earlier week's read of `term`, which did not show it: first seen this week. */
  newSince?: Date;
}

/** The SERPs the report's own measured searches bought, as what buyers were seen asking beside
 * each. Nothing is bought. */
export function askedOfReport(report: Pick<StoredReport, "questions" | "serps">): AskedBeside[] {
  if (report.questions.kind === "unmeasured") return [];
  return report.questions.value.flatMap((question, index) => {
    const serp = report.serps[index];
    if (serp === undefined || serp.kind === "unmeasured") return [];
    return [{ term: question.search.keyword, peopleAlsoAsk: serp.value.peopleAlsoAsk ?? [], related: serp.value.relatedSearches ?? [], at: serp.at }];
  });
}

/** What the report's stored searches and the market's names show to be a thing, so a how-to naming one with no verb is no search. */
export function thingsOf(a: { report: StoredReport; market: MarketConclusion | null }): ReadonlySet<string> {
  const read = a.report.market.kind === "unmeasured" ? [] : a.report.market.value.suggestions.map((row) => row.keyword);
  const beside = askedOfReport(a.report).flatMap((serp) => [...serp.peopleAlsoAsk, ...serp.related]);
  return thingsNamed([...read, ...beside], a.market === null ? [] : [a.market.category, ...a.market.synonyms]);
}

/**
 * SPEC §6: the questions and related searches buyers were seen asking beside the site's searches, as topics: each
 * SERP's "People also ask" first, one from each SERP in turn so no one search fills the list, then its related searches
 * the same way, a how-to ahead of the rest of its SERP's. One line each, no closing punctuation, at most `ASKED_TOPICS.maxWords` words, never the SERP's own
 * search, distinct, from a SERP no older than `ASKED_TOPICS.maxAgeDays`, and at most `ASKED_TOPICS.max`. Pure.
 */
export function askedTopics(asked: readonly AskedBeside[], now: Date, max: number = ASKED_TOPICS.max): AskedTopic[] {
  const since = now.getTime() - ASKED_TOPICS.maxAgeDays * DAY_MS, fresh = asked.filter((serp) => serp.at === undefined || serp.at.getTime() >= since);
  const out: AskedTopic[] = [];
  const seen = new Set(fresh.map((serp) => queryKey(serp.term)));
  const taskFirst = (texts: readonly string[]) => [...texts].sort((x, y) => Number(SHAPES.task.test(y.toLowerCase())) - Number(SHAPES.task.test(x.toLowerCase())));
  for (const list of [(serp: AskedBeside) => taskFirst(serp.peopleAlsoAsk), (serp: AskedBeside) => taskFirst(serp.related)]) {
    const longest = Math.max(0, ...fresh.map((serp) => list(serp).length));
    for (let rank = 0; rank < longest; rank += 1) {
      for (const serp of fresh) {
        const text = list(serp)[rank];
        const query = text === undefined ? null : phrase(text, ASKED_TOPICS.maxWords);
        if (query === null || seen.has(query) || out.length >= max) continue;
        seen.add(query);
        out.push({ query, term: serp.term, serpAt: serp.at ?? now, newSince: newSince(query, serp.term, asked, now) });
      }
    }
  }
  return out;
}

/** Where `query` was first shown on `term`'s results this week, the latest read of `term` from an earlier week; none where
 *  no earlier read is stored, as not measured is not new. A weekly read a day early is still an earlier week. */
function newSince(query: string, term: string, asked: readonly AskedBeside[], now: Date): Date | undefined {
  const reads = asked.flatMap((serp) => (serp.at === undefined || queryKey(serp.term) !== queryKey(term) ? [] : [{ at: serp.at.getTime(), shows: [...serp.peopleAlsoAsk, ...serp.related].some((text) => phrase(text, ASKED_TOPICS.maxWords) === query) }]));
  const first = Math.min(...reads.filter((read) => read.shows).map((read) => read.at));
  const before = Math.max(...reads.filter((read) => read.at <= first - 6 * DAY_MS).map((read) => read.at));
  return Number.isFinite(first) && first >= now.getTime() - 7 * DAY_MS && Number.isFinite(before) ? new Date(before) : undefined;
}

/** Whether `query` names the business itself and sets it against no rival:
 *  a name search wants the business's own site, never a new page. */
export function namesOwnOnly(query: string, a: { own: readonly string[]; rivals: readonly string[] }): boolean {
  const text = normalise(query);
  return names(text, a.own) && !(SHAPES.versus.test(text) && names(text, a.rivals));
}

/** Whether a question buyers were seen asking is a topic for this site: on the market in force, not
 * the business's own name, and never a rival's name asked about as a word. */
export function askedOnMarket(
  query: string,
  a: { market: MarketConclusion | null; own: readonly string[]; rivals: readonly string[] }
): boolean {
  if (namesOwnOnly(query, a) || noLongerRelevant(query, { market: a.market, own: a.own }) !== null) return false;
  return !(names(normalise(query), a.rivals) && SHAPES.wordSense.test(normalise(query)));
}

/** Whether `query` names any of `brands` as a word. */
export function namesAnyBrand(query: string, brands: readonly string[]): boolean {
  return names(normalise(query), brands);
}

/**
 * The searches a pass composes from the market's own words, in `language`: the category and each
 * synonym for its buyer and with its price, the category against each thing it is not, and the job
 * as a how. They are ReachKit's words until someone is seen asking them.
 */
export function composedSearches(
  market: Pick<MarketConclusion, "category" | "synonyms" | "buyer" | "job" | "notOurMarket">,
  language: Language
): { query: string; source: "product" | "problem" | "category" }[] {
  const pack = languagePack(language);
  const out: { query: string; source: "product" | "problem" | "category" }[] = [];
  const category = phrase(market.category, 6);
  const namesOfMarket = [category, ...market.synonyms.map((synonym) => phrase(synonym, 6))].filter(
    (name): name is string => name !== null
  );
  const buyer = phrase(market.buyer, 8);
  const job = phrase(market.job, 9);
  for (const name of namesOfMarket) {
    if (buyer !== null) out.push({ query: pack.forBuyerSearch(name, buyer), source: "product" });
    out.push({ query: pack.priceSearch(name), source: "product" });
  }
  if (category !== null) {
    for (const contrast of market.notOurMarket) {
      const other = phrase(contrast, 5);
      if (other !== null) out.push({ query: pack.versusSearch(category, other), source: "category" });
    }
  }
  if (job !== null) out.push({ query: pack.jobSearch(job), source: "problem" });
  return out;
}

/**
 * The pass's proposals, in the order SPEC §6 offers the sources: searches
 * anchored on the product, then problems, then the market set the pass read;
 * a short site's written searches and further lines before them all.
 * Distinct by `queryKey`, never one of `taken` (the searches the pass
 * already derived a candidate for), never one naming only the site itself,
 * and at most `max`.
 */
export function proposedTopics(a: {
  report: StoredReport;
  market: MarketConclusion | null;
  taken: readonly string[];
  ownRanked: number;
  max: number;
  /** The comparisons standing in for a rival's own price (`rivalPriceOf`) or for a search comparing rivals (`standInsFor`). */
  comparisons?: readonly { query: string; rival: string; inPlaceOf?: string }[];
  /** The buyer's own searches the pass wrote (`derive/buyer-searches.ts`), problems first. */
  written?: readonly string[];
  /** The language the searches composed here are written in. Absent is English. */
  language?: Language;
  /** What buyers were seen asking beside the site's searches (`askedTopics`). */
  asked?: readonly AskedTopic[];
  /** The SERPs buyers were seen asking beside. No proposal is held for want of them. */
  seen?: readonly AskedBeside[];
  /** The site holds under `PLAN_DEPTH` writable rows; then `area`, the place it serves, is never in an offering's topic. */
  short?: boolean;
  area?: MarketConclusion["serves"];
}): ProposedTopic[] {
  const { own, rivals } = brandsOf(a);
  const brands = [...own, ...rivals];
  const seen = new Set(a.taken.map(queryKey));
  const out: ProposedTopic[] = [];
  const volumes = new Map<string, number>();
  const suggestions = a.report.market.kind === "unmeasured" ? [] : a.report.market.value.suggestions;
  for (const row of suggestions) {
    if (!volumes.has(queryKey(row.keyword))) volumes.set(queryKey(row.keyword), row.volume);
  }
  const things = thingsOf(a);
  const trends = new Map(suggestions.map((row) => [queryKey(row.keyword), row.trend] as const).reverse());
  // SPEC §6: a comparison search the pass read the volume of carries it; one nobody searches stays unmeasured.
  for (const [search, volume] of Object.entries(a.market?.demand?.searches ?? {})) {
    if (volume > 0 && !volumes.has(queryKey(search))) volumes.set(queryKey(search), volume);
  }
  const add = (query: string, source: ProposedTopic["source"], rival: string | null, more: Pick<ProposedTopic, "asked" | "composed" | "cited" | "offering" | "inPlaceOf"> = {}): void => {
    const key = queryKey(query);
    if (key === "" || seen.has(key) || out.length >= a.max) return;
    if (rivalBrandOnly(key, { market: a.market, own, rivals }) || namesOwnOnly(key, { own, rivals })) return;
    // A search nobody would type as it stands is no topic.
    if (malformedSearch(key, a.market?.rivals, things) !== null) return;
    seen.add(key);
    out.push({ query: key, source, volume: volumes.get(key) ?? null, rival, ...(trends.get(key) === undefined ? {} : { trend: trends.get(key) }), ...more });
  };

  const market = a.market;
  const language = a.language ?? "en";
  const profile = a.report.market.kind === "unmeasured" ? null : a.report.market.value.profile;
  // A stand-in comes first, so a search that gave way is never lost to `max`.
  const pricing = (a.comparisons ?? []).filter(({ query, rival, inPlaceOf }) => inPlaceOf === undefined || add(query, "product", rival, { inPlaceOf }));
  // A short site is offered its buyers' own searches and its further lines next, so `max` cuts another comparison instead.
  for (const search of a.short === true ? (a.written ?? []) : []) add(search, sourceOf(search, { brands }), null);
  if (a.short === true && market !== null && profile !== null) {
    const places = [market.serves ?? null, a.area ?? null, placeOf(profile.town)].filter((place) => place !== null);
    for (const category of placelessSeeds({ ...profile, language }, places)) {
      const line = { category, synonyms: [], buyer: market.buyer, job: "", notOurMarket: [] };
      for (const composed of composedSearches(line, language)) add(composed.query, composed.source, null, { composed: true, offering: true });
    }
  }

  for (const comparison of pricing) add(comparison.query, "product", comparison.rival);

  if (market !== null) {
    const product = own[0] ?? null;
    // Anchored on the product: a searched rival's alternatives, the product against each rival
    // where its own brand is searched — else against the most-searched — the
    // category for its buyer, its price, and what it is not. The comparisons, by the one derivation
    // the pass read volumes for. A comparison nobody was seen asking is proposed unmeasured, so it
    // ranks with no demand part.
    for (const comparison of comparisonsOf({ rivals: market.rivals, product, ownSearched: ownSearched(market), searchedOnly: true, language })) add(comparison.query, "product", comparison.rival);
    for (const search of a.written ?? []) add(search, sourceOf(search, { brands }), null);
    // The market's own names, what it is not, and the problem the product is hired for. They are
    // the vendor's words until the pass's "would a buyer search this?" check says a buyer types
    // them, and composed until someone is seen asking them.
    for (const composed of composedSearches(market, language)) add(composed.query, composed.source, null, { composed: true });
  }

  // What buyers were seen asking beside the site's searches, on the market in force and never a rival's name as a word.
  for (const topic of a.asked ?? []) {
    if (!askedOnMarket(topic.query, { market: a.market, own, rivals })) continue;
    add(topic.query, sourceOf(topic.query, { brands }), null, { asked: { term: topic.term, serpAt: topic.serpAt, newSince: topic.newSince } });
  }

  // What the pass read and did not ask: its market set, right-sized first, then largest first; never its own name.
  const outsized = (row: (typeof suggestions)[number]) => Number(searchBand({ ...row, ownRanked: a.ownRanked, proven: proofOf(a.report) }) === "not-yet");
  const read = [...suggestions]
    .filter((row) => profile === null || classifyIntent(row.keyword, profile) !== "own_brand")
    .sort((x, y) => outsized(x) - outsized(y) || y.volume - x.volume || (x.keyword < y.keyword ? -1 : 1));
  for (const row of read) add(row.keyword, sourceOf(row.keyword, { brands }), null);

  return out;
}

/** The first rival a proposal can point at: the one it names, else the
 *  market's closest. `null` where the site has none — then there is no
 *  rival row to write, and the proposal is not a candidate. */
function rivalFor(topic: ProposedTopic, a: { report: StoredReport; market: MarketConclusion | null }): string | null {
  if (topic.rival !== null) return topic.rival;
  const concluded = a.market?.rivals[0]?.domain;
  if (concluded !== undefined) return concluded;
  return a.report.rivals.kind === "unmeasured" ? null : (a.report.rivals.value[0]?.domain ?? null);
}

/** The type a proposed search's Write row takes. */
export const writeTypeOf = (query: string) => (SHAPES.comparison.test(query) ? "comparison_page" : "keyword_page");

/**
 * A proposal as a Write candidate, unscored until the fit it was judged at is set on it.
 *
 * Nothing about it was measured in a top ten, and nothing here says it was:
 * its rival's address and position are `unmeasured`, its volume is the
 * market set's reading or `unmeasured`, and its acceptance is the plain
 * top-20 test. It never claims an AI-answer gap. A search outsized for the
 * site keeps the outsized band and ranks lower; with no rival to point at, it names none.
 */
export function candidateFor(
  topic: ProposedTopic,
  a: { siteId: string; scanId: string; report: StoredReport; market: MarketConclusion | null; ownRanked: number }
): Candidate {
  const at = a.report.verdict.measuredAt;
  const rival = rivalFor(topic, a);
  const band = searchBand({ volume: topic.volume, difficulty: topic.difficulty, ownRanked: a.ownRanked, proven: proofOf(a.report) });
  const volume: Measured<number> = topic.volume === null ? unmeasured<number>("not_attempted", at) : measured(topic.volume, at);
  const type = writeTypeOf(topic.query);
  const evidence: Evidence = {
    family: "write",
    query: topic.query,
    volume,
    rival:
      rival === null
        ? null
        : { domain: rival, url: topic.cited === undefined ? unmeasured<string>("not_attempted", at) : measured(topic.cited, at), position: unmeasured<number>("not_attempted", at) },
    ...(topic.asked === undefined ? {} : { askedBeside: topic.asked }),
    ...trendRead(topic.trend, at),
    ...(topic.difficulty == null ? {} : { target: targetFactsOf({ difficulty: topic.difficulty, footprint: difficultyFootprint(a.ownRanked, proofOf(a.report)), answerRow: undefined, at }) }),
    ...(topic.composed === undefined ? {} : { composed: true as const }), ...(topic.inPlaceOf === undefined ? {} : { inPlaceOf: topic.inPlaceOf }), ...("topUp" in topic ? { topUp: true as const } : {}),
    ...(topic.prompt === undefined ? {} : { prompt: topic.prompt }),
    ...(topic.win === undefined ? {} : { win: topic.win }),
  };
  return {
    siteId: a.siteId,
    scanId: a.scanId,
    type,
    family: FAMILY_OF[type],
    targetQuery: topic.query,
    targetRef: slugify(topic.query, measuredLocale(a.report).language),
    title: null,
    volume,
    evidence,
    acceptance: { form: "top20", query: topic.query },
    fitBand: band,
    businessFit: null,
    source: topic.source,
  };
}

/**
 * SPEC §7: the questions buyers were seen asking that no pass judged, written unscored, best first.
 * Pure.
 *
 * Those asked beside the market's own searched terms first, and only where the
 * business's vocabulary supports every word and no rival is named. Each is
 * on the market, a search a buyer would type, not a rival's bare name,
 * in whatever shape its page type takes, and on no search the site already holds or dismissed. The collapse then folds
 * each into the page of the results page it was seen on.
 */
export function askedSupply(a: {
  report: StoredReport;
  market: MarketConclusion | null;
  asked: readonly AskedBeside[];
  refused: readonly string[];
  /** Every search the site already holds a row on, or absorbed. */
  taken: readonly string[];
  /** The searches of its dismissed rows. */
  dismissed: readonly string[];
  now: Date;
}): ProposedTopic[] {
  const { own, rivals } = brandsOf(a);
  const brands = [...own, ...rivals];
  const seen = new Set([...a.taken, ...a.dismissed, ...a.refused].map(queryKey));
  const things = thingsOf(a);
  const usable = (query: string): boolean =>
    !seen.has(queryKey(query)) &&
    askedOnMarket(query, { market: a.market, own, rivals }) &&
    malformedSearch(query, a.market?.rivals, things) === null &&
    !rivalBrandOnly(query, { market: a.market, own, rivals });

  // §6.7's relevance guard holds a question no pass judged, such as an acronym's other field. No profile, none.
  const profile = a.report.market.kind === "unmeasured" ? null : a.report.market.value.profile;
  const marketWords = [a.market?.category ?? "", ...(a.market?.synonyms ?? [])].filter((word) => word.trim() !== "").join(" ");
  const onTopic = (query: string): boolean =>
    profile !== null &&
    passesRelevanceGuard(query, profile, marketWords === "" ? undefined : marketWords) &&
    !namesAnyBrand(query, rivals);

  const out: ProposedTopic[] = [];
  const terms = new Set(
    a.report.questions.kind === "unmeasured"
      ? []
      : a.report.questions.value.filter((question) => question.search.term === true).map((question) => queryKey(question.search.keyword))
  );
  const byTerm = [...a.asked].sort((x, y) => Number(terms.has(queryKey(y.term))) - Number(terms.has(queryKey(x.term))));
  for (const asked of askedTopics(byTerm, a.now, Number.POSITIVE_INFINITY)) {
    const query = queryKey(asked.query);
    if (!usable(query) || !onTopic(query)) continue;
    seen.add(query);
    out.push({ query, source: sourceOf(asked.query, { brands }), volume: null, rival: null, asked: { term: asked.term, serpAt: asked.serpAt, newSince: asked.newSince } });
  }
  return out;
}
