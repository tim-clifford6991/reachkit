// src/lib/market/infer/brief.ts — the one reading of a paying business (SPEC §2): what it sells, who buys and why, how it
// speaks, the words its market is searched by and who sets its industry's facts. One model call; every later step reads what
// it stored, and nothing else describes the business.
//
// What the model answers is checked here against the pages it was given: a claim or a difference no page says word for word is
// dropped, and any other line without a passage is marked assumed.
import { createHash } from "node:crypto";
import { z } from "zod";
import { BRIEF, MARKET_TERMS, PROFILE_LIST_BOUNDS, VOICE_LIST_MAX } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { found } from "@/lib/first-page/question";
import { llm } from "@/lib/llm";
import { readsAsUnread } from "@/lib/locale/language";
import type { Locale, Place } from "@/lib/locale/locales";
import { BUSINESS_KINDS, BUSINESS_KIND_NAMES } from "@/lib/market/kinds";
import { normaliseProfile, REACHES } from "@/lib/market/questions/profile";
import { registrableDomain } from "@/lib/market/rivals/domains";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import { isPlaceholder } from "@/lib/measure/placeholder";
import { servingEvidence } from "@/lib/locale/serving";
import { placeOf } from "@/lib/locale/place";
import type { VoiceSummary } from "@/lib/site-profile/types";
import { boundEvidence, type EvidencePage, type MarketEvidence } from "./evidence";
import type { Brief, BriefLine, MarketConclusion } from "./types";

const atMost = <T extends z.ZodType>(max: number, item: T) =>
  z.preprocess((value) => (Array.isArray(value) ? value.slice(0, max) : value), z.array(item).max(max));
const words = (max: number) => atMost(max, z.string());
const SAID = z.strictObject({ text: z.string(), quote: z.string() });

export const BRIEF_SCHEMA = z.strictObject({
  name: z.string().nullable(),
  category: z.string(),
  categoryReason: z.string(),
  synonyms: words(4),
  offeringType: z.string(),
  kind: z.enum(BUSINESS_KIND_NAMES as [string, ...string[]]),
  reach: z.enum(REACHES),
  servesCity: z.string(),
  servesRegion: z.string().optional(),
  buyer: SAID,
  job: SAID,
  audienceTerms: words(PROFILE_LIST_BOUNDS.audienceTerms.max),
  offerings: atMost(PROFILE_LIST_BOUNDS.offerings.max, z.strictObject({ name: z.string(), category: z.string(), weight: z.number() })),
  products: words(VOICE_LIST_MAX.products),
  claims: words(VOICE_LIST_MAX.claims),
  differences: atMost(5, SAID),
  namedRivals: words(PROFILE_LIST_BOUNDS.namedRivals.max),
  brandTokens: words(PROFILE_LIST_BOUNDS.brandTokens.max),
  vocabulary: words(PROFILE_LIST_BOUNDS.vocabulary.max),
  notOurMarket: words(6),
  watch: words(4),
  terms: atMost(MARKET_TERMS.MAX, z.strictObject({ term: z.string(), otherMeaning: z.boolean() })),
  needs: words(MARKET_TERMS.NEEDS),
  industry: atMost(BRIEF.industry, z.strictObject({ name: z.string(), domain: z.string(), sets: z.string() })),
  voice: z.strictObject({ text: z.string(), tone: z.string(), person: z.string(), vocabulary: words(VOICE_LIST_MAX.vocabulary) }),
  // A category with nobody who buys it is half an answer, and is asked for again.
}).refine((answer) => isPlaceholder(answer.category) || (answer.buyer.text.trim() !== "" && answer.job.text.trim() !== ""));

export type BriefAnswer = z.infer<typeof BRIEF_SCHEMA>;

