// SPEC §7 *Strong, recent sources* — a draft's research SERPs, asked in job steps before the write.
//
// DataForSEO's live and high-priority SERPs link only Google's `google.com/goto` redirects, which no read can follow;
// the normal standard queue returns the pages themselves, but in minutes, longer than one job step may wait. So the
// day asks for the reads research makes (`researchSerps`) in short steps: the first ask posts them, and a later ask
// for a search still on the queue reads its task at 0¢ (the vendor seam adopts it) until it is ready. The write
// step's research then makes the same reads from the cache. A read still not ready by then is no research, and the
// pack's own check writes no page: it never falls back to a live SERP.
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
import type { OpportunityRow } from "@/lib/opportunities/row";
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
import { compares, holds as holdsIn, namedIn, pairedRival, topicStems } from "./pipeline/source-tier";
import { RESEARCH_READ_SOURCE, fetchBody, readPage, type ReadPage } from "./pipeline/read-page";
import { NO_RESEARCH, newsReads, researchMarket, researchSerps, storedAsk, type MarketResearch } from "./pipeline/research";
import { rivalPage, sitemapOf } from "./pipeline/rival-pages";
import { knowledgeTexts, shares, topicWords } from "./pipeline/pack";
import { alikeHeadings } from "./rules/headings";
import { namedRivals } from "./rules/rivals";
import { isQuestionShaped } from "./rules/text";
import { generateStore, type SiteFacts } from "./store";
import { sourcesNeed, TEMPLATES } from "./templates";
import { siteWritingMarket, type WritingMarket } from "./voice/market";

/** Asks for the day's research reads inside the day's draft cap, each waiting `waitMs`. Returns how many are still on
 *  the queue; a type that reads no research has none. */
export async function askDayResearch(a: { siteId: string; opportunityId: string; publishDate: string | null; now: Date; further?: number | undefined; waitMs: number }): Promise<number> {
  const [o, report, site] = await Promise.all([opportunityById(a.opportunityId), generateStore().latestReport(a.siteId), generateStore().siteFacts(a.siteId)]);
  const { type, own } = o === null ? { type: null } : await dayTypes(a.siteId, o, a.now);
  const target = o === null ? undefined : targetSearches(o)[0];
  if (report === null) return 0;
  const locale = await writingLocale(a.siteId);
  const as = type === null ? null : researchedAs(type, own);
  const writingFor = site === null ? null : siteWritingMarket(site, report);
  const asked = { siteId: a.siteId, locale, target: target ?? "", look: o === null ? undefined : lookOf(o) };
  const reads = as === null || !TEMPLATES[as].research || target === undefined ? [] : researchSerps({ ...asked, ...(as === "insights" ? { recent: true } : {}) }, a.waitMs);
  // A resolved news read takes minutes, so the day's first ask buys it in its own step and the write reads it from the cache; a collect round never buys it again.
  const news = as !== "insights" || reads.length === 0 || writingFor === null || a.waitMs !== RESEARCH_COLLECT.askMs ? [] : newsReads({ siteId: a.siteId, locale, recent: { searches: recentTerms(o!, writingFor) } });
  if (reads.length === 0) return 0;
  return openDayCost({ scanId: report.scanId, siteId: a.siteId, publishDate: a.publishDate, further: a.further }, async (cost) => {
    let waiting = 0;
    const onFailure = (failed: { taskId?: string }) => void (waiting += failed.taskId === undefined ? 0 : 1);
    // Together, since every read waits to the one `untilMs`.
    await Promise.all([...reads.map((read) => serpOrganic(cost, { ...read, onFailure })), ...news.map((read) => serpNews(cost, read))]);
    return waiting;
  });
}

/** Whether a topic can be written without waiting on the queue: its type reads no research, or the week's commit found enough of it. Read at 0¢. */
export async function readsHeld(siteId: string, o: Opportunity, now: Date): Promise<boolean> {
  const { type, own } = await dayTypes(siteId, o, now), state = o.planReason?.research?.state;
  return type !== null && (!TEMPLATES[researchedAs(type, own)].research || state === "met" || state === "at_margin");
}

/** The searches the title call wrote for a page's sources. */
export const lookOf = (o: Pick<Opportunity, "evidence">): readonly string[] | undefined => (o.evidence.family === "write" || o.evidence.family === "earn" ? o.evidence.lookFor : undefined);

