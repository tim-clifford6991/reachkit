// SPEC §7 (*Two pools of facts*) — the research step: the second pool.
//
// The business facts are the customer's own pages (`./grounding.ts`). The market facts are read
// here, at writing time, from public pages: the target's top results out of the stored top ten, the
// **own** pricing and feature pages of each rival the page is about (`./source-tier.ts`), and the
// results of the title call's searches for its sources that the picking call chose
// (`./source-pick.ts`). Each claim carries its source's tier. *Current insights* buys a search of
// the news in place of the studies: what the market's category and its synonyms published inside 30
// days, each result with the date the search gives it and its source. A news search matches words,
// so each result it returns is then judged against the site's market, and only one that is about it
// is kept. A Q&A also buys the target's own SERP for Google's "People also ask" and its related
// searches, and one keyword overview that measures those searches' volume: its questions. Each
// claim is kept with the address it was read from and the date it was read, and is cited beside the
// sentence that uses it.
//
// **A claim is a quotation, checked in code.** The small tier is asked to
// copy claims out of the pages; a claim is kept only where its words occur
// on the page it names, so a model that paraphrased or invented yields
// nothing. A statistic whose data is older than three years is dropped.
//
// **A rival's page is read from the rival** (round 1): a comparison's cells are sourced to the
// product's own pricing and feature pages, never to a listicle about it. **The rival says where
// those pages are**: its home page's links and its sitemap are read, and the pricing page and the
// product or features page they name are the ones read — no address is guessed. A rival that names
// neither is not offered to the table.
//
// **What a rival's claim is, is the claim's own**: the claims call says of each whether it states
// the product's price, says what the product does, or neither. A rival's claim is kept as a pricing
// or a feature claim by that, whichever of its pages it was read from, and one that is neither — a
// customer count, a statistic about another product or the market — is not kept: it is no fact
// about the rival to set in a comparison.
//
// **Every read is ledgered and free** (`./read-page.ts`): a page is served
// from `fetches` where it was read inside `RESEARCH.freshnessDays`, else read
// at zero cents, all in parallel. The claim calls and the one
// search are paid, inside `CAPS.DRAFT_C`; a ceiling reached mid-step ends the
// step with what it has. *Current insights* pays for one more small call, the
// judgement of its news results.
//
// **A page that compares options reads more than its rivals in force**. Its options are the rivals
// in force and the products named on two or more of the top results it already read, by a link
// whose words spell the product's own domain; a listing site or a platform is no product, and one
// is an option only where its own pages are of the market's category and, for a local business,
// name its place. On a search shaped "{X} alternatives", in any supported language, X is the page's
// baseline: its own pages are read, and it is not one of the options. Each is still kept only where
// its own page yields a claim, and the own pages of at most `RESEARCH.options` products (four on
// any other page) are handed to the claim calls, each product's first page before any product's
// second.
//
// **Research never stops a page.** A site whose market yields no readable
// page is written from its business facts alone, as before this step.
import { CACHE_WINDOWS_D, RESEARCH } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { hostOf } from "@/lib/host";
import { visibleText } from "@/lib/measure/parse";
import type { StoredReport } from "@/lib/scan/report";
import type { WritingMarket } from "../voice/market";
import { languagePack, pagePathAlternation, SHAPES } from "@/lib/locale/language";
import { GENERIC_TOKENS } from "@/lib/market/questions/select";
import { topicWords } from "@/lib/opportunities/intent";
import { queryKey } from "@/lib/opportunities/cluster";
import { askedOfReport } from "@/lib/opportunities/derive/topics";
import { googleWrapper, isPlatformDomain, registrableDomain } from "@/lib/market/rivals/domains";
import type { Locale } from "@/lib/locale/locales";
import type { NewsRow, SerpOrganicRow } from "@/lib/vendors/dataforseo/types";
import { inTurn, newestCredible, ownPagesFirst } from "./claims";
import { PRICE_RE } from "../price";
import { byTier, cappedSites, compares, mixOf, namedIn, pressWire, rivalsInScope, sameSite, tiered, withRoom, type SourceMix, type SourceTier } from "./source-tier";
import { readClaims, type SourceLabel } from "./claims-read";
import { pickSources } from "./source-pick";
import { listingOnly, toOriginals } from "./original";
import { anchorsOf, fetchBody, readPage, type ReadPage } from "./read-page";
import type { ClaimDates } from "./dated";
import { keywordOverview, serpOrganic } from "@/lib/vendors/dataforseo";
import { cachedNews } from "@/lib/vendors/dataforseo/news";
import { newsFit } from "./news-fit";
import { addDays } from "@/lib/scan/weekly/week";
import { DRAFT_POLICY_VERSION } from "../cost";

export type MarketPageKind = "top_result" | "rival_pricing" | "rival_features" | "study" | "primary" | "recent";

