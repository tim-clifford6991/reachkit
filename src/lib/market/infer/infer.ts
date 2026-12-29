// src/lib/market/infer/infer.ts — ReachKit concludes a site's market and rivals from evidence (SPEC
// §0, §5 and §6).
//
// Two model calls through `llm()`, the one seam every model call's cost passes through. The first
// decides the market from the site's own words, with the measurements as a check. The second names
// the rivals **for that market**: the measurements were bought for whatever category the site was
// measured under, and a site measured in the wrong market has a top ten full of the wrong market's
// companies (reachkit.app, measured as "SEO software"). Asked together, the model took its rivals
// from those top tens; asked second, against the market it has just concluded, it judges each
// domain by the job it does. Only what survives `concludeRivals()` is a rival.
import { BATTERY } from "@/lib/config/constants";
import { listedRegion, type Locale, type Place } from "@/lib/locale/locales";
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import { isPlaceholder } from "@/lib/measure/placeholder";
import { ownOf } from "@/lib/host";
import { isListingAddress, isOwnDomain, isPlatformDomain, registrableDomain } from "@/lib/market/rivals/domains";
import { localSearch, placeOf } from "@/lib/locale/place";
import { servingEvidence } from "@/lib/locale/serving";
import { BUSINESS_KINDS, BUSINESS_KIND_NAMES, type BusinessKind } from "@/lib/market/kinds";
import { nameNeedsQualifier } from "./demand";
import { says } from "./presence";
import { boundEvidence, evidenceDomains, type MarketEvidence } from "./evidence";
import { rivalHome } from "./rival-home";
import type { MarketConclusion, RivalBasis, RivalConclusion } from "./types";

function bounded(min: number, max: number) {
  return z.preprocess(
    (value) => (Array.isArray(value) && value.length > max ? value.slice(0, max) : value),
    z.array(z.string()).min(min).max(max)
  );
}

export const MARKET_SCHEMA = z.strictObject({
  buyer: z.string().min(1),
  job: z.string().min(1),
  // A placeholder (`<UNKNOWN>`, "n/a") is refused as an empty one is: an answer with no category
  // concludes no market.
  category: z.string().min(1).refine((category) => !isPlaceholder(category)),
  synonyms: bounded(2, 4),
  differentiators: bounded(1, 5),
  notOurMarket: bounded(1, 6),
  watch: bounded(0, 4),
  categoryReason: z.string().min(1),
  kind: z.enum(BUSINESS_KIND_NAMES as [string, ...string[]]),
  servesCity: z.string(),
  servesRegion: z.string().optional(),
});

export type MarketAnswer = z.infer<typeof MARKET_SCHEMA>;

/** The same answer where the profile already named no category: one that names none either is whole
 * without the rest, and one that names a category is held to every rule above. */
const MAYBE_MARKET_SCHEMA = MARKET_SCHEMA.extend({
  buyer: z.string(),
  job: z.string(),
  category: z.string(),
  synonyms: bounded(0, 4),
  differentiators: bounded(0, 5),
  notOurMarket: bounded(0, 6),
  categoryReason: z.string(),
}).refine((answer) => isPlaceholder(answer.category) || MARKET_SCHEMA.safeParse(answer).success);

const MAYBE_TASK =
  "Where the site's own words do not say what the business sells, answer `category` with \"<UNKNOWN>\", leave every other string and list empty, and do not guess.";