export const BRIEF_TASK = [
  "You write the one brief of a business that every later step reads. The site's own words decide it: its headline says what it leads with, then its other pages. Where the pages do not say, answer an empty string or list and do not guess.",
  "`customer` is what the business told us itself and it stands: where the pages disagree with it, it is right. You may be more exact within its words, never wider and never different. `held` is the last brief: keep its wording wherever it is still true, and change only what the pages now say differently.",
  "The answers, top tens and searches were bought for the category in measuredUnder, an earlier guess that may be wrong. Use them to confirm a market, never to override what the site says it does.",
  "The category is named by the outcome the buyer pays for, in the words a buyer would search, never by the method the product uses to get there, which is a difference. Prefer the specific category the site's words support over a broad one. Where neither the pages nor `customer` say what the business sells, answer `category` with \"<UNKNOWN>\". notOurMarket is adjacent categories whose buyers want a different outcome, never one this business belongs to.",
  "A `quote` is a passage of one page that says it, copied word for word, at most 25 words; an empty string where no page says it. Claims are copied word for word too. A superlative about the business is its own statement, never a fact.",
  "servesCity is the one city or metropolitan area the business serves its customers in, only where its customers come from that area: a trade, a practice, a restaurant, a shop with premises. Read it from what the site says of whom it serves. An address or a phone number says where a business is, never where it sells: a firm with one office and clients across the country or online has none. Never a country, a state or a neighbourhood.",
  "`terms` are the searches with the most monthly Google searches for this market. Start from the names the industry really uses, each acronym spelled out, and the short head terms a buyer types when they shop for it, 2 or 3 words each; at most three are the outcome in a buyer's own words. Never a term for a market on notOurMarket, a company or product name, a question, or a year. Lower case, with only acronyms and proper names in capitals. otherMeaning is true where most people typing that exact phrase want something else. Where servesCity is given, every term is a service this business is hired for and then the city (\"plumber austin\"), never \"near me\".",
  "`needs` are what else this buyer has to solve around what the business sells, before, beside or after buying it, in the two to four words they type into Google, without the city. Each is a different task or worry the business knows from its own work. Never what the business sells, nor how to find, order, book or visit a seller of it; what it costs, or which kind to choose, is a need.",
  "`industry` names who sets or publishes this trade's facts where the business sells: regulators, standards bodies, statistics offices, trade associations, and for a product built on a platform that platform's own documentation. Name them only. Never state a fact, a figure or a rule they set, and never a competitor or a publisher that repeats others.",
].join(" ");

const upTo = (max: number, what: string): string => `at most ${max} short strings: ${what}`;

export const BRIEF_FIELDS: Readonly<Record<keyof BriefAnswer, string>> = Object.freeze({
  name: "the name the business calls itself on its own pages, or null",
  category: "the category, 2-5 words, in a buyer's search words",
  categoryReason: "one short plain sentence the founder can read: why this category",
  synonyms: "2 to 4 short strings: the established names buyers and vendors use for this same category",
  offeringType: "the kind of offering, in a word or two",
  kind: "the one kind of business this is, chosen from `kinds` by what it sells",
  reach: "local (one town or city and around it), national (one country) or international (several countries, or anyone online)",
  servesCity: "the city or metro it serves, or an empty string",
  servesRegion: "that city's state, county or region, or an empty string",
  buyer: "{text, quote}: who buys this, as specifically as the pages allow",
  job: "{text, quote}: the job the buyer hires it for",
  audienceTerms: "2 to 4 short strings: the audiences or uses it serves",
  offerings: `at most ${PROFILE_LIST_BOUNDS.offerings.max} objects {name, category, weight}, one for each distinct line it sells, the biggest first: name as the site calls it, category in the words a buyer types (the first one's is \`category\`), weight its share of the site from 0 to 1`,
  products: upTo(VOICE_LIST_MAX.products, "what it sells, as its own pages name it, word for word"),
  claims: upTo(VOICE_LIST_MAX.claims, "claims the pages make about the business, word for word"),
  differences: "at most 5 objects {text, quote}: what it does that its rivals do not",
  namedRivals: upTo(PROFILE_LIST_BOUNDS.namedRivals.max, "competitors the pages themselves name"),
  brandTokens: upTo(PROFILE_LIST_BOUNDS.brandTokens.max, "its own brand and product names"),
  vocabulary: upTo(PROFILE_LIST_BOUNDS.vocabulary.max, "the words a buyer uses for this kind of product"),
  notOurMarket: upTo(6, "adjacent categories buyers might confuse this with"),
  watch: upTo(4, "in the site's language, the named things whose changes alter what its buyer does, as a headline names them: regulators, rules, grants, suppliers, seasons, platforms (for a plumber: \"Gas Safe\", \"boiler grant\"); never the business, a rival or the category"),
  terms: `up to ${MARKET_TERMS.MAX} objects {term, otherMeaning}, the most searched first`,
  needs: `up to ${MARKET_TERMS.NEEDS} short searches, the most searched first`,
  industry: `at most ${BRIEF.industry} objects {name, domain, sets}: the body, its own website's domain, and in a few words what it sets or publishes`,
  voice: "{text, tone, person, vocabulary}: text is one short paragraph on how these pages sound, addressed to the business owner, who edits it; tone and person a word or two each; vocabulary the words these pages use for their own subject",
});

