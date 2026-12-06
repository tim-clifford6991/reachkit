// SPEC §7 *The content standard*: which rivals' own pages a page reads, and where each read page stands as a source.
// The address decides a rival's, a wire's or a government's or academy's page; the claims call's label decides the rest, at 0¢.
import { RESEARCH } from "@/lib/config/constants";
import { languagePack, SHAPES } from "@/lib/locale/language";
import type { Language, Place } from "@/lib/locale/locales";
import { withoutPlace } from "@/lib/locale/place";
import { brandOf, stemKey } from "@/lib/market/questions/select";
import { nameLetters, registrableDomain } from "@/lib/market/rivals/domains";
import type { SourceLabel } from "./claims-read";
import type { MarketFact } from "./research";

export type SourceTier = "primary" | "original" | "publication" | "review" | "vendor" | "other" | "wire";
/** Best first: the order a pack deals its claims in. Every tier above `vendor` is independent. */
export const TIERS: readonly SourceTier[] = ["primary", "original", "publication", "review", "vendor", "other", "wire"];
/** No outside site is cited on more of a site's pages in one committed week. */
const WEEK_PAGES_PER_SITE = 3;

export const hostOf = (url: string): string => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "").toLowerCase() : "");

export const sameSite = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);
const siteOf = (url: string): string => registrableDomain(url) ?? hostOf(url);

// A government's, an intergovernmental body's or an academy's own host, read off the address alone, for every business.
const AUTHORITY_HOST_RE =
  /(?:^|\.)(?:gov(?:\.[a-z]{2})?|gouv\.[a-z]{2}|gob\.[a-z]{2}|govt\.[a-z]{2}|gv\.at|admin\.ch|bund\.de|europa\.eu|gc\.ca|canada\.ca|nhs\.uk|int|edu(?:\.[a-z]{2})?|ac\.[a-z]{2})$/;

/** Whether an address is a government's or an academy's own, a `primary` source; never a rival's. */
export function primaryAddress(url: string, rivals: readonly string[] = []): boolean {
  const host = hostOf(url);
  return host !== "" && !rivals.some((rival) => sameSite(host, rival)) && AUTHORITY_HOST_RE.test(host);
}

// A paid press-release wire, by its name in the address or the syndicated text: the seller's own word, never independent.
const WIRE_RE = /(?<![a-z])(?:pr ?newswire|business ?wire|globe ?newswire|accesswire|ein ?presswire|einnews|ab ?newswire|getnews|newsfile ?corp|prweb|openpr|prlog|issuewire|marketersmedia|send2press|24-7pressrelease|presswire)(?![a-z])/i;
export const pressWire = (url: string, text = ""): boolean => WIRE_RE.test(url) || WIRE_RE.test(text);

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
// A text's topic words, stemmed; a page fits a topic where it holds at least half of its words.
export const topicStems = (text: string, language: Language): Set<string> => new Set(stemKey(text, language).split(" ").filter((word) => word !== ""));
export const holds = (topic: ReadonlySet<string>, text: string, language: Language, said = topicStems(text, language)): boolean => topic.size > 0 && [...topic].filter((word) => said.has(word)).length * 2 >= topic.size;

/** The pages behind a site's stored market changes (the news its weekly pass already bought), dated inside `newsMaxAgeDays`, each with its publisher, newest first. */
export function marketNewsRows(weeks: readonly { changes: unknown[] }[], today: Date): { url: string; publishedAt: string; source: string }[] {
  const since = new Date(today.getTime() - RESEARCH.newsMaxAgeDays * 86_400_000).toISOString().slice(0, 10), claims = weeks.flatMap((week) => (week.changes as { claims?: { url: string; publisher: string; publishedAt: string }[] }[]).flatMap((change) => change.claims ?? []));
  return [...new Map(claims.filter((claim) => claim.publishedAt >= since).sort((x, y) => y.publishedAt.localeCompare(x.publishedAt)).map((claim) => [claim.url, { url: claim.url, publishedAt: claim.publishedAt, source: claim.publisher }])).values()];
}

/** Each site's first page before any site's second, otherwise in their order: two slots go to two sites wherever two are read. */
export function bySite<T extends { url: string }>(pages: readonly T[], seen = new Map<string, number>()): T[] {
  return pages.map((page) => ({ page, nth: seen.set(siteOf(page.url), (seen.get(siteOf(page.url)) ?? -1) + 1).get(siteOf(page.url))! })).sort((x, y) => x.nth - y.nth).map(({ page }) => page);
}

