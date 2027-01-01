// SPEC §7 *Strong, recent sources* — a draft's research SERPs, asked in job steps before the write.
//
// DataForSEO's live and high-priority SERPs link only Google's `google.com/goto` redirects, which no read can follow;
// the normal standard queue returns the pages themselves, but in minutes, longer than one job step may wait. So the
// day finds its sources (`pipeline/find.ts`) in short steps: an ask posts the searches, and a later ask for one still on
// the queue reads its task at 0¢ (the vendor seam adopts it) until it is ready, then judges what it found and searches
// again where that is weak. The write step's research then reads what was found from the cache. Sources still not found by
// then are no research, and no page is written: it never falls back to a live SERP.
import { RESEARCH, RESEARCH_COLLECT, RESEARCH_READ } from "@/lib/config/constants";
import { withCostContext, type CostContext } from "@/lib/costs";
import { readCache } from "@/lib/costs/cache";
import { SHAPES } from "@/lib/locale/language";
import { languageOfText } from "@/lib/locale/read";
import { writingLocale } from "@/lib/locale/site";
import { ownOf } from "@/lib/host";
import { hotFacts } from "@/lib/hot/facts";
import { isListingAddress, isMarketplaceHost, isOwnDomain, isPlatformDomain, googleWrapper, registrableDomain } from "@/lib/market/rivals/domains";
import { stemKey } from "@/lib/market/questions/select";
import { opportunityById } from "@/lib/opportunities";
import { queryKey } from "@/lib/opportunities/cluster";
import { judgeSameQuestion, liveAngle } from "@/lib/opportunities/derive/same-question";
import { asksOfOwn } from "@/lib/opportunities/derive/topics";
import { livePagesOf } from "@/lib/opportunities/readiness";
import type { OpportunityRow } from "@/lib/opportunities/row";
import { opportunityStore } from "@/lib/opportunities/store";
import { contentTypeOf, explainsTopic, type WrittenType } from "@/lib/opportunities/content-type";
import { ASSET_KIND_OF, type Opportunity } from "@/lib/opportunities/types";
import type { Locale } from "@/lib/locale/locales";
import type { StoredReport } from "@/lib/scan/report";
import { serpNews } from "@/lib/vendors/dataforseo";
import { cachedSerp, serpOrganic } from "@/lib/vendors/dataforseo/serp";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import { DRAFT_POLICY_VERSION, openDayCost } from "./cost";
import { competitorOf, targetSearches } from "./pipeline";
import { fellTo, ownTypeOf, researchedAs, typeTheResearchFills, type ResearchRead } from "./standard";
import { findSources, type Finding } from "./pipeline/find";
import { cappedSites, compares, holds as holdsIn, namedIn, pairedRival, topicStems } from "./pipeline/source-tier";
import { RESEARCH_READ_SOURCE, readPage, type ReadPage } from "./pipeline/read-page";
import { NO_RESEARCH, newsReads, ownersNeeded, researchMarket, researchSerps, storedAsk, type MarketResearch } from "./pipeline/research";
import { mainPages, rivalSite } from "./pipeline/rival-pages";
import { knowledgeTexts, shares, topicWords } from "./pipeline/pack";
import { alikeHeadings } from "./rules/headings";
import { namedRivals } from "./rules/rivals";
import { isQuestionShaped } from "./rules/text";
import { generateStore, type SiteFacts } from "./store";
import { TEMPLATES } from "./templates";
import { siteWritingMarket, type WritingMarket } from "./voice/market";

/** A live page to research and write again: its topic, its address, the version live there, and the title and type it keeps. */
export interface LiveArticle { opportunityId: string; url: string; from: string; title: string | null; type: WrittenType }
/** The topic of a live page, held to the title and the type it is live as. */
export const asLive = (o: Opportunity, live: LiveArticle | undefined): Opportunity => (live === undefined ? o : { ...o, title: live.title ?? o.title, writeAs: live.type });

/** Asks for the day's research reads inside the day's draft cap, each waiting `waitMs`. Returns how much is still to
 *  come; a type that reads no research has none. An answer lost is asked again like one still out, but on the `last` ask:
 *  the write then ends the topic as lost, never as one no source supports. */
