// The derivation, end to end: derive deterministically, judge, persist; nothing after deriving adds a candidate.
// An empty `created` is a success with counts, never a throw: the counters tell "supply ran out" from "unreadable".
import { SHAPES } from "@/lib/locale/language";
import type { Locale } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import type { KnowledgeDigest } from "@/lib/site-profile/knowledge/read";
import { ASKED_TOPICS, HELD_ROWS_JUDGED, SAME_TOPIC_HINTS, SUBJECT, TOPIC_FIT, WEEK_RESEARCH } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { ownSearched } from "@/lib/market/infer/demand";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { offeringsOf } from "@/lib/market/questions/offerings";
import { malformedSearch } from "@/lib/market/questions/well-formed";
import { measured, type Measured } from "@/lib/measure/measured";
import { outcomeOf } from "@/lib/measure/partition";
import type { StoredReport } from "@/lib/scan/report";
import type { InventoryRow } from "@/lib/site-profile/types";
import type { RankedCounts } from "../winnability/counts";
import { pageTypeOf } from "../page-type";
import { addRejections, isRetarget, noRejections, type Evidence, type Opportunity, type RejectionCount } from "../types";
import type { Candidate } from "./candidate";
import { fixCandidates } from "./fix";
import { improveCandidates } from "./improve";
import { brandOf } from "@/lib/market/questions/select";
import { alikeTopics, apartOf, brandTokensOf, clusterKey, collapse, queryKey, topTenRowsOf, topTensOf, type Dismissal } from "../cluster";
import { livePagesOf, measuredBand, rebandFor } from "../readiness";
import { measuredVolume } from "../intent";
import { ownSizeOf, proofOf } from "../winnability/bars";
import { readOpportunity, type DismissedSearch } from "../row";
import { opportunityStore } from "../store";
import { workingVersions } from "../rank/kinds";
import { freedUnscored } from "../rank/points";
import { persist } from "./persist";
import { COMPARED, heldByOlder, judgeSameQuestion, liveAngle, liveAsk, neverCompared, pairAs as pairOf } from "./same-question";
import type { KnownContentGate } from "./known";
import { writeCandidates } from "./write";
import { judgeFit, type FitJudgement, type FitSearch } from "./fit";
import { showsDemand } from "@/lib/generate/standard";
import { askedOfReport, askedOnMarket, askedTopics, brandsOf, candidateFor, namesOwnOnly, phrase, productsNamed, proposedTopics, rivalBrandOnly, rivalNamesOf, rivalPriceOf, sourceOf, standInsFor, thingsOf } from "./topics";
import { writeBuyerSearches, writeKindSearches } from "./buyer-searches";
import { ledgerSourceOf, supplyLedger, writable, type LedgerSource, type SupplyLedger } from "./ledger";
import { keptAfterCollapse, topUpRecord, topUpTopics, type TopUpSource, type TopUpTopic } from "./top-up";
import { competitorWins } from "@/lib/market/competitor-wins";
import type { RankedRow } from "@/lib/vendors/dataforseo/types";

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
  /** The hosted destination's host, whose pages get no `fix_page`. */
  hostedHost?: string | null;
  /** The pages the crawl read, which Improve matches to the market's questions. */
  inventory?: readonly InventoryRow[];
  /** The net-new gate; absent converts and refuses nothing, rather than calling every topic new. */
  known?: KnownContentGate;
  /** The market fit is judged against; absent, fit reads the report's profile and only read searches are proposed. */
  market?: MarketConclusion | null;
  knowledge?: KnowledgeDigest | null;
  /** `sites.competitors`: still rivals an answer may cite where the report left them out. */
  competitors?: readonly string[];
  /** The weekly pass tops a short site up from what is stored (SPEC §7 *Pages left*); the deep pass and the evening never do. */
  topUp?: boolean;
  /** The held rows the commit refuses as a live page's twin, which supply does not count, with those pages' searches. */
  liveTwins?: ReadonlyMap<string, readonly string[]>;
  /** Each competitor's ranked rows as its sizing cached them; absent reads as none read. */
  rivalRows?: ReadonlyMap<string, readonly RankedRow[]>;
  /** The customer questions shown beside the free page the site was bought from; absent, it has none. */
  shown?: readonly string[];
}

export interface DeriveOutcome {
  created: Opportunity[];
  /** Targets looked at, whether or not they became opportunities. */
  assessed: number;
  rejected: RejectionCount;
  supply: SupplyLedger;
}

/** Why a row a page of the site covers has no fit: none was bought. */
const COVERED = "covered";

/** One page per search: handed candidates in precedence (Improve, Write), keeps the first for each search. Pure. */
export function onePerSearch(ordered: readonly Candidate[]): Candidate[] {
  const seen = new Set<string>();
  return ordered.filter((candidate) => {
    const key = candidate.targetQuery?.trim().toLowerCase() ?? "";
    return key === "" || (!seen.has(key) && seen.add(key).size > 0);
  });
}