export const MARKET_TASK = [
  "You decide which market a business is in.",
  "The site's own words decide it: its headline (the home page's title and first heading) says what it leads with, then its other pages, products and claims. The rest of the evidence — the AI answers measured (each question and the domains its answers cited), the domains in the measured Google top tens, and the searches the site ranks for — was bought for the category named in measuredUnder, which was an earlier guess and may be wrong. Use those measurements to confirm a market, never to override what the site says it does.",
  "The category is named by the outcome the buyer pays for, as the headline states it first, in the words a buyer would search — never by the method the product uses to get there (writing, scanning, automating, a dashboard), which is a differentiator. Prefer the specific category the site's own words support over a broad head category. notOurMarket is adjacent categories whose buyers want a different outcome from this business's buyers — never a category this business itself belongs to, however broad. measuredUnder goes on notOurMarket only when that is true of it.",
  "kind is the one kind of business this is, chosen from `kinds` by what it sells.",
  "servesCity is the one city or metropolitan area the business serves its customers in, named as people there name it — only where its customers come from that area: a trade, a practice, a restaurant, a shop with premises, a firm whose clients are local. Read it from what the site says of whom it serves: the areas its structured data lists (`stated`), a page about the areas it serves, and the service named with the place (\"plumber in Austin\"). An address or a phone number says where the business is, never where it sells: a firm, agency or shop with one office and clients across the country or online has none, and then servesCity is an empty string. Never a country, a state or a neighbourhood.",
  "Every reason is one short plain sentence a founder can read.",
].join(" ");

export const MARKET_FIELDS = Object.freeze({
  buyer: "one string: who buys this, as specifically as the evidence allows",
  job: "one string: the job the buyer hires the product for",
  category: "one string: the category, 2-5 words, in a buyer's search words",
  synonyms:
    "2 to 4 short strings: the established names buyers and vendors use for this same category, each 2-4 words, as a buyer would type it into a search box",
  differentiators: "1 to 5 short strings: what this business does that its rivals do not, from its own pages",
  notOurMarket: "1 to 6 short strings: adjacent categories buyers might confuse this with, whose buyers want a different outcome",
  watch:
    "0 to 4 short strings, in the site's language: the named things whose changes alter what this business's buyer does, as a news headline names them — the regulators, rules, grants, suppliers, seasons, platforms or engines the buyer depends on (for a plumber: \"Gas Safe\", \"boiler grant\"; for a heating firm in Germany: \"Heizungsgesetz\", \"KfW\"; only for an AI-visibility product: \"ChatGPT\", \"Google AI Mode\"); never this business, a rival or the category itself, and an empty list where there are none",
  categoryReason: "one sentence: why this category, citing the evidence",
  kind: `one of ${BUSINESS_KIND_NAMES.join("|")}`,
  servesCity: "one string: the city or metro it serves (\"Austin\"), or an empty string where it sells nationally or online",
  servesRegion: "one string: that city's state, county or region (\"Texas\"), or an empty string",
});

/** The closed list as the market call reads it. */
const KINDS_FOR_MODEL = Object.freeze(
  Object.fromEntries(BUSINESS_KIND_NAMES.map((kind) => [kind, BUSINESS_KINDS[kind].is]))
);

const KINDS = ["product", "agency", "publisher", "directory", "marketplace", "social", "other"] as const;
/** Words an answer may use that are no kind: a company's own tool is often called a platform. */
const KIND_WORDS: Readonly<Record<string, string>> = { platform: "product", aggregator: "directory" };
const BASES = ["ai_answer", "ranks", "same_job"] as const;

/** The second answer. Every candidate carries a `kind` and whether its
 *  main product is in the market, so a publisher or a head-category suite
 *  the model mentions is visible here and dropped, never trusted. */
export const RIVALS_SCHEMA = z.strictObject({
  candidates: z.preprocess(
    (value) => (Array.isArray(value) && value.length > 10 ? value.slice(0, 10) : value),
    z
      .array(
        z.strictObject({
          domain: z.string(),
          name: z.string(),
          // Optional, so an answer without it is still an answer.
          searchName: z.string().optional(),
          otherSearches: z.boolean().optional(),
          // Optional, as the two above are.
          closeness: z.enum(["direct", "partial", "none"]).optional(),
          // Optional, as those are.
          national: z.boolean().optional(),
          kind: z.preprocess((kind) => KIND_WORDS[String(kind)] ?? kind, z.enum(KINDS)),
          inMarket: z.boolean(),
          basis: z.enum(BASES),
          reason: z.string(),
        })
      )
      .max(10)
  ),
});

export type RivalsAnswer = z.infer<typeof RIVALS_SCHEMA>;