export async function askDayResearch(a: { siteId: string; opportunityId: string; publishDate: string | null; waitMs: number; last?: boolean; live?: LiveArticle }): Promise<number> {
  const [o, report, site] = await Promise.all([opportunityById(a.opportunityId).then((topic) => topic && asLive(topic, a.live)), generateStore().latestReport(a.siteId), generateStore().siteFacts(a.siteId)]);
  const { type, own } = o === null ? { type: null, own: undefined } : await dayTypes(a.siteId, o);
  const target = o === null ? undefined : targetSearches(o)[0];
  if (report === null) return 0;
  const locale = await writingLocale(a.siteId);
  const as = type === null ? null : researchedAs(type, own);
  const writingFor = site === null ? null : siteWritingMarket(site, report);
  // A resolved news read takes minutes, so the day's first ask buys it in its own step and the write reads it from the cache; a collect round never buys it again.
  const news = as !== "insights" || writingFor === null || a.waitMs !== RESEARCH_COLLECT.askMs ? [] : newsReads({ siteId: a.siteId, locale, recent: { searches: recentTerms(o!, writingFor) } });
  if (o === null || site === null || writingFor === null || as === null || !TEMPLATES[as].research || target === undefined) return 0;
  return openDayCost({ scanId: report.scanId, siteId: a.siteId, publishDate: a.publishDate }, async (cost) => {
    const [found] = await Promise.all([topicSources(cost, { siteId: a.siteId, site, report, o, as, locale, writingFor, day: a.publishDate, waitMs: a.waitMs, fixed: a.live !== undefined }), ...news.map((read) => serpNews(cost, read))]);
    return "waiting" in found && (found.lost !== true || a.last !== true || cost.capHit()) ? found.waiting : 0;
  });
}

/** One topic's sources, as far as they are found: every answer already bought is read from the ledger. */
async function topicSources(cost: CostContext, a: { siteId: string; site: SiteFacts; report: StoredReport; o: Pick<Opportunity, "id" | "targetQuery" | "absorbedQueries" | "title">; as: WrittenType; locale: Locale; writingFor: WritingMarket; day: string | null; waitMs: number; fixed?: boolean }): Promise<Finding> {
  const target = targetSearches(a.o)[0]!, day = a.day ?? new Date().toISOString().slice(0, 10), store = opportunityStore();
  const rivals = namedRivals(a.site.rivals, a.writingFor.market), paired = a.as === "listicle" ? pairedRival(target, { domain: a.site.domain }, rivals) : null;
  const capped = await cappedSites(a.siteId, a.site.domain, day);
  // Read only where the question has to be widened.
  let read: ReturnType<typeof known> | undefined;
  const known = async () => {
    const [pages, planned, refused] = await Promise.all([livePagesOf(a.siteId), store.plannedRows(a.siteId), store.dismissedSearches(a.siteId)]);
    return {
      live: pages?.filter((page) => page.row.id !== a.o.id) ?? null,
      week: planned.filter((row) => row.id !== a.o.id).flatMap((row) => row.target_query ?? []),
      stopped: new Set(refused.filter((each) => each.stopped).map((each) => queryKey(each.query))),
    };
  };
  return findSources(cost, {
    siteId: a.siteId, topic: a.o.id, question: target, title: a.o.title, locale: a.locale, market: a.writingFor, industry: a.site.market?.brief?.industry ?? [],
    own: a.site.domain, rivals: a.site.rivals, capped, waitMs: a.waitMs, fixed: a.fixed === true, competitor: rivals.find((rival) => rival.domain === paired),
    need: ownersNeeded({ target, options: a.as === "listicle" && paired === null, ofOwn: asksOfOwn(target, a.report) }),
    taken: async () => { const { live, week } = await (read ??= known()); return [...(live ?? []).map((page) => page.title || (page.row.targetQuery ?? "")), ...week]; },
    // The one check for a page we already have, asked of the wider question; an unread list of live pages frees nothing.
    free: async (question, title) => {
      const { live, week, stopped } = await (read ??= known());
      if (live === null) return null;
      const search = queryKey(question), theirs = new Map(live.flatMap((page) => (page.row.targetQuery === null ? [] : [[queryKey(page.row.targetQuery), liveAngle(page.title || (page.row.title ?? ""), page.markdown)] as const])));
      const topics = [...theirs.keys(), ...week.map(queryKey), ...stopped];
      if (topics.includes(search)) return false;
      if (topics.length === 0) return true;
      const judged = await judgeSameQuestion(cost, { search, topics, live: theirs, stopped, angles: new Map([[search, title], ...theirs]), buyer: a.writingFor.market?.buyer ?? null });
      return judged && judged.same === null && judged.stops.length === 0;
    },
  });
}

