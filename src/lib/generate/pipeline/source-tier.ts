// SPEC §7 *The content standard*: which rivals' own pages a page reads, and where each read page stands as a source.
// The address decides a rival's or a wire's page; the claims call's label decides the rest, at 0¢.
import { OUTSIDE_SITE_PAGES_A_WEEK } from "@/lib/config/constants";
import { hostOf } from "@/lib/host";
import { LANGUAGE_PACKS, languagePack, SHAPES } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { brandOf, stemKey } from "@/lib/market/questions/select";
import { nameLetters, registrableDomain } from "@/lib/market/rivals/domains";
import { addDays, mondayOf } from "@/lib/scan/weekly/week";
import type { SourceLabel } from "./claims-read";
import type { MarketFact } from "./research";

export type SourceTier = "primary" | "original" | "publication" | "review" | "vendor" | "other" | "wire";
/** Best first: the order a pack deals its claims in, which is the trust rank. */
export const TIERS: readonly SourceTier[] = ["primary", "original", "publication", "review", "vendor", "other", "wire"];

export const sameSite = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);
const siteOf = (url: string): string => registrableDomain(url) ?? hostOf(url);

// A paid press-release wire, by its name in the address or the syndicated text: the seller's own word, never independent.
const WIRE_RE = /(?<![a-z])(?:pr ?newswire|business ?wire|globe ?newswire|accesswire|ein ?presswire|einnews|ab ?newswire|getnews|newsfile ?corp|prweb|openpr|prlog|issuewire|marketersmedia|send2press|24-7pressrelease|presswire)(?![a-z])/i;
export const pressWire = (url: string, text = ""): boolean => WIRE_RE.test(url) || WIRE_RE.test(text);

export const said = (search: string): string => search.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The products a search names, in their order: a run of up to four of its words that spells the product's stored
 *  name, its domain's own label or its whole domain ("peec ai"), or that domain without a "try", "get" or "use" prefix. */
export function namedIn(search: string, products: readonly { domain: string; name?: string | null }[]): string[] {
  const words = said(search).split(" ");
  const runs = new Set<string>();
  for (let from = 0; from < words.length; from++) {
    for (let to = from + 1; to <= Math.min(words.length, from + 4); to++) runs.add(nameLetters(words.slice(from, to).join(" ")));
  }
  return products.filter((product) => spellingsOf(product).some((spelled) => runs.has(spelled))).map((product) => product.domain);
}

type Product = { domain: string; name?: string | null };

/** Whether a site is somebody else's under the business's own name: a bakery of the same name in another town. */
export function sharesName(product: Product, own: Product): boolean {
  const ours = spellingsOf(own);
  return !sameSite(product.domain, own.domain) && spellingsOf(product).some((spelled) => ours.includes(spelled));
}

/** The one competitor a search sets this business against ("acme vs rival"), by domain; else `null`. The words that name the
 *  business name nobody else, so each time it is named the competitor is read from the rest of the search. */
export function pairedRival(search: string, own: Product, products: readonly Product[]): string | null {
  if (!SHAPES.versus.test(said(search))) return null;
  const words = said(search).split(" "), ours = spellingsOf(own), others = products.filter((product) => !sameSite(product.domain, own.domain));
  const rests = words.flatMap((_, from) => [1, 2, 3, 4].flatMap((size) => (from + size <= words.length && ours.includes(nameLetters(words.slice(from, from + size).join(" "))) ? [[...words.slice(0, from), "vs", ...words.slice(from + size)].join(" ")] : [])));
  const named = new Set(rests.flatMap((rest) => namedIn(rest, others)));
  return named.size === 1 ? [...named][0]! : null;
}

const spellingsOf = (product: { domain: string; name?: string | null }): string[] =>
  [brandOf(product.domain), nameLetters(product.domain), nameLetters(product.domain.replace(/^(?:try|get|use)(?=[a-z0-9-]{3,}\.)/i, "")), nameLetters(product.name ?? "")].filter((spelled) => spelled.length >= 3);

// "ReachKit does both", "Omnius macht das": what it does was said in the sentence before.
const SAID_BEFORE_RE = /\b(?:does|do) (?:this|that|it|both|the same|all of)\b|\bmacht (?:das|es|beides)\b/i;
// An article or an instruction: a name after any other word ("Unlike Omnius, it…") is not what the sentence is about.
const BEFORE_NAME_RE = /^(?:the|choose|pick|use|try|take|go|der|die|das|wählen?|nehmen|nimm|nutzen?)$/;

