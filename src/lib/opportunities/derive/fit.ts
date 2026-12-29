// SPEC §0 *Business fit*, §6 *Topics by business fit* — the pass's one judgement of fit: one call over every search the
// pass would write, update or propose, stored on the row (`business_fit`) so nothing downstream judges it again.
//
// The scale is anchored on the business's own buyer (3: they are buying what it sells; 2: they need this solved around it),
// and no count bounds the top: the ranking orders the topics. A new topic of
// 2 or 3 from none of the buyer's needs names the knowledge-base passage that ties it to the business, and one naming none it was shown is stored as 1. The model
// cannot add, drop or change a search. A search left unscored always comes back with why.
import { COUNTRIES, listedRegion, type Language, type Locale, type Place } from "@/lib/locale/locales";
import { folded, namesPlace, REGION_CODES } from "@/lib/locale/place";
import type { FitFact, KnowledgeDigest } from "@/lib/site-profile/knowledge/read";
import { z } from "zod";
import { TOPIC_FIT } from "@/lib/config/constants";
import type { CostContext } from "@/lib/costs";
import { llm } from "@/lib/llm";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { BUSINESS_KINDS } from "@/lib/market/kinds";
import type { NeedRows } from "@/lib/market/questions/market-set";
import type { Profile } from "@/lib/market/questions/profile";
import { clusterKey, queryKey } from "../cluster";
import type { BusinessFit, TopicSource } from "../types";
import { ANGLE_ASK, ANGLE_PATTERNS, ANGLE_SCHEMA, pickAngle, type ProposedAngle, type TopicAngle } from "@/lib/market/questions/angle";

export const FIT_CALL_SITE = "topic-fit";

const SCORE_SCHEMA = z.strictObject({
  i: z.number().int(),
  fit: z.number().int().min(0).max(3),
  fact: z.number().int().nullable(),
  angles: z.array(ANGLE_SCHEMA),
});
const FIT_SCHEMA = z.strictObject({
  scores: z.array(SCORE_SCHEMA),
  // Required of the model; an answer without it still scores.
  subjects: z.array(z.strictObject({ name: z.string(), searches: z.array(z.number().int()) })).default([]),
});
/** For a business of one place: where each search is, whose business it names and who asks it, answered before its score so the score follows from them. Asked of
 *  every search, as the model leaves some out when it has to look up which are a need's; read only for a need's. */
const PLACED_SCHEMA = FIT_SCHEMA.extend({
  scores: z.array(z.strictObject({
    ...SCORE_SCHEMA.pick({ i: true }).shape,
    where: z.string(),
    names: z.enum(["ours", "another", "none"]),
    business: z.string(),
    askers: z.array(z.enum(["buyer", "student", "job_seeker", "trade", "unrelated"])),
    ...SCORE_SCHEMA.omit({ i: true }).shape,
  })),
});
type PlacedAnswer = z.infer<typeof PLACED_SCHEMA>;
type FitAnswer = Omit<PlacedAnswer, "scores"> & { scores: (z.infer<typeof SCORE_SCHEMA> & Partial<Pick<PlacedAnswer["scores"][number], "names" | "business" | "askers">>)[] };

