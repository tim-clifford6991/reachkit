// BUILD §8 hard rule 6: no rival metric invented, and every rival claim links, in the same sentence, a page one of
// the page's facts was read from. A sentence, not a paragraph, so one sourced figure never covers its neighbours.
import { hostOf } from "@/lib/host";
import { escapeRegExp } from "@/lib/regexp";
import { namesBrand } from "./brand";
import type { MarketFactRead } from "./brief";
import { urlKey } from "../links/select";
import { PRICE_RE } from "../price";
import { figuresOf } from "./figures";
import { linksOf, renderOf, sentencesOf, sourceBlocksOf, splitSentences } from "./text";
import type { RuleFailure } from "./types";

/** A numeral a reader would meet as a figure: digits, optionally with
 *  grouping separators, a decimal part, a percent sign or a currency
 *  symbol. A bare year is still a figure — "raised $4M in 2019" states two
 *  things about a rival and both want a source. */
const FIGURE_RE = /[$€£]?\d[\d,.]*\s*%?/g;

const CURRENCIES = new Set(Intl.supportedValuesOf?.("currency") ?? []);
/** The letters that make the number after them a figure: any currency's code ("SEK199"), a short form of one, a financial year, a multiple. */
const counts = (letters: string): boolean => CURRENCIES.has(letters.toUpperCase()) || /^(?:euros?|rs|kr|fy|x)$/i.test(letters);
const SOLD_AFTER_RE = /^\s?(?:[$€£¥]|(?:euros?|percent|prozent)(?!\p{L}))/iu;

/** The first figure a sentence states. A short plain number joined to the letters before it is a name's ("B2B", "Web3"). */
function firstFigure(sentence: string): string | null {
  for (const match of sentence.matchAll(FIGURE_RE)) {
    const figure = match[0].trim(), after = sentence.slice(match.index + figure.length);
    const joined = /^\d{1,3}[.,]*$/.test(figure) ? /\p{L}+$/u.exec(sentence.slice(0, match.index))?.[0] : undefined;
    if (joined === undefined || counts(joined) || SOLD_AFTER_RE.test(after) || CURRENCIES.has(/^\s?([A-Z]{3})(?!\p{L})/u.exec(after)?.[1] ?? "")) return figure;
  }
  return null;
}

/** The figure a sentence states about a rival with no fact's page beside
 *  it, or `null`. `pages` is the fact pages' keys; `null` is a page written
 *  before the research step, where any link sources it. */
export function unsourcedRivalFigure(
  sentence: { text: string; hasLink: boolean; links?: readonly string[] },
  rivals: readonly string[],
  pages: ReadonlySet<string | null> | null
): string | null {
  const cited = pages === null ? sentence.hasLink : (sentence.links ?? []).some((link) => pages.has(urlKey(link)));
  if (cited || !rivals.some((rival) => namesBrand(sentence.text, { businessName: null, domain: rival }))) return null;
  return firstFigure(sentence.text);
}

/** The fact pages, as the rule compares them. */
export function factPageKeys(factPages: readonly string[] | undefined): ReadonlySet<string | null> | null {
  return factPages === undefined ? null : new Set(factPages.map(urlKey));
}

export function checkRivalSource(a: {
  markdown: string;
  rivals: string[];
  /** The pages the page's facts were read from, either pool. Absent on a
   *  page written before the research step: any link sources it, as then. */
  factPages?: readonly string[];
}): RuleFailure | null {
  if (a.rivals.length === 0) return null;
  const pages = factPageKeys(a.factPages);
  for (const sentence of sentencesOf(a.markdown)) {
    const figure = unsourcedRivalFigure(sentence, a.rivals, pages);
    if (figure === null) continue;
    return { rule: "rival_claim", detail: { rule: "rival_claim", kind: "source", figure } };
  }
  return null;
}

// Beside a figure without its page, `rival_claim` fails a sentence that cites a lesser page for a rival whose own page
// was read, uses one plan's claim without naming the plan, credits a claim to a product its passage does not name,
// prices one off its own page, sets two currencies in a ratio, or denies a rival something no stored fact denies.

/** A rival as the site's market names it: its domain, and its name where
 *  one is stored. */