/** The committed rows' sources, found on Monday inside the week's one sum, so the day only reads them; how much is still
 *  to come. A topic the sum does not reach is found on its day. */
export async function findWeekSources(a: { siteId: string; scanId: string; waitMs: number }): Promise<number> {
  const [report, site, locale] = await Promise.all([generateStore().latestReport(a.siteId), generateStore().siteFacts(a.siteId), writingLocale(a.siteId)]);
  if (report === null || site === null) return 0;
  const writingFor = siteWritingMarket(site, report);
  const rows = await opportunityStore().plannedRows(a.siteId);
  return weekCost(a.scanId, async (cost) => {
    const left = await Promise.all(rows.map(async (row) => {
      const o = await opportunityById(row.id);
      if (o === null || targetSearches(o)[0] === undefined) return 0;
      const { type, own } = await dayTypes(a.siteId, o);
      if (type === null || !TEMPLATES[researchedAs(type, own)].research || cost.capHit()) return 0;
      const found = await topicSources(cost, { siteId: a.siteId, site, report, o, as: researchedAs(type, own), locale, writingFor, day: null, waitMs: a.waitMs });
      if ("waiting" in found) return found.lost === true ? 0 : found.waiting;
      // The mail and This Week show the title the page will have.
      if (found.broadened === true && found.title !== undefined) await opportunityStore().setEvidence(o.id, o.evidence, found.title);
      return 0;
    }));
    return left.reduce((sum, each) => sum + each, 0);
  });
}

/** A *current insights* page's news terms: its market, else its target, and the market's other names. */
const recentTerms = (o: Opportunity, writingFor: Pick<WritingMarket, "category" | "synonyms">): string[] => [writingFor.category === "" ? (targetSearches(o)[0] ?? "") : writingFor.category, ...writingFor.synonyms];

/** A day's page type, its stored one else the one its cached research fills, and its query's own type where the ladder
 *  fell from it. A stored type never stands over a search whose topic is explained. A stored type reads no research: at most its cached results page, for that own type, and none where it is its shape's own.
 *  An update's row has none: a live page is written again as its first topic's type. An offering is never fallen to, so one whose cached results page is not held keeps no other type's needs. */
export async function dayTypes(siteId: string, o: Opportunity, cost?: CostContext): Promise<{ type: WrittenType | null; own?: WrittenType }> {
  const read = o.writeAs === undefined ? ((await researchHeld(siteId, [{ id: o.id, target_query: o.targetQuery }], cost)).get(o.id) ?? null) : null;
  const serp = o.writeAs === undefined || o.writeAs === contentTypeOf(o) || o.targetQuery === null ? null : await cachedSerp(researchSerps({ siteId, locale: await writingLocale(siteId), target: o.targetQuery }, 0)[0]!, DRAFT_POLICY_VERSION);
  const own = ASSET_KIND_OF[o.type] === "update" ? null : ownTypeOf(o, serp === null ? read : { top: topOf(serp) }), type = own === null ? null : explainsTopic(o) ? own : (o.writeAs ?? typeTheResearchFills(o, read));
  return { type, ...(type !== null && fellTo(type, own) ? { own } : {}) };
}

/** Research, for the types that read public pages (SPEC §7, *Two pools of facts*): at most two
 * model calls, and for *current insights* one more that holds its news to the market. A page that
 * does not read is left out; every claims call lost is `pending`, never a subject with no sources. */