const KINDS_FOR_MODEL = Object.freeze(Object.fromEntries(BUSINESS_KIND_NAMES.map((kind) => [kind, BUSINESS_KINDS[kind].is])));

/** What the business told us itself, which every reading gives way to. */
export interface CustomerSaid {
  name?: string;
  category?: string;
  job?: string;
  buyers?: string;
  edge?: string;
  sells?: readonly string[];
  /** What they took out, which no reading brings back. */
  never?: readonly string[];
}

/** One answer, checked: the brief to store, the market it concludes, and what only this pass uses. */
export interface BriefRead {
  brief: Brief;
  market: Omit<MarketConclusion, "rivals">;
  products: readonly string[];
  claims: readonly string[];
  /** `null` where the answer describes a failed read. */
  voice: VoiceSummary | null;
  /** The searches it proposes, to be sized; `place` is the city they were written for. */
  proposed: ProposedTerms;
}

export interface ProposedTerms {
  terms: readonly { term: string; otherMeaning: boolean }[];
  needs: readonly string[];
  place: Place | null;
}

/** What a brief is read from: a check that gives the same one has nothing new to ask. */
export function briefHash(pages: readonly Pick<EvidencePage, "url" | "text">[], customer: CustomerSaid): string {
  const hash = createHash("sha256").update(JSON.stringify(customer));
  for (const page of [...pages].sort((a, b) => (a.url < b.url ? -1 : 1))) hash.update(`${page.url}\n${page.text}\n`);
  return hash.digest("hex").slice(0, 16);
}

const clean = (items: readonly string[]): string[] => [...new Set(items.map((item) => item.trim()).filter((item) => !isPlaceholder(item)))];
const key = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();

/** The site's own pages, which alone bear a line out, and the hash of all the brief is read from. */
export interface BriefSource {
  pages: readonly EvidencePage[];
  hash: string;
}

