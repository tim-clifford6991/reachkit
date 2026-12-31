// BUILD §8 hard rule 6: no rival metric invented, and every rival claim links, in the same sentence, a page one of
// the page's facts was read from. A sentence, not a paragraph, so one sourced figure never covers its neighbours.
import { hostOf } from "@/lib/host";
import { escapeRegExp } from "@/lib/regexp";
import { namesBrand } from "./brand";
import type { MarketFactRead } from "./brief";
import { urlKey } from "../links/select";
import { PRICE_RE } from "../price";
import { sentencesOf } from "./text";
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

/** The amounts a text prices something at, as written. */
const AMOUNT_RE = /[$€£¥]\s?\d[\d,.]*|\d[\d,.]*\s?(?:[$€£¥]|(?:usd|eur|gbp)\b)/gi, amountsIn = (text: string): string[] => [...text.matchAll(AMOUNT_RE)].map((match) => match[0].trim());
/** The amounts a product's own pages among the facts state, as written: what a price placed under it may be. */
export const statedPrices = (domain: string, facts: readonly Pick<MarketFactRead, "url" | "passage" | "product">[]): string[] => [...new Set(facts.flatMap((fact) => (fact.product === domain || sameHost(fact.url, domain) ? amountsIn(fact.passage) : [])))];