export const RIVALS_TASK = [
  "You name a business's real competitors in the market given.",
  "A competitor is a company whose main product or service is this category, sold to this buyer for this job — closest first, at a broadly similar scale where you can tell. Name the real companies in this market from your knowledge of it.",
  "The measured domains were bought for measuredUnder, an earlier guess at the market, so most of them may sell something else. A measured domain is a candidate only when its main product is this market's category; then its basis is ai_answer if an AI answer cited it, or ranks if it is in the top tens. An answer's excerpt is what an AI assistant told a buyer in this market: a product it names there is a candidate with basis ai_answer. A company you name from knowledge has basis same_job. List the candidates the measurements show — a domain in the top tens, or a product an answer names — before any you know only from the market, closest first within each, so the list holds who wins these searches and not only who the market is known for.",
  "inMarket is false for a company whose main product is a category on notOurMarket, even when it has a feature in this market, and for a company best known for a product outside this market unless what it sells here has a product name of its own, which is then the name. kind says whose offer the buyer would pay for there. It is product where the company sells its own product, tool or service, also where it calls that a platform. A place that holds what others sell, list, write or post is never a product, whatever it is called: it is marketplace, directory (review and comparison sites too), publisher (blogs and news too) or social (forums and video sites too). Such a place is a competitor only where this business is itself one, and then its kind is product. A firm hired for its work, such as an agency, takes kind agency, and is a competitor only where this business is hired for its work too. Never list the business itself.",
  "name is the product as buyers say it. otherSearches is true where most people who type that bare name into Google want something else: the name is a dictionary word or a first name (\"Linear\", \"Notion\", \"Amplitude\", \"Jasper\"), or the company is best known for a product outside this market. searchName is what a buyer types to find this product in this market: the name in lower case, with one word added where otherSearches is true — the word buyers really add, such as the one in its domain or its product line (\"linear app\", \"notion calendar\") — never a description of what it does.",
  "closeness is direct where a buyer choosing this business would seriously weigh that product against it: it does the same job, for the same kind of buyer, with a comparable offer. It is partial where the same buyer would still weigh that product instead, though it does the job in another way or does only part of it, whatever inMarket says. It is none where this business's buyer would not choose it instead — it brings a different outcome, serves a different kind of buyer, or is a free or single-purpose tool — however well known it is.",
  "national is true where the company trades across the country: a chain, a franchise or a national brand. It is false for a business that serves one city or region.",
  "Each reason is one short plain sentence a founder can read: what the company sells and why it competes.",
].join(" ");

/** What the rivals call is told beside its task where the business serves one place (SPEC §6). */
export function localRivalsInstruction(place: Place): string {
  const region = listedRegion(place);
  const where = region === undefined ? place.name : `${place.name}, ${region}`;
  return `This business serves ${where} and nowhere else. Its competitors are the businesses a buyer in ${place.name} would choose instead: take them from the measured top tens and AI answers, which were read for ${place.name}. A national chain or franchise is a candidate only where one of those measured results shows it, and never from your knowledge alone.`;
}

export const RIVALS_FIELDS = Object.freeze({
  candidates:
    "up to 10 objects {domain, name, searchName, otherSearches, closeness, national, kind, inMarket, basis, reason}: domain is the company's own website; searchName is the name in lower case plus at most one word; otherSearches is a boolean; closeness one of direct|partial|none; national is a boolean; kind one of product|agency|publisher|directory|marketplace|social|other; basis one of ai_answer|ranks|same_job",
});

/** What one rivals call concluded: the rivals, and the domains it says are
 *  no competitor at all — another market, or a source. */
export interface RivalsConcluded {
  rivals: RivalConclusion[];
  outside: string[];
}

type Candidate = RivalsAnswer["candidates"][number];

/** Whether the buyer would weigh the candidate at all: one that does the job another way is weighed after those that do the same. */
function weighed(candidate: Candidate): boolean {
  return candidate.closeness === "partial" || (candidate.inMarket && candidate.closeness !== "none");
}

