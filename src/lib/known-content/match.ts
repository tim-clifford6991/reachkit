// SPEC §7 (2026-09-20, #928) — "Known content": is this topic already
// covered, and by which page?
//
// Pure. The shortlist is read out of Postgres (`store.ts`), the score is
// `topicSimilarity`'s, and the decision is here — which is what lets the
// whole of the net-new rule be asserted without a database.
//
// **A topic is matched by its words, not by its address.** A planned page
// has a target search and, once typed, a proposed title; a known page has a
// title and its own headings. Every candidate text is compared against
// every page text and the best pair wins, so a post whose *heading* is the
// topic is found even where its title is a house style ("Notes from the
// studio"). Each comparison is short against short, which is what the
// threshold was measured on: folding a page's headings into one string
// would dilute every score by the length of the page.
import { KNOWN_CONTENT } from "@/lib/config/constants";
import { SHAPES } from "@/lib/locale/language";
import { marketTokens, type MarketWords } from "@/lib/market/infer/terms";
import type { MarketConclusion } from "@/lib/market/infer/types";
import { brandOf, contentTokens } from "@/lib/market/questions/select";
import { namesBrand } from "@/lib/opportunities/derive/topics";
import { topicSimilarity } from "./similarity";
import type { KnownMatch, KnownPage } from "./types";

/** The words a planned page is about: its target search, and its proposed
 *  title where the typing step has given it one. */
export interface PlannedTopic {
  query: string | null;
  title?: string | null;
  /** The title is still to come: only a match that holds whatever it will be counts. */
  untitledYet?: boolean;
  /** The searches the collapse ruled the same question as this one. */
  absorbed?: readonly string[];
  /** The business and its tracked rivals, whatever the topic's type: the alternatives to one of them are one question. */
  names?: readonly string[];
  /** A list or comparison topic only: the business and its tracked rivals, which such a page compares, and the pages naming them. */
  products?: { names: readonly string[]; pages: readonly KnownPage[] };
}

/** The business and its tracked rivals, by name. */
export function productsOf(domain: string, market: Pick<MarketConclusion, "rivals"> | null): string[] {
  return [brandOf(domain), ...(market?.rivals ?? []).map((rival) => rival.name)];
}

/** A live page whose headings name the products this topic's page would compare, all but at most one and at most one
 *  other: the same products in the same shape are the same question, however the search is worded. */
function sameProducts(topic: PlannedTopic, page: KnownPage): boolean {
  const all = topic.products?.names ?? [];
  if (!page.live || page.url === null || all.length === 0) return false;
  const asked = all.filter((product) => namesBrand(topic.query ?? "", product));
  const mine = asked.length >= 2 ? asked : all;
  const named = all.filter((product) => page.headings.some((heading) => namesBrand(heading, product)));
  return mine.length >= 3 && mine.filter((p) => !named.includes(p)).length <= 1 && named.filter((p) => !mine.includes(p)).length <= 1;
}

/** The one product a text asks the alternatives to, or `null`. */
function alternativesTo(text: string, names: readonly string[]): string | null {
  const named = SHAPES.alternatives.test(text.toLowerCase()) ? names.filter((name) => namesBrand(text, name)) : [];
  return named.length === 1 ? named[0]! : null;
}

/** A page whose title asks for the alternatives to the one product this topic asks them for, whatever the topic's type. */
export function sameAlternatives(topic: PlannedTopic, page: KnownPage): boolean {
  const asked = alternativesTo(page.title, topic.names ?? []);
  return asked !== null && textsOf(topic).some((text) => alternativesTo(text, topic.names ?? []) === asked);
}

function textsOf(topic: PlannedTopic): string[] {
  return [topic.query, topic.title, ...(topic.absorbed ?? [])].filter((text): text is string => (text ?? "").trim() !== "");
}

function pageTexts(page: KnownPage): string[] {
  return [page.title, ...page.headings.slice(0, KNOWN_CONTENT.HEADINGS_COMPARED)]
    .map((text) => text.trim())
    .filter((text) => text !== "");
}

/** How close one known page is to one planned topic: the best pair of
 *  texts, either side. Where both name the site's market, also as the market's own words read them. */
