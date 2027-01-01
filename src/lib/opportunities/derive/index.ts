// SPEC §6 *Where topics come from*: every search the pass could write a page for, pruned of what no page may answer, priced, and
// stored unjudged for the week's one judgement (`judge.ts`). Nothing here says what a topic is worth.
// An empty `created` is a success with counts, never a throw: the counters tell "supply ran out" from "unreadable".
import { ASKED_TOPICS, EARNING, FIRST_PAGE_PLACES, PRICED_SEARCH, TOPIC_JUDGE } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { SHAPES } from "@/lib/locale/language";
import type { Locale } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import type { ShownSearch } from "@/lib/google/connection";
import { competitorWins } from "@/lib/market/competitor-wins";
import { footprintRows } from "@/lib/market/footprint";
import { ownSearched } from "@/lib/market/infer/demand";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { brandOf } from "@/lib/market/questions/select";
import { malformedSearch } from "@/lib/market/questions/well-formed";
import { measured, type Measured } from "@/lib/measure/measured";
import { opsEvents } from "@/lib/ops/events";
import type { StoredReport } from "@/lib/scan/report";
import type { InventoryRow } from "@/lib/site-profile/types";
import { keywordOverview } from "@/lib/vendors/dataforseo/labs";
import type { KeywordVolumeRow, RankedRow } from "@/lib/vendors/dataforseo/types";
import { brandTokensOf, clusterKey, queryKey, topTenRowsOf } from "../cluster";
import { measuredVolume } from "../intent";
import { measuredBand } from "../readiness";
import { readOpportunity } from "../row";
import { opportunityStore } from "../store";
import { isRetarget, type Evidence, type Opportunity, type RejectionCount } from "../types";
import { ownSizeOf, proofOf } from "../winnability/bars";
import type { RankedCounts } from "../winnability/counts";
import { trendRead, type Candidate } from "./candidate";
import { ledgerSourceOf, supplyLedger, type Dismissal, type LedgerSource, type SupplyLedger } from "./ledger";
import { persist } from "./persist";
import { offMarketOf } from "./off-market";
import { isNewPage } from "./same-question";
import { askedOfReport, askedOnMarket, askedTopics, brandsOf, candidateFor, namesOwnOnly, phrase, proposedTopics, rivalBrandOnly, rivalNamesOf, rivalPriceOf, sourceOf, standInsFor, thingsOf } from "./topics";
import { writeCandidates } from "./write";

export interface DeriveInput {
  siteId: string;
  /** The language the searches are written in; absent, the site's stored one. */
  locale?: Locale;
  scanId: string;
  report: StoredReport;
  /** Read through `ownSizeOf`, so every band stays assignable for a site the keyword database does not hold. */
  ownRanked: Measured<number>;
  /** One ranked count per sized domain; a missing entry is `undeterminable`, never 0. */
  rankedCounts: RankedCounts;
  /** The pages the crawl read: a rival one of them compares is not compared again. */
  inventory?: readonly InventoryRow[];
  /** The market in force; absent, only read searches are proposed. */
  market?: MarketConclusion | null;
  /** `sites.competitors`: still rivals an answer may cite where the report left them out. */
  competitors?: readonly string[];
  /** Each competitor's ranked rows as its sizing cached them; absent reads as none read. */
  rivalRows?: ReadonlyMap<string, readonly RankedRow[]>;
  /** The customer questions shown beside the free page the site was bought from; absent, it has none. */
  shown?: readonly string[];
  /** The searches the founder's own Search Console shows the website for; absent reads as none read. */
  onGoogle?: readonly ShownSearch[];
}

export interface DeriveOutcome {
  created: Opportunity[];
  /** Targets looked at, whether or not they became opportunities. */
  assessed: number;
  rejected: RejectionCount;
  supply: SupplyLedger;
}

/** One page per search: of candidates in precedence, the first for each search. Pure. */
export function onePerSearch(ordered: readonly Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return ordered.filter((candidate) => {
    const key = queryKey(candidate.targetQuery ?? "");
    return key === "" || (!seen.has(key) && seen.add(key).size > 0);
  });
}

/** Whether the keyword vendor takes a search and no call has asked it: nothing measured it and no read found it without searches. */
const unpriced = (row: Pick<Opportunity, "targetQuery" | "volume" | "evidence">): boolean =>
  row.targetQuery !== null && measuredVolume(row.volume) === null && row.evidence.priced === undefined && row.targetQuery.length <= PRICED_SEARCH.chars && row.targetQuery.split(/\s+/).length <= PRICED_SEARCH.words;

