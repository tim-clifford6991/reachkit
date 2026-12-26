// The derivation, end to end: derive deterministically, label through the model, persist; nothing after deriving adds a candidate.
// An empty `created` is a success with counts, never a throw: the counters tell "supply ran out" from "unreadable".
import { SHAPES } from "@/lib/locale/language";
import type { Locale } from "@/lib/locale/locales";
import { siteLocale } from "@/lib/locale/site";
import type { KnowledgeDigest } from "@/lib/site-profile/knowledge/read";
import { ASKED_TOPICS, HELD_ROWS_JUDGED, PLAN_DEPTH, SUBJECT, TOPIC_FIT, WEEK_RESEARCH } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { ownSearched } from "@/lib/market/infer/demand";
import type { MarketConclusion } from "@/lib/market/infer/types";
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
import { alikeResults, brandTokensOf, clusterKey, collapse, queryKey, topTenRowsOf, topTensOf, type Dismissal } from "../cluster";
import { measuredBand, rebandFor } from "../readiness";
import { ownSizeOf, proofOf } from "../winnability/bars";
import { readOpportunity, type DismissedSearch } from "../row";
import { opportunityStore } from "../store";
import { persist } from "./persist";
import { judgeSameQuestion, LIVE_ASK_BATCH, liveAsk } from "./same-question";
import { refineType } from "./typing";
import { applyKnownContent, type KnownContentGate } from "./known";
import { writeCandidates } from "./write";
import { judgeFit, type FitJudgement, type FitSearch } from "./fit";
import { showsDemand } from "@/lib/generate/standard";
import { askedOfReport, askedSupply, askedTopics, brandsOf, candidateFor, namesOwnOnly, noLongerRelevant, productsNamed, proposedTopics, rivalBrandOnly, rivalNamesOf, rivalPriceOf, sourceOf } from "./topics";
import { judgeTyped, writeBuyerSearches } from "./buyer-searches";
import { ledgerSourceOf, supplyLedger, writable, type LedgerSource, type SupplyLedger } from "./ledger";
import { keptAfterCollapse, topUpRecord, topUpWithPurchase, type TopUpSource, type TopUpTopic } from "./top-up";
import type { TopUpSpend } from "@/lib/market/questions/top-up-buy";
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
  /** Where the business serves, which no offering's topic may name. */
  area?: MarketConclusion["serves"];
  /** The weekly pass may top a short site up, buying under its own cap (SPEC §7 *Pages left*); the deep pass and the evening never do. */
  topUp?: { spend?: TopUpSpend };
  /** The held rows the commit refuses as a live page's twin, which supply does not count. */
  liveTwins?: ReadonlySet<string>;
  /** Each competitor's ranked rows as its sizing cached them; absent reads as none read. */
  rivalRows?: ReadonlyMap<string, readonly RankedRow[]>;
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

  // Before labelling, so the type is judged on the row that will be written: one page per search, then net-new.
  const planned = onePerSearch([...improve.candidates, ...write.candidates]);
  const store = opportunityStore();
  const heldRows = await store.clusterable(a.siteId);
  const held = heldRows.map(readOpportunity);
  // A row the committed week dated keeps its day: no re-check this pass empties it.
  const dated = new Set(heldRows.filter((row) => row.planned_for != null).map((row) => row.id));

  const isNewPage = (row: { family: Opportunity["family"] }) => row.family === "write" || row.family === "earn";
  // A rival's own price is never a page about the rival alone; it gives way to the product against that rival.
  const rivalNames = rivalNamesOf({ report: a.report, market });
  const comparisons: { query: string; rival: string }[] = [];
  const aRivalsPrice = (row: { family: Candidate["family"]; targetQuery: string | null }): boolean => {
    if (!isNewPage(row) || row.targetQuery === null) return false;
    const priced = rivalPriceOf(row.targetQuery, { own: named.own, ownSearched: ownSearched(market), rivals: rivalNames, language: locale.language });
    if (priced === null) return false;
    if (priced.comparison !== null) comparisons.push({ query: priced.comparison, rival: priced.rival });
    return true;
  };
  // An undrafted, unretargeted open topic goes where it names a former rival or another market; an unknown store prunes nothing.
  const drafted = await store.draftedOpportunityIds(a.siteId).catch(() => null);
  const irrelevant = (row: (typeof held)[number]) =>
    drafted === null || drafted.has(row.id) || row.targetQuery === null || isRetarget(row) ? null : noLongerRelevant(row.targetQuery, { market, own: named.own });
  // A search that is only a rival's brand is navigational, never a topic.
  const aRivalsBrand = (row: { targetQuery: string | null }): boolean =>
    row.targetQuery !== null && rivalBrandOnly(row.targetQuery, { market, own: named.own, rivals: named.rivals });
  // Nor is a search nobody would type as it stands.
  const notASearch = (row: { targetQuery: string | null }): boolean =>
    row.targetQuery !== null && malformedSearch(row.targetQuery, market?.rivals) !== null;
  const gone = new Map<string, Dismissal["by"]>();
  for (const row of held) {
    if (row.status !== "open") continue;
    const neverDrafted = drafted !== null && !drafted.has(row.id) && !isRetarget(row);
    const by = !dated.has(row.id) && aRivalsPrice(row) ? "rival_price" : (irrelevant(row) ?? (!neverDrafted ? null : aRivalsBrand(row) ? "rival_brand" : notASearch(row) ? "not_a_search" : null));
    if (by !== null) gone.set(row.id, by);
  }
  const liveRead = store.liveOpportunityIds === undefined ? new Map<string, Date>() : await store.liveOpportunityIds(a.siteId).catch(() => null);
  const firstLive = liveRead ?? new Map<string, Date>();
  // A dismissed topic returns only on a higher measured volume, and a stopped one never. A merged one is followed to where
  // its merges end: free where that is gone, judged again where only the model's word joined it to an open topic, and never
  // where a page of the site took it in, or none could be read.
  const everDismissed = await store.dismissedSearches(a.siteId).catch(() => []);
  const standsAt = new Map(held.flatMap((row) => [[row.id, row], [queryKey(row.targetQuery ?? ""), row]] as const));
  const mergedInto = new Map(everDismissed.map((row) => [row.id, row.merged?.into ?? null]));
  const endOf = (into: string | null | undefined, left = everDismissed.length): "page" | "open" | "gone" => {
    const row = standsAt.get(into ?? "");
    if (into == null || liveRead === null || firstLive.has(into) || (row !== undefined && (row.status !== "open" || firstLive.has(row.id)))) return "page";
    if (row !== undefined) return "open";
    const next = mergedInto.get(into) ?? null;
    return next === null || left === 0 ? "gone" : endOf(next, left - 1);
  };
  const orphaned = (row: DismissedSearch) => !row.stopped && row.merged !== undefined && endOf(row.merged.into) === "gone";
  const judgedAgain = (row: DismissedSearch) => row.merged?.by === "same_question" && endOf(row.merged.into) === "open";
  const dismissed = everDismissed.filter((row) => row.stopped || !(orphaned(row) || judgedAgain(row)));
  let stillDismissed = 0;
  const notDismissed = (candidate: Pick<Candidate, "targetQuery" | "volume">): boolean => {
    if (!dismissedUnchanged(candidate, dismissed)) return true;
    stillDismissed += 1;
    return false;
  };
  const ownNewPage = (candidate: Candidate): boolean => isNewPage(candidate) && namesOwnOnly(candidate.targetQuery ?? "", named);
  const mine = planned.filter((candidate) => !aRivalsPrice(candidate) && !aRivalsBrand(candidate) && !notASearch(candidate) && !ownNewPage(candidate) && notDismissed(candidate));
  const covered = a.known === undefined ? mine : applyKnownContent(mine, a.known);
  // A search a page of the site already answers is taken, and no update of that page is planned (SPEC §7).
  const derived: Candidate[] = [...covered.filter((candidate) => candidate.family !== "improve"), ...fix.candidates];

  // One fit judgement a pass, over derived, proposed and unjudged open rows; stored on the row.
  const judgedHere = derived.filter((candidate) => candidate.family !== "fix" && candidate.targetQuery !== null);
  // What the site's pages answer first, then what its open topics will.
  const answered = [...held.filter((row) => row.status !== "open"), ...held.filter((row) => row.status === "open")].flatMap((row) => row.targetQuery ?? []);
  const wrote = await writeBuyerSearches(c, { market, knowledge: a.knowledge ?? null, covered: [...(a.inventory ?? []).map((page) => page.title), ...answered], brands, locale });
  // A top topic whose merge target is gone is proposed again: no page is coming that answers it.
  const returning = everDismissed.filter((row) => orphaned(row) && (row.fit ?? 0) >= TOPIC_FIT.top).map((row) => queryKey(row.query));
  const written = [...new Set([...returning, ...wrote])];
  // SPEC §6: what buyers were seen asking beside the site's searches, from this report's SERPs and the store, at 0¢.
  const stored = await store.askedBeside(a.siteId, ASKED_TOPICS.maxAgeDays).catch(() => []);
  const seen = [...askedOfReport(a.report), ...stored];
  const asked = askedTopics(seen, a.report.verdict.measuredAt);
  const ownSearches = [...planned.filter(ownNewPage).flatMap((row) => row.targetQuery ?? []), ...written, ...askedTopics(seen, a.report.verdict.measuredAt, Infinity).map((topic) => topic.query)];
  const ownBrand = new Set(ownSearches.filter((query) => namesOwnOnly(query, named)).map(queryKey)).size;
  const taken = [...covered, ...derived, ...held].flatMap((row) => row.targetQuery ?? []);
  // The asked questions this pass would write unscored are scored in its one fit call, as no score is not planned.
  const unreached = askedSupply({ report: a.report, market, asked: seen, refused: [], taken: [...taken, ...held.flatMap((row) => row.absorbedQueries)], dismissed: everDismissed.map((row) => row.query), now: a.report.verdict.measuredAt });
  const beyond = unreached.filter((topic) => !asked.some((one) => queryKey(one.query) === queryKey(topic.query))).length;
  const room = Math.max(0, TOPIC_FIT.maxCandidates - judgedHere.length - HELD_ROWS_JUDGED - beyond);
  const searchRivals = a.report.rivals.kind === "measured" ? a.report.rivals.value.map((rival) => rival.domain) : [];
  // SPEC §6: an earlier healthy pass's answers, as this pass checks its health after deriving and its late answers land later still.
  const answers = await import("@/lib/scan/health-record").then(({ healthyPrompts }) => healthyPrompts(a.siteId)).catch(() => null);
  const have = held.filter((row) => !gone.has(row.id) && !a.liveTwins?.has(row.id) && writable(row)).length;
  const topUp = a.topUp === undefined ? undefined : topUpRecord(have);
  const takenKeys = new Set(taken.map(queryKey));
  const gaps = competitorWins({ section: answers, competitors: [...business, ...searchRivals], ranked: a.rivalRows ?? new Map(), report: a.report, asked: askedTopics(seen, a.report.verdict.measuredAt, Infinity), taken: [...takenKeys], market, ...named, max: room });
  const ownSources = [...gaps, ...proposedTopics({
    report: a.report,
    market,
    taken: [...takenKeys, ...gaps.map((gap) => gap.query)],
    ownRanked,
    max: room - gaps.length,
    comparisons,
    written,
    language: locale.language,
    asked,
    seen,
    short: have < PLAN_DEPTH,
    area: a.area ?? null,
  })];
  // Never judged again where a row on the search was dismissed, and is dropped before the top-up is sized, so a dead offer takes no room.
  const ownLive = ownSources.filter((topic) => notDismissed({ targetQuery: topic.query, volume: topic.volume === null ? null : measured(topic.volume, a.report.verdict.measuredAt) }));
  // One URL per question: two searches are one topic where their stored top tens share four addresses or the judgement says so.
  const standing = held.filter((row) => !gone.has(row.id));
  const topTens = new Map([...(await store.topTens([...new Set(standing.map((row) => row.scanId))])), ...topTensOf(a.report)]);
  // The top-up tops up: it takes the room the pass's own live sources leave, never theirs.
  const topping: TopUpTopic[] = topUp === undefined ? [] : await topUpWithPurchase(a.topUp?.spend, { record: topUp, report: a.report, market, ownRanked, language: locale.language, locale, ...named, written, asked: askedTopics(seen, a.report.verdict.measuredAt, Infinity), taken: [...takenKeys, ...ownSources.map((topic) => topic.query)], held: standing, topTens, area: a.area ?? null, max: room - ownLive.length, dismissed: (query, volume) => dismissedUnchanged({ targetQuery: query, volume: measured(volume, a.report.verdict.measuredAt) }, dismissed) });
  const toppedUp = new Set<unknown>(topping);
  const proposing = [...topping, ...ownSources];
  // The top-up checked its own offers with the same predicate.
  const offered = [...topping, ...ownLive];

  // "Would a buyer search this?" over every unmeasured search; a seen-asked search needs no check, as Google showed it, held or new, nor a row its stored research read as asked.
  const unmeasuredOffers = offered.filter((topic) => topic.volume === null && topic.asked === undefined);
  const unmeasuredRows = held.filter((row) => row.status === "open" && !gone.has(row.id) && !dated.has(row.id) && row.family === "write" && row.targetQuery !== null && row.source !== "ai_gap" && !(row.evidence.family === "write" && row.evidence.askedBeside !== undefined) && (row.volume === null || row.volume.kind === "unmeasured") && !(row.planReason?.research != null && showsDemand(row.planReason.research)));
  const typed = await judgeTyped(c, {
    searches: [...unmeasuredOffers.map((topic) => topic.query), ...unmeasuredRows.map((row) => row.targetQuery!)],
    market,
    brands,
    locale,
  });
  const proposals = offered.filter(
    (topic) => topic.volume !== null || topic.asked !== undefined || typed.get(unmeasuredOffers.indexOf(topic)) === true
  );
  unmeasuredRows.forEach((row, index) => {
    if (typed.get(unmeasuredOffers.length + index) === false) gone.set(row.id, "not_typed");
  });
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

  const open = existing.filter((row) => row.status === "open" && row.family !== "fix" && row.targetQuery !== null && row.unreadyReason !== "destination_cannot_address");
  // Every unscored row is judged, as it is held until it is; a new page judged without a passage is judged again, up to the cap.
  // One readiness holds as covered is judged only once it no longer is.
  const unjudged = [
    ...open.filter((row) => (row.businessFit ?? null) === null),
    ...open.filter((row) => isNewPage(row) && (row.businessFit ?? 0) >= TOPIC_FIT.gate && !("fitFact" in row.evidence)).slice(0, HELD_ROWS_JUDGED),
  ];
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
  const scoredAsked = unreached.filter((topic) => !proposals.some((one) => queryKey(one.query) === queryKey(topic.query)));
  // What already ranks for each search, from its stored top ten at 0¢: an angle promises what these titles do not.
  const ranked = topTenRowsOf(a.report);
  const ranks = (query: string): string[] => (ranked.get(queryKey(query))?.rows ?? []).slice(0, 5).map((row) => row.title);
  // A topic a page of the site covers is held by readiness whatever its fit, so neither its fit nor its title is bought.
  const covers = async (candidate: Candidate): Promise<boolean> => isNewPage(candidate) && (await a.known?.held?.(candidate)) === true;
  const coveredHere = new Set<unknown>();
  for (const candidate of judgedHere) if (await covers(candidate)) coveredHere.add(candidate);
  for (const topic of [...proposals, ...scoredAsked]) {
    const candidate = candidateFor(topic, { ...base, market, ownRanked });
    if (candidate !== null && (await covers(candidate))) coveredHere.add(topic);
  }
  const searches: FitSearch[] = [
    ...judgedHere.map((candidate) => ({ query: candidate.targetQuery!, source: sourceFor(candidate), update: !isNewPage(candidate) })),
    ...unjudged.map((row) => ({ query: row.targetQuery!, source: sourceFor(row), update: !isNewPage(row) })),
    ...proposals.map((topic) => ({ query: topic.query, source: topic.source })),
    ...scoredAsked.map((topic) => ({ query: topic.query, source: topic.source })),
  ].map((search) => ({ ...search, ranks: ranks(search.query) }));
  // The searches sent, by their place in `searches`, which every read below indexes.
  const sent = [...judgedHere, ...unjudged, ...proposals, ...scoredAsked].flatMap((one, index) => (coveredHere.has(one) ? [] : [index]));
  // The order counts pages by subject, so the recent pages and the open rows no pass named one for are named here, once.
  const recent = new Set((await store.draftedPages(a.siteId, SUBJECT.recentPages).catch(() => [])).map((page) => page.row.id));
  const unnamed = existing.filter((row) => row.targetQuery !== null && row.evidence.subject === undefined && (recent.has(row.id) || (open.includes(row) && !unjudged.includes(row) && (row.businessFit ?? 0) >= TOPIC_FIT.gate)))
    .sort((x, y) => Number(recent.has(y.id)) - Number(recent.has(x.id))).slice(0, SUBJECT.namedRows);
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
    named: [...new Set(held.flatMap((row) => row.evidence.subject ?? []))],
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
  // An asked question judged off the business is never written, nor offered again unscored by the asked supply.
  const refused: string[] = [];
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
        // A topic a live page covers waits as that page's update, so it fills none of the rows the week lacks.
        if ((a.known?.covered(candidate) ?? (await a.known?.read?.(candidate)) ?? null) === null) lacking -= 1;
      }
      continue;
    }
    if (judged !== undefined && judged.fit < TOPIC_FIT.gate) {
      if (topic.asked !== undefined) refused.push(topic.query);
      continue;
    }
    const candidate = candidateFor(topic, { ...base, market, ownRanked });
    if (candidate !== null) proposed.push(judged === undefined ? { ...candidate, businessFit: null } : withFact({ ...candidate, businessFit: judged.fit, title: judged.title }, judged));
  }
  // A question buyers asked beside this pass's proposals is written at the fit it was judged, as a section of its results page's topic.
  scoredAsked.forEach((topic, index) => {
    const judged = fits.get(judgedHere.length + unjudged.length + proposals.length + index);
    if (judged === undefined) return;
    if (judged.fit < TOPIC_FIT.gate) return void refused.push(topic.query);
    classed(topic);
    proposed.push(withFact({ ...candidateFor(topic, { ...base, market, ownRanked }), businessFit: judged.fit }, judged));
  });

  const labelled: Candidate[] = [];
  for (const [index, candidate] of scored.entries()) {
    // A target the business is not the answer to, or a page of the site covers, is stored with its reason and never written, so no label is bought.
    const fit = candidate.businessFit ?? null;
    if (coveredHere.has(derived[index]) || (fit !== null && fit < TOPIC_FIT.gate)) {
      labelled.push(candidate);
      continue;
    }
    // Sequential, so the cost seam's cap is re-checked between calls.
    const refined = await refineType(c, candidate, locale.language);
    // The title is the page's angle for this buyer, as the fit judgement worded it against the market, not the keyword.
    const title = angle.get(candidate);
    labelled.push(title === undefined || refined.family === "improve" ? refined : { ...refined, title });
  }
  // A proposal's type is read off its own words and its title is the angle it was judged with, so it buys no label.
  labelled.push(...proposed);
  const questions = askedSupply({
    report: a.report,
    market,
    asked: seen,
    refused,
    taken: [...[...covered, ...labelled].flatMap((row) => row.targetQuery ?? []), ...existing.flatMap((row) => [row.targetQuery ?? [], ...row.absorbedQueries].flat())],
    dismissed: everDismissed.map((row) => row.query),
    now: a.report.verdict.measuredAt,
  }).map((topic) => candidateFor(topic, { ...base, market, ownRanked }));

  // One survivor per parent topic over held rows and this pass's, after labelling since the type decides precedence.
  // `today` re-bands held rows only where this pass measured the footprint; an unmeasured one would read as 0.
  const brandTokens = brandTokensOf(a.report);
  const measuredOwnRanked = outcomeOf(a.ownRanked).read ? ownRanked : null;

  // Each live page's search is asked once, by when it first went live (SPEC §6 *One URL per question*).
  // By search, the newest row last: the row a live page's newest version was written for.
  const liveOf = new Map(existing.flatMap((row) => (firstLive.has(row.id) && row.targetQuery !== null ? [[queryKey(row.targetQuery), row] as const] : [])));
  const ask = liveAsk(new Map([...liveOf].map(([search, row]) => [search, firstLive.get(row.id)!])), await store.latestCompletedScanAt(a.siteId, a.scanId).catch(() => undefined), a.report.verdict.measuredAt);
  // Held open rows are judged too, against each other and every topic with a page behind it, published ones included.
  const isLive = (row: Opportunity) => row.status === "done" || firstLive.has(row.id);
  const judging = {
    live: new Set(existing.filter(isLive).map((row) => queryKey(row.targetQuery ?? ""))),
    topics: existing.flatMap((row) => row.targetQuery ?? []),
    buyer: market?.buyer,
    angles: new Map([...existing, ...labelled, ...questions].flatMap((row) => (row.targetQuery === null || row.title == null ? [] : [[queryKey(row.targetQuery), row.title] as const]))),
  };
  // A live page's shared results stay a merge by themselves, so only topics with no live page are asked about them.
  const { same: judgedSame, apart } = await judgeSameQuestion(c, {
    ...judging,
    alike: alikeResults([...labelled, ...questions, ...existing.filter((row) => !isLive(row))].filter(isNewPage), topTens),
    searches: [
      ...[...labelled, ...questions].filter(isNewPage).flatMap((candidate) => candidate.targetQuery ?? []),
      ...existing.filter((row) => row.status === "open" && isNewPage(row)).flatMap((row) => row.targetQuery ?? []),
      ...(ask.backfill ? [] : ask.searches),
    ],
  });
  // The backfill asks apart, so it never cuts the candidates' judgement short under the call's output pin.
  const judgedLive = new Map<string, string>();
  for (let i = 0; ask.backfill && i < ask.searches.length; i += LIVE_ASK_BATCH) for (const pair of (await judgeSameQuestion(c, { ...judging, searches: ask.searches.slice(i, i + LIVE_ASK_BATCH) })).same) judgedLive.set(...pair);
  const withApart = <T extends Pick<Opportunity, "targetQuery" | "evidence">>(row: T, judged = apart.get(queryKey(row.targetQuery ?? ""))): T => (judged === undefined ? row : { ...row, evidence: { ...row.evidence, apart: [...new Set([...(row.evidence.apart ?? []), ...judged])] } });
  for (const row of [...existing]) if (withApart(row) !== row) await keep(row, { evidence: withApart(row).evidence });
  // Nor are two topics the fit call read as different subjects, as a list that long pairs a problem with a service; a live page's pair stands.
  const subjects = new Map([...labelled, ...questions, ...existing].flatMap((row) => (row.targetQuery === null || row.evidence.subject === undefined ? [] : [[queryKey(row.targetQuery), row.evidence.subject] as const])));
  const oneSubject = (x: string, y: string, [a, b] = [subjects.get(x), subjects.get(y)]) => a === undefined || b === undefined || a === b || judging.live.has(x) || judging.live.has(y);
  // Two searches that name different products are never one question, whatever the judgement says.
  const products = (query: string): string => productsNamed(query, { market, rivals: named.rivals });
  const sameQuestion = new Map([...judgedSame, ...judgedLive].filter(([search, sameAs]) => products(search) === products(sameAs) && oneSubject(search, sameAs)));

  const plan = collapse({
    existing,
    candidates: [...labelled, ...questions].map((row) => withApart(withWhy(row, whyUnscored))),
    brandTokens,
    topTens,
    sameQuestion,
    market,
    live: firstLive,
    ...(measuredOwnRanked === null
      ? {}
      : { today: (row: Opportunity) => rebandFor(row, measuredOwnRanked, proofOf(a.report)) }),
  });
  if (topUp !== undefined) keptAfterCollapse(topUp, addedUp, plan.insert);
  // Every survivor is written before any loser is dismissed, so a failure part-way dismisses no topic.
  for (const row of plan.update) await store.setCluster(row.id, row.clusterKey, row.absorbedQueries);
  // Two live pages judged one question share a cluster key, unless `opportunities_open_cluster_uniq` (one open or queued non-Fix row a key) refuses it.
  const keys = new Map(plan.update.map((row) => [row.id, row] as const)), pairs: { page: string; into: string }[] = [];
  const keyOf = (row: Opportunity) => keys.get(row.id)?.clusterKey ?? row.clusterKey ?? clusterKey(row.targetQuery, brandTokens, market);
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
  for (const question of questions) classOf.set(queryKey(question.targetQuery ?? ""), ledgerSourceOf({ source: question.source, asked: true }));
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
      searched: [...derivedClasses, ...proposals.map((topic) => classOf.get(topic.query)!)],
      fit: [
        ...derivedPages.flatMap((candidate, n) => (topFit(judgedHere.indexOf(candidate)) ? [derivedClasses[n]!] : [])),
        ...proposals.flatMap((topic, index) => (topFit(judgedHere.length + unjudged.length + index) ? [classOf.get(topic.query)!] : [])),
      ],
      candidates: [...labelled, ...questions].filter((row) => isNewPage(row) && (row.businessFit ?? TOPIC_FIT.gate) >= TOPIC_FIT.gate).map(classOfRow),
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
  const folded = labelled.length + questions.length - plan.insert.length;
  return {
    created,
    assessed,
    rejected: { ...rejected, own_brand: rejected.own_brand + ownBrand, duplicate_open: rejected.duplicate_open + duplicates + folded + stillDismissed + (topUp?.rejected.dismissed ?? 0) },
    supply,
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
