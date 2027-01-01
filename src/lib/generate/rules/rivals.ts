// BUILD §8 hard rule 6: no rival metric invented. A rival's figure links, in the same sentence, a page one of the page's
// facts was read from: without the link it is a warning where a source of that rival holds it, and a stop where none does.
import { hostOf } from "@/lib/host";
import { escapeRegExp } from "@/lib/regexp";
import { namesBrand } from "./brand";
import type { MarketFactRead } from "./brief";
import { heldBy, isStatedFigure, statedFigures } from "./figures";
import { urlKey } from "../links/select";
import { PRICE_RE } from "../price";
import { TABLE_ROW_RE, hasLink, linksOf, renderOf, sentencesOf, sourceBlocksOf } from "./text";
import type { RuleFailure } from "./types";

/** A page a rival's figure may be held by: its words, and the products its research names it for. */
export interface RivalSource {
  url: string;
  text: string;
  of?: readonly (string | undefined)[];
}

/** The pages the brief was handed that are not the business's own. */
export function outsideSources(a: { sources?: readonly RivalSource[] | undefined; marketFacts?: readonly MarketFactRead[] | undefined; domain?: string | undefined }): RivalSource[] {
  const own = a.domain === undefined ? null : hostOf(a.domain);
  const facts = (a.marketFacts ?? []).map((fact) => ({ url: fact.url, text: fact.passage, of: [fact.product, fact.about] }));
  return [...facts, ...(a.sources ?? [])].filter((source) => own === null || !sameHost(source.url, own));
}

/** What `rival_claim` reads beside the page. `factPages`: the pages the page's facts were read from; absent on a page
 *  written before the research step, where any link sources a figure. `sources`: what may hold one (`outsideSources`). */
export interface RivalReading {
  rivals: readonly string[];
  factPages?: readonly string[] | undefined;
  sources?: readonly RivalSource[] | undefined;
  /** The business itself and its own facts, which hold what a sentence says of it beside a rival. */
  own?: { businessName: string | null; domain: string; facts: readonly string[] } | undefined;
  language?: string | undefined;
}

/** A figure as the sentence has it, with its currency's mark or its percent sign. */
function asWritten(text: string, figure: { raw: string; at: number }): string {
  const end = figure.at + figure.raw.length;
  return `${/[$€£¥]\s?$/u.exec(text.slice(0, figure.at))?.[0] ?? ""}${figure.raw}${/^\s?%/u.exec(text.slice(end))?.[0] ?? ""}`;
}

/** The numeral standing alone — not the "12" inside "120" or "1.25", and not the "2" glued into
 * "B2B". */