export interface NamedRival {
  domain: string;
  name: string | null;
}

/** The site's rivals with their names: the domains recorded for the site,
 *  named as `market.rivals` names them. */
export function namedRivals(domains: readonly string[], market: unknown): NamedRival[] {
  const stored = (market as { rivals?: unknown } | null)?.rivals;
  const named = Array.isArray(stored) ? (stored as { name?: unknown; domain?: unknown }[]) : [];
  const out = new Map<string, NamedRival>();
  for (const domain of domains) {
    const key = domain.trim().toLowerCase();
    if (key !== "") out.set(key, { domain: key, name: null });
  }
  for (const rival of named) {
    if (typeof rival?.domain !== "string") continue;
    const key = rival.domain.trim().toLowerCase();
    const name = typeof rival.name === "string" && rival.name.trim() !== "" ? rival.name.trim() : null;
    out.set(key, { domain: key, name: name ?? out.get(key)?.name ?? null });
  }
  return [...out.values()];
}

/** The words a rival is named by: its domain, its registrable label and its
 *  stored name, each as a whole word. */
function rivalTokens(rival: NamedRival): RegExp[] {
  const label = rival.domain.split(".")[0] ?? "";
  return [rival.domain, ...(label.length > 2 ? [label] : []), ...(rival.name === null ? [] : [rival.name])].map(
    (token) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(token)}(?![\\p{L}\\p{N}])`, "iu")
  );
}

/** The rivals a stretch of text names. */
export function rivalsNamedIn(text: string, rivals: readonly NamedRival[]): NamedRival[] {
  return rivals.filter((rival) => rivalTokens(rival).some((token) => token.test(text)));
}

/** An untracked host's name: its registrable label as a capitalised word, so "blog.hubspot.com" is "HubSpot", never "blog". */
export const labelOf = (host: string): string => host.split(".").at(/^(?:co|com|org|net|ac|gov)\.[a-z]{2}$/.test(host.split(".").slice(-2).join(".")) ? -3 : -2) ?? host;
export const hostToken = (host: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${[...labelOf(host)].map((char, at) => (/[a-z]/.test(char) ? (at === 0 ? char.toUpperCase() : `[${char}${char.toUpperCase()}]`) : escapeRegExp(char))).join("")}(?![\\p{L}\\p{N}-])`, "u");
const sameHost = (url: string, domain: string): boolean => hostOf(url) === domain || hostOf(url).endsWith(`.${domain}`);

/** A rival's price list, by its address. */
export const PRICE_LIST_RE = /\/(?:pricing|prices?|plans?)(?![a-z])[^/]*\/?$/i;
/** A pricing line that says the price is agreed, not published: how the whole product is priced,
 * not one plan. */
const CUSTOM_RE = /\b(?:custom|tailored|bespoke|on request|quote|contact (?:us|sales)|talk to (?:us|sales))\b/i;
/** A price line whose own words name what they price: a word, then the
 *  figure ("Standard $ 189 /month", "Pro: €29"). */
const NAMED_PRICE_RE = /^\s*[\p{L}][\p{L}\p{N} +&-]*[:\s]\s*(?:[$€£¥]\s?\d|\d)/iu;

const squash = (text: string): string => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();

/** What a rival's own claim must say beside it where it is used: its plan's
 *  name, nothing (true of the product), or `false` — no plan is known and
 *  its words name none, so no sentence can state it truthfully. */
export function planToName(claim: MarketFactRead): string | null | false {
  if (claim.product === undefined) return null;
  if (typeof claim.plan === "string") return claim.plan;
  if (claim.plan === null) return null;
  const fromPriceList = claim.kind === "rival_pricing" || PRICE_LIST_RE.test(claim.url);
  if (!fromPriceList || (CUSTOM_RE.test(claim.passage) && !PRICE_RE.test(claim.passage))) return null;
  return PRICE_RE.test(claim.passage) && NAMED_PRICE_RE.test(claim.passage) ? null : false;
}

/** Whether a sentence states this claim: its words stand in it. */
const uses = (sentence: string, claim: MarketFactRead): boolean => squash(sentence).includes(squash(claim.passage));