/** A *current insights* page's news terms: its market, else its target, and the market's other names. */
const recentTerms = (o: Opportunity, writingFor: Pick<WritingMarket, "category" | "synonyms">): string[] => [writingFor.category === "" ? (targetSearches(o)[0] ?? "") : writingFor.category, ...writingFor.synonyms];

/** A day's page type, its stored one else the one its cached research fills, and its query's own type where the ladder
 *  fell from it. A stored type never stands over a search whose topic is explained. A stored type reads no research: at most its cached results page, for that own type, and none where it is its shape's own.
 *  A live page's row has none: it is never written again. An offering is never fallen to, so one whose cached results page is not held keeps no other type's needs. */
export async function dayTypes(siteId: string, o: Opportunity, now: Date, cost?: CostContext): Promise<{ type: WrittenType | null; own?: WrittenType }> {
  const read = o.writeAs === undefined ? ((await researchHeld(siteId, [{ id: o.id, target_query: o.targetQuery }], now, cost)).get(o.id) ?? null) : null;
  const serp = o.writeAs === undefined || o.writeAs === contentTypeOf(o) || o.targetQuery === null ? null : await cachedSerp(researchSerps({ siteId, locale: await writingLocale(siteId), target: o.targetQuery }, 0)[0]!, DRAFT_POLICY_VERSION);
  const own = ASSET_KIND_OF[o.type] === "update" ? null : ownTypeOf(o, serp === null ? read : { top: topOf(serp) }), type = own === null ? null : explainsTopic(o) ? own : (o.writeAs ?? typeTheResearchFills(o, read));
  return { type, ...(type !== null && fellTo(type, own) ? { own } : {}) };
}

/** A topic's research for its date, ledgered at 0¢ beside its own calls, so a row's owed fix step reads only what the run
 *  already bought and never buys a topic's research again.
 *  Research bought logs its own `draft_researched`; any other outcome logs one saying why, so a skip reads as one. */
export async function heldResearch(cost: CostContext, a: { key: string; reuse: boolean; researched: boolean; line: { site: string; draft: string | null; opportunity: string; type: WrittenType } }, stored: () => MarketResearch, buy: () => Promise<MarketResearch>): Promise<MarketResearch> {
  const skipped = (reason: "type" | "held" | "cap", research: MarketResearch) => (console.log(JSON.stringify({ event: "draft_researched", skipped: reason, ...a.line })), research);
  if (!a.researched) return skipped("type", stored());
  // A 0¢ reservation passes at the cap, where research itself would stop at once without a line.
  const held = await cost.recordFetch({ source: "generate.research.held", cacheKey: a.key, freshnessDays: a.reuse ? 1 : 0, costCents: 0, unusable: (payload) => (payload as MarketResearch).pending === true, run: () => (a.reuse ? Promise.resolve(NO_RESEARCH) : cost.capHit() ? Promise.resolve(skipped("cap", NO_RESEARCH)) : buy()) });
  if ("skipped" in held) return skipped("cap", NO_RESEARCH);
  // A held row is jsonb, which keeps a date as its string.
  const research = { ...held.payload, facts: held.payload.facts.map((fact) => ({ ...fact, readAt: new Date(fact.readAt) })) };
  return a.reuse || !held.fresh ? skipped("held", research) : research;
}

/** Research, for the types that read public pages (SPEC §7, *Two pools of facts*): at most two
 * model calls, and for *current insights* one more that holds its news to the market. A page that
 * does not read is left out; every claims call lost is `pending`, never a subject with no sources. */