export function pageScore(topic: PlannedTopic, page: KnownPage, market?: MarketWords | null): number {
  let best = 0;
  // Once typed, the title is the question: a titled topic's searches are only its keywords, too weak for the subject route.
  const titled = topic.untitledYet === true || (topic.title ?? "").trim() !== "";
  for (const mine of textsOf(topic)) {
    for (const theirs of pageTexts(page)) {
      const score = Math.max(topicSimilarity(mine, theirs), inMarketWords(mine, theirs, market, !titled || mine === topic.title));
      if (score > best) best = score;
    }
  }
  return best;
}

function inMarketWords(mine: string, theirs: string, market: MarketWords | null | undefined, asks: boolean): number {
  if (market == null) return 0;
  const [a, b] = [marketTokens(mine, market), marketTokens(theirs, market)];
  const [kinds, others] = [kindsOf(mine), kindsOf(theirs)];
  const shared = kinds.some((kind) => others.includes(kind));
  if (!a.joined || !b.joined) return shared && asks ? sameSubject(mine, theirs, market) : 0;
  const score = topicSimilarity(a.tokens.join(" "), b.tokens.join(" "));
  // The market's price page, its definition, its list or its how-to answers every rewording of that one question (ruling 110).
  if (shared) return Math.max(score, KNOWN_CONTENT.COVERED_MIN);
  // A list is not a price or a definition, but may still share their words.
  return kinds.length === 0 || others.length === 0 || kinds.includes("list") || others.includes("list") ? score : 0;
}

/** Outside the market's words, one question asked of one subject: the subject words alone are close enough. Two products compared are `sameProducts`'. */
function sameSubject(mine: string, theirs: string, market: MarketWords): number {
  if ([mine, theirs].some((text) => SHAPES.comparison.test(text.toLowerCase()))) return 0;
  const buyer = new Set(contentTokens(market.buyer));
  const subject = (text: string) => contentTokens(text.toLowerCase().replace(NOT_SUBJECT, " ")).filter((token) => !buyer.has(token)).join(" ");
  const [a, b] = [subject(mine), subject(theirs)];
  // No subject word on a side is no evidence of one subject.
  const score = a === "" || b === "" ? 0 : topicSimilarity(a, b);
  return score >= KNOWN_CONTENT.COVERED_MIN ? score : 0;
}

const KINDS = [
  { kind: "price", words: /\b(?:prices?|pricing|priced|costs?)\b|\bhow much\b(?:.*\b(?:charges?|pay)\b|\s+(?:is|are|does|do)\s+(?:it|they)\b)|[€$£]\s?\d|\d\s?(?:€|eur|usd|gbp)\b/ },
  { kind: "definition", words: /\bwhat\s+(?:is|are)\b|\bwhat\b.*\bmeans?\b|\bmeaning\b|\bdefinition\b/ },
] as const;
// A how-to asks one of two tasks of its subject, whatever the verb: measure it or improve it.
const MEASURE = "measur(?:e|es|ed|ing)|(?:monitor|track|check|audit)(?:s|ed|ing)?";
const IMPROVE = "improv(?:e|es|ed|ing)|increas(?:e|es|ed|ing)|us(?:e|es|ed|ing)|(?:boost|build|grow|implement)(?:s|ed|ing)?|appl(?:y|ies|ied|ying)|do";
const TASKS = [
  { kind: "measure", words: new RegExp(`\\b(?:${MEASURE})\\b`) },
  { kind: "improve", words: new RegExp(`\\b(?:${IMPROVE})\\b`) },
] as const;
// The strategies, ways or tips that improve a subject ask how to improve it.
const HOW_TO = /^.*\bhow to\b/;
const ADVICE = /\b(?:strateg(?:y|ies)|ways?|tips?)\b/;
// Which products to pick is its own question, and a cost or a figure that only narrows the search asks no price.
const LIST = /\b(?:best|top|compared|comparisons?|vs|versus|alternatives?)\b|\b(?:which|how to)\b.*\b(?:pick|choose)\b/;
// A product noun alone is a list only where the text asks no price or definition of it.
const PRODUCTS = /\b(?:tools|software|platforms|apps|trackers|checkers)\b/;
// The type named once asks which to pick too, unless the text asks how to use one or what, why or whether of one.
const PRODUCT = /\b(?:tool|platform|app|tracker|checker)\b/;
const ASKS_OF_ONE = /^\W*(?:what|why|when|where|does|do|can|should|is|are)\b/;
const NARROWS = /\blow[- ]cost\b|\bcost[- ]effective\b|\b(?:under|below|less than|up to|cheaper than)\s+\S+/g;
// What a text asks and of which kind of product, and its year: the rest is its subject.
const NOT_SUBJECT = new RegExp(`\\b(?:${MEASURE}|${IMPROVE}|what|is|are|means?|meaning|definition|prices?|pricing|costs?|best|top|which|how|to|compar\\w*|strateg(?:y|ies)|ways?|tips?|pick|choose|(?:tool|software|platform|service|option|app|tracker|checker|product)s?)\\b|\\b(?:19|20)\\d\\d\\b`, "g");