/** One claim read off a public page, word for word, with its page's dates; a `recent` page's is the news search's where its markup states none. */
export interface MarketFact extends ClaimDates {
  url: string;
  /** The page's own title, which is what the sources list names it by. */
  title: string;
  readAt: Date;
  passage: string;
  kind: MarketPageKind;
  /** The rival whose own page this is, where it is one. */
  product?: string;
  /** On a rival's own page, the plan or tier the claim is true of, word for word as the page names
   * it — `null` where it is true of the product as a whole. A free trial is a plan. */
  plan?: string | null;
  /** On any other page, the rival the claim is about. */
  about?: string;
  /** Who published a `recent` page, as the news search names it. */
  source?: string;
  /** A statistic cited to its original publisher: the page that repeated it, a supporting source only. */
  via?: string;
  /** Another party's finding, with no figure in it, cited where it was repeated: never a counted source. */
  secondHand?: true;
  tier?: SourceTier;
  /** Ranked last: `capped` where its site is already cited on the week's limit of the site's pages, `offSubject` where the claims call judged its page off the page's subject. `judged` is the claims call's label of its page (`source`, `onSubject`) and of the claim (`ownFinding`), recorded for ranking; absent is not judged. */
  capped?: true; offSubject?: true; judged?: { source?: SourceLabel; onSubject?: boolean; ownFinding?: boolean };
}

/** A product whose own pages were read: what a comparison table may name. */
export interface ResearchedProduct {
  domain: string;
  pages: string[];
  /** The product's name as the top results that named it link it, where it was found there rather
   * than among the rivals in force. */
  name?: string;
}

/** One dated news result that was read, and whether it was judged to be about the site's market. */
export interface JudgedResult {
  url: string;
  title: string;
  publishedAt: string;
  source: string;
  onMarket: boolean;
}

/** What buyers ask about the target: Google's "People also ask" for it, and its related searches
 * that have a measured monthly volume. */
export interface BuyersAsk {
  peopleAlsoAsk: string[];
  related: { search: string; volume: number }[];
}

export interface MarketResearch {
  facts: MarketFact[];
  products: ResearchedProduct[];
  /** A Q&A's question sources, where the step was asked for them. */
  asked?: BuyersAsk;
  /** *Current insights*: every news result the judgement was asked about. */
  news?: JudgedResult[];
  /** The target's top results that were read; absent is none. Each with its H2 and H3 headings, where they were read off its markup. */
  topResults?: { url: string; headings?: string[] }[];
  /** On a search for alternatives to one product, that product's domain. It is the page's baseline
   * and no option. */
  baseline?: string;
  /** A SERP of its searches is still on the queue, or every claims call was lost: not measured, so the topic is tried again, never rested. */
  pending?: true;
  mix?: SourceMix;
}

export const NO_RESEARCH: MarketResearch = Object.freeze({ facts: [], products: [] });

/** No research bought: only the "People also ask" the stored report's SERPs
 *  for `searches` already hold, for a page built from the business's own
 *  facts (the offering page). */
export function storedAsk(report: Pick<StoredReport, "questions" | "serps">, searches: readonly string[]): MarketResearch {
  const wanted = new Set(searches.map(queryKey));
  const peopleAlsoAsk = askedOfReport(report).filter((serp) => wanted.has(queryKey(serp.term))).flatMap((serp) => serp.peopleAlsoAsk);
  return { ...NO_RESEARCH, asked: { peopleAlsoAsk: [...new Set(peopleAlsoAsk)], related: [] } };
}

export interface Wanted {
  url: string;
  kind: MarketPageKind;
  product?: string;
  publishedAt?: string;
  source?: string;
}

type RivalPageKind = "rival_pricing" | "rival_features";
const RIVAL_PAGE_KINDS: readonly RivalPageKind[] = ["rival_pricing", "rival_features"];
/** What the first segment of a rival's own address, or a link's whole
 *  label, has to say for the page to be its pricing page, or its product or
 *  features page. `/blog/pricing-update` is neither. */