export async function researchFor(
  cost: CostContext,
  a: { siteId: string; site: SiteFacts; report: StoredReport; publishDate: string | null; o: Opportunity; type: WrittenType; as: WrittenType; own?: WrittenType; locale: Locale; writingFor: WritingMarket; live?: LiveArticle | undefined }
): Promise<MarketResearch> {
  const { site, report, o, type, as, locale, writingFor } = a;
  const category = writingFor.category;
  const own = { domain: site.domain, name: report.market.kind === "unmeasured" ? null : (report.market.value.profile.brandTokens[0] ?? null) };
  const paired = as === "listicle" ? pairedRival(targetSearches(o)[0] ?? "", own, namedRivals(site.rivals, writingFor.market)) : null;
  const line = { site: a.siteId, opportunity: o.id, type };
  const buy = async (): Promise<MarketResearch> => {
    const found = await topicSources(cost, { siteId: a.siteId, site, report, o, as, locale, writingFor, day: a.publishDate, waitMs: 0, fixed: a.live !== undefined });
    if ("waiting" in found) return { ...NO_RESEARCH, ...(found.lost === true && !cost.capHit() ? { lost: true } : { pending: true }) };
    const searches = found.broadened === true ? [found.question, ...targetSearches(o)] : targetSearches(o);
    const wider = found.broadened === true && found.title !== undefined ? { wider: { question: found.question, title: found.title } } : {};
    return { ...(await researchMarket(cost, {
          siteId: a.siteId, page: `${o.id}:${a.publishDate}`,
          locale,
          ...own,
          searches,
          found,
          rivals: [...[competitorOf(o) ?? []].flat(), ...site.rivals],
          // A listicle counts its top results' options, and an alternatives search's product is its baseline.
          rivalNames: namedRivals(site.rivals, writingFor.market),
          options: as === "listicle" && paired === null, howTo: as === "how_to", ofOwn: asksOfOwn(targetSearches(o)[0] ?? "", report),
          paired,
          marketWords: [category, ...writingFor.synonyms],
          today: new Date(),
          ...(as === "insights"
            ? { recent: { searches: recentTerms(o, writingFor), days: RESEARCH.recentDays, market: writingFor, event: hotFacts(o).filter((fact, at, all) => all.findIndex((each) => each.url === fact.url) === at) } }
            : {}),
        })), ...wider };
  };
  // Research bought logs its own `draft_researched`; any other outcome logs one saying why, so a skip reads as one.
  const skipped = (reason: "type" | "cap", research: MarketResearch) => (console.log(JSON.stringify({ event: "draft_researched", skipped: reason, ...line })), research);
  if (!TEMPLATES[as].research) return skipped("type", storedAsk(report, targetSearches(o)));
  if (cost.capHit()) return skipped("cap", NO_RESEARCH);
  return buy().catch((error: unknown): MarketResearch => {
    console.warn(JSON.stringify({ event: "draft_research_failed", siteId: a.siteId, error: String(error).slice(0, 200) }));
    return { ...NO_RESEARCH, lost: true };
  });
}

/** A results page's first organic results. */
const topOf = (serp: SerpResult) => serp.organic.slice(0, 10).map(({ domain, url, title }) => ({ domain, url, title }));
const YEAR_RE = /\b(?:19|20)\d{2}\b/g;
const STEP_RE = /^(?:\p{L}+\s+)?\d{1,2}\s*[.):\-–]\s*\S/u;
/** Whether a page takes its reader through a task: its title or a heading asks how it is done, or its headings are numbered. */
const showsSteps = ({ title, headings = [] }: Pick<ReadPage, "title" | "headings">): boolean =>
  [title, ...headings].some((text) => SHAPES.task.test(text.trim().toLowerCase())) || headings.filter((heading) => STEP_RE.test(heading)).length >= RESEARCH_READ.steps;
/** Each row's research as the cache holds it, at 0¢ and with no vendor call: the commit's row check (SPEC §7 *The week is
 *  committed on Monday*). A row whose target SERP, or any eligible result's read, is not cached reads `null`: not measured.
 *  Given `cost`, a result not yet held is read off the network, together, and ledgered at 0¢; one that does not read is no result. */