type Kind = (typeof KINDS)[number]["kind"] | (typeof TASKS)[number]["kind"] | "list";

/** The questions a text asks of its subject, where each is one every wording folds to: which to pick (that alone), what it costs or what it is, and how to measure or improve it. */
function kindsOf(text: string): Kind[] {
  const lower = text.toLowerCase();
  if (LIST.test(lower)) return ["list"];
  const asked = lower.replace(NARROWS, " ");
  // "What is it and how to build it" asks how to build it too.
  const howTo = SHAPES.howTo.test(lower) || HOW_TO.test(lower), task = lower.replace(SHAPES.howTo, " ").replace(HOW_TO, " ");
  const tasks = TASKS.filter((t) => (howTo || (t.kind === "improve" && ADVICE.test(lower))) && t.words.test(task)).map((t) => t.kind);
  const kinds: Kind[] = [...KINDS.filter((k) => k.words.test(asked)).slice(0, 1).map((k) => k.kind), ...tasks];
  return kinds.length > 0 ? kinds : PRODUCTS.test(lower) || (PRODUCT.test(lower) && !howTo && !ASKS_OF_ONE.test(lower)) ? ["list"] : [];
}

/**
 * The closest page the site already has, or `null` where none is close at
 * all. Ties break on the page a reader can open, then on the newest — a
 * live page is the better answer to both questions this index is asked.
 */
export function closestKnown(topic: PlannedTopic, pages: readonly KnownPage[], market?: MarketWords | null): KnownMatch | null {
  let best: KnownMatch | null = null;
  for (const page of pages) {
    const score = pageScore(topic, page, market);
    if (score <= 0) continue;
    if (best === null || score > best.score || (score === best.score && better(page, best.page))) {
      best = { page, score };
    }
  }
  return best;
}

function better(page: KnownPage, than: KnownPage): boolean {
  if (page.live !== than.live) return page.live;
  return (page.publishedAt?.getTime() ?? 0) > (than.publishedAt?.getTime() ?? 0);
}

/**
 * Whether the site already covers this topic: a page close enough in words (the market's list, price or definition question
 * in any wording among them), or else a live page on the same products, or a page asking for the same one product's alternatives.
 *
 * One threshold, `KNOWN_CONTENT.COVERED_MIN`, read here and nowhere else:
 * the rule is "never write the same page twice", not a per-customer
 * setting, and there is no argument through which one could arrive.
 */
export function alreadyCovered(topic: PlannedTopic, pages: readonly KnownPage[], market?: MarketWords | null): KnownMatch | null {
  const closest = closestKnown(topic, pages, market);
  if (closest !== null && closest.score >= KNOWN_CONTENT.COVERED_MIN) return closest;
  const [same] = [...pages, ...(topic.products?.pages ?? [])].filter((page) => sameProducts(topic, page) || sameAlternatives(topic, page)).sort((a, b) => (better(a, b) ? -1 : better(b, a) ? 1 : 0));
  return same === undefined ? null : { page: same, score: pageScore(topic, same, market) };
}
