// SPEC §6 *Where topics come from*: where a topic comes from, and the write targets a pass proposes from the business outward.
// Pure. `sourceOf` reads a search's own words, never `ai_gap`, which only a measured answer claims (`write.ts`, `market/competitor-wins.ts`).
// `proposedTopics` are the searches beside the twelve measured; the week's one judgement says what each is worth.
import { PRICE_FILLER, SHAPES, languagePack } from "@/lib/locale/language";
import { measuredLocale, type Language } from "@/lib/locale/locales";
import { ASKED_TOPICS } from "@/lib/config/constants";
import { comparisonsOf, ownSearched } from "@/lib/market/infer/demand";
import type { MarketConclusion } from "@/lib/market/infer/types";
import type { SuggestionRow } from "@/lib/market/questions/market-set";
import { brandOf, classifyIntent, ownBrandTokens, stemKey } from "@/lib/market/questions/select";
import { isCategoryName } from "@/lib/market/rivals/category-name";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { comparisonName, malformedSearch, thingsNamed } from "@/lib/market/questions/well-formed";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import type { StoredReport } from "@/lib/scan/report";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { SearchTrend } from "@/lib/vendors/dataforseo/types";
import { clusterKey, queryKey } from "../cluster";
import { letters, spelledAlike } from "@/lib/spelling";
import { FAMILY_OF, OUTSIZED, type Evidence, type ReadTrend, type TopicSource } from "../types";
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

/** Whether a search names a rival set against anything but the business: "peec ai vs omnius", never "aeo vs geo". */
export function rivalsCompared(query: string, a: { own: readonly string[]; rivals: readonly string[] }): boolean {
  const text = normalise(query);
  return SHAPES.versus.test(text) && !names(text, a.own) && names(text, a.rivals.map(normalise));
}

/** SPEC §6: a search comparing rivals gives way to the business against one of them: a rival it names, else another, the
 *  one the stored results and answers show most first. One already compared in `held` is passed over; with each compared,
 *  the page is a rival's alternatives. */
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
    const query = against === undefined ? pack.alternativesSearch(rival.name) : pack.versusSearch(product, rival.name); held.push(normalise(query));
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
  for (const rival of a.market?.rivals ?? []) for (const name of [rival.name, rival.domain, brandOf(rival.domain), ...(rival.searchNames ?? [])]) brands.add(normalise(name));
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

/** A search the pass proposes, before it is judged. */
export interface ProposedTopic {
  query: string;
  source: TopicSource;
  /** The demand the pass read for it, where its market set carried the search; `null` where nothing measured it. */
  volume: number | null;
  /** The vendor's difficulty for it, where a stored row carried one. */
  difficulty?: number | null;
  /** The rival the search names, where it names one. */
  rival: string | null;
  /** Where buyers were seen asking it: the search whose SERP showed it and when that SERP was bought. */
  asked?: { term: string; serpAt: Date; newSince?: Date };
  /** The trend the market set read for it, where the vendor gave one. */
  trend?: Omit<ReadTrend, "at">;
  /** The best place the founder's own Search Console showed the website at for it. */
  shown?: { place: number };
  /** The search comparing rivals this one stands in for. */
  inPlaceOf?: string;
  /** The competitor's page an AI answer linked, which proposed it. */
  cited?: string;
  /** The tracked prompt whose answer gave a competitor and not the site (`market/competitor-wins.ts`). */
  prompt?: { id: string; text: string };
  win?: Extract<Evidence, { family: "write" }>["win"];
}

/** A phrase from the market as a search would carry it: one line, no closing
 *  punctuation. */