export async function researchHeld(siteId: string, rows: readonly WeekRow[], cost?: CostContext): Promise<Map<string, ResearchRead | null>> {
  const [site, locale, report] = await Promise.all([generateStore().siteFacts(siteId), writingLocale(siteId), generateStore().latestReport(siteId)]);
  // The site's own facts, which an offering is written from; unreadable, they are not measured.
  const own = report === null ? null : await (await import("./voice/confirmed")).listicleHeldOf({ siteId, scanId: report.scanId }).catch(() => null);
  const facts = own === null ? null : [...own.passages, ...knowledgeTexts(own.profile?.knowledge)];
  const others = new Set((site?.rivals ?? []).flatMap((rival) => registrableDomain(rival) ?? []));
  const ours = (url: string) => site !== null && isOwnDomain(url, ownOf({ domain: site.domain, answersAt: report?.answersAt }));
  const foreign = (url: string) => !ours(url) && !others.has(registrableDomain(url) ?? "") && !isListingAddress(url) && !isMarketplaceHost(url) && !isPlatformDomain(url);
  const writingFor = site === null || report === null ? null : siteWritingMarket(site, report), marketWords = writingFor === null ? [] : [writingFor.category, ...writingFor.synonyms];
  const words = (text: string) => topicStems(text, locale.language), holds = (topic: Set<string>, text: string) => holdsIn(topic, text, locale.language);
  const cached = async (url: string) => (cost === undefined ? ((await readCache({ source: RESEARCH_READ_SOURCE, cacheKey: url, policyVersion: DRAFT_POLICY_VERSION, freshnessDays: RESEARCH.freshnessDays }))?.payload as ReadPage | undefined) : readPage(cost, url));
  // A rival's own pages that read, found as research finds it: its home page's links, then its sitemap.
  const ownPagesRead = async (domain: string, paired: boolean): Promise<ReadPage[]> => {
    const [home, sitemap] = await rivalSite(domain);
    return (await Promise.all(mainPages(domain, home, sitemap, marketWords, paired).map((page) => cached(page.url)))).flatMap((page) => (page == null ? [] : [page]));
  };
  const read = async (target: string): Promise<ResearchRead | null> => {
    const serp = await cachedSerp(researchSerps({ siteId, locale, target }, 0)[0]!, DRAFT_POLICY_VERSION);
    if (serp === null) return null;
    // A comparison's own products' pages are its first-hand evidence for their own offer; other rivals' stay out.
    const products = site === null || !compares({ target }) ? [] : namedRivals(site.rivals, writingFor?.market ?? null), compared = new Set(namedIn(target, products).flatMap((domain) => registrableDomain(domain) ?? [])),
      ofCompared = (url: string) => compared.has(registrableDomain(url) ?? "") && !ours(url);
    const urls = serp.organic.slice(0, RESEARCH_READ.results).map((row) => row.url).filter((url) => googleWrapper(url) === null && (foreign(url) || ofCompared(url)));
    const held = await Promise.all(urls.map(cached));
    if (held.some((page) => page === undefined)) return null;
    // A comparison also reads third parties' reviews and listings of its products, on its results and the scan's for a search naming one; one not held is no result.
    const naming = products.filter((product) => compared.has(registrableDomain(product.domain) ?? "")), reviews = (organic: readonly { url: string }[]) => organic.slice(0, RESEARCH_READ.results).map((row) => row.url).filter((url) => googleWrapper(url) === null && !urls.includes(url) && (foreign(url) || (isListingAddress(url) && !others.has(registrableDomain(url) ?? ""))));
    const scanned = report === null || report.questions.kind === "unmeasured" || naming.length === 0 ? [] : report.questions.value.flatMap((question, at, _, beside = report.serps[at]) => (beside === undefined || beside.kind === "unmeasured" || namedIn(question.search.keyword, naming).length === 0 ? [] : reviews(beside.value.organic)));
    held.push(...(await Promise.all([...new Set([...(naming.length === 0 ? [] : reviews(serp.organic)), ...scanned])].map(cached))).map((page) => page ?? null));
    const rivals = [...compared];
    const topic = words(target), readable = held.flatMap((page) => (page == null ? [] : [page])).filter((page) => page.text.split(/\s+/).length >= RESEARCH_READ.words && (languageOfText(page.text) ?? locale.language) === locale.language);
    const [own, pages] = [readable.filter((page) => ofCompared(page.url)), readable.filter((page) => !ofCompared(page.url) && holds(topic, page.title))];
    // A compared product's search seldom ranks its own site, so with none in the results its own pages are read from it.
    const firstHand = await Promise.all(rivals.map(async (domain) => {
      const ranked = own.filter((page) => registrableDomain(page.url) === domain);
      return ranked.length > 0 ? ranked : ownPagesRead(domain, rivals.length === 1 && SHAPES.versus.test(target.toLowerCase()));
    }));
    const questions: string[] = [];
    for (const asked of [...(serp.peopleAlsoAsk ?? []), ...pages.flatMap((page) => (page.headings ?? []).filter(isQuestionShaped))]) {
      if (!questions.some((held) => stemKey(held, locale.language) === stemKey(asked, locale.language) || alikeHeadings(held, asked))) questions.push(asked);
    }
    const answered = (question: string) => pages.some((page) => [...(page.headings ?? []), page.text].some((text) => holds(words(question), text)));
    const figured = (sentence: string) => /\d/.test(sentence.replace(YEAR_RE, "")) && [...words(sentence)].some((word) => topic.has(word));
    return {
      R: pages.length,
      Q: questions.filter(answered).length,
      F: pages.filter((page) => page.text.split(/(?<=[.!?])\s+/).some(figured)).length,
      stepPages: pages.filter(showsSteps).length,
      asked: serp.peopleAlsoAsk?.length ?? 0,
      urls: [...pages, ...firstHand.flat()].map((page) => page.url),
      ...(rivals.length === 0 ? {} : { rivals: { need: rivals.length, have: firstHand.filter((read) => read.length > 0).length } }),
      top: topOf(serp),
      ...(facts === null ? {} : { facts: facts.some((text) => shares(topicWords(target), text)) ? facts.length : 0 }),
    };
  };
  const out = new Map<string, ResearchRead | null>();
  for (const row of rows) out.set(row.id, row.target_query === null ? null : await read(row.target_query));
  return out;
}