/** The answer as it is stored. `named` is the category the site is held under, used where neither the pages nor the answer name one. */
export function checkedBrief(
  answer: BriefAnswer,
  a: { evidence: MarketEvidence; from: BriefSource; held: Brief | undefined; named: string | null; language: string; at: Date }
): BriefRead | null {
  const category = isPlaceholder(answer.category) ? (a.named ?? "").trim() : answer.category.trim();
  if (category === "") return null;
  const { pages, hash } = a.from;
  const now = a.at.toISOString();
  const lines: BriefLine[] = [];
  /** Keeps the line with its passage and the day it was first read, or as assumed; answers whether a page says it. */
  const line = (about: BriefLine["about"], text: string, quote: string): boolean => {
    const passage = found({ url: "", words: quote }, pages);
    const before = a.held?.lines.find((each) => each.about === about && key(each.text) === key(text));
    lines.push({ about, text, at: before?.at ?? now, ...(passage === null ? { assumed: true as const } : { quote: passage.words, source: passage.url }) });
    return passage !== null;
  };
  const buyer = isPlaceholder(answer.buyer.text) ? "" : answer.buyer.text.trim();
  const job = isPlaceholder(answer.job.text) ? "" : answer.job.text.trim();
  const assumed = ([["buyer", buyer, answer.buyer.quote], ["job", job, answer.job.quote]] as const).flatMap(([about, text, quote]) => (text !== "" && !line(about, text, quote) ? [about] : []));
  const products = clean(answer.products).filter((text) => line("product", text, text));
  const claims = clean(answer.claims).filter((text) => found({ url: "", words: text }, pages) !== null && line("claim", text, text));
  const differentiators = answer.differences.filter(({ text, quote }) => text.trim() !== "" && found({ url: "", words: quote }, pages) !== null && line("difference", text.trim(), quote)).map(({ text }) => text.trim());

  const serves = placeOf(answer.servesCity, answer.servesRegion);
  const market: BriefRead["market"] = {
    buyer, job, category, assumed,
    synonyms: clean(answer.synonyms),
    differentiators,
    notOurMarket: clean(answer.notOurMarket),
    watch: clean(answer.watch),
    categoryReason: isPlaceholder(answer.categoryReason) ? "" : answer.categoryReason.trim(),
    kind: answer.kind as NonNullable<MarketConclusion["kind"]>,
    serves,
  };
  const { voice } = answer;
  const { terms, needs } = answer;
  const profile = normaliseProfile({
    category, job,
    offeringType: answer.offeringType,
    audienceTerms: clean(answer.audienceTerms),
    namedRivals: clean(answer.namedRivals),
    vocabulary: clean(answer.vocabulary),
    brandTokens: clean(answer.brandTokens),
    offerings: answer.offerings.map((line) => ({ ...line, weight: line.weight > 0 ? line.weight : 1 })),
    kind: answer.kind,
    reach: answer.reach,
  });
  return {
    brief: {
      name: answer.name === null || isPlaceholder(answer.name) ? null : answer.name.trim(),
      profile: a.language === "en" ? profile : { ...profile, language: a.language as NonNullable<typeof profile.language> },
      lines,
      industry: answer.industry.flatMap(({ name, domain, sets }) => {
        const host = registrableDomain(domain);
        return host === null || isPlaceholder(name) ? [] : [{ name: name.trim(), domain: host, sets: sets.trim() }];
      }),
      readAt: now,
      hash,
      pages: pages.length,
    },
    market: heldToEvidence(market, a.evidence),
    products,
    claims,
    voice: voice.text.trim() === "" || readsAsUnread(voice.text, voice.tone) ? null : { ...voice, claimsToKeep: [], claimsToAvoid: [] },
    proposed: { terms, needs, place: serves },
  };
}

/** The pages a held line was read from that this read did not reach. */
export function unreachedOf(held: Brief, pages: readonly Pick<EvidencePage, "url">[]): string[] {
  const reached = new Set(pages.map((page) => page.url));
  return [...new Set(held.lines.flatMap(({ source }) => (source === undefined || reached.has(source) ? [] : [source])))];
}

/** A read that reached fewer pages than the fullest one held loses no product, claim, difference, service line or body: a line whose
 *  page it did not reach stands until a read as wide as that one, where that page failed to load or still says it (`again`: each
 *  page's words now, `null` where it did not load). Where nothing is carried and no page `failed`, the site is smaller now and the read stands as the whole of it. */
