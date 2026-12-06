// SPEC §7 *The content standard*: which rivals' own pages a page reads, and where each read page stands as a source.
// Judged from its address and its words, in code, at 0¢.
import { RESEARCH } from "@/lib/config/constants";
import { languagePack, SHAPES } from "@/lib/locale/language";
import type { Language, Place } from "@/lib/locale/locales";
import { withoutPlace } from "@/lib/locale/place";
import { brandOf, stemKey } from "@/lib/market/questions/select";
import { nameLetters, registrableDomain } from "@/lib/market/rivals/domains";
import { topicWords } from "@/lib/opportunities/intent";
import type { MarketFact } from "./research";

export type SourceTier = "primary" | "original" | "publication" | "review" | "vendor" | "other" | "wire";
/** Best first: the order a pack deals its claims in. Every tier above `vendor` is independent. */
export const TIERS: readonly SourceTier[] = ["primary", "original", "publication", "review", "vendor", "other", "wire"];
/** No outside site is cited on more of a site's pages in one committed week. */
const WEEK_PAGES_PER_SITE = 3;

export const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "").toLowerCase() : "");

export const sameSite = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);
const siteOf = (url: string): string => registrableDomain(url) ?? hostOf(url);

// What an address says about who wrote the page: a government's or an intergovernmental body's own host, or a host
// or first path segment that names documentation, help or support. Read off the address alone, for every business.
const AUTHORITY_HOST_RE =
  /(?:^|\.)(?:gov(?:\.[a-z]{2})?|gouv\.[a-z]{2}|gob\.[a-z]{2}|govt\.[a-z]{2}|gv\.at|admin\.ch|bund\.de|europa\.eu|gc\.ca|canada\.ca|nhs\.uk|int)$/;
const DOCS_LABEL_RE = /^(?:docs|developers?|support|help|learn|kb|documentation)$/;
const DOCS_SEGMENT_RE = /^(?:docs|documentation|help|support|developers?|kb|hc|knowledge-base|guidelines|guidance)$/;

/** Whether an address is a platform's or an authority's own documentation: a `primary` source. A rival's own help
 *  page is not one — a rival is read for what it sells, never as the authority on a task. */
export function primaryAddress(url: string, rivals: readonly string[] = []): boolean {
  const host = hostOf(url);
  if (host === "" || rivals.some((rival) => sameSite(host, rival))) return false;
  if (AUTHORITY_HOST_RE.test(host) || DOCS_LABEL_RE.test(host.split(".")[0] ?? "")) return true;
  return DOCS_SEGMENT_RE.test(new URL(url).pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "");
}

// A paid press-release wire, by its name in the address or the syndicated text: the seller's own word, never independent.
const WIRE_RE = /(?<![a-z])(?:pr ?newswire|business ?wire|globe ?newswire|accesswire|ein ?presswire|einnews|ab ?newswire|getnews|newsfile ?corp|prweb|openpr|prlog|issuewire|marketersmedia|send2press|24-7pressrelease|presswire)(?![a-z])/i;
export const pressWire = (url: string, text = ""): boolean => WIRE_RE.test(url) || WIRE_RE.test(text);

// General publications and analysts by their names, then review platforms, that a bot can read: an outside page here is independent by its host.
const PUBLICATIONS = ["searchengineland.com", "searchenginejournal.com", "digiday.com", "techcrunch.com", "theverge.com", "axios.com", "bbc.co.uk", "pewresearch.org", "forrester.com", "gartner.com"], REVIEWS = ["g2.com", "capterra.com", "trustradius.com", "omr.com"];
// A sponsor's paid post on a publication or review host, or on any news-search host, by its address or a line near the top: its sponsor's word.
const SPONSORED_PATH_RE = /\/(?:sponsored|sponsored-content|partner|partner-content|brandvoice)(?:\/|$)|-spa(?:\/|$)/i;
const SPONSORED_TEXT_RE = /\b(?:sponsored by|in partnership with)\b/i;
const sponsored = (url: string, text = "", news = false): boolean => {
  const host = hostOf(url);
  if (!news && ![...PUBLICATIONS, ...REVIEWS].some((each) => sameSite(host, each))) return false;
  return SPONSORED_PATH_RE.test(new URL(url).pathname) || SPONSORED_TEXT_RE.test(text.slice(0, 1_000));
};