const taskIn = (language: Language, titled: number, needs: boolean, placed: boolean): string => [
  "Score each search's business fit for this product, 0 to 3: what a page answering it is worth to this business's own buyer, `market.buyer`.",
  "3 — the searcher would buy this product instead of what the top results list. The product's category for its own buyer, its price, a guide to a buying decision in the product's own category (its types, how they differ, what to look for, what it costs, mistakes to avoid, how to choose), or the exact problem the product exists to solve end to end.",
  "2 — this buyer needs it solved around what the business sells, and the business knows the answer from its work, but they are not yet choosing a product like it. The product need not be the answer.",
  "1 — the searcher is mostly someone else, such as a student, a job seeker or another trade, or the link to the business is only in passing. A generic 'best' or 'free' list for a neighbouring or broader category is 1 at most.",
  "The product against a named rival, or a rival's alternatives, is 3 only where this buyer chooses between providers by name; elsewhere score it by the lines above.",
  // A site's own category, such as "best AI visibility tools for small businesses", was scored 1 as a generic list.
  "`market.category` and `market.synonyms` are the names buyers search this one market under. A search for the tools, software or services of any of them, or of a plain rewording of one, is the product's own category and not a neighbouring one: a 'best' list for it is 3 where it also names the product's buyer, and 2 otherwise.",
  "0 — no relation, or the search belongs to one of the markets in `notOurMarket`.",
  "Judge against `market` and `product` only. Volume says nothing about fit.",
  "Then ask whether a real person would type these words into Google or ask them of an AI assistant. A vendor's own label or positioning phrase that buyers do not say, with or without a price or an audience attached, two things joined that nobody looks up together, or words no person would choose score 1 at most, and never 0 for the wording alone. An entry marked `seen` was searched or shown on Google, and a named product with 'alternatives', 'vs' or 'pricing' is how buyers write: take both as real wording.",
  "Score each search on its own against this scale, never against the other searches. Between two scores, give the lower.",
  `For each search scored 2 or 3${needs ? " that is in none of `needs`" : ""}, give \`fact\`: the \`i\` of the \`product.knowledge\` passage that ties this need or this buyer to the business: what it sells, does or knows. ${needs ? "Such a search" : "A search"} no passage ties to it is 1 at most. For 0 and 1${needs ? ", and for every search in `needs`" : ""}, null.`,
  ...(needs ? ["`needs` holds what was already named as something this buyer has to solve, each with the `i` of its `searches`. Judge those as one group: each is at least a 2 and needs no passage, as the need was read from what the business sells. Only a search that itself belongs to somebody else, such as a student, a job seeker or another trade, or that is about another subject, is still 1 or 0. Searches of one need that ask the same thing get one score."] : []),
  ...(needs && placed ? ["`place` is the one town the business serves, in its country. For every search give `where`, `names`, `business` and `askers` before its score. `where`: the place the search says, written out in full as town, state or region, country, reading each word beside the town's name, short forms too, as part of the place (\"portland me\" is Portland, Maine, United States). An entry's `after` is what follows the town's name in it, a state's short form written out: where it is a state, region or country, it is the one the town is in; empty where it says none. `names`: `another` where `where` is any other town, area or country, a town of the same name elsewhere included; `ours` where it is `place` or a part of it; `none` where it is empty, or only the region or country `place` is in. `business`: the shop, chain, supermarket or other provider the search names, copied from it, where that is not this business; empty where it names none, or only the maker or brand of a product this business works with. `askers` is about people, not the subject: everybody who would type it, not only the likeliest. `buyer` is among them where somebody who is `market.buyer` would, a small, practical or early question about what the business works with included; then `student`, `job_seeker` and `trade`. `unrelated`, alone, where it has nothing to do with what the business works with. A search of `needs` that is `another`, or whose `business` is not empty, is 1 at most, whatever its need; any other search of `needs` with `buyer` among its `askers` is at least a 2, also where two scores seem possible."] : []),
  ...(titled === 0 ? ["Give no angles."] : [`For each search scored 3, the first ${titled} of them, give \`angles\`: ${ANGLE_ASK.pages}`, `${ANGLE_ASK.title(language)} For every other search, no angles.`]),
  "Last, put the index of every search, and of every entry of `others`, in one group of `subjects`: what the searcher is trying to sort out, named in one to four plain words. Rewordings, lists, comparisons, prices and named products of one kind of thing are one subject. Another problem, task or kind of help is another subject, also where this product answers both. Use a name in `named` word for word where one fits. `others` get no score.",
].join(" ");

export interface FitSearch {
  query: string;
  /** The first titles of its stored top ten: what already ranks, which an angle must not merely repeat. */
  ranks?: readonly string[];
  source: TopicSource;
  /** Google measured searches for it or showed it, so its wording is a buyer's. */
  seen?: boolean;
  update?: boolean; // An update of the site's own page is no new topic, so it needs no passage.
  need?: boolean; // Read for one of the buyer's needs, which came from what the business sells, so it needs no passage.
}

