// src/lib/market/infer/infer.ts — a site's rivals, concluded from evidence (SPEC §6).
//
// Asked after the brief has named the market: the measurements were bought for whatever category the site was measured under,
// and asked together the model took its rivals from the wrong market's top tens. Only what survives `concludeRivals()` is a rival.
import { BATTERY } from "@/lib/config/constants";
import { listedRegion, type Locale, type Place } from "@/lib/locale/locales";
import { z } from "zod";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import { ownOf } from "@/lib/host";
import { isListingAddress, isOwnDomain, isPlatformDomain, registrableDomain } from "@/lib/market/rivals/domains";
import { localSearch } from "@/lib/locale/place";
import { nameNeedsQualifier } from "./demand";
import { says } from "./presence";
import { boundEvidence, evidenceDomains, type MarketEvidence } from "./evidence";
import { rivalHome } from "./rival-home";
import type { MarketConclusion, RivalBasis, RivalConclusion } from "./types";

const KINDS = ["product", "publisher", "aggregator", "platform", "agency", "other"] as const;
const BASES = ["ai_answer", "ranks", "same_job"] as const;

/** The answer. Every candidate carries a `kind` and whether its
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
          closeness: z.enum(["direct", "partial"]).optional(),
          // Optional, as those are.
          national: z.boolean().optional(),
          kind: z.enum(KINDS),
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
  "inMarket is false for a company whose main product is a category on notOurMarket, even when it has a feature in this market, and for a company best known for a product outside this market unless what it sells here has a product name of its own, which is then the name. kind is product for a real competitor, whatever it sells. A publisher, blog, review site, directory, marketplace, forum, social network or general platform is a competitor only where this business is itself one: otherwise give it its own kind if you list it at all. A firm hired for its work, such as an agency, takes kind agency, and is a competitor only where this business is hired for its work too. Never list the business itself.",
  "name is the product as buyers say it. otherSearches is true where most people who type that bare name into Google want something else: the name is a dictionary word or a first name (\"Linear\", \"Notion\", \"Amplitude\", \"Jasper\"), or the company is best known for a product outside this market. searchName is what a buyer types to find this product in this market: the name in lower case, with one word added where otherSearches is true — the word buyers really add, such as the one in its domain or its product line (\"linear app\", \"notion calendar\") — never a description of what it does.",
  "closeness is direct where a buyer choosing this business would seriously weigh that product against it: it does the same job, for the same kind of buyer, with a comparable offer. It is partial where the product does only part of the job, serves a different kind of buyer, or is a free or single-purpose tool this business's buyer would not choose instead — however well known it is.",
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
    "up to 10 objects {domain, name, searchName, otherSearches, closeness, national, kind, inMarket, basis, reason}: domain is the company's own website; searchName is the name in lower case plus at most one word; otherSearches is a boolean; closeness one of direct|partial; national is a boolean; kind one of product|publisher|aggregator|platform|agency|other; basis one of ai_answer|ranks|same_job",
});

/** The rivals from one checked answer: products in the market only —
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
    if (!(candidate.kind === "product" || (hired && candidate.kind === "agency")) || !candidate.inMarket) continue;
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

/** The domains an answer names as a publisher or an aggregator. Never `platform`: an answer calls a rival's own software that too. */
export function sourcesOf(answer: RivalsAnswer): string[] {
  return answer.candidates
    .filter((candidate) => candidate.kind === "publisher" || candidate.kind === "aggregator")
    .flatMap((candidate) => registrableDomain(candidate.domain) ?? []);
}

/** The call: the rivals for `market`, from the measured AI answers
 *  and top tens and the model's knowledge of the market, checked by
 *  `concludeRivals`. Up to `max` of them, closest first, with the domains the call names as sources. */
export async function inferRivals(
  c: CostContext,
  e: MarketEvidence,
  market: Omit<MarketConclusion, "rivals">,
  max: number = BATTERY.COMPETITORS_MAX,
  locale?: Locale
): Promise<Measured<{ rivals: RivalConclusion[]; sources: string[] }>> {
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
  return measured({ rivals, sources: sourcesOf(answer.value) }, answer.at);
}