/** The tier an address alone gives a page's first-hand claims, or none where only its words can say. */
export function addressTier(url: string, language: Language, rivals: readonly string[] = []): SourceTier | undefined {
  const host = hostOf(url), on = (hosts: readonly string[]): boolean => hosts.some((each) => sameSite(host, each));
  if (on(rivals) || pressWire(url)) return on(rivals) ? "vendor" : "wire";
  if (sponsored(url)) return undefined;
  return primaryAddress(url) || languagePack(language).officialHosts.test(host) ? "primary" : on(PUBLICATIONS) ? "publication" : on(REVIEWS) ? "review" : undefined;
}

/** How far either side of a claim's passage its page may state the method it was found by. */
const BESIDE = 400;
const said = (search: string): string => search.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The products a search names, in their order: a run of up to four of its words that spells the product's stored
 *  name, its domain's own label or its whole domain ("peec ai"), or that domain without a "try", "get" or "use" prefix. */
export function namedIn(search: string, products: readonly { domain: string; name?: string | null }[]): string[] {
  const words = said(search).split(" ");
  const runs = new Set<string>();
  for (let from = 0; from < words.length; from++) {
    for (let to = from + 1; to <= Math.min(words.length, from + 4); to++) runs.add(nameLetters(words.slice(from, to).join(" ")));
  }
  return products
    .filter((product) => [brandOf(product.domain), nameLetters(product.domain), nameLetters(product.domain.replace(/^(?:try|get|use)(?=[a-z0-9-]{3,}\.)/i, "")), nameLetters(product.name ?? "")].some((spelled) => spelled.length >= 3 && runs.has(spelled)))
    .map((product) => product.domain);
}

/** A page that compares options: a listicle, or a target shaped "X alternatives" in any language. */
const comparesOptions = (a: { target: string; options?: boolean }): boolean => a.options === true || SHAPES.alternatives.test(said(a.target));
/** A page that compares: one that compares options, or a target shaped "X vs Y" (which reads only what it names). */
export const compares = (a: { target: string; options?: boolean }): boolean => comparesOptions(a) || SHAPES.versus.test(said(a.target));

/** The rivals whose own pages a page reads: every one where it compares options, else those its searches name and any
 *  the site does not list as its own (a row's named competitor). A rival's page is read only where it is the subject. */
export function rivalsInScope(inForce: readonly string[], a: { searches: readonly string[]; options?: boolean; rivalNames?: readonly { domain: string; name: string | null }[] }): string[] {
  if (comparesOptions({ target: a.searches[0] ?? "", options: a.options })) return [...inForce];
  const products = inForce.map((domain) => ({ domain, name: a.rivalNames?.find((rival) => rival.domain === domain)?.name ?? null }));
  const named = new Set(a.searches.flatMap((search) => namedIn(search, products)));
  const listed = a.rivalNames === undefined ? null : new Set(a.rivalNames.map((rival) => rival.domain));
  return inForce.filter((domain) => named.has(domain) || (listed !== null && !listed.has(domain)));
}