export interface FitJudgement {
  fit: BusinessFit;
  /** The page's angle title, where one of the model's angles passed for a fit of 3: only a 3 is written, so only a 3 is given angles. */
  title: string | null;
  /** The angle kept; `null` where none passed. */
  angle: TopicAngle | null;
  fact: FitFact | null; // The passage that ties a new topic of fit 2 or 3 to the business.
  subject?: string; // The subject it was grouped under; absent where the answer grouped it under none.
}

/** What a search says after the place's name, a state's short form written out, as the model drops one it takes for a slip: "alabama" in
 *  "boiler repair sheffield al". A short form that is also the business's own country's ("berlin de") stands. */
function afterPlace(search: string, place: Place, country: string): string {
  const words = folded(search).split(" ");
  const end = words.findIndex((_, i) => namesPlace(words.slice(0, i + 1).join(" "), place));
  const after = end === -1 ? "" : words.slice(end + 1).join(" ");
  return after === country.toLowerCase() ? after : (REGION_CODES[after] ?? after);
}

/** The scores as stored: one per index shown, a new topic of 2 or 3 from no need, naming no passage shown, held at 1. Pure. */
export function fitsOf(
  scores: readonly { i: number; fit: number; fact?: number | null; angles?: readonly ProposedAngle[] }[],
  searches: readonly Pick<FitSearch, "update" | "need" | "query" | "ranks">[],
  knowledge: KnowledgeDigest | null = null,
  names: { own: readonly string[]; rivals: readonly string[]; language?: Language } = { own: [], rivals: [] }
): Map<number, FitJudgement> {
  const sources = [...(knowledge ?? []).map((passage) => passage.text), ...names.own, ...names.rivals];
  const out = new Map<number, FitJudgement>();
  for (const score of scores) {
    if (score.i < 0 || score.i >= searches.length || out.has(score.i)) continue;
    const newTopic = score.fit >= TOPIC_FIT.gate && searches[score.i]!.update !== true && searches[score.i]!.need !== true;
    const passage = newTopic ? (knowledge?.[score.fact ?? -1] ?? null) : null;
    const fit = (newTopic && passage === null ? 1 : score.fit) as BusinessFit;
    const search = searches[score.i]!;
    const chosen = fit < TOPIC_FIT.gate ? null : pickAngle(score.angles ?? [], { search: search.query ?? "", sources, ranks: search.ranks ?? [], rivals: names.rivals, ...(names.language === undefined ? {} : { language: names.language }), ...(knowledge === null ? {} : { passages: knowledge.length }) });
    const angle = chosen && { pattern: chosen.pattern, promise: chosen.promise, gap: chosen.gap };
    out.set(score.i, { fit, title: chosen?.title ?? null, angle, fact: passage === null || passage.about === "offering" || passage.unquoted ? null : { text: passage.text, source: passage.source } });
  }
  return out;
}

/** Each search's fit by its index, for every search without one why in a closed word, and the subject of each of `others`. */
export interface FitRead { fits: ReadonlyMap<number, FitJudgement>; unscored: ReadonlyMap<number, string>; others: ReadonlyMap<number, string> }

interface FitAsk {
  searches: readonly FitSearch[];
  market: MarketConclusion | null;
  /** The site's country and language: the searches are in it. */
  locale?: Locale;
  profile: Profile | null;
  domain: string;
  knowledge?: KnowledgeDigest | null;
  /** The most searches judged; absent, one call's worth. */
  max?: number;
  /** Rows only their subject is asked for, and the subjects the site's rows already name. */
  others?: readonly string[];
  named?: readonly string[];
  /** The searches read for each of the buyer's needs. */
  needs?: readonly NeedRows[];
}

/** Fit for each of `searches`, by its index; a search is in `fits` or in `unscored`, never in neither.
 *  One call holds `TOPIC_FIT.maxCandidates`, or `placedCandidates` for a business of one place with needs; more searches than that, or a larger `max`, buy another. */