export function numeralRe(raw: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\d.,])${escapeRegExp(raw)}(?![\\p{L}\\d]|[.,\\u00a0\\u202f]\\d)`, "u");
}

/** The page that states this figure as the sentence uses it —
 *  the numeral with the word beside it, so a "2024" in a footer is never
 *  taken as the source of "2024 customers". `null` where none does. */
export function sourceOf(raw: string, words: string, sources: readonly RivalSource[]): string | null {
  const at = numeralRe(raw).exec(words);
  if (at === null) return null;
  const after = /^\s*(%|\p{L}+)/u.exec(words.slice(at.index + raw.length))?.[1];
  const before = /(\p{L}+)\s*$/u.exec(words.slice(0, at.index))?.[1];
  const needle = after === "%" ? `${raw}%` : after !== undefined ? `${raw} ${after}` : before !== undefined ? `${before} ${raw}` : null;
  // A price in its currency or a share is specific alone: "€29 a month" is what "Lite €29 /month" states.
  for (const each of [needle, /^[$€£]|%$/.test(raw) ? raw : null]) {
    // On number boundaries, so "4 of" is never read off "14 of".
    const states = each === null ? null : new RegExp(`(?<![\\p{L}\\d.,])${escapeRegExp(each.toLowerCase())}(?![\\p{L}\\d]|[.,\\u00a0\\u202f]\\d)`, "u");
    const url = states === null ? undefined : sources.find((source) => states.test(source.text.replace(/\s+/g, " ").toLowerCase()))?.url;
    if (url !== undefined) return url;
  }
  return null;
}

const CLAUSE_RE = /[,;:|()–—]/u;
const rivalsIn = (words: string, a: RivalReading): string[] => a.rivals.filter((rival) => namesBrand(words, { businessName: null, domain: rival }));

/** Whether the clause after the first one opens on the business's name, and a rival is named only after it. */
function opensOnUs(words: string, a: RivalReading): boolean {
  const [first, next = ""] = words.split(CLAUSE_RE), each = next.trim().split(" "), us = (from: number, to: number): boolean => a.own !== undefined && namesBrand(each.slice(from, to).join(" "), a.own);
  const upTo = each.findIndex((_, n) => us(0, n + 1)) + 1;
  return upTo > 0 && !us(1, upTo) && rivalsIn(first!, a).length === 0 && rivalsIn(words, a).length > 0;
}

/** Each stated figure of a sentence, and whether it is said of the business: named in the figure's own clause before it
 *  with no rival since the last figure, or named last where the clause goes on to name no rival; or the sentence opens on
 *  the figure, its next clause on the business, and a rival with a figure of its own follows. Any doubt leaves it the rival's. */
function ownedFigures(text: string, a: RivalReading): { figure: ReturnType<typeof statedFigures>[number]; ours: boolean }[] {
  let from = 0, last = false;
  return statedFigures(text, a.language, 0).map((figure, n, all) => {
    const before = text.slice(from, figure.at), us = (words: string): boolean => a.own !== undefined && namesBrand(words, a.own), them = rivalsIn(before, a).length > 0;
    from = figure.at + figure.raw.length;
    const opens = n === 0 && !them && !us(before) && all[1] !== undefined && opensOnUs(text.slice(from, all[1].at), a);
    last = !them && (us(before) || last);
    return { figure, ours: opens || (last && (us(before.split(CLAUSE_RE).at(-1)!) || rivalsIn(text.slice(from).split(CLAUSE_RE)[0]!, a).length === 0)) };
  });
}

/** Words judged as one. `of`: the rivals a table row is about, none where it is about the business. */
interface Judged { text: string; hasLink: boolean; links?: readonly string[]; of?: readonly string[] | undefined }

/** A page's sentences and table rows. A row is about the product its first cell names, else the one the row above is about;
 *  rows under no product are read as sentences with the header, and one of the business that names a rival too as a sentence
 *  alone. A link in such a row, or in a rival's, sources that row alone. */
function judgedIn(markdown: string, a: RivalReading): Judged[] {
  return sourceBlocksOf(markdown).flatMap(({ raw }) => {
    const about = rivalsIn(renderOf(raw), a).length > 0, rest: string[] = [], rows: Judged[] = [];
    let of: readonly string[] | undefined;
    for (const line of raw.split("\n")) {
      const row = about && TABLE_ROW_RE.test(line), text = renderOf(line).replace(/\s+/g, " ").trim(), cell = row ? text.split("|")[1]! : "";
      const them = rivalsIn(cell, a), us = a.own !== undefined && namesBrand(cell, a.own);
      const both = us && them.length === 0 && rivalsIn(text, a).length > 0, alone = both && (rows.length > 0 || rest.some((each) => TABLE_ROW_RE.test(each)));
      if (us !== them.length > 0) of = both ? undefined : them;
      const scope = alone || them.length > 0 ? line : raw;
      if (alone || (row && of !== undefined)) rows.push({ text, hasLink: hasLink(scope), links: linksOf(scope), of });
      else rest.push(line);
    }
    return [...sentencesOf(rest.join("\n")), ...rows];
  });
}

/** The figures a sentence states about a rival with no fact's page linked beside them, and any of the business's its own facts do not hold, each with the sources of that rival
 *  that state it (`held`) and those its source is certain from (`certain`): the rival's own pages and research, else the one page there is. */
export function unlinkedRivalFigures(sentence: Judged, a: RivalReading): { figure: string; held: RivalSource[]; certain: RivalSource[] }[] {
  const pages = a.factPages === undefined ? null : new Set(a.factPages.map(urlKey));
  if (pages === null ? sentence.hasLink : (sentence.links ?? []).some((link) => pages.has(urlKey(link)))) return [];
  const { text, of } = sentence, named = of ?? rivalsIn(text, a);
  if (of === undefined && named.length === 0) return [];
  const own = (source: RivalSource): boolean => named.some((rival) => sameHost(source.url, rival.trim().toLowerCase()) || source.of?.includes(rival) === true);
  const theirs = (a.sources ?? []).filter((source) => own(source) || named.some((rival) => namesBrand(source.text, { businessName: null, domain: rival })));
  const figures = of === undefined ? ownedFigures(text, a) : statedFigures(text, a.language, 0).map((figure) => ({ figure, ours: of.length === 0 }));
  return figures.flatMap(({ figure, ours }) => {
    // A small count is held only as the sentence uses it: "7-day trial" never holds "7 engines".
    const written = asWritten(text, figure), small = !isStatedFigure(text, figure, a.language);
    const holds = (source: RivalSource): boolean => (small ? sourceOf(written, text, [source]) !== null : heldBy(source.text, text, figure, a.language));
    if (ours) return a.own!.facts.some((fact) => holds({ url: "", text: fact })) ? [] : [{ figure: written, held: [], certain: [] }];
    const held = theirs.filter(holds), certain = held.filter(own);
    // The same number said of the business too: a link could land on the wrong one.
    if (figures.some((each) => each.ours && each.figure.raw === figure.raw)) return { figure: written, held, certain: [] };
    return { figure: written, held, certain: certain.length > 0 ? certain : new Set(held.map((source) => urlKey(source.url))).size === 1 ? held : [] };
  });
}

/** Each figure of a sentence or table row about a rival is judged: the first no source of that rival holds stops the page;
 *  where all are held, a missing link is a warning. */
export function checkRivalSource(a: RivalReading & { markdown: string }): RuleFailure | null {
  if (a.rivals.length === 0) return null;
  let unlinked: RuleFailure | null = null;
  for (const sentence of judgedIn(a.markdown, a)) {
    const found = unlinkedRivalFigures(sentence, a), unheld = found.find((each) => each.held.length === 0);
    if (unheld !== undefined) return { rule: "rival_claim", detail: { rule: "rival_claim", kind: "source", figure: unheld.figure } };
    if (found[0] !== undefined) unlinked ??= { rule: "rival_claim", detail: { rule: "rival_claim", kind: "unlinked", figure: found[0].figure } };
  }
  return unlinked;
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