export async function deriveOpportunities(c: CostContext, a: DeriveInput): Promise<DeriveOutcome> {
  const { report } = a, at = report.verdict.measuredAt, proven = proofOf(report), ownRanked = ownSizeOf(a.ownRanked, proven);
  const base = { siteId: a.siteId, scanId: a.scanId, report }, market = a.market ?? null;
  const locale = a.locale ?? (await siteLocale(a.siteId)), named = brandsOf({ report, market }), brands = [...named.own, ...named.rivals];
  // The business competitors in force; the search competitors are the report's.
  const business = [...(market?.rivals.map((rival) => rival.domain) ?? []), ...(a.competitors ?? [])];
  const write = writeCandidates({ ...base, ownRanked, rankedCounts: a.rankedCounts, marketRivals: business, brands });
  const planned = onePerSearch(write.candidates);

  const store = opportunityStore(), heldRows = await store.clusterable(a.siteId), held = heldRows.map(readOpportunity);
  // A row the committed week dated keeps its day: no re-check this pass empties it.
  const dated = new Set(heldRows.filter((row) => row.planned_for != null).map((row) => row.id));
  const drafted = await store.draftedOpportunityIds(a.siteId).catch(() => null);

  // A rival's own price is never a page about the rival alone; it gives way to the product against that rival.
  const rivalNames = rivalNamesOf({ report, market }), comparisons: { query: string; rival: string; inPlaceOf?: string }[] = [];
  const aRivalsPrice = (row: { family: Candidate["family"]; targetQuery: string | null }): boolean => {
    if (!isNewPage(row) || row.targetQuery === null) return false;
    const priced = rivalPriceOf(row.targetQuery, { own: named.own, ownSearched: ownSearched(market), rivals: rivalNames, language: locale.language });
    if (priced?.comparison != null) comparisons.push({ query: priced.comparison, rival: priced.rival });
    return priced !== null;
  };
  // A search that is only another company's name is navigational, never a topic, and one setting rivals against each other gives way.
  const ranked = topTenRowsOf(report), companies = [...named.rivals, ...(a.competitors ?? []).map(brandOf)];
  const aRivalsBrand = (query: string | null): boolean => query !== null && rivalBrandOnly(query, { market, own: named.own, rivals: companies, topTen: ranked.get(queryKey(query))?.rows });
  const setsRivals = (query: string | null): boolean => query !== null && SHAPES.versus.test(query.toLowerCase()) && aRivalsBrand(query);
  // Nor is a search nobody would type as it stands.
  const things = thingsOf({ report, market }), notASearch = (query: string | null): boolean => query !== null && malformedSearch(query, market?.rivals, things) !== null;
  const offMarket = offMarketOf(market), gone = new Map<string, Dismissal["by"]>();
  for (const row of held) {
    if (row.status !== "open") continue;
    const neverDrafted = drafted !== null && !drafted.has(row.id) && !isRetarget(row);
    const by = !dated.has(row.id) && aRivalsPrice(row) ? "rival_price" : offMarket(row) ? "off_market" : !neverDrafted ? null : setsRivals(row.targetQuery) ? "rivals_compared" : aRivalsBrand(row.targetQuery) ? "rival_brand" : notASearch(row.targetQuery) ? "not_a_search" : null;
    if (by !== null) gone.set(row.id, by);
  }

  // Final: what the customer stopped, in those words in any order or form, and what was judged not this business's. Any other may be judged again.
  const dismissed = (await store.dismissedSearches(a.siteId)).filter((row) => row.stopped || row.fit === 0);
  const wordsOf = (query: string | null) => clusterKey(query, []) ?? "";
  const refused = new Set(dismissed.map((row) => queryKey(row.query))), stoppedWords = new Set(dismissed.flatMap((row) => (row.stopped && wordsOf(row.query) !== "" ? [wordsOf(row.query)] : [])));
  let duplicate = 0;
  const mayPropose = (row: Pick<Candidate, "family" | "targetQuery">): boolean => {
    if (offMarket(row)) return false;
    if (!refused.has(queryKey(row.targetQuery ?? "")) && !stoppedWords.has(wordsOf(row.targetQuery))) return true;
    duplicate += 1;
    return false;
  };
  const ownNewPage = (row: Candidate): boolean => isNewPage(row) && namesOwnOnly(row.targetQuery ?? "", named);
  const mine = planned.filter((row) => !aRivalsPrice(row) && !aRivalsBrand(row.targetQuery) && !notASearch(row.targetQuery) && !ownNewPage(row) && mayPropose(row));

  // The searches the last judgement asked for, and the questions shown beside the free page.
  const [asks] = await opsEvents("topics_missing", { siteId: a.siteId }, { newest: true, limit: 1 }).catch(() => []);
  const written = [...new Set([...(asks?.read?.searches ?? []), ...(a.shown ?? []).flatMap((question) => phrase(question) ?? [])])];
  // What buyers were seen asking beside the site's searches, from this report's SERPs and the store, at 0¢.
  const seen = [...askedOfReport(report), ...(await store.askedBeside(a.siteId, ASKED_TOPICS.maxAgeDays).catch(() => []))], everyAsked = askedTopics(seen, at, Infinity);
  const ownBrand = new Set([...planned.filter(ownNewPage).flatMap((row) => row.targetQuery ?? []), ...written, ...everyAsked.map((topic) => topic.query)].filter((query) => namesOwnOnly(query, named)).map(queryKey)).size;
  const absorbed = held.flatMap((row) => row.absorbedQueries), taken = [...mine, ...held].flatMap((row) => row.targetQuery ?? []);
  // A question already held, absorbed or dismissed for good takes no place among the ones proposed.
  const known = new Set([...taken, ...absorbed, ...refused].map(queryKey));
  const asked = everyAsked.filter((topic) => !known.has(queryKey(topic.query)) && askedOnMarket(topic.query, named)).slice(0, ASKED_TOPICS.max);
  // Each search setting rivals against each other, held or seen, gives way to one comparison of the business with a rival no page or topic sets it against yet.
  const setAside = [...held.filter((row) => gone.has(row.id)), ...planned].flatMap((row) => row.targetQuery ?? []), marketSet = report.market.kind === "unmeasured" ? [] : report.market.value.suggestions;
  comparisons.push(...standInsFor([...new Set([...setAside, ...asked.map((topic) => topic.query), ...marketSet.map((row) => row.keyword)].filter(setsRivals).map(queryKey))], {
    report, market, own: named.own, language: locale.language,
    held: [...taken, ...absorbed, ...comparisons.map((one) => one.query), ...refused, ...(a.inventory ?? []).flatMap((page) => [page.title, page.h1, /\/compare\//.test(page.url) ? `${named.own[0]} vs ${page.url}` : page.url])],
  }));
  // An earlier healthy pass's answers, as this pass checks its health after deriving and its late answers land later still.
  const answers = await import("@/lib/scan/health-record").then(({ healthyPrompts }) => healthyPrompts(a.siteId)).catch(() => null);
  const searchRivals = report.rivals.kind === "measured" ? report.rivals.value.map((rival) => rival.domain) : [];
  const max = Math.max(0, TOPIC_JUDGE.gathered - mine.length);
  const gaps = competitorWins({ section: answers, competitors: [...business, ...searchRivals], ranked: a.rivalRows ?? new Map(), report, asked: everyAsked, taken: [...known], market, ...named, max });
  // One its own page already holds on the first page needs no second page.
  const offeredByGoogle = (a.onGoogle ?? []).filter((search) => search.impressions >= EARNING.offered.impressions && search.position > FIRST_PAGE_PLACES);
  const shown = offeredByGoogle.length === 0 ? [] : footprintRows({ report, market, readings: [], shown: offeredByGoogle }).filter((row) => row.from === "console" && row.onMarket && !row.branded);
  const topics = [...gaps, ...proposedTopics({ report, market, taken: [...known, ...gaps.map((gap) => gap.query)], ownRanked, max: max - gaps.length, comparisons, written, language: locale.language, asked, shown })];
  const sourceFor = (row: Pick<Candidate, "targetQuery" | "source">) => row.source ?? sourceOf(row.targetQuery ?? "", { brands, products: Object.keys(market?.demand?.brands ?? {}) });
  const classes = new Map<string, LedgerSource>(), writtenKeys = new Set(written.map(queryKey));
  const classed = (topic: Parameters<typeof ledgerSourceOf>[0], query: string | null): LedgerSource => {
    const key = queryKey(query ?? ""), source = ledgerSourceOf({ ...topic, written: writtenKeys.has(key) });
    classes.set(key, source);
    return source;
  };
  const offered = [...mine.map((row) => classed({ source: sourceFor(row) }, row.targetQuery)), ...topics.map((topic) => classed(topic, topic.query))];

  // The database keeps one open topic for the same words, so the first of them is the one written.
  const tokens = brandTokensOf(report), standing = held.filter((row) => !gone.has(row.id)), keys = new Set(standing.flatMap((row) => (row.status === "done" ? [] : (row.clusterKey ?? clusterKey(row.targetQuery, tokens) ?? []))));
  const searches = new Set(standing.flatMap((row) => [row.targetQuery ?? [], row.absorbedQueries].flat().map(queryKey)));
  const fresh = [...mine, ...topics.map((topic) => candidateFor(topic, { ...base, market, ownRanked })).filter(mayPropose)].flatMap((row) => {
    const key = clusterKey(row.targetQuery, tokens);
    if (searches.has(queryKey(row.targetQuery!)) || (key !== null && keys.has(key))) return (duplicate += 1), [];
    if (key !== null) keys.add(key);
    // A "vs" is typed by its own words, which an AI-answer gap's source does not say.
    const versus = SHAPES.versus.test(row.targetQuery!.toLowerCase()) ? sourceFor({ targetQuery: row.targetQuery }) : null;
    return [{ ...row, source: sourceFor(row), clusterKey: key, absorbedQueries: [], ...(versus === "product" ? { pageType: "product" as const } : versus === "category" ? { pageType: "answer" as const } : {}) }];
  });

  // Every search nobody has priced is, in one call, before the week is judged. What the market already holds a volume for takes that one.
  const waiting = standing.filter((row) => row.status === "open" && isNewPage(row) && measuredVolume(row.volume) === null), volumes = market?.demand?.searches ?? {};
  const unread = [...new Set([...waiting, ...fresh].filter((row) => unpriced(row) && !(volumes[queryKey(row.targetQuery!)]! > 0)).map((row) => queryKey(row.targetQuery!)))];
  const read = unread.length === 0 ? null : await keywordOverview(c, { keywords: unread, locale });
  const rows = new Map<string, KeywordVolumeRow>(read === null || read.kind === "unmeasured" ? [] : read.value.map((row) => [queryKey(row.keyword), row]));
  const priced = <T extends Pick<Opportunity, "targetQuery" | "volume" | "evidence" | "fitBand">>(row: T): T => {
    const key = queryKey(row.targetQuery ?? ""), stored = volumes[key] ?? 0, found = rows.get(key), searched = stored > 0 ? stored : (found?.searchVolume ?? 0);
    if (measuredVolume(row.volume) !== null || (row.evidence.family !== "write" && row.evidence.family !== "earn")) return row;
    if (searched <= 0) return read === null || read.kind === "unmeasured" || !unread.includes(key) ? row : { ...row, evidence: { ...row.evidence, priced: at } };
    const volume = measured(searched, stored > 0 ? new Date(market?.demand?.at ?? at) : at), evidence = { ...row.evidence, volume, ...trendRead(found?.trend, at) } as Evidence;
    return { ...row, volume, evidence, fitBand: measuredBand({ volume, evidence }, ownRanked, proven) };
  };
  for (const row of waiting) {
    const now = priced(row), volume = measuredVolume(now.volume);
    if (now === row) continue;
    if (volume === null) await store.setEvidence(row.id, now.evidence);
    // Where the site's proof could not be read no band can be set, so the volume waits with it.
    else if (report.proven != null) {
      if (now.fitBand !== null && now.fitBand !== row.fitBand) await store.setFitBand(row.id, now.fitBand);
      await store.setVolume(row.id, volume, now.evidence);
    }
  }

  const { created, duplicates } = await persist({ candidates: fresh.map(priced) });
  const lost = [...gone].map(([id, by]) => ({ id, query: held.find((row) => row.id === id)?.targetQuery ?? null, by }));
  for (const { id } of lost) await store.markDismissed(id);
  const { rejected } = write;
  return {
    created,
    assessed: write.assessed,
    rejected: { ...rejected, own_brand: rejected.own_brand + ownBrand, duplicate_open: rejected.duplicate_open + duplicates + duplicate },
    supply: supplyLedger({ offered, added: created.filter(isNewPage).map((row) => classes.get(queryKey(row.targetQuery ?? "")) ?? ledgerSourceOf(row)), rows: [...standing, ...created], dismissed: lost, ...(unread.length === 0 ? {} : { priced: read?.kind === "unmeasured" ? "unmeasured" : unread.length }) }),
  };
}