export async function judgeFit(c: CostContext, a: FitAsk): Promise<FitRead> {
  const fits = new Map<number, FitJudgement>(), unscored = new Map<number, string>(), others = new Map<number, string>();
  const end = Math.min(a.searches.length, a.max ?? TOPIC_FIT.maxCandidates);
  const size = a.locale?.place !== undefined && (a.needs ?? []).length > 0 ? TOPIC_FIT.placedCandidates : TOPIC_FIT.maxCandidates;
  for (let at = 0; at < end; at += size) {
    const named = [...new Set([...(a.named ?? []), ...others.values(), ...[...fits.values()].flatMap((judged) => judged.subject ?? [])])];
    const read = await judgeBatch(c, { ...a, named, others: at === 0 ? (a.others ?? []) : [], searches: a.searches.slice(at, Math.min(end, at + size)) });
    read.others.forEach((subject, i) => others.set(i, subject));
    read.fits.forEach((judged, i) => fits.set(at + i, judged));
    read.unscored.forEach((why, i) => unscored.set(at + i, why));
    // A batch that ran out of time twice leaves the rest for the next pass, as the step holding every batch has a clock too.
    if (read.fits.size === 0 && read.unscored.get(0) === "timeout") {
      for (let i = at + size; i < end; i += 1) unscored.set(i, "timeout");
      break;
    }
  }
  for (let i = end; i < a.searches.length; i += 1) unscored.set(i, "over_limit");
  return { fits: oneScoreEach(fits, a.searches), unscored, others };
}

/** New topics in the same words take the highest score among them, with the passage behind it, as the model may score each rewording apart. */
function oneScoreEach(fits: ReadonlyMap<number, FitJudgement>, searches: readonly FitSearch[]): Map<number, FitJudgement> {
  const wordsOf = (i: number) => (searches[i]!.update === true ? null : clusterKey(searches[i]!.query, []));
  const top = new Map<string, FitJudgement>();
  for (const [i, judged] of fits) {
    const words = wordsOf(i);
    if (words !== null && judged.fit > (top.get(words)?.fit ?? -1)) top.set(words, judged);
  }
  return new Map([...fits].map(([i, judged]) => {
    const best = top.get(wordsOf(i) ?? "");
    return [i, best === undefined || best.fit === judged.fit ? judged : { ...judged, fit: best.fit, fact: best.fact }] as const;
  }));
}

/** Each index's subject, by the first group that holds it. */
function subjectsOf(groups: readonly { name: string; searches: readonly number[] }[]): Map<number, string> {
  const named = groups.map(({ name, searches }) => ({ name: name.trim().toLowerCase().replace(/\s+/g, " "), searches })).filter(({ name }) => name !== "");
  return new Map(named.flatMap(({ name, searches }) => searches.map((i) => [i, name] as const)).reverse());
}