const RIVAL_SEGMENT_RES = {
  rival_pricing: new RegExp(`^(?:pricing|prices?|plans?|${pagePathAlternation("pricing")})(?![a-z])`, "i"),
  rival_features: new RegExp(`^(?:features?|products?|platform|${pagePathAlternation("features", "product")})(?![a-z])`, "i"),
} as const;
/** The other pages a buyer weighs before paying: the terms, what it works with, how it delivers, its help. */
const BEFORE_PAYING_RE = /^(?:terms|refund|return|guarantee|warrant|faq|help|integration|connector|deliver|shipping|agb|garantie|rueckgabe|rückgabe|hilfe|integrationen|lieferung|versand)/i;
const PRICE_WORD_RE = new RegExp(`(?:^|-)(?:pricing|prices?|costs?|${pagePathAlternation("pricing")})(?:-|$)`, "i");
const RIVAL_LABEL_RES = {
  rival_pricing: new RegExp(`^(?:pricing|plans|${pagePathAlternation("pricing")})$`, "i"),
  rival_features: new RegExp(`^(?:features|product|platform|${pagePathAlternation("features", "product")})$`, "i"),
} as const;
const LOC_RE = /<loc>\s*(?:<!\[CDATA\[\s*)?([^<\]\s]+)/gi;
const FILE_RE = /\.(?!html?$)[a-z0-9]{2,5}$/i;

/**
 * The rival's own page of this kind, as the rival names it: among the links of its home page and
 * then the addresses of its sitemap, the one on its own host whose first path segment — or whose
 * link's label — names the kind. `/pricing` is taken before `/pricing-agencies`, a shallower
 * address before a deeper one, and a link before a sitemap entry. `null` where the rival names
 * none: no address is guessed.
 */
export function rivalPage(
  kind: RivalPageKind,
  domain: string,
  home: { html: string; url: string } | null,
  sitemap: readonly string[]
): string | null {
  let best: { url: string; rank: number } | null = null;
  for (const { url, segments, label } of ownAddresses(domain, home, sitemap)) {
    const first = segments[0]!, named = RIVAL_SEGMENT_RES[kind].exec(first);
    if (named === null && !RIVAL_LABEL_RES[kind].test(label)) continue;
    const rank = (named !== null && named[0].length === first.length ? 0 : 100) + Math.min(segments.length, 99);
    if (best === null || rank < best.rank) best = { url, rank };
  }
  return best?.url ?? null;
}

/** The pages on a rival's own host, its home page's links before its sitemap's addresses, each with the link's label. */
function ownAddresses(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[]): { url: string; segments: string[]; label: string }[] {
  const hosts = new Set([domain, ...(home === null ? [] : [hostOf(home.url)])]);
  return [...(home === null ? [] : anchorsOf(home.html)), ...sitemap.map((href) => ({ href, label: "" }))].flatMap(({ href, label }) => {
    if (!URL.canParse(href, home?.url ?? `https://${domain}/`)) return [];
    const url = new URL(href, home?.url ?? `https://${domain}/`), segments = url.pathname.split("/").filter(Boolean);
    return segments.length === 0 || !hosts.has(hostOf(url.href)) || FILE_RE.test(url.pathname) ? [] : [{ url: `${url.origin}${url.pathname}`, segments, label }];
  });
}

/** A rival's own article on its prices, read where its pricing page states none; never one that names another product. */
export function priceArticle(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[], others: readonly { domain: string; name?: string | null }[]): string | null {
  return ownAddresses(domain, home, sitemap).find(({ segments }) => segments.length > 1 && PRICE_WORD_RE.test(segments.at(-1)!) && !/(?:^|-)(?:vs|versus|alternatives?|alternativen?)(?:-|$)/i.test(segments.at(-1)!) && namedIn(segments.at(-1)!, others).length === 0)?.url ?? null;
}

/** The pages a buyer weighs before paying, for a comparison with this one rival: the shallowest first, one of each kind. */
export function beforePaying(domain: string, home: { html: string; url: string } | null, sitemap: readonly string[]): string[] {
  const kinds = new Map<string, { url: string; depth: number }>();
  for (const { url, segments, label } of ownAddresses(domain, home, sitemap)) {
    const kind = (BEFORE_PAYING_RE.exec(segments[0]!) ?? BEFORE_PAYING_RE.exec(label))?.[0].toLowerCase();
    // The terms say what is given back and what is added to the price, however deep they stand.
    const depth = kind === undefined || !/^(?:terms|refund|return|agb|rueckgabe|rückgabe)/.test(kind) ? segments.length : 0;
    if (kind !== undefined && depth < (kinds.get(kind)?.depth ?? Infinity)) kinds.set(kind, { url, depth });
  }
  return [...new Set([...kinds.values()].sort((x, y) => x.depth - y.depth).map((page) => page.url))].slice(0, RESEARCH.beforePaying);
}

/** The addresses a rival's sitemap lists: `/sitemap.xml`, else the one its
 *  `robots.txt` names; an index is followed into its first few sitemaps on
 *  the rival's own host. Empty where it publishes none. */
export async function sitemapOf(domain: string): Promise<string[]> {
  const locs = (xml: string): string[] => [...xml.matchAll(LOC_RE)].map((match) => match[1]!.replace(/&amp;/g, "&"));
  let first = await fetchBody(`https://${domain}/sitemap.xml`);
  if (first === null || !/<(?:urlset|sitemapindex)\b/i.test(first.html)) {
    const robots = await fetchBody(`https://${domain}/robots.txt`);
    const named = robots === null ? undefined : /^[ \t]*sitemap:[ \t]*(\S+)/im.exec(robots.html)?.[1];
    first = named === undefined ? null : await fetchBody(named);
  }
  if (first === null) return [];
  if (!/<sitemapindex\b/i.test(first.html)) return locs(first.html).slice(0, RESEARCH.sitemapUrls);
  const host = hostOf(first.url);
  const children = locs(first.html).filter((url) => hostOf(url) === host).slice(0, RESEARCH.sitemaps);
  const read = await Promise.all(children.map(fetchBody));
  return read.flatMap((child) => (child === null ? [] : locs(child.html))).slice(0, RESEARCH.sitemapUrls);
}

/** A product a top result names, and on how many of them. */
export interface NamedProduct {
  domain: string;
  name: string;
  on: number;
}

/**
 * The products the top results name: a site at least `namedOn` of the results link by words that
 * spell its domain — a round-up's "[Peec AI](https://peec.ai)". A result's own site, the
 * business's, and a listing site or platform are not products. Most-named first, then in the order
 * the results named them.
 */
export function namedProducts(pages: readonly Pick<ReadPage, "url" | "links">[], own: string, namedOn: number = RESEARCH.namedOn): NamedProduct[] {
  const found = new Map<string, { name: string; on: Set<string>; first: number }>();
  let seen = 0;
  for (const page of pages) {
    const site = registrableDomain(page.url) ?? hostOf(page.url);
    for (const { domain, name } of page.links ?? []) {
      if (sameSite(domain, own)) continue;
      const held = found.get(domain) ?? { name, on: new Set<string>(), first: seen++ };
      held.on.add(site);
      found.set(domain, held);
    }
  }
  return [...found.entries()]
    .filter(([, held]) => held.on.size >= namedOn)
    .sort(([, a], [, b]) => b.on.size - a.on.size || a.first - b.first)
    .map(([domain, held]) => ({ domain, name: held.name, on: held.on.size }));
}

/**
 * The product a search asks for alternatives to: where the search has the shape in any supported
 * language ("squarespace alternatives", "alternatives to british gas", "hilti alternativen"), the
 * first of `products` it names — a run of its words that spells the product's stored name, its
 * domain's own label or its whole domain ("peec ai"). `null` for any other search, and where it
 * names none of them.
 */
export function alternativesSubject(search: string, products: readonly { domain: string; name?: string | null }[]): string | null {
  return SHAPES.alternatives.test(search.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()) ? (namedIn(search, products)[0] ?? null) : null;
}

/** The stored top ten of the search the page targets, where the pass that
 *  wrote this report bought one. */
export function storedTopTen(report: StoredReport, searches: readonly string[]): string[] {
  if (report.questions.kind === "unmeasured") return [];
  const wanted = new Set(searches.map((search) => search.trim().toLowerCase()));
  const at = report.questions.value.findIndex((question) => wanted.has(question.search.keyword.trim().toLowerCase()));
  const serp = at === -1 ? undefined : report.serps[at];
  return serp === undefined || serp.kind === "unmeasured" ? [] : serp.value.organic.map((row) => row.url).filter((url) => googleWrapper(url) === null);
}

/** What a *current insights* page asks of the news, and the reports of its own event where it stands on one (`src/lib/hot`). */
interface RecentAsk {
  searches: readonly string[];
  days: number;
  market: Pick<WritingMarket, "category" | "synonyms" | "market">;
  event?: readonly { url: string; publishedAt?: string; source?: string }[];
}

interface RecentRead extends ReadPage {
  kind: "recent";
  publishedAt: string;
  source: string;
}

/** The reports of the page's own event, read whole: the weekly pass kept a few quotations of each, and held them to the market. */
async function eventPages(c: CostContext, event: NonNullable<RecentAsk["event"]>): Promise<RecentRead[]> {
  const reads = await Promise.all(event.slice(0, RESEARCH.recentPages).map(async (report) => ({ report, read: await readPage(c, report.url, report.publishedAt) })));
  return reads.flatMap(({ report, read }) => {
    const publishedAt = read?.publishedAt ?? report.publishedAt;
    return read === null || publishedAt === undefined ? [] : [{ ...read, kind: "recent" as const, publishedAt, source: report.source ?? hostOf(read.url) }];
  });
}

/** *Current insights*: what the news search dates inside the window, read. One search a term, each
 * ledgered; the results are taken in turn so no term is the whole page, and read until
 * `RESEARCH.recentJudged` are held. A page that states its own date is held to it.
 *
 * The search matches words, so `newsFit` then judges each read result
 * against the market, and the first `RESEARCH.recentPages` it
 * calls about the market are kept. A result it does not answer for is not
 * kept, and where the call cannot be made or does not answer, none is. */
async function recentPages(
  c: CostContext,
  a: { siteId: string; locale: Locale; today: Date; recent: RecentAsk },
  notOurs: (url: string) => boolean,
  taken: ReadonlySet<string>
): Promise<{ pages: RecentRead[]; news: JudgedResult[]; held: number }> {
  const today = a.today.toISOString().slice(0, 10), since = addDays(today, -a.recent.days);
  const inWindow = (day: string): boolean => day >= since && day <= today;
  // Only what the asking step bought: a resolved read can outlast the time the write step has left, and an unresolved one links no page.
  const results = (await Promise.all(newsReads(a).map((read) => cachedNews(read, DRAFT_POLICY_VERSION)))).flatMap((news) => (news === null ? [] : [news.filter((row) => inWindow(row.publishedAt) && notOurs(row.url) && !taken.has(row.url))]));
  const dated: NewsRow[] = [];
  for (let round = 0; results.some((rows) => rows[round] !== undefined); round++) {
    for (const rows of results) {
      const row = rows[round];
      if (row !== undefined && !dated.some((held) => held.url === row.url)) dated.push(row);
    }
  }
  const pages: RecentRead[] = [];
  for (let at = 0; at < dated.length && pages.length < RESEARCH.recentJudged; at += RESEARCH.recentRead) {
    const batch = dated.slice(at, at + RESEARCH.recentRead);
    const reads = await Promise.all(batch.map((row) => readPage(c, row.url)));
    reads.forEach((read, index) => {
      if (read === null) return;
      const row = batch[index]!;
      const publishedAt = read.publishedAt ?? row.publishedAt;
      if (inWindow(publishedAt)) pages.push({ ...read, kind: "recent", publishedAt, datedBy: read.publishedAt === undefined ? "serp" : read.datedBy!, source: row.source });
    });
  }
  const read = pages.slice(0, RESEARCH.recentJudged);
  if (read.length === 0 || c.capHit()) return { pages: [], news: [], held: results.length };

  const verdicts = await newsFit(c, { locale: a.locale, market: a.recent.market, fallback: newsReads(a)[0]?.query ?? "", results: read });
  if (verdicts === null) return { pages: [], news: [], held: results.length };
  const about = (index: number): boolean => { const verdict = verdicts.get(index); return verdict !== undefined && !("not" in verdict); };
  // A dated event before an explainer: the page is about one change.
  const weak = (page: RecentRead): boolean => "weak" in (verdicts.get(read.indexOf(page)) ?? {});
  const kept = read.filter((_, index) => about(index));
  return {
    pages: [...kept.filter((page) => !weak(page)), ...kept.filter(weak)].slice(0, RESEARCH.recentPages),
    news: read.map((page, index) => ({ url: page.url, title: page.title, publishedAt: page.publishedAt, source: page.source, onMarket: about(index) })),
    held: results.length,
  };
}

/** A *current insights* page's news searches, each term once, from the past month, with Google's links resolved: the day's asking step buys them. */
export const newsReads = (a: { siteId: string; locale: Locale; recent: { searches: readonly string[] } }) =>
  [...new Set(a.recent.searches.map((term) => term.trim()).filter((term) => term !== ""))].slice(0, RESEARCH.newsSearches).map((query) => ({ query, locale: a.locale, scope: { site: a.siteId }, freshnessDays: CACHE_WINDOWS_D.news, resolveRedirects: true as const, searchParam: "&tbs=qdr:m" as const }));

type SerpRead = Parameters<typeof serpOrganic>[1];

/** The target's SERP and the searches the title call wrote for the page's sources: on the normal queue, whose links are not `goto` redirects. A draft's earlier job step posts the same reads. */
export function researchSerps(a: { siteId: string; locale: Locale; target: string; look?: readonly string[]; recent?: unknown }, waitMs: number): SerpRead[] {
  const base = { locale: a.locale, mode: "std", untilMs: Date.now() + waitMs, loadAsyncAiOverview: false, scope: { site: a.siteId }, freshnessDays: CACHE_WINDOWS_D.serp } as const;
  return [{ ...base, query: a.target }, ...(a.recent === undefined ? (a.look ?? []).slice(0, RESEARCH.looks).map((query) => ({ ...base, query })) : [])];
}

/** One SERP, read for its organic results, its "People also ask" and its related searches.
 * Ledgered; `null` where the call fails. */
async function askedBeside(c: CostContext, read: SerpRead): Promise<{ organic: string[]; peopleAlsoAsk: string[]; searches: string[] } | null> {
  const serp = await serpOrganic(c, read);
  if (serp.kind === "unmeasured") return null;
  return {
    organic: serp.value.organic.map((row) => row.url).filter((url) => googleWrapper(url) === null),
    peopleAlsoAsk: [...(serp.value.peopleAlsoAsk ?? [])],
    searches: [...new Set((serp.value.relatedSearches ?? []).map((search) => search.trim().toLowerCase()))],
  };
}

/** The related searches that have a measured volume: one keyword-overview
 *  call for at most `RESEARCH.relatedSearches` of them. Ledgered; none where
 *  the call fails or the ceiling is met. */
async function withVolume(c: CostContext, locale: Locale, searches: readonly string[]): Promise<BuyersAsk["related"]> {
  const asked = searches.slice(0, RESEARCH.relatedSearches);
  if (asked.length === 0 || c.capHit()) return [];
  const volumes = await keywordOverview(c, { keywords: asked, locale });
  if (volumes.kind === "unmeasured") return [];
  const volumeOf = new Map(volumes.value.map((row) => [row.keyword, row.searchVolume]));
  return asked.map((search) => ({ search, volume: volumeOf.get(search) ?? 0 })).filter((row) => row.volume > 0);
}

export async function researchMarket(
  c: CostContext,
  a: {
    siteId: string;
    /** The site's country and language: every search this step buys is made in it. */
    locale: Locale;
    domain: string;
    /** The target search and every search the row absorbed. */
    searches: readonly string[];
    report: StoredReport;
    /** The rival domains and names recorded for the site. */
    rivals: readonly string[];
    /** The rivals in force with the names the market calls them by, where it names them: what an alternatives search is read against. */
    rivalNames?: readonly { domain: string; name: string | null }[];
    /** A page that compares options: the rivals in force and the products its top results name, inside `RESEARCH.options`, and an
     *  alternatives search's product is read as its baseline. */
    options?: boolean;
    /** A how-to: its claims are the task's own instructions. */
    howTo?: boolean;
    /** The one competitor a comparison sets the site against (`pairedRival`): more of its own pages are read. */
    paired?: string | null;
    /** The market's category and its synonyms: a product the results name is an option only where its own pages share a word with them. */
    marketWords?: readonly string[];
    today: Date;
    /** *Current insights*: in place of the studies, the news is searched for each of `searches` —
     * the market's category, then its synonyms — and a result is kept where it is dated inside
     * `days` and is about `market`. */
    recent?: RecentAsk;
    /** A Q&A, or a comparison that may be written as one: what buyers ask about the target is read too. */
    questions?: boolean;
    /** The searches the title call wrote for the page's sources; none, no search for them. */
    look?: readonly string[]; page?: string; sources: number;
    /** The commit's readable results, in order (SPEC §7): read before the stored top ten, the fourth the spare. */
    urls?: readonly string[];
  }
): Promise<MarketResearch> {
  const target = a.searches[0];
  if (target === undefined || c.capHit()) return NO_RESEARCH;
  const own = hostOf(a.domain);
  const inForce = [...new Set(a.rivals.map((rival) => rival.trim().toLowerCase()).filter((rival) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(rival)))]
    .filter((rival) => !sameSite(rival, own));
  const notOurs = (url: string): boolean => hostOf(url) !== "" && !sameSite(hostOf(url), own);
  const readRival = async (domain: string) => {
    // The rival's own links and sitemap say where its pages are.
    const [home, sitemap] = await Promise.all([fetchBody(`https://${domain}/`), sitemapOf(domain)]);
    const named = RIVAL_PAGE_KINDS.map((kind) => ({ kind, url: rivalPage(kind, domain, home, sitemap) }));
    // One page that is both is read once.
    const wanted = named.filter((page, index) => page.url !== null && named.findIndex((other) => other.url === page.url) === index);
    const more = domain === a.paired ? beforePaying(domain, home, sitemap).filter((url) => !wanted.some((page) => page.url === url)) : [];
    const rows = await Promise.all([...wanted, ...more.map((url) => ({ kind: "rival_features" as const, url }))].map(async (page) => ({ domain, kind: page.kind, read: await readPage(c, page.url!) })));
    // A price its own article states stands where no page read so far states one.
    const article = rows.some((row) => PRICE_RE.test(row.read?.text ?? "")) ? null : priceArticle(domain, home, sitemap, [...inForce.map((rival) => ({ domain: rival })), ...(a.rivalNames ?? [])].filter((rival) => rival.domain !== domain));
    if (article !== null) rows.push({ domain, kind: "rival_pricing", read: await readPage(c, article) });
    return { domain, home: home === null ? "" : visibleText(home.html), rows };
  };
  const same = (left: string, right: string): boolean => sameSite(left, right) || sameSite(right, left);

  // 1. The network, in parallel: the top results, each rival's two pages, then on a page that compares options the products
  //    its top results name. The target's SERP, bought once first, gives today's results and what buyers ask.
  const stored = a.urls?.length ? [...a.urls] : storedTopTen(a.report, a.searches);
  // A stored list short of the page's sources is topped up from today's results.
  const short = stored.length < a.sources;
  let pending = false;
  const [targetRead, ...lookReads] = researchSerps({ ...a, target }, RESEARCH.queueWaitS * 1000).map((read) => ({ ...read, onFailure: (failed: { taskId?: string }) => void (pending ||= failed.taskId !== undefined) }));
  const beside = a.questions === true || short ? await askedBeside(c, targetRead!) : null;
  const topTen = [...new Set([...stored, ...(short ? (beside?.organic ?? []) : [])])].filter(notOurs);
  // The own pages read, only of the rivals the page is about: eight products on a listicle, four on any other page.
  const bound = a.options === true ? RESEARCH.options : RESEARCH.rivals;
  // On a page that compares, a product the search names is read from its own site, listed or not: the result spelling its name.
  const sites = [...topTen, ...(beside?.organic ?? [])].map(registrableDomain).filter((domain): domain is string => domain !== null && !isPlatformDomain(domain) && !sameSite(domain, own));
  const first = [...new Set([...rivalsInScope(inForce, a), ...(compares({ target, options: a.options }) ? namedIn(target, sites.filter((domain) => !inForce.some((rival) => same(domain, rival))).map((domain) => ({ domain }))) : [])])].slice(0, bound);
  // The week's other pages, read at 0¢: a site cited on enough of them ranks last here (`a.page` ends in its date).
  const capped = a.page === undefined ? new Set<string>() : await cappedSites(a.siteId, own, /\d{4}-\d{2}-\d{2}$/.exec(a.page)?.[0] ?? a.today.toISOString().slice(0, 10));
  const [topReads, firstReads] = await Promise.all([Promise.all(topTen.map((url) => readPage(c, url))), Promise.all(first.map(readRival))]);
  const readable = topReads.filter((read) => read !== null);
  // The products named on the top results already read, up to `namedFrom` of them; the claim calls still read `topResults`.
  const named = a.options === true ? namedProducts(readable.slice(0, RESEARCH.namedFrom), own) : [];
  const names = new Map<string, string>(named.map((product) => [product.domain, product.name]));
  // The product an alternatives search is about: a rival in force, a product the results name, or a site of the top ten.
  const baseline =
    a.options === true
      ? alternativesSubject(target, [
          ...inForce.map((domain) => ({ domain, name: a.rivalNames?.find((rival) => rival.domain === domain)?.name ?? null })),
          ...named,
          ...topTen.flatMap((url) => {
            const domain = registrableDomain(url);
            return domain === null || isPlatformDomain(domain) ? [] : [{ domain }];
          }),
        ])
      : null;
  // A product the results name, beside the rivals in force, read to judge whether it is an option at all. Its reads are free.
  const onResults = named.map((product) => product.domain).filter((domain) => domain !== baseline && ![...inForce, ...first].some((rival) => same(domain, rival)));
  const spare = onResults.slice(0, bound);
  const moreReads = await Promise.all([...(baseline === null || first.some((rival) => same(rival, baseline)) ? [] : [baseline]), ...spare].map(readRival));
  const byDomain = new Map([...firstReads, ...moreReads].map((read) => [read.domain, read] as const));
  // A product found on the results is an option only where its own pages are of the market's
  // category and, for a business that serves one place, name that place; a rival in force fits
  // already, and the baseline is the subject.
  const category = new Set((a.marketWords ?? []).flatMap((words) => [...topicWords(words)]).filter((word) => !GENERIC_TOKENS.has(word)));
  const place = [a.locale.place?.name, a.locale.place?.region].flatMap((name) => (name === undefined || name.trim() === "" ? [] : [name.toLowerCase()]));
  const fits = (domain: string): boolean => {
    const read = byDomain.get(domain);
    if (read === undefined) return false;
    const text = [read.home, ...read.rows.map((row) => row.read?.text ?? "")].join(" ");
    const said = topicWords(text);
    const lower = text.toLowerCase();
    return (category.size === 0 || [...category].some((word) => said.has(word))) && (place.length === 0 || place.some((name) => lower.includes(name)));
  };
  const others = [...first.filter((domain) => domain !== baseline), ...spare.filter(fits)];
  // The own pages of at most `bound` products, the baseline first.
  const rivalDomains = [...(baseline === null ? [] : [baseline]), ...others].slice(0, bound);
  const rivalRows = rivalDomains.map((domain) => byDomain.get(domain)?.rows ?? []);
  // Each product's first page before any product's second, so the claim calls reach every option.
  const rivalReads = a.options === true ? [0, 1, 2].flatMap((at) => rivalRows.flatMap((rows) => (rows[at] === undefined ? [] : [rows[at]]))) : rivalRows.flat();

  // 2. The results of the page's own searches the picking call says are strong sources on its subject.
  const event = await eventPages(c, a.recent?.event ?? []);
  const taken = new Set([...topTen, ...event.map((page) => page.url)]);
  const recent = a.recent === undefined ? null : await recentPages(c, { ...a, recent: a.recent }, notOurs, taken);
  const skipped = new Set<string>();
  const found: (ReadPage & Wanted)[] = [...event, ...(recent?.pages ?? [])].slice(0, RESEARCH.recentPages);
  // Nobody's sales page, no paid press-release wire, and no site the week already cites enough.
  const eligible = (row: { url: string }): boolean => notOurs(row.url) && googleWrapper(row.url) === null && !pressWire(row.url) && !taken.has(row.url) && ![...inForce, ...rivalDomains, ...capped].some((rival) => sameSite(hostOf(row.url), rival));
  // Today's order across the searches: each one's first result, then each one's second.
  const results = (c.capHit() ? [] : await Promise.all(lookReads.map((read) => serpOrganic(c, read)))).flatMap((serp) => (serp.kind === "unmeasured" ? [] : serp.value.organic)).sort((x, y) => x.position - y.position);
  for (const site of results.map((row) => registrableDomain(row.url) ?? hostOf(row.url))) if (capped.has(site)) skipped.add(site);
  // The pages the news and the top results report on stand beside the searches' own results: the picking call takes the subject's own source first.
  const reported = [...found, ...readable.slice(0, RESEARCH.topResults)].flatMap((read) => (read.reports ?? []).filter((page) => !listingOnly(page.url)).map((page): SerpOrganicRow => ({ url: page.url, title: page.label, domain: hostOf(page.url), position: 0, snippet: `Linked by "${read.title}"${page.said === undefined ? "" : `: ${page.said}`}` })));
  const picked = await pickSources(c, { locale: a.locale, search: target, results: [...new Map([...reported, ...results].filter(eligible).map((row) => [row.url, row])).values()] });
  // A page about what another party published gives its place to that party's own page.
  const reads = await Promise.all(picked.map(async (row) => {
    const read = await readPage(c, row.url, row.publishedAt), original = read?.reports?.find((page) => page.subject && eligible(page));
    return (original === undefined ? null : await readPage(c, original.url)) ?? read;
  }));
  for (const read of reads) if (read !== null && !found.some((held) => held.url === read.url)) found.push({ ...read, kind: "study" });

  // 2b. A Q&A's related searches measured before the claim calls, so a ceiling met there does not cost the page its
  //     questions. Only the page's own SERP is asked: another search's questions are another page's.
  const asked: BuyersAsk | null = a.questions !== true ? null : { peopleAlsoAsk: [...new Set(beside?.peopleAlsoAsk ?? [])], related: beside === null ? [] : await withVolume(c, a.locale, beside.searches) };

  // The recent pages lead on a *current insights* page: they are what it is written from, and the claim calls read the first pages only.
  const pages: (ReadPage & Wanted)[] = [
    ...(a.recent === undefined ? [] : found),
    // The page's own searches' results before the rivals' own pages.
    ...readable.slice(0, RESEARCH.topResults).filter((read) => !event.some((page) => page.url === read.url)).map((read) => ({ ...read, kind: "top_result" as const })),
    ...(a.recent === undefined ? found : []),
    ...rivalReads.flatMap((row) => (row.read === null ? [] : [{ ...row.read, kind: row.kind, product: row.domain }])),
  ];

  // 3. The claims, a few pages a call, each kept only where its page says it. The products the search names lead, each one's own
  //    pages dealt to both calls, so a comparison is never held for a page cut off.
  const lead = namedIn(target, rivalDomains.map((domain) => ({ domain, name: names.get(domain) ?? a.rivalNames?.find((rival) => rival.domain === domain)?.name ?? null })));
  const facts = await readClaims(c, [...lead.flatMap((domain) => pages.filter((page) => page.product === domain)), ...pages.filter((page) => page.product === undefined || !lead.includes(page.product))], { locale: a.locale, search: target, rivals: [...new Set([...rivalDomains, ...inForce, ...named.map((product) => product.domain)])], today: a.today, siteId: a.siteId, page: a.page, howTo: a.howTo, onLost: () => void (pending = true) });

  // A repeated figure goes to its original at 0¢ or goes. Then best tier first, newest credible first and one claim a page in turn inside each, own pages leaving room.
  const tiers = { rivals: inForce, products: [...inForce, ...named.map((product) => product.domain)], pages, capped };
  const sourced = await toOriginals(ownPagesFirst(facts), pages, languagePack(a.locale.language).reported, (url) => readPage(c, url));
  const ordered = withRoom(byTier(newestCredible(tiered(sourced, tiers), a.today), (tier) => inTurn(tier, pages)), RESEARCH.briefFacts, RESEARCH.outsideRoom);
  for (const fact of ordered) if (fact.capped === true) skipped.add(registrableDomain(fact.url) ?? hostOf(fact.url));
  const minimum = compares({ target, options: a.options }) ? 1 : 2;
  const products = rivalDomains
    .map((domain) => ({ domain, pages: [...new Set(ordered.filter((fact) => fact.product === domain).map((fact) => fact.url))], ...(names.has(domain) ? { name: names.get(domain)! } : {}) }))
    .filter((product) => product.pages.length > 0);
  const research: MarketResearch = {
    facts: ordered,
    products,
    topResults: pages.filter((page) => page.kind === "top_result").map((page) => ({ url: page.url, ...(page.headings === undefined ? {} : { headings: page.headings }) })),
    ...(recent === null ? {} : { news: recent.news }),
    ...(baseline === null ? {} : { baseline }),
    ...(pending ? { pending: true as const } : {}),
    mix: mixOf(ordered, { siteId: a.siteId, cappedSkipped: skipped.size, minimum }),
  };
  console.log(JSON.stringify({ event: "draft_researched",
    siteId: a.siteId,
    pagesRead: pages.length,
    topResults: pages.filter((page) => page.kind === "top_result").length,
    rivalPages: pages.filter((page) => page.kind === "rival_pricing" || page.kind === "rival_features").length,
    studies: pages.filter((page) => page.kind === "study").length, looks: lookReads.map((read) => read.query),
    recent: pages.filter((page) => page.kind === "recent").length,
    newsOffMarket: recent === null ? null : recent.news.filter((result) => !result.onMarket).length, newsHeld: recent === null ? null : recent.held,
    facts: ordered.length,
    originals: ordered.filter((fact) => fact.via !== undefined).length,
    secondHand: ordered.filter((fact) => fact.secondHand === true).length,
    products: products.length,
    namedProducts: a.options === true ? named.length : null,
    baseline,
    peopleAlsoAsk: asked === null ? null : asked.peopleAlsoAsk.length,
    relatedSearches: asked === null ? null : asked.related.length,
  }));
  return { ...research, ...(asked === null ? {} : { asked }) };
}