export async function deriveOpportunities(c: CostContext, a: DeriveInput): Promise<DeriveOutcome> {
  const ownRanked = ownSizeOf(a.ownRanked, proofOf(a.report));
  const base = { siteId: a.siteId, scanId: a.scanId, report: a.report };

  const market = a.market ?? null;
  const locale = a.locale ?? (await siteLocale(a.siteId));
  const named = brandsOf({ report: a.report, market });
  // The business competitors in force; the search competitors are the report's.
  const business = [...(market?.rivals.map((rival) => rival.domain) ?? []), ...(a.competitors ?? [])];
  const brands = [...named.own, ...named.rivals];
  const write = writeCandidates({ ...base, ownRanked, rankedCounts: a.rankedCounts, marketRivals: business, brands });
  const improve = improveCandidates({ ...base, ownRanked, rankedCounts: a.rankedCounts, inventory: a.inventory ?? [] });
  const fix = fixCandidates({ ...base, hostedHost: a.hostedHost ?? null });

  const rejected = [write, improve, fix].map((result) => result.rejected).reduce(addRejections, noRejections());
  const assessed = write.assessed + improve.assessed + fix.assessed;

  // One page per search, then net-new.
  const planned = onePerSearch([...improve.candidates, ...write.candidates]);
  const store = opportunityStore();
  const heldRows = await store.clusterable(a.siteId);
  const held = heldRows.map(readOpportunity);
  // A row the committed week dated keeps its day: no re-check this pass empties it.
  const dated = new Set(heldRows.filter((row) => row.planned_for != null).map((row) => row.id));

  const isNewPage = (row: { family: Opportunity["family"] }) => row.family === "write" || row.family === "earn";
  // A rival's own price is never a page about the rival alone; it gives way to the product against that rival.
  const rivalNames = rivalNamesOf({ report: a.report, market });
  const comparisons: { query: string; rival: string; inPlaceOf?: string }[] = [];
  const aRivalsPrice = (row: { family: Candidate["family"]; targetQuery: string | null }): boolean => {
    if (!isNewPage(row) || row.targetQuery === null) return false;
    const priced = rivalPriceOf(row.targetQuery, { own: named.own, ownSearched: ownSearched(market), rivals: rivalNames, language: locale.language });
    if (priced === null) return false;
    if (priced.comparison !== null) comparisons.push({ query: priced.comparison, rival: priced.rival });
    return true;
  };
  const drafted = await store.draftedOpportunityIds(a.siteId).catch(() => null);
  // A search that is only another company's name is navigational, never a topic, and one setting rivals against each other gives way.
  const ranked = topTenRowsOf(a.report), companies = [...named.rivals, ...(a.competitors ?? []).map(brandOf)];
  const aRivalsBrand = (row: { targetQuery: string | null }): boolean =>
    row.targetQuery !== null && rivalBrandOnly(row.targetQuery, { market, own: named.own, rivals: companies, topTen: ranked.get(queryKey(row.targetQuery))?.rows });
  const setsRivals = (query: string | null): boolean => query !== null && SHAPES.versus.test(query.toLowerCase()) && aRivalsBrand({ targetQuery: query });
  // Nor is a search nobody would type as it stands.
  const things = thingsOf({ report: a.report, market });
  const notASearch = (row: { targetQuery: string | null }): boolean =>
    row.targetQuery !== null && malformedSearch(row.targetQuery, market?.rivals, things) !== null;
  const gone = new Map<string, Dismissal["by"]>();
  for (const row of held) {
    if (row.status !== "open") continue;
    const neverDrafted = drafted !== null && !drafted.has(row.id) && !isRetarget(row);
    const by = !dated.has(row.id) && aRivalsPrice(row) ? "rival_price" : !neverDrafted ? null : setsRivals(row.targetQuery) ? "rivals_compared" : aRivalsBrand(row) ? "rival_brand" : notASearch(row) ? "not_a_search" : null;
    if (by !== null) gone.set(row.id, by);
  }
  const liveRead = store.liveOpportunityIds === undefined ? new Map<string, Date>() : await store.liveOpportunityIds(a.siteId).catch(() => null);
  const firstLive = liveRead ?? new Map<string, Date>();
  // A dismissal is final for a customer's stop, a search off the business and one a page of the site took in; any other is
  // judged again. A merged one is followed to where its merges end, through every row on the same search: it is gone only
  // where a pass dismissed the last for its words, and one no ledger or no live page could be read for stays as it is.
  const everDismissed = await store.dismissedSearches(a.siteId).catch(() => []);
  const searchOf = new Map([...everDismissed.map((row) => [row.id, row.query] as const).reverse(), ...held.map((row) => [row.id, row.targetQuery ?? ""] as const)]);
  const ends = new Map<string, "page" | "open" | "gone">();
  const endOf = (into: string | null | undefined): "page" | "open" | "gone" => {
    if (into == null || liveRead === null || firstLive.has(into)) return "page";
    const search = queryKey(searchOf.get(into) ?? into), known = ends.get(search);
    if (known !== undefined) return known;
    // Merges that lead back to themselves end nowhere, so nothing says the topic is gone.
    ends.set(search, "page");
    const on = held.filter((row) => row.id === into || [row.targetQuery, ...row.absorbedQueries].some((query) => query !== null && queryKey(query) === search));
    const past = on.length > 0 ? [] : everDismissed.filter((row) => queryKey(row.query) === search).map((row) => (row.stopped ? "page" : row.recorded === true ? "gone" : endOf(row.merged?.into)));
    const end = on.some((row) => row.status !== "open" || firstLive.has(row.id)) || past.includes("page") ? "page" : on.length > 0 || past.includes("open") ? "open" : past.length > 0 ? "gone" : "page";
    ends.set(search, end);
    return end;
  };
  const orphaned = (row: DismissedSearch) => !row.stopped && row.fit !== 0 && row.merged !== undefined && endOf(row.merged.into) === "gone";
  const judgedAgain = (row: DismissedSearch) => row.fit !== 0 && (row.recorded === true || (row.merged !== undefined && row.merged.by !== "key" && endOf(row.merged.into) === "open"));
  const dismissed = everDismissed.filter((row) => row.stopped || !(orphaned(row) || judgedAgain(row)));
  // A stop is on the topic, so the same words in another order or form are stopped with it; two brands never are one.
  const wordsOf = (query: string | null) => clusterKey(query, []);
  const stoppedWords = new Set(dismissed.flatMap((row) => (row.stopped ? (wordsOf(row.query) ?? []) : [])));
  const refused = (candidate: Pick<Candidate, "targetQuery" | "volume">) => dismissedUnchanged(candidate, dismissed) || stoppedWords.has(wordsOf(candidate.targetQuery) ?? "");
  // The questions the customer stopped, by search, which the same-question judgement is shown; one a page still answers is that page's.
  const stops = new Map(everDismissed.flatMap((row) => (row.topic === undefined || held.some((one) => one.status !== "open" && queryKey(one.targetQuery ?? "") === queryKey(row.query)) ? [] : [[queryKey(row.query), { id: row.id, ...row.topic }] as const])));
  let stillDismissed = 0;
  const notDismissed = (candidate: Pick<Candidate, "targetQuery" | "volume">): boolean => {
    if (!refused(candidate)) return true;
    stillDismissed += 1;
    return false;
  };
  const ownNewPage = (candidate: Candidate): boolean => isNewPage(candidate) && namesOwnOnly(candidate.targetQuery ?? "", named);
  const mine = planned.filter((candidate) => !aRivalsPrice(candidate) && !aRivalsBrand(candidate) && !notASearch(candidate) && !ownNewPage(candidate) && notDismissed(candidate));
  // A search a page of the site ranks for is taken, and no update of that page is planned (SPEC §7).
  const derived: Candidate[] = [...mine.filter((candidate) => candidate.family !== "improve"), ...fix.candidates];

  const openOf = (rows: typeof held) => rows.filter((row) => row.status === "open" && row.family !== "fix" && row.targetQuery !== null && row.unreadyReason !== "destination_cannot_address");
  // Every unscored row is judged, as it is held until it is; up to the cap, one a judgement freed is, then a new page judged without a passage again.
  // One readiness holds as covered is judged only once it no longer is.
  const unjudgedOf = (open: typeof held) => [
    ...open.filter((row) => (row.businessFit ?? null) === null && !freedUnscored(row)),
    ...[...open.filter(freedUnscored), ...open.filter((row) => isNewPage(row) && (row.businessFit ?? 0) >= TOPIC_FIT.gate && !("fitFact" in row.evidence))].slice(0, HELD_ROWS_JUDGED),
  ];
  // One fit judgement a pass, over derived, proposed and unjudged open rows; stored on the row.
  const judgedHere = derived.filter((candidate) => candidate.family !== "fix" && candidate.targetQuery !== null);
  // What the site's pages answer first, then what its open topics will.
  const answered = [...held.filter((row) => row.status !== "open"), ...held.filter((row) => row.status === "open")].flatMap((row) => row.targetQuery ?? []);
  const asking = { market, knowledge: a.knowledge ?? null, sells: a.report.market.kind === "unmeasured" ? [] : offeringsOf(a.report.market.value.profile).map((line) => line.name), covered: [...(a.inventory ?? []).map((page) => page.title), ...answered], brands, locale };
  const wrote = await writeBuyerSearches(c, asking);
  const ofKinds = await writeKindSearches(c, { ...asking, asked: (await store.kindsAsked?.(a.siteId).catch(() => [])) ?? [] });
  // A top topic whose merge target is gone is proposed again: no page is coming that answers it.
  const returning = everDismissed.filter((row) => orphaned(row) && (row.fit ?? 0) >= TOPIC_FIT.top).map((row) => queryKey(row.query));
  // Past the room kept for held rows the fit limit grows, so a question more could buy a second call.
  const shown = unjudgedOf(openOf(held.filter((row) => !gone.has(row.id)))).length > HELD_ROWS_JUDGED ? [] : (a.shown ?? []);
  const written = [...new Set([...returning, ...wrote, ...ofKinds.searches, ...shown.flatMap((question) => phrase(question) ?? [])])];
  // SPEC §6: what buyers were seen asking beside the site's searches, from this report's SERPs and the store, at 0¢.
  const stored = await store.askedBeside(a.siteId, ASKED_TOPICS.maxAgeDays).catch(() => []);
  const seen = [...askedOfReport(a.report), ...stored];
  const everyAsked = askedTopics(seen, a.report.verdict.measuredAt, Infinity);
  const ownSearches = [...planned.filter(ownNewPage).flatMap((row) => row.targetQuery ?? []), ...written, ...everyAsked.map((topic) => topic.query)];
  const ownBrand = new Set(ownSearches.filter((query) => namesOwnOnly(query, named)).map(queryKey)).size;
  const taken = [...mine, ...held].flatMap((row) => row.targetQuery ?? []);
  // A question already held, absorbed or dismissed for good takes no place among the ones proposed.
  const known = new Set([...taken, ...held.flatMap((row) => row.absorbedQueries), ...dismissed.map((row) => row.query)].map(queryKey));
  const asked = everyAsked.filter((topic) => !known.has(queryKey(topic.query)) && askedOnMarket(topic.query, named)).slice(0, ASKED_TOPICS.max);
  // Each search setting rivals against each other, held or seen, gives way to one comparison of the business with a rival no page or topic sets it against yet.
  const setAside = [...held.filter((row) => gone.has(row.id)), ...planned].flatMap((row) => row.targetQuery ?? []), marketSet = a.report.market.kind === "unmeasured" ? [] : a.report.market.value.suggestions;
  comparisons.push(...standInsFor([...new Set([...setAside, ...asked.map((topic) => topic.query), ...marketSet.map((row) => row.keyword)].filter(setsRivals).map(queryKey))], {
    report: a.report, market, own: named.own, language: locale.language,
    held: [...taken, ...held.flatMap((row) => row.absorbedQueries), ...comparisons.map((one) => one.query), ...dismissed.map((row) => row.query), ...(a.inventory ?? []).flatMap((page) => [page.title, page.h1, /\/compare\//.test(page.url) ? `${named.own[0]} vs ${page.url}` : page.url])],
  }));
  const room = Math.max(0, TOPIC_FIT.maxCandidates - judgedHere.length - HELD_ROWS_JUDGED);
  const searchRivals = a.report.rivals.kind === "measured" ? a.report.rivals.value.map((rival) => rival.domain) : [];
  // SPEC §6: an earlier healthy pass's answers, as this pass checks its health after deriving and its late answers land later still.
  const answers = await import("@/lib/scan/health-record").then(({ healthyPrompts }) => healthyPrompts(a.siteId)).catch(() => null);
  const have = held.filter((row) => !gone.has(row.id) && !a.liveTwins?.has(row.id) && writable(row)).length;
  const topUp = a.topUp === true ? topUpRecord(have) : undefined;
  const takenKeys = new Set(taken.map(queryKey));
  const gaps = competitorWins({ section: answers, competitors: [...business, ...searchRivals], ranked: a.rivalRows ?? new Map(), report: a.report, asked: everyAsked, taken: [...takenKeys], market, ...named, max: room });
  const ownSources = [...gaps, ...proposedTopics({
    report: a.report,
    market,
    taken: [...takenKeys, ...gaps.map((gap) => gap.query)],
    ownRanked,
    max: room - gaps.length,
    comparisons,
    written,
    ofKinds: ofKinds.searches,
    language: locale.language,
    asked,
  })];
  // Never judged again where a row on the search was dismissed, and is dropped before the top-up is sized, so a dead offer takes no room.
  const ownLive = ownSources.filter((topic) => notDismissed({ targetQuery: topic.query, volume: topic.volume === null ? null : measured(topic.volume, a.report.verdict.measuredAt) }));
  // One URL per question: two searches are one topic where their stored top tens share four addresses or the judgement says so.
  const standing = held.filter((row) => !gone.has(row.id));
  const topTens = new Map([...(await store.topTens([...new Set(standing.map((row) => row.scanId))])), ...topTensOf(a.report)]);
  // The top-up tops up: it takes the room the pass's own live sources leave, never theirs.
  const topping: TopUpTopic[] = topUp === undefined ? [] : topUpTopics({ record: topUp, report: a.report, market, ownRanked, ...named, written, asked: everyAsked, taken: [...takenKeys, ...ownSources.map((topic) => topic.query)], held: standing, topTens, max: room - ownLive.length, dismissed: (query, volume) => refused({ targetQuery: query, volume: measured(volume, a.report.verdict.measuredAt) }) });
  const toppedUp = new Set<unknown>(topping);
  const proposing = [...topping, ...ownSources];
  // The top-up checked its own offers with the same predicate.
  const proposals = [...topping, ...ownLive];

  // An open row written down unmeasured takes the volume this pass read and its band; both wait where the site's proof could not be read, as only a first volume sets the band.
  const readVolumes = market?.demand?.searches ?? {};
  const readAt = new Date(market?.demand?.at ?? a.report.verdict.measuredAt);
  const existing: typeof held = [];
  for (const row of held) {
    if (gone.has(row.id)) continue;
    const read = row.targetQuery === null ? 0 : (readVolumes[queryKey(row.targetQuery)] ?? 0);
    const unmeasured = row.status === "open" && row.evidence.family === "write" && row.volume !== null && row.volume.kind === "unmeasured";
    if (!unmeasured || row.evidence.family !== "write" || read <= 0 || a.report.proven == null) {
      existing.push(row);
      continue;
    }
    const volume = measured(read, readAt);
    const evidence = { ...row.evidence, volume };
    const fitBand = measuredBand({ volume, evidence }, ownRanked, proofOf(a.report));
    // The band first: a row whose volume is stored is not read again, so a failure between the two writes is retried.
    if (fitBand !== row.fitBand) await store.setFitBand(row.id, fitBand);
    await store.setVolume(row.id, read, evidence);
    existing.push({ ...row, volume, evidence, fitBand });
  }

  const open = openOf(existing);
  const unjudged = unjudgedOf(open);
  const sourceFor = (row: { targetQuery: string | null; source?: Candidate["source"] }) =>
    row.source ?? sourceOf(row.targetQuery ?? "", { brands, products: Object.keys(market?.demand?.brands ?? {}) });
  const writtenKeys = new Set(written.map(queryKey));
  const classOf = new Map<string, LedgerSource>();
  const classed = (topic: Parameters<typeof ledgerSourceOf>[0] & { query: string }): LedgerSource => {
    const source = ledgerSourceOf({ ...topic, written: writtenKeys.has(queryKey(topic.query)) });
    classOf.set(queryKey(topic.query), source);
    return source;
  };
  const derivedPages = judgedHere.filter(isNewPage);
  const derivedClasses = derivedPages.map((candidate) => classed({ query: candidate.targetQuery!, source: sourceFor(candidate) }));
  const offeredClasses = proposing.map(classed);
  // What already ranks for each search, from its stored top ten at 0¢: an angle promises what these titles do not.
  const ranks = (query: string): string[] => (ranked.get(queryKey(query))?.rows ?? []).slice(0, 5).map((row) => row.title);
  // A topic a page of the site covers is held by readiness whatever its fit, so neither its fit nor its title is bought.
  const covers = async (candidate: Candidate): Promise<boolean> => isNewPage(candidate) && (await a.known?.held(candidate)) === true;
  const coveredHere = new Set<unknown>();
  for (const candidate of judgedHere) if (await covers(candidate)) coveredHere.add(candidate);
  for (const topic of proposals) {
    const candidate = candidateFor(topic, { ...base, market, ownRanked });
    if (candidate !== null && (await covers(candidate))) coveredHere.add(topic);
  }
  const searches: FitSearch[] = [
    ...judgedHere.map((candidate) => ({ query: candidate.targetQuery!, source: sourceFor(candidate), update: !isNewPage(candidate), seen: true })),
    ...unjudged.map((row) => ({ query: row.targetQuery!, source: sourceFor(row), update: !isNewPage(row), seen: row.volume?.kind === "measured" || (row.evidence.family === "write" && row.evidence.askedBeside !== undefined) || (row.planReason?.research != null && showsDemand(row.planReason.research)) })),
    ...proposals.map((topic) => ({ query: topic.query, source: topic.source, seen: topic.volume !== null || topic.asked !== undefined })),
  ].map((search) => ({ ...search, ranks: ranks(search.query) }));
  // The searches sent, by their place in `searches`, which every read below indexes.
  const sent = [...judgedHere, ...unjudged, ...proposals].flatMap((one, index) => (coveredHere.has(one) ? [] : [index]));
  // The order counts pages by subject and learns from those that work, so the working pages, the recent ones and the open rows no pass named one for are named here, once.
  const working = new Set(workingVersions(await Promise.resolve().then(() => store.judgedVersions(a.siteId)).catch(() => [])).map((version) => version.opportunityId));
  const recent = new Set((await store.draftedPages(a.siteId, SUBJECT.recentPages).catch(() => [])).map((page) => page.row.id));
  const unnamed = existing.filter((row) => row.targetQuery !== null && row.evidence.subject === undefined && (working.has(row.id) || recent.has(row.id) || (open.includes(row) && !unjudged.includes(row) && (row.businessFit ?? 0) >= TOPIC_FIT.gate)))
    .sort((x, y) => Number(working.has(y.id)) - Number(working.has(x.id)) || Number(recent.has(y.id)) - Number(recent.has(x.id))).slice(0, SUBJECT.namedRows);
  const judgement = await judgeFit(c, {
    searches: sent.map((index) => searches[index]!),
    market,
    profile: a.report.market.kind === "unmeasured" ? null : a.report.market.value.profile,
    domain: a.report.domain,
    knowledge: a.knowledge ?? null,
    locale,
    // A changed market leaves every open topic to score again: those past the room kept for held rows never take a new topic's place.
    max: TOPIC_FIT.maxCandidates + Math.max(0, unjudged.length - HELD_ROWS_JUDGED),
    others: unnamed.map((row) => row.targetQuery!),
    needs: a.report.market.kind === "unmeasured" ? [] : a.report.market.value.needs,
    named: [...new Set([...held, ...stops.values()].flatMap((row) => row.evidence.subject ?? []))],
  });

  const fits = new Map([...judgement.fits].map(([at, judged]) => [sent[at]!, judged]));
  const whyUnscored = new Map([
    ...searches.flatMap((search, index) => (sent.includes(index) ? [] : [[queryKey(search.query), COVERED] as const])),
    ...[...judgement.unscored].map(([at, why]) => [queryKey(searches[sent[at]!]!.query), why] as const),
  ]);
  const angle = new Map<Candidate, string>();
  const scored = derived.map((candidate) => {
    if (candidate.family === "fix" || candidate.targetQuery === null) return candidate;
    // The source is the search's own, judged or not.
    const sourced = { ...candidate, source: sourceFor(candidate) };
    const judged = fits.get(judgedHere.indexOf(candidate));
    if (judged === undefined) return sourced;
    const withFit = withFact({ ...sourced, businessFit: judged.fit }, judged);
    if (judged.title !== null) angle.set(withFit, judged.title);
    return withFit;
  });
  // What this pass reads of a held row is stored, and stands for the row in the merge below.
  const keep = async (row: Opportunity, change: Partial<Opportunity> & { evidence: Evidence }) => {
    if (change.evidence !== row.evidence) await store.setEvidence(row.id, change.evidence);
    const at = existing.findIndex((one) => one.id === row.id);
    existing[at] = { ...existing[at]!, ...change };
  };
  for (const [index, subject] of judgement.others) await keep(unnamed[index]!, { evidence: { ...unnamed[index]!.evidence, subject } });
  for (const [index, row] of unjudged.entries()) {
    const judged = fits.get(judgedHere.length + index);
    if (judged === undefined) {
      if ((row.businessFit ?? null) === null) await store.setEvidence(row.id, withWhy(row, whyUnscored).evidence);
      continue;
    }
    const source = sourceFor(row);
    await store.setBusinessFit(row.id, judged.fit, source, pageTypeOf({ ...row, source }));
    await keep(row, { businessFit: judged.fit, evidence: isNewPage(row) || row.evidence.unscored !== undefined || judged.subject !== undefined ? withFact(row, judged).evidence : row.evidence });
  }
  // Fit ranks a proposal and gates only what the business does not sell; one the fit call left unanswered is kept unscored for the next pass.
  const proposed: Candidate[] = [];
  // A top-up search is measured, so it is written at the gate, or unscored where the fit call gave none, up to the rows the week lacks.
  let lacking = WEEK_RESEARCH.rowsMax - have;
  const addedUp = new Map<string, TopUpSource>();
  for (const [index, topic] of proposals.entries()) {
    const judged = fits.get(judgedHere.length + unjudged.length + index);
    if (toppedUp.has(topic) && topUp !== undefined) {
      const source = (topic as TopUpTopic).topUp;
      if (judged !== undefined && judged.fit < TOPIC_FIT.gate) topUp.lost.low_fit += 1;
      else if (lacking <= 0) topUp.lost.not_needed += 1;
      else {
        const candidate = candidateFor(topic, { ...base, market, ownRanked });
        if (candidate === null) { topUp.lost.no_candidate += 1; continue; }
        proposed.push(judged === undefined ? { ...candidate, businessFit: null } : withFact({ ...candidate, businessFit: judged.fit, title: judged.title }, judged));
        addedUp.set(queryKey(candidate.targetQuery ?? ""), source);
        // A topic near a live page waits for the judgement, so it fills none of the rows the week lacks.
        if ((await a.known?.held(candidate)) !== true) lacking -= 1;
      }
      continue;
    }
    if (judged !== undefined && judged.fit < TOPIC_FIT.gate) continue;
    const candidate = candidateFor(topic, { ...base, market, ownRanked });
    if (candidate !== null) proposed.push(judged === undefined ? { ...candidate, businessFit: null } : withFact({ ...candidate, businessFit: judged.fit, title: judged.title }, judged));
  }
  // The title is the page's angle for this buyer, as the fit judgement worded it against the market, not the keyword.
  const labelled: Candidate[] = [...scored.map((candidate) => (angle.has(candidate) && candidate.family !== "improve" ? { ...candidate, title: angle.get(candidate)! } : candidate)), ...proposed];

  // One survivor per parent topic over held rows and this pass's.
  // `today` re-bands held rows only where this pass measured the footprint; an unmeasured one would read as 0.
  const brandTokens = brandTokensOf(a.report);
  const measuredOwnRanked = outcomeOf(a.ownRanked).read ? ownRanked : null;

  // Each live page's search is asked once, by when it first went live (SPEC §6 *One URL per question*).
  // By search, the newest row last: the row a live page's newest version was written for.
  const liveOf = new Map(existing.flatMap((row) => (firstLive.has(row.id) && row.targetQuery !== null ? [[queryKey(row.targetQuery), row] as const] : [])));
  const ask = liveAsk(new Map([...liveOf].map(([search, row]) => [search, firstLive.get(row.id)!])), await store.latestCompletedScanAt(a.siteId, a.scanId).catch(() => undefined), a.report.verdict.measuredAt);
  // Held open rows are judged too, against each other and every topic with a page behind it, published ones included.
  const isLive = (row: Opportunity) => row.status === "done" || firstLive.has(row.id);
  const livePages = await livePagesOf(a.siteId), pages = new Map((livePages ?? []).map((page) => [queryKey(page.row.targetQuery ?? ""), page] as const));
  const judging = {
    live: new Set(existing.filter(isLive).map((row) => queryKey(row.targetQuery ?? ""))),
    topics: existing.flatMap((row) => row.targetQuery ?? []),
    buyer: market?.buyer,
    angles: new Map([...existing, ...labelled].flatMap((row) => {
      const search = queryKey(row.targetQuery ?? ""), title = pages.get(search)?.title || row.title;
      return search === "" || title == null ? [] : [[search, title] as const];
    })),
  };
  // A pair a pass asked is asked again only once either changes, its search, title or live page, or the judgement does.
  const stands = (search: string) => ({ search, title: judging.angles.get(search), url: pages.get(search)?.url });
  const pairAs = (x: string, y: string) => pairOf(stands(x), stands(y));
  const settled = new Map<string, boolean>();
  for (const row of [...labelled, ...existing]) for (const [other, one] of Object.entries(row.evidence.judged ?? {})) {
    const as = pairAs(queryKey(row.targetQuery ?? ""), other);
    // Where the live pages cannot be read, what changed is unknown and the stored answer stands.
    if (livePages === null || one.as === as) settled.set(as, one.same);
  }
  // A topic held or refused for a page near it, or once judged one question with a live page, is asked whether that page
  // would answer it, up to the cap: our own pages first, then the best fit and the most searched. One answered by such a page waits on it and
  // takes no place, and a pair the judgement left out is asked again only in the room the new ones leave.
  const near: { search: string; page: string; key: number[] }[] = [];
  for (const row of existing.filter((one) => one.status === "open" && isNewPage(one) && (one.unreadyReason === "destination_cannot_address" || a.liveTwins?.has(one.id) === true) && (one.businessFit ?? TOPIC_FIT.gate) >= TOPIC_FIT.gate)) {
    const search = queryKey(row.targetQuery ?? ""), by = [...new Set([...(a.liveTwins?.get(row.id) ?? []), ...((await a.known?.near(row)) ?? []), ...Object.keys(row.evidence.judged ?? {}).filter((page) => pages.has(page))])].filter((page) => page !== search && row.evidence.uncovered?.includes(page) !== true);
    if (!by.some((page) => settled.get(pairAs(search, page)) === true)) near.push(...by.map((page) => ({ search, page, key: [Number(!settled.has(pairAs(search, page))), Number(judging.live.has(page)), row.businessFit ?? 2, measuredVolume(row.volume) ?? 0] })));
  }
  near.sort((x, y) => y.key[0]! - x.key[0]! || y.key[1]! - x.key[1]! || y.key[2]! - x.key[2]! || y.key[3]! - x.key[3]!);
  const alike = new Map<string, string[]>(), left = () => Math.max(0, SAME_TOPIC_HINTS - [...alike.values()].flat().length);
  const hint = (search: string, others: readonly string[]) => alike.set(search, [...new Set([...(alike.get(search) ?? []), ...others])]);
  const askNear = (asked: typeof near) => {
    for (const { search, page } of asked.slice(0, left())) {
      hint(search, [page]);
      if (!judging.live.has(page)) judging.topics.push(page);
      judging.live.add(page);
    }
  };
  askNear(near.filter((one) => one.key[0] === 1));
  for (const pair of alikeTopics([...labelled, ...existing].filter(isNewPage), topTens, { max: left(), live: judging.live, wordsOf: (query) => (market === null ? null : clusterKey(query, brandTokens, market)), settled: (x, y) => settled.has(pairAs(x, y)) })) hint(...pair);
  askNear(near.filter((one) => one.key[0] === 0));
  const { same: judgedSame, apart: judgedApart, both, stops: judgedStops, read: pairsRead } = await judgeSameQuestion(c, {
    ...judging,
    topics: [...judging.topics, ...stops.keys()],
    angles: new Map([...[...stops].flatMap(([search, { title }]) => (title === null ? [] : [[search, title] as const])), ...[...judging.angles].map(([search, title]) => [search, pages.has(search) ? liveAngle(title, pages.get(search)!.markdown) : title] as const)]),
    stopped: new Set(stops.keys()),
    alike,
    searches: [
      ...labelled.filter(isNewPage).flatMap((candidate) => candidate.targetQuery ?? []),
      ...existing.filter((row) => row.status === "open" && isNewPage(row)).flatMap((row) => row.targetQuery ?? []),
      ...ask.searches,
    ],
  });
  // Each pair asked, by its topic: an answer says apart, one page for both, or leaves the pair out; no answer stores nothing.
  const replies = [...alike].flatMap(([x, others]) => (!pairsRead.has(x) ? [] : others).map((y) => {
    const [topic, other] = judging.live.has(x) && !judging.live.has(y) ? [y, x] : [x, y];
    return { topic, other, apart: judgedApart.get(x)?.includes(y) === true || judgedApart.get(y)?.includes(x) === true, same: both.get(x)?.includes(y) === true };
  }));
  // Two searches that name different products are never one question, whatever the judgement says.
  const products = (query: string): string => productsNamed(query, { market, rivals: named.rivals });
  // A pair already judged apart is never asked, so an answer that names it all the same is not one.
  const parted = new Set([...labelled, ...existing, ...stops.values()].flatMap((row) => apartOf(row).flatMap((q) => [`${queryKey(row.targetQuery ?? "")}\n${q}`, `${q}\n${queryKey(row.targetQuery ?? "")}`])));
  const mayJoin = (search: string, sameAs: string) => !parted.has(`${search}\n${sameAs}`) && products(search) === products(sameAs);
  const readSame = [...judgedSame].filter(([search, sameAs]) => mayJoin(search, sameAs));
  // A live page of ours judged one question with a topic counts whatever their words, named from either side.
  for (const pair of readSame) {
    const [topic, other] = pages.has(pair[0]) ? [pair[1], pair[0]] : pair;
    if (pages.has(other) && !pages.has(topic) && !replies.some((one) => one.topic === topic && one.other === other)) replies.push({ topic, other, apart: false, same: true });
  }
  const withApart = <T extends Pick<Opportunity, "targetQuery" | "evidence">>(row: T): T => {
    const search = queryKey(row.targetQuery ?? ""), mine = replies.filter((one) => one.topic === search && (livePages !== null || row.evidence.judged?.[one.other] === undefined));
    if (mine.length === 0) return row;
    // A live page only an older judgement named, and this one left out, frees the topic as "apart" does.
    const older = heldByOlder(row), frees = (one: (typeof mine)[number]) => one.apart || (!one.same && pages.has(one.other) && older.includes(one.other));
    const { apart = [], uncovered = [], judged = {}, ...evidence } = row.evidence, of = (live: boolean, had: readonly string[]) => [...new Set([...had, ...mine.filter((one) => frees(one) && judging.live.has(one.other) === live).map((one) => one.other)])];
    // What the pair's change outdated goes once its page is gone; a live page's holds the topic until it is asked again.
    const rest = { ...Object.fromEntries(Object.entries(judged).filter(([other, one]) => (livePages === null || pages.has(other) || one.as === pairAs(search, other)) && !mine.some((asked) => asked.other === other))), ...Object.fromEntries(mine.filter((one) => !frees(one)).map((one) => [one.other, { same: one.same, as: pairAs(search, one.other) }])) };
    const stored = { apart: of(false, apart), uncovered: of(true, uncovered) };
    return { ...row, evidence: { ...evidence, ...(stored.apart.length > 0 ? { apart: stored.apart } : {}), ...(stored.uncovered.length > 0 ? { uncovered: stored.uncovered } : {}), ...(Object.keys(rest).length > 0 ? { judged: rest } : {}) } as Evidence };
  };
  // A topic this pass read is not asked about again on its day.
  const withRead = <T extends Pick<Opportunity, "family" | "targetQuery" | "evidence">>(row: T): T =>
    neverCompared(row) && pairsRead.has(queryKey(row.targetQuery ?? "")) ? { ...row, evidence: { ...row.evidence, ...COMPARED } } : row;
  for (const row of [...existing]) {
    const judged = withApart(row.status === "open" ? withRead(row) : row);
    if (judged !== row) await keep(row, { evidence: judged.evidence });
  }
  // Nor are two topics the fit call read as different subjects, as a list that long pairs a problem with a service; a live page's pair stands.
  const subjects = new Map([...stops.values(), ...labelled, ...existing].flatMap((row) => (row.targetQuery === null || row.evidence.subject === undefined ? [] : [[queryKey(row.targetQuery), row.evidence.subject] as const])));
  const oneSubject = (x: string, y: string, [a, b] = [subjects.get(x), subjects.get(y)]) => a === undefined || b === undefined || a === b || judging.live.has(x) || judging.live.has(y);
  const sameQuestion = new Map(readSame.filter(([search, sameAs]) => oneSubject(search, sameAs)));

  // A topic let back in only to be judged against the one it joined stays dismissed where that judgement gave no answer.
  const unread = new Set(everDismissed.flatMap((row) => (row.merged !== undefined && !pairsRead.has(queryKey(row.query)) && judgedAgain(row) ? [queryKey(row.query)] : [])));
  // One judged to ask what the customer stopped goes with that stop, recorded so no later pass asks again.
  const stopOf = (row: Pick<Opportunity, "family" | "targetQuery">, search = queryKey(row.targetQuery ?? "")) =>
    isNewPage(row) ? (stops.get(search) ?? stops.get(judgedStops.get(search)?.find((stop) => mayJoin(search, stop) && oneSubject(search, stop)) ?? "")) : undefined;
  // So does the open topic a pass had judged one question with it and merged it into before the stop.
  const tookIn = new Map(everDismissed.flatMap((row) => (row.topic !== undefined && row.merged?.by === "same_question" && row.merged.into !== null ? [[row.merged.into, row] as const] : [])));
  const refusedOpen = new Map(existing.filter((row) => row.status === "open" && isNewPage(row) && !firstLive.has(row.id)).flatMap((row) => {
    const stop = stopOf(row) ?? tookIn.get(row.id);
    return stop === undefined ? [] : [[row.id, stop.id] as const];
  }));
  const plan = collapse({
    existing: existing.filter((row) => !refusedOpen.has(row.id)),
    candidates: labelled.filter((row) => stopOf(row) === undefined && !(isNewPage(row) && unread.has(queryKey(row.targetQuery ?? "")))).map((row) => withApart(withRead(withWhy(row, whyUnscored)))),
    brandTokens,
    topTens,
    sameQuestion,
    market,
    live: firstLive,
    ...(measuredOwnRanked === null
      ? {}
      : { today: (row: Opportunity) => rebandFor(row, measuredOwnRanked, proofOf(a.report)) }),
  });
  for (const row of existing) if (refusedOpen.has(row.id)) plan.dismiss.push({ id: row.id, query: row.targetQuery, into: refusedOpen.get(row.id)!, by: "same_question" });
  for (const row of labelled) if (stopOf(row) !== undefined) plan.folded.push({ query: row.targetQuery!, into: stopOf(row)!.id, by: "same_question" });
  if (topUp !== undefined) keptAfterCollapse(topUp, addedUp, plan.insert);
  // Every survivor is written before any loser is dismissed, so a failure part-way dismisses no topic.
  for (const row of plan.update) await store.setCluster(row.id, row.clusterKey, row.absorbedQueries);
  // Two live pages judged one question share a cluster key, unless `opportunities_open_cluster_uniq` (one open or queued non-Fix row a key) refuses it.
  const keys = new Map(plan.update.map((row) => [row.id, row] as const)), pairs: { page: string; into: string }[] = [];
  const keyOf = (row: Opportunity) => keys.get(row.id)?.clusterKey ?? row.clusterKey ?? clusterKey(row.targetQuery, brandTokens);
  for (const [search, sameAs] of sameQuestion) {
    const [page, into] = [liveOf.get(search), liveOf.get(queryKey(sameAs))], key = into === undefined ? null : keyOf(into);
    if (page === undefined || key === null || keyOf(page) === key || held.some((other) => other.id !== page.id && (keys.get(other.id)?.clusterKey ?? other.clusterKey) === key && ![page, other].some((row) => row.status === "done" || row.family === "fix"))) continue;
    const absorbedQueries = keys.get(page.id)?.absorbedQueries ?? page.absorbedQueries;
    keys.set(page.id, { id: page.id, clusterKey: key, absorbedQueries });
    await store.setCluster(page.id, key, absorbedQueries);
    pairs.push({ page: search, into: queryKey(sameAs) });
  }
  console.log(JSON.stringify({ event: "live_same_question", siteId: a.siteId, asked: ask.searches.length, backfill: ask.backfill, pairs }));
  // A "vs" is typed by its own words, which an AI-answer gap's source does not say.
  const worded = plan.insert.map((row) => {
    const source = SHAPES.versus.test((row.targetQuery ?? "").toLowerCase()) ? sourceFor({ targetQuery: row.targetQuery }) : null;
    return source === "category" || source === "product" ? { ...row, pageType: source === "product" ? ("product" as const) : ("answer" as const) } : row;
  });
  const { created, duplicates } = await persist({ candidates: worded });
  const lost: Dismissal[] = [...[...gone].map(([id, by]) => ({ id, query: held.find((row) => row.id === id)?.targetQuery ?? null, into: null, by })), ...plan.dismiss];
  for (const { id } of lost) await store.markDismissed(id);
  const topFit = (index: number) => (fits.get(index)?.fit ?? 0) >= TOPIC_FIT.top;
  const classOfRow = (row: Candidate) => classOf.get(queryKey(row.targetQuery ?? "")) ?? ledgerSourceOf(row);
  const unjudgedFit = new Map(unjudged.map((row, index) => [row.id, fits.get(judgedHere.length + index)?.fit ?? row.businessFit ?? null]));
  const dismissedNow = new Set(plan.dismiss.map(({ id }) => id));
  const rowOf = (into: string) => created.find((row) => queryKey(row.targetQuery ?? "") === queryKey(into))?.id ?? into;
  const leftUnscored: Record<string, number> = {};
  for (const row of [...unjudged.filter((row) => !dismissedNow.has(row.id) && unjudgedFit.get(row.id) === null), ...created]) {
    const why = withWhy(row, whyUnscored).evidence.unscored;
    if (why !== undefined && why !== COVERED) leftUnscored[why] = (leftUnscored[why] ?? 0) + 1;
  }
  const supply = supplyLedger({
    stages: {
      offered: [...derivedClasses, ...offeredClasses],
      fit: [
        ...derivedPages.flatMap((candidate, n) => (topFit(judgedHere.indexOf(candidate)) ? [derivedClasses[n]!] : [])),
        ...proposals.flatMap((topic, index) => (topFit(judgedHere.length + unjudged.length + index) ? [classOf.get(topic.query)!] : [])),
      ],
      candidates: labelled.filter((row) => isNewPage(row) && (row.businessFit ?? TOPIC_FIT.gate) >= TOPIC_FIT.gate).map(classOfRow),
      added: plan.insert.filter(isNewPage).map(classOfRow),
    },
    rows: [
      ...existing.filter((row) => !dismissedNow.has(row.id)).map((row) => ({ ...row, businessFit: unjudgedFit.get(row.id) ?? row.businessFit })),
      ...created,
    ],
    folded: plan.folded.map((fold) => ({ ...fold, into: rowOf(fold.into) })),
    dismissed: lost.map((row) => ({ ...row, into: row.into === null ? null : rowOf(row.into) })),
    ...(topUp === undefined ? {} : { topUp }),
    fitUnmeasured: sent.length > 0 && fits.size === 0,
    unscored: leftUnscored,
  });
  // A candidate the collapse folded into a held row is that row's duplicate: an equivalent open or queued row exists.
  const folded = labelled.length - plan.insert.length;
  return {
    created,
    assessed,
    rejected: { ...rejected, own_brand: rejected.own_brand + ownBrand, duplicate_open: rejected.duplicate_open + duplicates + folded + stillDismissed + (topUp?.rejected.dismissed ?? 0) },
    supply: ofKinds.kinds.length === 0 ? supply : { ...supply, kinds: ofKinds.kinds },
  };
}

/** Whether a search was dismissed with no higher measured volume since, or stopped. Pure. */
export function dismissedUnchanged(
  candidate: Pick<Candidate, "targetQuery" | "volume">,
  dismissed: readonly DismissedSearch[]
): boolean {
  if (candidate.targetQuery === null) return false;
  const key = queryKey(candidate.targetQuery);
  const now = candidate.volume === null || candidate.volume.kind === "unmeasured" ? 0 : candidate.volume.value;
  return dismissed.some((row) => queryKey(row.query) === key && (row.stopped || now <= (row.volume ?? 0)));
}

/** A new page's evidence with the passage its fit was judged on and the angle it keeps, `null` where judged with none; unjudged has neither key.
 *  Any row keeps the subject it was named. */
function withFact<T extends { evidence: Evidence }>(row: T, judged: Pick<FitJudgement, "fact" | "angle" | "subject">): T {
  const evidence = { ...row.evidence, unscored: undefined, ...(judged.subject === undefined ? {} : { subject: judged.subject }) };
  return { ...row, evidence: evidence.family === "write" || evidence.family === "earn" ? { ...evidence, fitFact: judged.fact, angle: judged.angle } : evidence };
}

/** A row no pass has scored, with why; a scored row and a Fix, which has no fit, as they are. */
function withWhy<T extends Pick<Candidate, "family" | "targetQuery" | "businessFit" | "evidence">>(row: T, why: ReadonlyMap<string, string>): T {
  if (row.family === "fix" || row.targetQuery === null || (row.businessFit ?? null) !== null) return row;
  return { ...row, evidence: { ...row.evidence, unscored: why.get(queryKey(row.targetQuery)) ?? "not_asked" } };
}