export function phrase(text: string): string | null {
  const cleaned = text.replace(/\s+/g, " ").trim().replace(/[.?!]+$/, "");
  return cleaned === "" ? null : cleaned.toLowerCase();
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
 * the same way, a how-to ahead of the rest of its SERP's. One line each, no closing punctuation, never the SERP's own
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
        const query = text === undefined ? null : phrase(text);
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
  const reads = asked.flatMap((serp) => (serp.at === undefined || queryKey(serp.term) !== queryKey(term) ? [] : [{ at: serp.at.getTime(), shows: [...serp.peopleAlsoAsk, ...serp.related].some((text) => phrase(text) === query) }]));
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

/** Whether `query` asks about the business itself, by its name and beside no other: its own pages own the answer. */
export const asksOfOwn = (query: string, report: StoredReport): boolean =>
  names(normalise(query), brandsOf({ report, market: null }).own) && !SHAPES.comparison.test(normalise(query));

/** Whether a question buyers were seen asking may be a topic: not the business's own name, and never a rival's name
 * asked about as a word. */
export function askedOnMarket(
  query: string,
  a: { own: readonly string[]; rivals: readonly string[] }
): boolean {
  return !namesOwnOnly(query, a) && !(names(normalise(query), a.rivals) && SHAPES.wordSense.test(normalise(query)));
}

/** Whether `query` names any of `brands` as a word. */
export function namesAnyBrand(query: string, brands: readonly string[]): boolean {
  return names(normalise(query), brands);
}

/** What the pass already holds about a search: its volume, with the difficulty and trend where a stored row has them.
 *  `rankedOnly` where only a ranked row of the site or a rival carries it, which says nothing of being on the market. */
interface StoredSearch { volume: number; difficulty: number | null; trend?: SearchTrend; rankedOnly: boolean }

/** Every volume the pass already holds, by `queryKey`: the suggestions, the comparisons read, the market's unpolluted
 *  terms, the needs' rows, then the ranked rows of the site and its rivals. The first volume stands; a later row adds only what it lacks. */
export function storedSearches(a: { report: Pick<StoredReport, "market">; market: MarketConclusion | null }): Map<string, StoredSearch> {
  const set = a.report.market.kind === "unmeasured" ? null : a.report.market.value;
  const rows: { keyword: string; volume: number; difficulty?: number | null; trend?: SearchTrend; rival?: string | null }[] = [
    ...(set?.suggestions ?? []),
    ...Object.entries(a.market?.demand?.searches ?? {}).map(([keyword, volume]) => ({ keyword, volume })),
    ...(a.market?.terms ?? []).filter((term) => term.polluted !== true).map(({ term, volume }) => ({ keyword: term, volume })),
    ...(set?.needs ?? []).flatMap((need) => need.rows),
    ...(set?.pool ?? []),
  ];
  const stored = new Map<string, StoredSearch>();
  for (const row of rows) {
    if (row.volume <= 0) continue;
    const key = queryKey(row.keyword), held = stored.get(key), trend = held?.trend ?? row.trend;
    stored.set(key, { volume: held?.volume ?? row.volume, difficulty: held?.difficulty ?? row.difficulty ?? null, ...(trend === undefined ? {} : { trend }), rankedOnly: held?.rankedOnly ?? row.rival !== undefined });
  }
  return stored;
}

/**
 * The pass's proposals: the written searches, the measured rows, the questions seen asked, the searches the website is already shown for and the comparisons with a rival
 * take turns, one topic each, so no source fills the list. One wording a question, by the same words (`stemKey`, `clusterKey`);
 * never one of `taken` (the searches the pass already derived a candidate for), never one naming only the site itself,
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
  /** The searches the last judgement asked for, and the questions shown beside the free page. */
  written?: readonly string[];
  /** The language the comparisons are written in. Absent is English. */
  language?: Language;
  /** What buyers were seen asking beside the site's searches (`askedTopics`). */
  asked?: readonly AskedTopic[];
  /** The on-market searches Google already shows the website for, off its first page, most shown first. */
  shown?: readonly { search: string; place: number }[];
}): ProposedTopic[] {
  const { own, rivals } = brandsOf(a);
  const brands = [...own, ...rivals];
  const seen = new Set(a.taken.map(queryKey));
  const out: ProposedTopic[] = [];
  const stored = storedSearches(a);
  const things = thingsOf(a);
  const shownAt = new Map((a.shown ?? []).map(({ search, place }) => [queryKey(search), place]));
  const language = a.language ?? "en";
  // The market's key reads some names by their word order, so the site's language joins the same words in any order too.
  const wordings = new Set<string>();
  type Offer = [query: string, source: ProposedTopic["source"], rival: string | null, more?: Pick<ProposedTopic, "asked" | "inPlaceOf">];
  const add = ([query, source, rival, more = {}]: Offer): boolean => {
    const key = queryKey(query), words = [stemKey(key, language), clusterKey(key, [], a.market) ?? ""].filter((each) => each !== "");
    if (key === "" || seen.has(key) || out.length >= a.max || words.some((each) => wordings.has(each))) return false;
    if (rivalBrandOnly(key, { market: a.market, own, rivals }) || namesOwnOnly(key, { own, rivals })) return false;
    // A search nobody would type as it stands is no topic.
    if (malformedSearch(key, a.market?.rivals, things) !== null) return false;
    seen.add(key);
    for (const each of words) wordings.add(each);
    const { volume = null, difficulty = null, trend } = stored.get(key) ?? {}, place = shownAt.get(key);
    out.push({ query: key, source, volume, difficulty, rival, ...(place === undefined ? {} : { shown: { place } }), ...(trend === undefined ? {} : { trend }), ...more });
    return true;
  };

  const market = a.market;
  const set = a.report.market.kind === "unmeasured" ? null : a.report.market.value;
  const plain = (query: string): Offer => [query, sourceOf(query, { brands }), null];

  // Each need's rows and the market set's, one subject at a time in turn, the most searched first and an outsized row
  // last, so `max` cuts the smallest of each; never its own name.
  const size = (row: SuggestionRow) => Number(searchBand({ ...row, ownRanked: a.ownRanked, proven: proofOf(a.report) }) === OUTSIZED);
  const subjects = [...(set?.needs ?? []).map((need) => need.rows), set?.suggestions ?? []].map((rows) =>
    rows
      .filter((row) => set === null || classifyIntent(row.keyword, set.profile) !== "own_brand")
      .sort((x, y) => size(x) - size(y) || y.volume - x.volume || (x.keyword < y.keyword ? -1 : 1))
  );
  const longest = Math.max(...subjects.map((rows) => rows.length));
  const rows = Array.from({ length: longest }, (_, rank) => subjects.flatMap((each) => each[rank] ?? [])).flat();

  // A stand-in before the other comparisons, then a searched rival's alternatives and the product against each rival where
  // its own brand is searched, else against the most-searched: the one derivation the pass read volumes for.
  const given = [...(a.comparisons ?? [])].sort((x, y) => Number(y.inPlaceOf !== undefined) - Number(x.inPlaceOf !== undefined));
  const derived = market === null ? [] : comparisonsOf({ rivals: market.rivals, product: own[0] ?? null, ownSearched: ownSearched(market), searchedOnly: true, language });

  const turns: Offer[][] = [
    (a.written ?? []).map(plain),
    rows.map((row) => plain(row.keyword)),
    // Never a rival's name asked about as a word.
    (a.asked ?? []).filter((topic) => askedOnMarket(topic.query, { own, rivals }))
      .map(({ query, term, serpAt, newSince }) => [query, sourceOf(query, { brands }), null, { asked: { term, serpAt, newSince } }]),
    (a.shown ?? []).filter(({ search }) => askedOnMarket(search, { own, rivals })).map(({ search }) => plain(search)),
    [...given.map(({ query, rival, inPlaceOf }): Offer => [query, "product", rival, inPlaceOf === undefined ? {} : { inPlaceOf }]), ...derived.map(({ query, rival }): Offer => [query, "product", rival])],
  ];
  // A search that is no topic, or a second wording, does not use up its source's turn.
  while (out.length < a.max && turns.some((turn) => turn.length > 0)) {
    for (const turn of turns) while (turn.length > 0 && !add(turn.shift()!));
  }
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
 * A proposal as a Write candidate, unjudged until the week's judgement.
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
    ...(topic.shown === undefined ? {} : { shown: topic.shown }),
    ...trendRead(topic.trend, at),
    ...(topic.difficulty == null ? {} : { target: targetFactsOf({ difficulty: topic.difficulty, footprint: difficultyFootprint(a.ownRanked, proofOf(a.report)), answerRow: undefined, at }) }),
    ...(topic.inPlaceOf === undefined ? {} : { inPlaceOf: topic.inPlaceOf }),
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