export async function researchFor(
  cost: CostContext,
  a: { siteId: string; site: SiteFacts; report: StoredReport; draftId?: string; publishDate: string | null; fixStep?: "owe" | "owed"; o: Opportunity; type: WrittenType; as: WrittenType; own?: WrittenType; locale: Locale; writingFor: WritingMarket }
): Promise<MarketResearch> {
  const { site, report, o, type, as, locale, writingFor } = a;
  const category = writingFor.category;
  const own = { domain: site.domain, name: report.market.kind === "unmeasured" ? null : (report.market.value.profile.brandTokens[0] ?? null) };
  const paired = as === "listicle" ? pairedRival(targetSearches(o)[0] ?? "", own, namedRivals(site.rivals, writingFor.market)) : null;
  const line = { site: a.siteId, draft: a.draftId ?? null, opportunity: o.id, type };
  return heldResearch(cost, { key: `${a.siteId}:${o.id}:${type}:${a.publishDate}`, reuse: a.fixStep === "owed", researched: TEMPLATES[as].research, line }, () => storedAsk(report, targetSearches(o)), () => researchMarket(cost, {
          siteId: a.siteId, page: `${o.id}:${a.publishDate}`,
          locale,
          ...own,
          searches: targetSearches(o),
          urls: o.planReason?.research?.urls, sources: sourcesNeed(type, a.own),
          report,
          rivals: [...[competitorOf(o) ?? []].flat(), ...site.rivals],
          // A listicle counts its top results' options, and an alternatives search's product is its baseline.
          rivalNames: namedRivals(site.rivals, writingFor.market),
          options: as === "listicle" && paired === null, howTo: as === "how_to",
          paired,
          marketWords: [category, ...writingFor.synonyms],
          today: new Date(),
          // Every page that is researched reads what buyers ask beside its target, for its headings.
          questions: true,
          look: lookOf(o),
          ...(as === "insights"
            ? { recent: { searches: recentTerms(o, writingFor), days: RESEARCH.recentDays, market: writingFor, event: hotFacts(o).filter((fact, at, all) => all.findIndex((each) => each.url === fact.url) === at) } }
            : {}),
        }).catch((error: unknown) => {
          console.warn(JSON.stringify({ event: "draft_research_failed", siteId: a.siteId, error: String(error).slice(0, 200) }));
          return NO_RESEARCH;
        }));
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
export async function researchHeld(siteId: string, rows: readonly WeekRow[], now: Date, cost?: CostContext): Promise<Map<string, ResearchRead | null>> {
  const [site, locale, report] = await Promise.all([generateStore().siteFacts(siteId), writingLocale(siteId), generateStore().latestReport(siteId)]);
  // The site's own facts, which documentation and an offering are written from; unreadable, they are not measured.
  const own = report === null ? null : await (await import("./voice/confirmed")).listicleHeldOf({ siteId, scanId: report.scanId }).catch(() => null);
  const facts = own === null ? null : [...own.passages, ...knowledgeTexts(own.profile?.knowledge)];
  const others = new Set((site?.rivals ?? []).flatMap((rival) => registrableDomain(rival) ?? []));
  const ours = (url: string) => site !== null && isOwnDomain(url, ownOf({ domain: site.domain, answersAt: report?.answersAt }));
  const foreign = (url: string) => !ours(url) && !others.has(registrableDomain(url) ?? "") && !isListingAddress(url) && !isMarketplaceHost(url) && !isPlatformDomain(url);
  const words = (text: string) => topicStems(text, locale.language), holds = (topic: Set<string>, text: string) => holdsIn(topic, text, locale.language);
  const cached = async (url: string) => (cost === undefined ? ((await readCache({ source: RESEARCH_READ_SOURCE, cacheKey: url, policyVersion: DRAFT_POLICY_VERSION, freshnessDays: RESEARCH.freshnessDays }))?.payload as ReadPage | undefined) : readPage(cost, url));
  // A rival's own pages that read, found as research finds it: its home page's links, then its sitemap.
  const ownPagesRead = async (domain: string): Promise<ReadPage[]> => {
    const [home, sitemap] = await Promise.all([fetchBody(`https://${domain}/`), sitemapOf(domain)]);
    const urls = new Set((["rival_pricing", "rival_features"] as const).flatMap((kind) => rivalPage(kind, domain, home, sitemap) ?? []));
    return (await Promise.all([...urls].map(cached))).flatMap((page) => (page == null ? [] : [page]));
  };
  const read = async (target: string): Promise<ResearchRead | null> => {
    const serp = await cachedSerp(researchSerps({ siteId, locale, target }, 0)[0]!, DRAFT_POLICY_VERSION);
    if (serp === null) return null;
    // A comparison's own products' pages are its first-hand evidence for their own offer; other rivals' stay out.
    const products = site === null || !compares({ target }) ? [] : namedRivals(site.rivals, report === null ? null : siteWritingMarket(site, report).market), compared = new Set(namedIn(target, products).flatMap((domain) => registrableDomain(domain) ?? [])),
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
      return ranked.length > 0 ? ranked : ownPagesRead(domain);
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
export type WeekRow = Pick<OpportunityRow, "id" | "target_query"> & { topUp?: boolean };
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
export async function checkWeekResearch(a: { siteId: string; scanId: string; rows: readonly WeekRow[]; now: Date }): Promise<Checks> {
  return [...(await weekCost(a.scanId, (cost) => researchHeld(a.siteId, a.rows, a.now, cost)))];
}