/** The rivals whose own pages the page was handed a claim from. */
const ownRead = (facts: readonly MarketFactRead[]): Set<string> =>
  new Set(facts.flatMap((fact) => (fact.product === undefined ? [] : [fact.product.toLowerCase()])));

/**
 * The sentence that cites a rival's lesser source or drops a claim's plan,
 * or `null`. `facts` is every market fact the page was handed.
 */
export function rivalScopeBreach(
  sentence: { text: string; links?: readonly string[] },
  rivals: readonly NamedRival[],
  facts: readonly MarketFactRead[]
): "third_party" | "plan" | null {
  const own = ownRead(facts);
  for (const rival of rivalsNamedIn(sentence.text, rivals)) {
    if (!own.has(rival.domain)) continue;
    const factPages = new Set(facts.map((fact) => urlKey(fact.url)));
    // A link to one of the page's own fact pages that is not this rival's,
    // standing for a claim about it.
    const lesser = (sentence.links ?? []).some((link) => {
      if (sameHost(link, rival.domain) || !factPages.has(urlKey(link))) return false;
      return facts.some((fact) => fact.product === undefined && urlKey(fact.url) === urlKey(link) && (fact.about === rival.domain || rivalsNamedIn(fact.passage, [rival]).length > 0 || uses(sentence.text, fact)));
    });
    if (lesser) return "third_party";
  }
  for (const fact of facts) {
    if (fact.product === undefined || !uses(sentence.text, fact)) continue;
    const plan = planToName(fact);
    if (plan === false) return "plan";
    if (plan !== null && !squash(sentence.text).includes(squash(plan))) return "plan";
  }
  return null;
}