/** The domains an answer names as another market's, or as a source. An agency is a company of the market, so it is not one. */
export function outsideOf(answer: RivalsAnswer): string[] {
  return answer.candidates
    .filter((candidate) => (candidate.kind !== "product" && candidate.kind !== "agency") || !weighed(candidate))
    .flatMap((candidate) => registrableDomain(candidate.domain) ?? []);
}

/** The rivals from one checked answer: products the buyer would weigh only —
 *  never a source, never the site itself, never a domain that is not a
 *  domain — deduplicated, in the model's order, at most five. An
 *  `ai_answer` or `ranks` basis the evidence does not bear out is restated
 *  as `same_job`, so a reason never claims a sighting that did not
 *  happen. */
export function concludeRivals(
  answer: RivalsAnswer,
  evidence: MarketEvidence,
  max: number = BATTERY.COMPETITORS_MAX,
  /** The one place the business serves. A national chain is its rival only where this place's own
   * results show it, and its brand is read as buyers there search it: with the place. */
  place?: Place,
  /** The business is itself a firm hired for its work, so an agency is its
   *  rival; a software maker's is not. */
  hired = false
): RivalConclusion[] {
  const seen = evidenceDomains(evidence);
  // An answer names products it does not link: a name read in an answer's excerpt is a sighting
  // too.
  const named = (name: string): boolean => evidence.answers.some((a) => says(a.excerpt ?? "", name));
  const rivals: RivalConclusion[] = [];
  const taken = new Set<string>();
  for (const candidate of answer.candidates) {
    if (rivals.length >= max) break;
    if (!(candidate.kind === "product" || (hired && candidate.kind === "agency")) || !weighed(candidate)) continue;
    // A product known by its store page or directory entry is kept at its own site where this pass
    // read one, and is dropped where it did not — never stored under the listing's domain.
    const listed = isPlatformDomain(candidate.domain) || isListingAddress(candidate.domain);
    const domain = rivalHome(candidate, evidence);
    if (listed) console.log(JSON.stringify({ event: "rival_on_a_listing", name: candidate.name, listing: candidate.domain, kept: domain }));
    if (domain === null || taken.has(domain)) continue;
    if (isOwnDomain(domain, ownOf(evidence))) continue;
    const sighted = seen.has(domain) || (candidate.basis === "ai_answer" && named(candidate.name));
    const basis: RivalBasis = candidate.basis !== "same_job" && !sighted ? "same_job" : candidate.basis;
    const national = candidate.national === true;
    if (place !== undefined && national && !sighted) continue;
    taken.add(domain);
    // The keywords its brand is searched under — its name, unless that mostly means something else,
    // and what a buyer adds to it.
    const spelt = (text: string): string => text.replace(/\s+/g, " ").trim().toLowerCase();
    const bare = spelt(candidate.name);
    const said = spelt(candidate.searchName ?? "");
    // A longer answer ("acme ai visibility") is also read at its first
    // added word ("acme ai"), which is the form buyers type.
    const added = said.startsWith(`${bare} `) ? said.slice(bare.length + 1).split(" ") : [];
    const short = added.length > 1 ? `${bare} ${added[0]}` : "";
    // Only a one-word name can mean something else on its own: "peec ai" is already the qualified
    // form. A name its own domain qualifies ("mybrandi.ai") is one too, whatever the answer said.
    const ambiguous = (candidate.otherSearches === true || nameNeedsQualifier(bare, domain)) && !bare.includes(" ");
    const read = [...new Set([bare, said, short])].filter(
      (keyword) => keyword !== "" && !(ambiguous && keyword === bare)
    );
    // A chain's bare name is searched across the country, so in one place it is weighed by its name
    // beside the place's.
    const searchNames =
      place !== undefined && national ? [...new Set(read.map((keyword) => localSearch(keyword, place)))] : read;
    rivals.push({
      domain,
      name: candidate.name.trim() || domain,
      basis,
      reason: candidate.reason.trim(),
      searchNames,
      ...(candidate.closeness === "partial" ? { closeness: "partial" as const } : {}),
      ...(national ? { national: true as const } : {}),
    });
  }
  return rivals;
}