async function judgeBatch(c: CostContext, a: FitAsk): Promise<FitRead> {
  const { searches } = a, others = a.others ?? [];
  const read = (fits: ReadonlyMap<number, FitJudgement>, why: string, subjects: ReadonlyMap<number, string> = new Map()): FitRead => ({
    fits: new Map([...fits].map(([i, judged]) => [i, subjects.has(i) ? { ...judged, subject: subjects.get(i)! } : judged])),
    others: new Map(others.flatMap((_, k) => (subjects.has(searches.length + k) ? [[k, subjects.get(searches.length + k)!] as const] : []))),
    unscored: new Map(searches.flatMap((_, i) => (fits.has(i) ? [] : [[i, why] as const]))),
  });
  if (searches.length === 0 || (a.market === null && a.profile === null)) return read(new Map(), "no_market");

  const market =
    a.market === null
      ? { category: a.profile!.category, job: a.profile!.job, buyer: a.profile!.audienceTerms.join(", ") }
      : {
          buyer: a.market.buyer,
          job: a.market.job,
          category: a.market.category,
          synonyms: a.market.synonyms,
          differentiators: a.market.differentiators,
          notOurMarket: a.market.notOurMarket,
          rivals: a.market.rivals.map((rival) => rival.name || rival.domain),
        };

  // Need rows are read for the whole country, so a business of one place has them as its buyer's only while that place is known, to tell another's by.
  const place = a.locale?.place, kind = a.market?.kind;
  const region = place && listedRegion(place);
  const needRows = place !== undefined || (kind !== undefined && !BUSINESS_KINDS[kind].placed) ? (a.needs ?? []) : [];
  const needsIn = (of: readonly number[]) => needRows.flatMap(({ need, rows }) => {
    const keys = new Set([need, ...rows.map((row) => row.keyword)].map(queryKey));
    const held = of.filter((i) => keys.has(queryKey(searches[i]!.query)));
    return held.length === 0 ? [] : [{ need, searches: held }];
  });
  const afterOf = (search: string, asked: boolean) => {
    const after = !asked || place === undefined ? "" : afterPlace(search, place, a.locale!.country);
    return after === "" ? {} : { after };
  };
  const ask = (of: readonly number[], titled: number, needs = needsIn(of)) => llm<FitAnswer>(c, {
    site: FIT_CALL_SITE,
    input: {
      task: taskIn(a.locale?.language ?? "en", titled, needs.length > 0, place !== undefined),
      product: {
        domain: a.domain,
        offering: a.profile?.offeringType ?? null,
        // The knowledge base, where the site has one (SPEC §6).
        ...(a.knowledge == null ? {} : { knowledge: a.knowledge.map((passage, i) => ({ i, about: passage.about, text: passage.text })) }),
      },
      market,
      searches: of.map((i) => [i, searches[i]!] as const).map(([i, search]) => ({ i, search: search.query, ...afterOf(search.query, needs.length > 0), source: search.source, ...(search.seen === true ? { seen: true } : {}), ...(search.ranks?.length ? { ranks: search.ranks } : {}) })),
      ...(needs.length === 0 ? {} : { needs }),
      ...(needs.length === 0 || place === undefined ? {} : { place: { name: place.name, ...(region === undefined ? {} : { region }), country: COUNTRIES[a.locale!.country].location } }),
      others: others.map((search, k) => ({ i: searches.length + k, search })),
      named: a.named ?? [],
    },
    schema: needs.length === 0 || place === undefined ? FIT_SCHEMA : PLACED_SCHEMA,
    tier: "sonnet",
    ...(a.locale === undefined ? {} : { locale: a.locale }),
  });
  const names = { own: [a.domain], rivals: a.market?.rivals.flatMap((rival) => [rival.name, rival.domain]) ?? [], ...(a.locale === undefined ? {} : { language: a.locale.language }) };
  const all = searches.map((_, i) => i), ofNeeds = new Set(needsIn(all).flatMap((group) => group.searches)), fits = new Map<number, FitJudgement>(), subjects = new Map<number, string>();
  // What the first answer left without a score is asked once more, without titles so a cut-off one fits; the cap still decides.
  for (const titled of [TOPIC_FIT.titled, 0]) {
    const missing = all.filter((i) => !fits.has(i));
    if (missing.length === 0) break;
    const answer = await ask(missing, titled);
    if (answer.kind === "unmeasured") {
      if (answer.reason === "not_attempted" || titled === 0) return read(fits, answer.because ?? (answer.reason === "not_attempted" ? "spend_limit" : "no_answer"), subjects);
      continue;
    }
    // A topic with a pattern the model made up is read as left out, so it is asked again beside the others left out.
    const scores = answer.value.scores.filter(({ angles }) => angles.every(({ pattern }) => ANGLE_PATTERNS.includes(pattern)));
    // A search naming another place or business, or one the answer does not place, keeps the passage rule; any other the buyer asks for a need is
    // at least a 2, except a 0, which is off the market.
    const ours = new Set(scores.flatMap((score) => (place === undefined || ((score.names === "ours" || score.names === "none") && score.business?.trim() === "") ? [score.i] : [])));
    const floored = scores.map((score) => (score.fit > 0 && score.askers?.includes("buyer") && ofNeeds.has(score.i) && ours.has(score.i) ? { ...score, fit: Math.max(score.fit, 2) } : score));
    for (const [i, judged] of fitsOf(floored, searches.map((search, i) => (ofNeeds.has(i) && ours.has(i) ? { ...search, need: true } : search)), a.knowledge ?? null, names)) if (missing.includes(i)) fits.set(i, judged);
    for (const [i, name] of subjectsOf(answer.value.subjects)) if (!subjects.has(i)) subjects.set(i, name);
  }
  return read(fits, "left_out", subjects);
}