const CURRENCY_RE = /[$€£¥]|\b(?:USD|EUR|GBP|CHF|CAD|AUD|JPY)\b/g;
const CURRENCY_CODE: Readonly<Record<string, string>> = { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY" };
/** A comparison word or ratio between two amounts: double, half, 3×, 40% more. */
const RATIO_RE = /\b(?:double[sd]?|twice|triple[sd]?|treble|thrice|half|halve[sd]?)\b|\d(?:[.,]\d+)?\s*(?:×|x\b|times\b)|\d\s*%\s*(?:more|less|cheaper|dearer|higher|lower|above|below)\b/i;

/** Whether a text sets prices in two currencies against each other by a ratio: nothing converts them. */
export function crossCurrencyRatio(text: string): boolean {
  const currencies = new Set([...text.matchAll(CURRENCY_RE)].map((match) => CURRENCY_CODE[match[0]] ?? match[0].toUpperCase()));
  return currencies.size > 1 && RATIO_RE.test(text);
}

/** Whether a stored claim is said of this product: read off its own page, about it, or naming it. */
const credits = (fact: MarketFactRead, rival: NamedRival): boolean =>
  fact.product === rival.domain || fact.about === rival.domain || rivalsNamedIn(fact.passage, [rival]).length > 0;

/** The amounts a text prices something at, as written and as `figuresOf` reads them. */
const AMOUNT_RE = /[$€£¥]\s?\d[\d,.]*|\d[\d,.]*\s?(?:[$€£¥]|(?:usd|eur|gbp)\b)/gi, amountsIn = (text: string): string[] => [...text.matchAll(AMOUNT_RE)].map((match) => match[0].trim()), pricesIn = (text: string): Set<string> => new Set(amountsIn(text).flatMap((amount) => figuresOf(amount).flatMap((figure) => figure.values)));
/** The amounts a product's own pages among the facts state, as written: what a price placed under it may be. */
export const statedPrices = (domain: string, facts: readonly Pick<MarketFactRead, "url" | "passage" | "product">[]): string[] => [...new Set(facts.flatMap((fact) => (fact.product === domain || sameHost(fact.url, domain) ? amountsIn(fact.passage) : [])))];

/** Each sentence, naming a product or under its heading, that links a claim whose passage does not name it (`product`), or
 *  prices it (tracked, or a source's host another source names) at no amount its own pages in the pack state or code worked out from one (`own_page`, with those products). */
export function misplacedClaims(markdown: string, rivals: readonly NamedRival[], facts: readonly MarketFactRead[]): Map<string, { fault: "product" | "own_page"; owners: NamedRival[] }> {
  const out = new Map<string, { fault: "product" | "own_page"; owners: NamedRival[] }>();
  const read = [...new Set(facts.flatMap((fact) => hostOf(fact.url) || []))].filter((domain) => !rivals.some((rival) => sameHost(`https://${domain}`, rival.domain)));
  const untracked = new Map<NamedRival, RegExp>(read.map((domain) => [{ domain, name: null }, hostToken(domain)]));
  const namedIn = (text: string, list: readonly NamedRival[], lead = false) => list.filter((rival) => (untracked.has(rival) ? [untracked.get(rival)!] : rivalTokens(rival)).some((token) => (lead ? token.exec(text)?.index === 0 : token.test(text))));
  const products = [...rivals, ...[...untracked.keys()].filter((host) => facts.some((fact) => !sameHost(fact.url, host.domain) && namedIn(fact.passage, [host]).length > 0))];
  const ownPrices = products.map((rival) => ({ rival, prices: new Set([...statedPrices(rival.domain, facts), ...facts.flatMap((fact) => (fact.product === rival.domain ? (fact.sums ?? []) : []))].flatMap((amount) => [...pricesIn(amount)])) }));
  let scope = { level: 0, rivals: [] as NamedRival[] };
  for (const block of sourceBlocksOf(markdown)) {
    const level = /^[ \t]*(#{1,6})[ \t]/.exec(block.raw)?.[1]?.length;
    if (level !== undefined) {
      // A product's own section is headed by its name ("2. Acme: best for teams"), never "Acme alternatives" or "Why
      // look beyond Acme"; a sub-heading that heads no product stays in its product's section.
      const words = renderOf(block.raw).replace(/^\s*\d+[.)]?\s*/, "").trim();
      const named = /alternativ|\bvs\b|versus/i.test(words) ? [] : namedIn(words, products, true);
      if (named.length > 0 || level <= scope.level) scope = { level, rivals: named };
      continue;
    }
    for (const piece of splitSentences(block.raw)) {
      const text = renderOf(piece).replace(/\s+/g, " ").trim();
      const all = new Set([...namedIn(text, products), ...scope.rivals]);
      const subjects = [...all].filter((rival) => rivals.includes(rival));
      const cited = new Set(linksOf(piece).map(urlKey));
      const values = new Set(figuresOf(text).flatMap((figure) => figure.values));
      const carried = subjects.length === 0 ? [] : facts.filter((fact) => cited.has(urlKey(fact.url)) && (uses(text, fact) || figuresOf(fact.passage).some((figure) => figure.values.some((value) => values.has(value)))));
      const owners = ownPrices.filter((own) => all.has(own.rival) && own.prices.size > 0 && pricesIn(text).size > 0 && ![...pricesIn(text)].some((value) => own.prices.has(value))).map((own) => own.rival);
      if (carried.length > 0 && !carried.some((fact) => subjects.some((rival) => credits(fact, rival)))) out.set(text, { fault: "product", owners: [] });
      else if (owners.length > 0) out.set(text, { fault: "own_page", owners });
    }
  }
  return out;
}

/** Read only by the weekly live re-check (`../live-recheck.ts`); a page as written is judged by the fit check. */
export function checkRivalScope(a: {
  markdown: string;
  rivals: readonly NamedRival[];
  facts: readonly MarketFactRead[] | undefined;
}): RuleFailure | null {
  if (a.rivals.length === 0 || a.facts === undefined || a.facts.length === 0) return null;
  const misplaced = misplacedClaims(a.markdown, a.rivals, a.facts);
  const compared = a.facts.some((fact) => crossCurrencyRatio(fact.passage));
  for (const sentence of sentencesOf(a.markdown)) {
    const fault = rivalScopeBreach(sentence, a.rivals, a.facts) ?? (misplaced.get(sentence.text)?.fault ?? (!compared && crossCurrencyRatio(sentence.text) ? "currency" : null));
    if (fault === null) continue;
    return { rule: "rival_claim", detail: { rule: "rival_claim", kind: "source", figure: firstFigure(sentence.text) ?? "", fault, sentence: sentence.text } };
  }
  return null;
}

/** A clause says a rival has no, lacks or does not do something. "Not only"
 *  and "not just" add rather than deny; "no-code" is a word. */
const NEGATION_RE =
  /(?<![\p{L}-])(?:no(?![-\p{L}])|not(?!\s+(?:only|just)\b)|none|never|neither|nor|without|lacks?|lacking|doesn['’]t|don['’]t|isn['’]t|aren['’]t|hasn['’]t|haven['’]t|can['’]t|cannot|won['’]t|didn['’]t)(?![\p{L}])/iu;
/** Where one claim ends and the next begins inside a sentence. */
const CLAUSE_RE = /[,;:()—–]|\s-\s/;

export function isNegative(text: string): boolean {
  return NEGATION_RE.test(text);
}

/** Each clause of a sentence that denies a rival something, with the
 *  rival: a clause that names one and says no, not, lacks or without. */
function denials(text: string, rivals: readonly NamedRival[]): { rival: NamedRival; clause: string }[] {
  return text.split(CLAUSE_RE).flatMap((clause) => (isNegative(clause) ? rivalsNamedIn(clause, rivals).map((rival) => ({ rival, clause })) : []));
}

/** A fact that denies something: a negative, or "rather than" and
 *  "instead of", which deny what they set aside ("tailored pricing rather
 *  than a one-size-fits-all list"). */
const DENIES_RE = /\b(?:rather than|instead of)\b/i;
const STOP = new Set(["this", "that", "with", "from", "have", "does", "doesn", "their", "they", "them", "here", "there", "which", "what", "when", "will", "your", "only", "also", "than", "into", "more", "most", "each", "every", "page", "pages", "rather"]);

/** The words a clause is about, as four-letter stems, without the rival's
 *  own name: "price" and "pricing" are one subject. */
function subjectsOf(text: string, rival: NamedRival): Set<string> {
  const named = new Set([rival.domain, rival.domain.split(".")[0] ?? "", ...(rival.name === null ? [] : rival.name.toLowerCase().split(/\s+/))]);
  return new Set(
    (text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? []).filter((word) => !STOP.has(word) && !named.has(word)).map((word) => word.slice(0, 4))
  );
}

/** Whether a stored fact about this rival says what the sentence denies: a
 *  fact read off the rival's own page or naming it, that denies something
  *  and shares a subject with the sentence. */
function supported(rival: NamedRival, sentence: string, facts: readonly MarketFactRead[]): boolean {
  const wanted = subjectsOf(sentence, rival);
  // Its own page outranks a third party's here too: where it was read, only
  // it can say what the rival does not do.
  const ownOnly = facts.some((fact) => fact.product === rival.domain);
  return facts.some((fact) => {
    if (!(isNegative(fact.passage) || DENIES_RE.test(fact.passage))) return false;
    const about = ownOnly ? fact.product === rival.domain : fact.product === rival.domain || fact.about === rival.domain || rivalsNamedIn(fact.passage, [rival]).length > 0;
    if (!about) return false;
    return [...subjectsOf(fact.passage, rival)].some((word) => wanted.has(word));
  });
}

/** "X has no / doesn't / lacks Y" about a rival, in the body or the FAQ stored beside it, unless a
 * stored source says so. Read only by the weekly live re-check (`../live-recheck.ts`). */
export function checkRivalNegative(a: {
  markdown: string;
  faq?: readonly { question: string; answer: string }[];
  rivals: readonly NamedRival[];
  facts: readonly MarketFactRead[] | undefined;
}): RuleFailure | null {
  if (a.rivals.length === 0) return null;
  const facts = a.facts ?? [];
  const body = sentencesOf(a.markdown).map((sentence) => sentence.text);
  const faq = (a.faq ?? []).flatMap((entry) => sentencesOf(entry.answer).map((sentence) => sentence.text));
  for (const sentence of [...body, ...faq]) {
    // A sentence's other clauses say what its denial is about ("doesn't
    // publish a number, … pricing is tailored").
    if (denials(sentence, a.rivals).some((each) => !supported(each.rival, sentence, facts))) {
      return { rule: "rival_claim", detail: { rule: "rival_claim", kind: "negative", sentence } };
    }
  }
  return null;
}