/** The market from one checked answer, every string trimmed. */
export function concludeMarket(answer: MarketAnswer): Omit<MarketConclusion, "rivals"> {
  const list = (items: readonly string[]): string[] => items.map((s) => s.trim()).filter(Boolean);
  return {
    buyer: answer.buyer.trim(),
    job: answer.job.trim(),
    category: answer.category.trim(),
    synonyms: list(answer.synonyms),
    differentiators: list(answer.differentiators),
    notOurMarket: list(answer.notOurMarket),
    watch: list(answer.watch),
    categoryReason: answer.categoryReason.trim(),
    kind: answer.kind as BusinessKind,
    serves: placeOf(answer.servesCity, answer.servesRegion),
  };
}

/**
 * The conclusion with its serving area held to the site's own evidence (SPEC §6). The market call
 * answers a town for a business whose only tie to it is an address; that answer stands only where
 * the site says it serves the place, and what said so is kept beside it.
 */
export function heldToEvidence(
  market: Omit<MarketConclusion, "rivals">,
  e: MarketEvidence
): Omit<MarketConclusion, "rivals"> {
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

/** The first call: the market, from the site's own words. An answer that
 *  did not come back is handed back unmeasured — no default market is ever
 *  made up in its place. */
export async function inferMarketFields(
  c: CostContext,
  e: MarketEvidence,
  /** The site's country and language: the market is named in the words its buyers search. Absent is
   * the United States in English. */
  locale?: Locale,
  /** The profile named no category, so the answer may be that the site names none. */
  mayNameNone = false
): Promise<Measured<Omit<MarketConclusion, "rivals">>> {
  const evidence = boundEvidence(e);
  const answer = await llm(c, {
    site: "market-inference",
    input: { task: mayNameNone ? `${MARKET_TASK} ${MAYBE_TASK}` : MARKET_TASK, fields: MARKET_FIELDS, kinds: KINDS_FOR_MODEL, evidence },
    schema: mayNameNone ? MAYBE_MARKET_SCHEMA : MARKET_SCHEMA,
    tier: "sonnet",
    ...(locale === undefined ? {} : { locale }),
  });
  if (answer.kind === "unmeasured") return unmeasured(answer.reason, answer.at, answer.because);
  if (isPlaceholder(answer.value.category)) return unmeasured("undeterminable", answer.at, "market_not_named");
  // Held against every page the pass read, not the prompt's share of them.
  return measured(heldToEvidence(concludeMarket(answer.value), e), answer.at);
}

/** The second call: the rivals for `market`, from the measured AI answers
 *  and top tens and the model's knowledge of the market, checked by
 *  `concludeRivals`. Up to `max` of them, closest first. */
export async function inferRivals(
  c: CostContext,
  e: MarketEvidence,
  market: Omit<MarketConclusion, "rivals">,
  max: number = BATTERY.COMPETITORS_MAX,
  locale?: Locale
): Promise<Measured<RivalsConcluded>> {
  const evidence = boundEvidence(e);
  const place = locale?.place;
  const answer = await llm(c, {
    site: "rival-inference",
    input: {
      task: place === undefined ? RIVALS_TASK : `${RIVALS_TASK} ${localRivalsInstruction(place)}`,
      fields: RIVALS_FIELDS,
      business: { domain: evidence.domain, siteName: evidence.siteName },
      market,
      measuredUnder: evidence.measuredUnder,
      measured: { answers: evidence.answers, topTens: evidence.topTens },
    },
    schema: RIVALS_SCHEMA,
    // SPEC §6: `haiku` read Meltwater under its bare name in one run of three on the same evidence.
    tier: "sonnet",
    ...(locale === undefined ? {} : { locale }),
  });
  if (answer.kind === "unmeasured") return unmeasured(answer.reason, answer.at, answer.because);
  const rivals = concludeRivals(answer.value, evidence, max, place, market.kind === "professional-services");
  return measured({ rivals, outside: outsideOf(answer.value) }, answer.at);
}