/** What the study search is about, without the site's own place (a study is national; the vendor already reads in the place): on an "X alternatives" or "X vs Y" page, its market alone, else with no market the target with its product's name quoted so a name that is also words ("analyze ai") is searched as a name; on any other page its topic words in order, without the pack's function, generic, provider, list, price and year words, with its market only where fewer than two remain and it is not that one word. */
export function studySubject(a: { target: string; market?: string; language: Language; locale?: { place?: Place } }): string {
  const target = a.locale?.place === undefined ? a.target : withoutPlace(a.target, a.locale.place), market = (a.market ?? "").trim(), [name = "", ...rest] = target.toLowerCase().split(SHAPES.comparison), pack = languagePack(a.language), { agency, solution, best, asksPrice } = pack.shapes, topic = said(target).replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${[agency, solution, best, asksPrice].join("|")})(?![\\p{L}\\p{N}])`, "gu"), " ").split(/\s+/).filter((word) => word !== "" && !pack.stopWords.has(word) && !pack.genericTokens.has(word) && !/^\d{4}$/.test(word));
  if (!compares({ target })) return [...topic, ...(topic.length < 2 && market !== "" && !topic.some((word) => stemKey(word, a.language) === stemKey(market, a.language)) ? [market] : [])].join(" ") || target;
  return market || (rest.length === 0 || name.trim() === "" ? target : [`"${name.trim()}"`, ...rest.map((part) => part.trim())].filter(Boolean).join(" "));
}
// A text's topic words, stemmed; a page or story fits a topic where it holds at least half of its words.
export const topicStems = (text: string, language: Language): Set<string> => new Set(stemKey(text, language).split(" ").filter((word) => word !== ""));
export const holds = (topic: ReadonlySet<string>, text: string, language: Language, said = topicStems(text, language)): boolean => topic.size > 0 && [...topic].filter((word) => said.has(word)).length * 2 >= topic.size;
/** The study slots: the page's own study pages that keep theirs (credible, or stating their method), then the stories whose title fits `subject`, then its other study pages; and the stories off the subject, kept to follow every other claim. */
export function studySlots<T extends { title: string; text: string }>(studies: readonly T[], stories: readonly T[], a: { credible: (page: T) => boolean; subject: string; language: Language }): [T[], T[]] {
  const keeps = (page: T) => a.credible(page) || languagePack(a.language).studyMethod.test(page.text), topic = topicStems(a.subject, a.language), fits = (page: T) => holds(topic, page.title, a.language)
  return [[...studies.filter(keeps), ...stories.filter(fits), ...studies.filter((page) => !keeps(page))].slice(0, RESEARCH.studies), stories.filter((page) => !fits(page))];
}

/** The pages behind a site's stored market changes (the news its weekly pass already bought), dated inside `newsMaxAgeDays`, each with its publisher: most words shared with `subject` first (a ranking, none dropped), then newest. */
export function marketNewsRows(weeks: readonly { changes: unknown[] }[], today: Date, subject: string): { url: string; publishedAt: string; source: string }[] {
  const since = new Date(today.getTime() - RESEARCH.newsMaxAgeDays * 86_400_000).toISOString().slice(0, 10), words = topicWords(subject), claims = weeks.flatMap((week) => (week.changes as { title?: string; claims?: { url: string; publisher: string; publishedAt: string; quote?: string }[] }[]).flatMap((change) => (change.claims ?? []).map((claim) => ({ ...claim, shared: [...topicWords(`${change.title ?? ""} ${claim.quote ?? ""}`)].filter((word) => words.has(word)).length }))));
  return [...new Map(claims.filter((claim) => claim.publishedAt >= since).sort((x, y) => y.shared - x.shared || y.publishedAt.localeCompare(x.publishedAt)).map((claim) => [claim.url, { url: claim.url, publishedAt: claim.publishedAt, source: claim.publisher }])).values()];
}

/** Each site's first page before any site's second, otherwise in their order: two slots go to two sites wherever two are read. */
export function bySite<T extends { url: string }>(pages: readonly T[], seen = new Map<string, number>()): T[] {
  return pages.map((page) => ({ page, nth: seen.set(siteOf(page.url), (seen.get(siteOf(page.url)) ?? -1) + 1).get(siteOf(page.url))! })).sort((x, y) => x.nth - y.nth).map(({ page }) => page);
}

/** Each claim with its tier, and `capped` where its site already fills the week; a rival's own page is never capped. `names` are the
 *  products' names, so a third party's page that names two of them is a review or comparison site. */
export function tiered(facts: readonly MarketFact[], a: { rivals: readonly string[]; products: readonly string[]; names?: readonly { domain: string; name?: string | null }[]; language: Language; pages: readonly { url: string; text: string }[]; capped: ReadonlySet<string> }): MarketFact[] {
  const pack = languagePack(a.language);
  // A page's own study is stated beside the finding, never by a method word in its footer or a ratings blurb.
  const text = new Map(a.pages.map((page) => [page.url, page.text.replace(/\s+/g, " ")])), at = (fact: MarketFact): number => text.get(fact.url)?.indexOf(fact.passage) ?? -1;
  const methodBeside = (fact: MarketFact): boolean => pack.studyMethod.test(at(fact) < 0 ? fact.passage : text.get(fact.url)!.slice(Math.max(0, at(fact) - BESIDE), at(fact) + fact.passage.length + BESIDE));
  const wire = new Set(a.pages.filter((page) => pressWire(page.url, page.text)).map((page) => page.url));
  const products = [...a.products.map((domain) => ({ domain })), ...(a.names ?? [])];
  const review = new Set(a.pages.filter((page) => new Set(namedIn(page.text, products)).size >= 2).map((page) => page.url));
  // A roundup off a listed review or publication host whose own name stands as one of its options, an item beside another product's
  // (never a byline or "At X we tested…"), is that seller's word.
  const ownListed = (page: { url: string; text: string }): boolean =>
    page.text.split(/(?<!\d)[.!?](?=\s|$)/).some((sentence) => {
      const items = sentence.split(/[,;\n•·|]|\s(?:and|or|vs\.?|und|oder)\s/i), own = [{ domain: siteOf(page.url) }];
      return items.some((item) => namedIn(item, own).length > 0 && namedIn(item, products).length === 0) && items.some((item) => namedIn(item, products).length > 0);
    });
  const ownRoundup = new Set(a.pages.filter((page) => review.has(page.url) && ownListed(page)).map((page) => page.url));
  const paid = new Map(a.pages.filter((page) => sponsored(page.url, page.text)).map((page) => [page.url, namedIn(page.text, products).length > 0 ? "vendor" : "other"] as const));
  // A site two or more other sites cite as their original is a publisher.
  const citers = new Map<string, Set<string>>();
  for (const fact of facts) if (fact.via !== undefined) citers.set(siteOf(fact.url), (citers.get(siteOf(fact.url)) ?? new Set()).add(siteOf(fact.via)));
  const tierOf = (fact: MarketFact): SourceTier => {
    const host = hostOf(fact.url), byAddress = addressTier(fact.url, a.language, a.rivals);
    if (fact.product !== undefined || byAddress === "vendor") return "vendor";
    if (wire.has(fact.url) || byAddress === "wire") return "wire";
    if (paid.has(fact.url)) return paid.get(fact.url)!;
    if (fact.kind === "primary" || byAddress === "primary") return "primary";
    if (fact.via !== undefined && fact.secondHand !== true) return "original";
    if (a.products.some((product) => sameSite(host, product)) || (byAddress === undefined && ownRoundup.has(fact.url))) return "vendor";
    if (!review.has(fact.url) && fact.secondHand !== true && methodBeside(fact)) return "original";
    if (byAddress !== undefined && fact.secondHand !== true) return byAddress;
    if (fact.kind === "recent" || (fact.source !== undefined && !sponsored(fact.url, text.get(fact.url), true)) || (citers.get(siteOf(fact.url))?.size ?? 0) >= 2) return "publication";
    return review.has(fact.url) ? "review" : "other";
  };
  return facts.map((read) => secondHanded(read, pack.reported)).map((fact) => ({ ...fact, tier: tierOf(fact), ...(fact.product === undefined && a.capped.has(siteOf(fact.url)) ? { capped: true as const } : {}) }));
}

/** A passage that reports another party's finding is second-hand, and undated: its page's date is not the finding's.
 *  A news story's attribution is its own reporting, dated by the story. */
function secondHanded(fact: MarketFact, reported: RegExp): MarketFact {
  if (fact.product !== undefined || fact.kind === "recent" || (fact.secondHand !== true && !reported.test(fact.passage))) return fact;
  return Object.fromEntries(Object.entries({ ...fact, secondHand: true }).filter(([key]) => !["publishedAt", "modifiedAt", "datedBy", "ageAt"].includes(key))) as unknown as MarketFact;
}

/** A study page that stands as credible by its address alone: its first-hand claims tier primary or publication. */
export const credibleAt = (url: string, language: Language, rivals: readonly string[] = []): boolean => ["primary", "publication"].includes(addressTier(url, language, rivals) ?? "other");

/** Distinct sites at `review` or better among the claims whose address the written page cites. */
export function citedIndependent(claims: readonly Pick<MarketFact, "url" | "tier">[], cited: (url: string) => boolean): number {
  return new Set(claims.filter((claim) => cited(claim.url) && TIERS.indexOf(claim.tier ?? "other") <= TIERS.indexOf("review")).map((claim) => siteOf(claim.url))).size;
}

/** Best tier first and a capped site's or an off-subject story's claims after every other, each tier in the order `within` gives it. */
export function byTier<T extends { tier?: SourceTier; capped?: true; offSubject?: true }>(facts: readonly T[], within: (facts: T[]) => T[] = (same) => same): T[] {
  const at = (fact: T): number => (fact.capped === true || fact.offSubject === true ? TIERS.length : TIERS.indexOf(fact.tier ?? "other"));
  return [...TIERS.keys(), TIERS.length].flatMap((rank) => within(facts.filter((fact) => at(fact) === rank)));
}

/** The first `limit` claims, best first, where rivals' and products' own pages leave `room` slots to the other claims there are:
 *  an own page backs claims about its product only, and never fills the pack. */
export function withRoom<T extends { tier?: SourceTier }>(facts: readonly T[], limit: number, room: number): T[] {
  const others = facts.filter((fact) => fact.tier !== "vendor" && fact.tier !== "wire").length;
  let vendors = limit - Math.min(room, others);
  return facts.filter((fact) => fact.tier !== "vendor" || vendors-- > 0).slice(0, limit);
}

/** The outside sites already cited on `WEEK_PAGES_PER_SITE` of the site's other pages in the Monday-to-Sunday week of
 *  `day`, read from their stored `meta.marketFacts`. A rival's own page is not counted. None where the read fails. */
export async function cappedSites(siteId: string, own: string, day: string): Promise<Set<string>> {
  const monday = new Date(`${day}T00:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const sunday = new Date(monday.getTime() + 6 * 86_400_000).toISOString().slice(0, 10);
  const week = (await import("../store").then(({ generateStore }) => generateStore().citedFrom?.(siteId, monday.toISOString().slice(0, 10))).catch(() => undefined)) ?? [];
  const pages = new Map<string, number>();
  for (const row of week.filter((row) => row.day <= sunday && row.day !== day)) {
    const facts = Array.isArray(row.facts) ? (row.facts as { url?: unknown; product?: unknown }[]) : [];
    const sites = new Set(facts.flatMap((fact) => (typeof fact?.url === "string" && fact.product === undefined ? [siteOf(fact.url)] : [])));
    for (const site of sites) if (!sameSite(site, own)) pages.set(site, (pages.get(site) ?? 0) + 1);
  }
  return new Set([...pages].filter(([, count]) => count >= WEEK_PAGES_PER_SITE).map(([site]) => site));
}

/** What a draft's research cites, by tier (`meta.research.mix`). */
export interface SourceMix {
  tiers: Record<SourceTier, number>;
  domains: number;
  /** Distinct sites at `review` or better. */
  independent: number;
  rivalClaims: number;
  cappedSkipped: number;
}

/** The mix of `facts`, warned on (never stopped on) below the page's minimum of independent sites. */
export function mixOf(facts: readonly MarketFact[], a: { siteId: string; cappedSkipped: number; minimum: number }): SourceMix {
  const tiers = Object.fromEntries(TIERS.map((tier) => [tier, facts.filter((fact) => (fact.tier ?? "other") === tier).length])) as Record<SourceTier, number>;
  const independent = new Set(facts.filter((fact) => TIERS.indexOf(fact.tier ?? "other") <= TIERS.indexOf("review")).map((fact) => siteOf(fact.url))).size;
  const mix = { tiers, domains: new Set(facts.map((fact) => siteOf(fact.url))).size, independent, rivalClaims: facts.filter((fact) => fact.product !== undefined).length, cappedSkipped: a.cappedSkipped };
  if (independent < a.minimum) console.warn(JSON.stringify({ event: "draft_sources_few", siteId: a.siteId, independent, minimum: a.minimum }));
  return mix;
}