/** The tier the claims call's label gives a page's claim; a study is `original` only for the page's own finding. */
const LABELED: Record<SourceLabel, SourceTier> = { official: "primary", publication: "publication", study: "other", seller: "vendor", list: "review", other: "other" };

/** Each claim with its tier, `capped` where its site already fills the week and `offSubject` where the call judged its page off the
 *  page's subject; a rival's own page is neither. A claim with no label keeps the tier it was stored with. */
export function tiered(facts: readonly MarketFact[], a: { rivals: readonly string[]; products: readonly string[]; language: Language; pages: readonly { url: string; text: string }[]; capped: ReadonlySet<string> }): MarketFact[] {
  const wire = new Set(a.pages.filter((page) => pressWire(page.url, page.text)).map((page) => page.url));
  const tierOf = (fact: MarketFact): SourceTier => {
    const host = hostOf(fact.url), judged = fact.judged;
    if (fact.product !== undefined || [...a.rivals, ...a.products].some((each) => sameSite(host, each))) return "vendor";
    if (wire.has(fact.url) || pressWire(fact.url)) return "wire";
    if (fact.kind === "primary" || primaryAddress(fact.url)) return "primary";
    if (fact.via !== undefined && fact.secondHand !== true) return "original";
    if (judged?.source === undefined) return fact.tier ?? "other";
    return judged.source === "study" && judged.ownFinding === true && fact.secondHand !== true ? "original" : LABELED[judged.source];
  };
  const own = (fact: MarketFact): boolean => fact.product === undefined;
  return facts.map((read) => secondHanded(read, languagePack(a.language).reported)).map((fact) => ({ ...fact, tier: tierOf(fact), ...(own(fact) && a.capped.has(siteOf(fact.url)) ? { capped: true as const } : {}), ...(own(fact) && fact.judged?.onSubject === false ? { offSubject: true as const } : {}) }));
}

/** A claim the call judged another party's finding, or a followed original's sentence that attributes its figure (no call reads
 *  it), is second-hand, and undated: its page's date is not the finding's. A news story's attribution is its own reporting. */
function secondHanded(fact: MarketFact, reported: RegExp): MarketFact {
  const reports = fact.via === undefined ? fact.judged?.ownFinding === false : reported.test(fact.passage);
  if (fact.product !== undefined || fact.kind === "recent" || (fact.secondHand !== true && !reports)) return fact;
  return Object.fromEntries(Object.entries({ ...fact, secondHand: true }).filter(([key]) => !["publishedAt", "modifiedAt", "datedBy", "ageAt"].includes(key))) as unknown as MarketFact;
}

/** A strong source (SPEC §7 *The content standard*): `primary`, `original` or `publication`, on the page's subject. */
const strong = (claim: Pick<MarketFact, "tier" | "judged">): boolean => TIERS.indexOf(claim.tier ?? "other") <= TIERS.indexOf("publication") && claim.judged?.onSubject !== false;

/** Distinct strong sites among the claims whose address the written page cites. */
export function citedIndependent(claims: readonly Pick<MarketFact, "url" | "tier" | "judged">[], cited: (url: string) => boolean): number {
  return new Set(claims.filter((claim) => cited(claim.url) && strong(claim)).map((claim) => siteOf(claim.url))).size;
}

/** Best tier first and a capped site's or an off-subject page's claims after every other, each tier in the order `within` gives it. */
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
  /** Distinct strong sites. */
  independent: number;
  rivalClaims: number;
  cappedSkipped: number;
}

/** The mix of `facts`, warned on (never stopped on) below the page's minimum of independent sites. */
export function mixOf(facts: readonly MarketFact[], a: { siteId: string; cappedSkipped: number; minimum: number }): SourceMix {
  const tiers = Object.fromEntries(TIERS.map((tier) => [tier, facts.filter((fact) => (fact.tier ?? "other") === tier).length])) as Record<SourceTier, number>;
  const independent = new Set(facts.filter(strong).map((fact) => siteOf(fact.url))).size;
  const mix = { tiers, domains: new Set(facts.map((fact) => siteOf(fact.url))).size, independent, rivalClaims: facts.filter((fact) => fact.product !== undefined).length, cappedSkipped: a.cappedSkipped };
  if (independent < a.minimum) console.warn(JSON.stringify({ event: "draft_sources_few", siteId: a.siteId, independent, minimum: a.minimum }));
  return mix;
}