export function notThinner(read: BriefRead, held: Brief | undefined, pages: readonly Pick<EvidencePage, "url">[], missed: { again: ReadonlyMap<string, string | null>; failed: boolean }): BriefRead {
  if (held === undefined || read.brief.pages >= held.pages) return read;
  const { brief, market } = read;
  const unreached = new Set(unreachedOf(held, pages));
  const stands = ({ source, quote }: BriefLine): boolean => {
    if (source === undefined || !unreached.has(source)) return false;
    const text = missed.again.get(source) ?? null;
    return text === null || found({ url: "", words: quote ?? "" }, [{ url: source, text }]) !== null;
  };
  const same = (a: BriefLine, b: BriefLine): boolean => a.about === b.about && key(a.text) === key(b.text);
  const kept = held.lines.filter((line) => line.about !== "buyer" && line.about !== "job" && stands(line) && !brief.lines.some((each) => each.source !== undefined && same(each, line)));
  if (kept.length === 0 && !missed.failed) return read;
  const also = (about: BriefLine["about"], now: readonly string[], max = Infinity): string[] => [...now, ...kept.flatMap((line) => (line.about === about ? [line.text] : []))].slice(0, max);
  const offerings = [...(brief.profile.offerings ?? []), ...(held.profile.offerings ?? [])].filter((one, i, all) => all.findIndex((other) => key(other.category) === key(one.category)) === i);
  return {
    ...read,
    brief: {
      ...brief,
      profile: offerings.length === 0 ? brief.profile : normaliseProfile({ ...brief.profile, offerings }),
      lines: [...brief.lines.filter((line) => !kept.some((each) => same(each, line))), ...kept],
      industry: [...brief.industry, ...held.industry.filter((one) => !brief.industry.some((each) => each.domain === one.domain))].slice(0, BRIEF.industry),
      pages: held.pages,
    },
    market: { ...market, differentiators: also("difference", market.differentiators) },
    products: also("product", read.products, VOICE_LIST_MAX.products),
    claims: also("claim", read.claims, VOICE_LIST_MAX.claims),
  };
}

/** The conclusion with its serving area held to the site's own evidence (SPEC §6): a town stands only where the site says it
 *  serves the place, never for an address alone, and what said so is kept beside it. */
export function heldToEvidence(market: Omit<MarketConclusion, "rivals">, e: MarketEvidence): Omit<MarketConclusion, "rivals"> {
  if (market.serves === null || market.serves === undefined) return market;
  const because = servingEvidence({
    place: market.serves,
    ...(e.stated === undefined ? {} : { stated: e.stated }),
    pages: e.pages,
    service: [market.category, ...market.synonyms],
    localPack: e.ownLocalPack === true,
    inPerson: market.kind !== undefined && BUSINESS_KINDS[market.kind].inPerson,
  });
  return because === null ? { ...market, serves: null } : { ...market, servesBecause: because };
}

/** The call. An answer that did not come back is handed back unmeasured: nothing is made up in its place. */
export async function readBrief(
  c: CostContext,
  a: { evidence: MarketEvidence; from: BriefSource; customer: CustomerSaid; held: Brief | undefined; before: object | null; named: string | null; locale: Locale; at: Date }
): Promise<Measured<BriefRead>> {
  const { answers, pages, ...sent } = boundEvidence(a.evidence);
  const held = a.held === undefined ? a.before : { name: a.held.name, category: a.held.profile.category, lines: a.held.lines.map(({ about, text }) => ({ about, text })) };
  const answer = await llm(c, {
    site: "brief",
    input: {
      task: BRIEF_TASK,
      fields: BRIEF_FIELDS,
      kinds: KINDS_FOR_MODEL,
      customer: a.customer,
      ...(held === null ? {} : { held }),
      evidence: { ...sent, pages, answers: answers.map(({ question, citedDomains, namesSite }) => ({ question, citedDomains, namesSite })) },
    },
    schema: BRIEF_SCHEMA,
    tier: "sonnet",
    locale: a.locale,
  });
  if (answer.kind === "unmeasured") return unmeasured(answer.reason, answer.at, answer.because);
  // Held against every page the pass read, not the prompt's share of them.
  const read = checkedBrief(answer.value, { ...a, language: a.locale.language });
  return read === null ? unmeasured("undeterminable", answer.at, "market_not_named") : measured(read, answer.at);
}