// The Monday commit's research (SPEC §7 *The week is committed on Monday*), a job step each: each of the week's best rows'
// own target SERP on the normal queue from the week's one sum, `CAPS.WEEK_C`, then the rows checked a batch a step from free reads.
export type WeekRow = Pick<OpportunityRow, "id" | "target_query">;
export type Checks = [string, ResearchRead | null][];
const weekCost = <T>(scanId: string, body: (cost: CostContext) => Promise<T>): Promise<T> =>
  withCostContext({ scanId, cap: "WEEK", policyVersion: DRAFT_POLICY_VERSION, rollUp: "none", activity: "weekly" }, body);

/** Asks each row's own target SERP, never its study search, each waiting `waitMs`; how many are still on the queue. A
 *  read the cap refuses is not asked, and its row is committed queued. */
export async function askWeekResearch(a: { siteId: string; scanId: string; rows: readonly WeekRow[]; waitMs: number }): Promise<number> {
  const targets = a.rows.flatMap((row) => (row.target_query === null ? [] : [row.target_query]));
  if (targets.length === 0) return 0;
  const locale = await writingLocale(a.siteId);
  return weekCost(a.scanId, async (cost) => {
    let waiting = 0;
    const onFailure = (failed: { taskId?: string }) => void (waiting += failed.taskId === undefined ? 0 : 1);
    await Promise.all(targets.map((target) => serpOrganic(cost, { ...researchSerps({ siteId: a.siteId, locale, target }, a.waitMs)[0]!, onFailure })));
    return waiting;
  });
}

/** One batch's row checks, from the cached SERPs and the free reads of their results. */
export async function checkWeekResearch(a: { siteId: string; scanId: string; rows: readonly WeekRow[] }): Promise<Checks> {
  return [...(await weekCost(a.scanId, (cost) => researchHeld(a.siteId, a.rows, cost)))];
}