/** Whether a sentence says by itself which product it is about: it opens on one's name, or on an article or an instruction
 *  and then the name ("Omnius is…", "The Missing Bean sells…", "Wählen Sie Omnius…"), and says no "it" of another. */
export function opensOnProduct(sentence: string, products: readonly { domain: string; name?: string | null }[]): boolean {
  const words = said(sentence.replace(/^(\p{L}+) Sie /u, "$1 ")).split(" "), spelled = products.flatMap(spellingsOf);
  if (SAID_BEFORE_RE.test(sentence) || LANGUAGE_PACKS.some((pack) => pack.backReferences.some((lead) => `${words.join(" ")} `.startsWith(`${lead} `)))) return false;
  // Two words or more may stand for a longer name: "Square Mile" is Square Mile Coffee.
  const names = (run: string, size: number): boolean => spelled.some((name) => name === nameLetters(run) || name === run.replaceAll(" ", "") || (size > 1 && run.length > 6 && name.startsWith(run.replaceAll(" ", ""))));
  return (BEFORE_NAME_RE.test(words[0]!) ? [0, 1] : [0]).some((from) => [1, 2, 3, 4].some((size) => from + size <= words.length && names(words.slice(from, from + size).join(" "), size)));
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

// A text's topic words, stemmed; a page fits a topic where it holds at least half of its words.
export const topicStems = (text: string, language: Language): Set<string> => new Set(stemKey(text, language).split(" ").filter((word) => word !== ""));
/** The words that say what a text is about: those every search shares ("best", "near me", "vs") set aside, unless it has no other. */
export function subjectStems(text: string, language: Language): Set<string> {
  const stems = topicStems(text, language), shared = languagePack(language).genericTokens;
  const own = new Set([...stems].filter((word) => !shared.has(word)));
  return own.size === 0 ? stems : own;
}
/** Whether a question belongs on a page for `target`: it holds half its subject words, all price words being one. Words
 *  naming a service or provider in any trade and the business's own `places` may count for a question, never against it. */
export function belongs(question: string, target: string, language: Language, places: readonly string[]): boolean {
  const price = (text: string): string[] => (SHAPES.asksPrice.test(text) ? ["price"] : []);
  const aside = topicStems([...languagePack(language).offering.providers, ...places].join(" "), language), subject = subjectStems(target, language);
  const said = new Set([...topicStems(question, language), ...price(question)]), own = new Set([...subject].filter((word) => !aside.has(word)));
  return [subject, own].some((words) => holds(words, question, language, said) || (words.size > 0 && holds(new Set([...words, ...price(target)]), question, language, said)));
}
export const holds = (topic: ReadonlySet<string>, text: string, language: Language, said = topicStems(text, language)): boolean => topic.size > 0 && [...topic].filter((word) => said.has(word)).length * 2 >= topic.size;

/** The sources with each owner once, by its site and by its name. */
export function byOwner<T extends { url: string; owner: string }>(sources: readonly T[]): T[] {
  const seen = new Set<string>();
  return sources.filter((source) => {
    const marks = [siteOf(source.url), nameLetters(source.owner)].filter((mark) => mark !== "");
    const known = marks.some((mark) => seen.has(mark));
    for (const mark of marks) seen.add(mark);
    return !known;
  });
}

/** The tier the claims call's label gives a page's claim; a study is `original` only for the page's own finding. */
const LABELED: Record<SourceLabel, SourceTier> = { official: "primary", publication: "publication", study: "other", seller: "vendor", list: "review", other: "other" };

/** Each claim with its tier, `capped` where its site already fills the week and `offSubject` where the call judged its page off the
 *  page's subject; a rival's own page is neither. A claim with no label keeps the tier it was stored with. */
export function tiered(facts: readonly MarketFact[], a: { rivals: readonly string[]; products: readonly string[]; pages: readonly { url: string; text: string }[]; capped: ReadonlySet<string> }): MarketFact[] {
  const wire = new Set(a.pages.filter((page) => pressWire(page.url, page.text)).map((page) => page.url));
  const tierOf = (fact: MarketFact): SourceTier => {
    const host = hostOf(fact.url), judged = fact.judged;
    if (fact.product !== undefined || [...a.rivals, ...a.products].some((each) => sameSite(host, each))) return "vendor";
    if (wire.has(fact.url) || pressWire(fact.url)) return "wire";
    if (fact.kind === "primary") return "primary";
    if (fact.via !== undefined) return "original";
    if (judged?.source === undefined) return fact.tier ?? "other";
    return judged.source === "study" && judged.ownFinding === true ? "original" : LABELED[judged.source];
  };
  const own = (fact: MarketFact): boolean => fact.product === undefined;
  return facts.map(secondHanded).map((fact) => ({ ...fact, tier: tierOf(fact), ...(own(fact) && a.capped.has(siteOf(fact.url)) ? { capped: true as const } : {}), ...(own(fact) && fact.judged?.onSubject === false ? { offSubject: true as const } : {}) }));
}

/** Whether the call judged a claim another party's finding. A news story's attribution is its own reporting. */
export const repeats = (fact: MarketFact): boolean => fact.product === undefined && fact.kind !== "recent" && fact.judged?.ownFinding === false;

/** A claim its page repeats is second-hand, and undated: its page's date is not the finding's. */
function secondHanded(fact: MarketFact): MarketFact {
  if (!repeats(fact)) return fact;
  return Object.fromEntries(Object.entries({ ...fact, secondHand: true }).filter(([key]) => !["publishedAt", "modifiedAt", "datedBy", "ageAt"].includes(key))) as unknown as MarketFact;
}

/** A counted source (SPEC §7 *Strong, recent sources*): a claim its site states first-hand, on the page's subject, whoever publishes it. */
export const firstHand = (claim: Pick<MarketFact, "secondHand" | "judged" | "offSubject">): boolean => claim.secondHand !== true && claim.judged?.ownFinding !== false && claim.offSubject !== true;

/** Distinct counted sites among the claims whose address the written page cites. */
export function citedIndependent(claims: readonly Pick<MarketFact, "url" | "secondHand" | "judged" | "offSubject">[], cited: (url: string) => boolean): number {
  return new Set(claims.filter((claim) => cited(claim.url) && firstHand(claim)).map((claim) => siteOf(claim.url))).size;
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

/** The outside sites already cited on `OUTSIDE_SITE_PAGES_A_WEEK` of the site's other pages in the Monday-to-Sunday week of
 *  `day`, read from their stored `meta.marketFacts`. A rival's own page is not counted. None where the read fails. */
export async function cappedSites(siteId: string, own: string, day: string): Promise<Set<string>> {
  const monday = mondayOf(day), sunday = addDays(monday, 6);
  const week = (await import("../store").then(({ generateStore }) => generateStore().citedFrom?.(siteId, monday)).catch(() => undefined)) ?? [];
  const pages = new Map<string, number>();
  for (const row of week.filter((row) => row.day <= sunday && row.day !== day)) {
    const facts = Array.isArray(row.facts) ? (row.facts as { url?: unknown; product?: unknown }[]) : [];
    const sites = new Set(facts.flatMap((fact) => (typeof fact?.url === "string" && fact.product === undefined ? [siteOf(fact.url)] : [])));
    for (const site of sites) if (!sameSite(site, own)) pages.set(site, (pages.get(site) ?? 0) + 1);
  }
  return new Set([...pages].filter(([, count]) => count >= OUTSIDE_SITE_PAGES_A_WEEK).map(([site]) => site));
}

/** What a draft's research cites, by tier (`meta.research.mix`). */
export interface SourceMix {
  tiers: Record<SourceTier, number>;
  domains: number;
  /** Distinct sites cited first-hand on the page's subject. */
  independent: number;
  rivalClaims: number;
  cappedSkipped: number;
}

/** The mix of `facts`, warned on (never stopped on) below the page's minimum of independent sites. */
export function mixOf(facts: readonly MarketFact[], a: { siteId: string; cappedSkipped: number; minimum: number }): SourceMix {
  const tiers = Object.fromEntries(TIERS.map((tier) => [tier, facts.filter((fact) => (fact.tier ?? "other") === tier).length])) as Record<SourceTier, number>;
  const independent = new Set(facts.filter(firstHand).map((fact) => siteOf(fact.url))).size;
  const mix = { tiers, domains: new Set(facts.map((fact) => siteOf(fact.url))).size, independent, rivalClaims: facts.filter((fact) => fact.product !== undefined).length, cappedSkipped: a.cappedSkipped };
  if (independent < a.minimum) console.warn(JSON.stringify({ event: "draft_sources_few", siteId: a.siteId, independent, minimum: a.minimum }));
  return mix;
}
