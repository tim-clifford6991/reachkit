// SPEC §7 — the stage-4 `title` check. A page's `<title>` is its search form and its H1 is the same words. Code holds
// the title to its length (fitted, never a stop), the search's wording near its head, one specific the pack holds, a
// question only where the search is one, no year, no banned pattern, not another page's title, the business on
// a page that compares products, an H1 that is the title, and a meta description that is there at all.
//
// A planned title stands, held only to its figures: one beside a rival no
// owner holds, and a description figure the body never states. A row with none, or with such a figure, takes
// its search (`../pipeline/title.ts`), held to these rules as a warning: no model judges a title. A founder's own edit is asked nothing.
//
// How code reads the rules (drafted, the owner may correct):
//   * **The search's wording in the first 30 characters:** the first three non-filler words of the target query or a
//     buyer's question, whichever the title carries, its ranking words ("most effective", "leading") aside, are all in
//     it, the first starting inside 30 characters.
//   * **A specific, from the pack:** a number the pack states or the page counts out (a year, or a count of episodes,
//     issues or chapters, aside), a price, "free" where the pack says it, an engine's name, on a comparison a rival
//     the pack names, the place served. A name the search carries, a question or an audience is none. It is tried
//     for and never stops a page on its own.
//   * **A question** opens as one ("How to", "What is") or carries a "?".
//   * **A word repeated** has three letters or more, filler aside. **A banned pattern** the search carries is the
//     searcher's own word, no trope. **Token overlap** is the two titles' Jaccard share, as `./similarity.ts` reads a page.
//   * **The count:** a bare whole number among the first three words ("Top 5 …") is the options the page counts, an
//     alternatives page's baseline aside; on a page counting no options it leads only where two top titles do.
//   * **The business:** a search setting products against each other, or asking one's alternatives, names the business
//     among them; one comparing category terms ("aeo vs geo") names no product and is not held to it.
//   * **A whole clause:** a figure, its count aside, stands in a clause after the colon, "?" or dash of three words or
//     more not ending on a stop word: "…: up from 25% in" is cut, "…: AI traffic up 693%" whole.
//   * **A figure's owner:** a title naming a rival states a figure only where that rival's pages hold it, or the
//     business's where the title names it too, or the page counts it.
//   * **A price lead** stands only on an offering, or where the search asks a price or compares products.
//
// Deterministic, no I/O. A failure carries handles, never a sentence.
import { languagePack, SHAPES } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { AI_ENGINES, TITLE } from "@/lib/config/constants";
import type { WrittenType } from "@/lib/opportunities/content-type";
import { escapeRegExp } from "@/lib/regexp";
import { figuresOf, isStatedFigure, valuesStated } from "./figures";
import { renderOf } from "./text";
import type { RuleFailure } from "./types";

/** What a title or its description failed, by handle. */
export type TitleFault =
  | "length"
  | "term"
  | "specific"
  | "question"
  | "year"
  | "banned"
  | "overlap"
  | "count"
  /** A figure the title states that is no whole clause after the search. */
  | "clause"
  /** Issue 1552: a comparison's title does not name the business. */
  | "business"
  | "heading"
  /** The page has no meta description; its length never stops one. */
  | "description"
  /** A price leads a page that is no offering and answers no price or comparison search. */
  | "promise_figure"
  /** A list or comparison title that joins a claim about the business on after its break. */
  | "claim";

/** Who may own a figure a title states: the names it goes by and its own passages. */
export interface FigureOwner {
  names: readonly string[];
  holds: string;
}

export interface TitleRuleInputs {
  type: WrittenType;
  /** The searches the title may lead with: D49's `searchTerm` where the market holds one, and the target query. */
  terms: readonly string[];
  /** The row's own searches, as typed: a figure one states is the searcher's. */
  searches?: readonly string[];
  /** The follow-up questions buyers were seen to ask about the target, where the pack holds them. A title may lead with one as with a search. */
  follow: readonly string[];
  /** Whether the search itself is a question. */
  asks: boolean;
  /** The rivals the pack names, on a page that compares them. */
  rivals: readonly string[];
  /** The place the business serves, where it serves one. */
  places: readonly string[];
  /** The pack's own words — its facts, its claims, what the business says of itself, what was measured — and the counts of the page's own parts: a number in the title is a specific where this holds it. */
  holds: string;
  /** The row was planned with this title, which stands. */
  planned?: true;
  /** The page's own year, which its description may state. */
  year: number;
  /** Every title the site has published or planned. */
  titles: readonly string[];
  /** The page's meta description. */
  description: string;
  /** The page's language (SPEC §6, owner D66): the filler words, the banned phrases and how a question opens are that language's. Absent is English. */
  language?: Language;
  /** A page on a dated event in the market: its title says none of the language's news words. */
  hot?: true;
  /** Set once the page has had its fix call: a title that lacks only its specific then goes on (ruling 2026-10-11). */
  settled?: boolean;
  /** Issue 1508: the options a comparison counts, the business among them and an alternatives page's baseline not. Absent on any other page. */
  options?: number;
  /** On a page that counts no options, the question or step sections a leading count may be; empty where the top results do not count. Absent, a count is not read. */
  counts?: readonly number[];
  /** Issue 1552: on a page whose search compares products, the names the business goes by; the title names one. Absent on any other page. */
  business?: readonly string[];
  /** Every market rival and the business, each with its own passages, and the counts of the page's own parts. */
  owners?: { rivals: readonly FigureOwner[]; business: FigureOwner; page: string };
}

const YEAR_RE = /\b(?:19|20)\d\d\b/g;
const WORD_RE = /[\p{L}\p{N}]+/gu;
/** A year that will read stale: never a price, a size ("2000 sq ft") or a date in history ("before 1978"). */
const DATED = "(?<![$€£¥]\\s?)\\b20[1-4]\\d\\b";
export const carriesYear = (title: string): boolean => new RegExp(DATED).test(title);
/** A search or title without its one year, with the brackets or the "in" that held it; as it is where a year is its meaning ("2025 vs 2026", "since 2019"). */
export function undated(text: string): string {
  if ((text.match(new RegExp(DATED, "g")) ?? []).length !== 1 || new RegExp(`\\b(?:since|before|after|by|until|seit|vor|nach|bis)\\s+${DATED}`, "i").test(text)) return text;
  return text.replace(new RegExp(`\\([^()]*${DATED}[^()]*\\)|(?:(?<!\\S)(?:in|for|of|im jahr|für)\\s+)?${DATED}`, "i"), " ").replace(/\s+(?=[\s:,?]|$)/g, "").trim();
}

const languageOf = (a: Pick<TitleRuleInputs, "language">): Language => a.language ?? "en";

/** The language's news words as one whole-word pattern: what a hot page's title never says. */
export function newsWords(language: Language): RegExp {
  return wordsPattern(languagePack(language).title.news.map(escapeRegExp).join("|"), false);
}

function wordsPattern(alternation: string, anchored: boolean): RegExp {
  return new RegExp(`${anchored ? "^" : "(?<![\\p{L}\\p{N}])"}(?:${alternation})(?![\\p{L}\\p{N}])`, "iu");
}

/** A title's words and where each starts: lowercased, a plural read as its
 *  singular. English reads its plurals as it always did; another language
 *  by its own endings. */
function placedWords(text: string, language: Language = "en"): { word: string; at: number }[] {
  const stem =
    language === "en"
      ? (word: string): string => (word.length > 3 && !word.endsWith("ss") ? word.replace(/(?:ies|s)$/, (end) => (end === "ies" ? "y" : "")) : word)
      : languagePack(language).stem;
  return [...text.toLowerCase().matchAll(WORD_RE)].map((match) => ({ word: stem(match[0]), at: match.index }));
}

const wordsOf = (text: string, language: Language = "en"): string[] => placedWords(text, language).map((placed) => placed.word);

/** The language's filler, as `wordsOf` spells a word. */
function fillerOf(language: Language): ReadonlySet<string> {
  const pack = languagePack(language);
  return language === "en" ? pack.title.filler : new Set([...pack.title.filler].flatMap((word) => [word, pack.stem(word)]));
}

const subjectOf = (text: string, language: Language = "en"): string[] => {
  const filler = fillerOf(language);
  return [...new Set(wordsOf(text, language).filter((word) => !filler.has(word)))];
};

/** A term's subject without the words that only rank it ("most", "leading"); all of it where that leaves nothing. */
const askedOf = (term: string, language: Language): string[] =>
  [subjectOf(undated(term).replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${languagePack(language).title.ranking})(?![\\p{L}\\p{N}])`, "giu"), " "), language), subjectOf(undated(term), language)].find((words) => words.length > 0) ?? [];
/** A question's opening words, which a title that answers it keeps: a yes/no search's verb and subject ("can chatgpt"), a definition's "what is". */
const questionLead = (search: string, language: Language): string[] => {
  const text = search.trim().toLowerCase(), pack = languagePack(language), defined = new RegExp(`^(?:${pack.shapes.informationalStart})(?![\\p{L}\\p{N}])`, "u").exec(text)?.[0] ?? "";
  return wordsPattern(pack.title.asksYesNo, true).test(text) ? wordsOf(text, language).slice(0, 2) : defined.includes(" ") ? wordsOf(defined, language) : [];
};
/** The title carries every word the search asks for, its ranking words aside (its strategies, calculator or alternatives), and the question it asks. */
export const carriesAsk = (title: string, search: string, language: Language = "en"): boolean => [...askedOf(search, language), ...questionLead(search, language)].every((word) => wordsOf(title, language).includes(word));
/** The title leads with the term's subject: its first words, the words that only rank it aside, are all there, and the
 *  first of them starts inside the head. A term of filler alone asks nothing. */
function leadsWith(title: string, term: string, language: Language): boolean | null {
  const subject = askedOf(term, language).slice(0, TITLE.termWords);
  if (subject.length === 0) return null;
  const placed = placedWords(title, language);
  return (
    subject.every((word) => placed.some((at) => at.word === word)) &&
    placed.some((at) => at.word === subject[0] && at.at < TITLE.headChars)
  );
}

/** Whether `text` names `phrase`, as a whole word, in any case. */
export function names(text: string, phrase: string): boolean {
  const escaped = escapeRegExp(phrase.trim());
  return escaped !== "" && new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu").test(text);
}

/** The rivals and the place a title may name as its specific: a name the
 *  search itself carries is the search, not a detail added to it. */
export function addedNames(a: Pick<TitleRuleInputs, "terms" | "rivals" | "places">, among: readonly string[] = [...a.rivals, ...a.places]): string[] {
  return among.filter((name) => !a.terms.some((term) => names(term, name)));
}

/** A text without the numbers that only count an episode, an issue, a
 *  volume or a chapter: such a number says nothing of the business. */
export function withoutSerials(text: string, language: Language = "en"): string {
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${languagePack(language).title.serial})\\.?\\s*#?\\d+`, "giu"), " ");
}

/** Each figure with what may be its unit: a mark glued to it, or the words after it up to a stop. */
const unitsOf = (text: string, language: Language): Array<{ figure: string; values: string[]; units: string[] }> =>
  figuresOf(text, language).map(({ raw, at, values }) => {
    const [, glued, after] = /^([^\s\d.,;:!?)]*)((?:[^\S\n]+\p{L}+){0,3})/u.exec(text.slice(at + raw.length))!;
    return { figure: raw, values, units: glued ? [glued.toLowerCase()] : after!.toLowerCase().split(/\s+/).filter(Boolean) };
  });

/** Whether passages hold a figure: with its own unit ("7 pages" is not "7 major"); a bare one, a count, holds any. */
function heldIn(passages: string, language: Language): (stated: { values: readonly string[]; units: string[] }) => boolean {
  const held = new Map<string, Set<string>>();
  for (const { values, units } of unitsOf(withoutSerials(passages, language), language)) for (const value of values) held.set(value, (held.get(value) ?? new Set()).add(units[0] ?? ""));
  return ({ values, units }) => values.some((value) => {
    const unit = held.get(value);
    return unit !== undefined && (units.length === 0 || unit.has("") || units.some((word) => unit.has(word)));
  });
}

const statedIn = (title: string, language: Language) => unitsOf(withoutSerials(title, language).replace(YEAR_RE, ""), language);

const ENGINE_NAMES = [...Object.keys(AI_ENGINES).map((engine) => engine.replaceAll("_", " ")), ...TITLE.engines];

function hasSpecific(title: string, a: TitleRuleInputs): boolean {
  const language = languageOf(a);
  const stated = statedIn(title, language);
  // One held figure does not carry another the pack never states.
  if (stated.length > 0) return stated.every(heldIn(a.holds, language));
  const free = wordsPattern(languagePack(language).title.free, false);
  if (free.test(title) && free.test(a.holds)) return true;
  return addedNames(a, [...ENGINE_NAMES, ...a.rivals, ...a.places]).some((name) => names(title, name));
}

/** A figure a title that names a rival states that no owner it names holds, nor the page counts. */
export function figureUnowned(title: string, a: TitleRuleInputs): string | null {
  const owners = a.owners;
  const named = (owner: FigureOwner) => owner.names.some((name) => names(title, name));
  if (owners === undefined || !owners.rivals.some(named)) return null;
  const language = languageOf(a);
  const held = [{ holds: (a.searches ?? []).join("\n") }, ...owners.rivals.filter(named), ...(named(owners.business) ? [owners.business] : [])].map((owner) => heldIn(`${owner.holds}\n${owners.page}`, language));
  return statedIn(title, language).find((figure) => !held.some((holds) => holds(figure)))?.figure ?? null;
}

/** Whether `evidence` holds every figure a title states, a price that reads as a year among them. The page's own `counts`
 *  back only the count it leads with, never a price. */
export function figuresHeld(title: string, evidence: string, counts: string, language: Language): boolean {
  const [held, counted, led] = [heldIn(evidence, language), heldIn(counts, language), String(countedIn(title))];
  return unitsOf(withoutSerials(title, language).replace(/(?<![$€£¥]\s?)\b(?:19|20)\d\d\b/g, ""), language).every((figure) => held(figure) || (figure.values.includes(led) && counted(figure)));
}

/** What a title says after the search: past its first colon, question mark or dash; else all of it. */
const tailOf = (title: string): string => title.split(/[:?–—]\s+|\s-\s/u).slice(1).join(" ").trim() || title;

/** Whether a figure the title states, its count aside, stands in no whole clause after the search. */
function clauseCut(title: string, a: TitleRuleInputs): boolean {
  const language = languageOf(a);
  const count = String(countedIn(title));
  if (!statedIn(title, language).some((each) => !each.values.includes(count))) return false;
  const words = tailOf(title).split(/\s+/).map((word) => word.replace(/^[^\p{L}\p{N}$€£]+|[^\p{L}\p{N}%]+$/gu, "")).filter(Boolean);
  return words.length < 3 || statedIn(words.join(" "), language).length === 0 || languagePack(language).stopWords.has(words.at(-1)!.toLowerCase());
}

/** Whether a text is a question: it opens as one, or carries the mark. */
export function asksQuestion(text: string, language: Language = "en"): boolean {
  return text.includes("?") || wordsPattern(languagePack(language).title.asksStart, true).test(text.trim());
}

function hasBanned(title: string, a: Pick<TitleRuleInputs, "terms" | "language" | "hot">): boolean {
  const language = languageOf(a);
  const pack = languagePack(language);
  const lower = title.toLowerCase();
  // The searcher's own word is no trope.
  const searched = a.terms.map((term) => term.toLowerCase());
  const trope = (said: string | undefined): boolean => said !== undefined && !searched.some((term) => term.includes(said.trim()));
  if (/[[\]|]/.test(title) || pack.title.banned.some((phrase) => lower.includes(phrase) && trope(phrase))) return true;
  if ([...pack.title.tropes.map((each) => wordsPattern(each, false)), wordsPattern(pack.title.double, true)].some((each) => trope(each.exec(lower)?.[0]))) return true;
  if (a.hot === true && newsWords(language).test(title)) return true;
  return saidTwice(title, language) !== null;
}

const lowered = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** A price leads only a price or comparison page: anywhere else the business's price or a rival's plan is no promise. */
export function priceLed(title: string, search: string): boolean {
  const text = lowered(search);
  return /[$€£¥]\s?\d|\d\s?[$€£¥]/u.test(title) && !SHAPES.price.test(text) && !SHAPES.comparison.test(text);
}

/** On a list or comparison search, a clause joined on after the title's break ("— and the tool that…") is a claim about
 *  the business, not the decision the page helps the reader make. */
export function appendsClaim(title: string, search: string): boolean {
  const lead = /[:?—–]|\s-\s/u.exec(title);
  return lead !== null && SHAPES.listicle.test(lowered(search)) && SHAPES.appended.test(lowered(title.slice(lead.index + lead[0].length)));
}

/** On a list or comparison search, a clause run on after the search's words with no break ("… alternatives that write pages"). */
function runsOnClaim(title: string, search: string, language: Language): boolean {
  const firsts = subjectOf(search, language).map((word) => placedWords(title, language).find((at) => at.word === word));
  if (firsts.length === 0 || firsts.some((at) => at === undefined) || !SHAPES.listicle.test(lowered(search))) return false;
  const tail = title.slice(Math.max(...firsts.map((at) => at!.at + at!.word.length))).replace(/^[\p{L}\p{N}]*/u, "");
  return !/^\s*(?:[:?—–]|-\s)/u.test(tail) && SHAPES.runOn.test(lowered(tail));
}

/** A short name in capitals ("AI") said more often than the search says it, which `saidTwice` skips. */
function nameTwice(title: string, search: string): boolean {
  const said = (text: string, name: string): number => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word === name).length;
  return (title.match(/(?<![\p{L}\p{N}])\p{Lu}{2}(?![\p{L}\p{N}])/gu) ?? []).some((name) => said(title, name.toLowerCase()) > Math.max(1, said(search, name.toLowerCase())));
}

/** A title naming the business, adding two words of what it `says` it sells or promises that neither the search nor `common` (the buyer's outcome, the top results) says ("Weekly Pages"), or adding only words it `says` ("… Weekly"), sells it; one narrowed to a buyer ("for Local Service Businesses") that no text of `audience` (the site's buyer and passages) states claims one. */
function sellsOffering(title: string, search: string, offering: Parameters<typeof plannedTitleFaults>[3], language: Language): boolean {
  const added = subjectOf(title, language).filter((word) => !wordsOf([search, ...(offering?.common ?? [])].join("\n"), language).includes(word));
  const held = [search, ...(offering?.common ?? []), ...(offering?.audience ?? [])].join("\n").toLowerCase(), joiner = languagePack(language).forBuyerSearch("", "").trim();
  const buyer = new RegExp(`(?<![\\p{L}\\p{N}])${joiner}\\s+([^:?–—]+)`, "iu").exec(title)?.[1] ?? "", told = fillerOf(language).has(wordsOf(buyer, language)[0] ?? "");
  const narrowed = offering?.audience !== undefined && !told && subjectOf(buyer, language).some((word) => !held.includes(word.slice(0, Math.max(4, word.length - 2))));
  const said = wordsOf((offering?.says ?? []).join("\n"), language);
  return offering !== undefined && (narrowed || (offering.brand !== "" && added.includes(offering.brand)) || added.filter((word) => said.includes(word)).length >= 2 || (added.length > 0 && added.every((word) => said.includes(word))));
}
/** What a planned angle's title fails of the writer's own wording rules: the lead, the banned phrases, tropes and a word
 *  or name said twice, a year, a price lead, a claim joined on with or without a break. The planner keeps only a title the
 *  writer would keep. */
export function plannedTitleFaults(title: string, search: string, language: Language = "en", offering?: { brand: string; says: readonly string[]; common: readonly string[]; audience?: readonly string[] }): TitleFault[] {
  const faults: (TitleFault | false)[] = [
    leadsWith(title, search, language) === false && "term",
    (hasBanned(title, { terms: [search], language }) || nameTwice(title, search)) && "banned",
    carriesYear(title) && "year",
    priceLed(title, search) && "promise_figure",
    (appendsClaim(title, search) || runsOnClaim(title, search, language) || sellsOffering(title, search, offering, language)) && "claim",
  ];
  return faults.filter((fault) => fault !== false);
}

/** The first word a title says twice, a plural read as its singular. */
function saidTwice(title: string, language: Language): string | null {
  const filler = fillerOf(language);
  const words = wordsOf(title, language).filter((word) => word.length > 2 && !filler.has(word));
  return words.find((word, index) => words.indexOf(word) !== index) ?? null;
}

/** The share of two titles' words they have in common. */
export function titleOverlap(a: string, b: string): number {
  const left = new Set(wordsOf(a));
  const right = new Set(wordsOf(b));
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared);
}

/** The site's title closest to this one, where it is too close. */
export function closestTitle(title: string, titles: readonly string[]): string | null {
  return titles.find((other) => titleOverlap(title, other) >= TITLE.overlapMax) ?? null;
}

/** The number a title counts its options by (issue 1508): a bare whole
 *  number among its first three words or opening its clause, else `null`.
 *  A year, a price and a share are not one. */
export function countedIn(title: string): number | null {
  for (const word of [...title.trim().split(/\s+/).slice(0, 3), tailOf(title).split(/\s+/)[0] ?? ""]) {
    const bare = /^(\d{1,2})[.:,]?$/.exec(word);
    if (bare !== null) return Number(bare[1]);
  }
  return null;
}

/** What a title's own words fail. The H1 is held to the same. */
function wordingFaults(title: string, a: TitleRuleInputs): TitleFault[] {
  const chars = [...title.trim()].length;
  const language = languageOf(a);
  const led = [...a.terms, ...a.follow].map((term) => leadsWith(title, term, language)).filter((answer) => answer !== null);
  const counted = countedIn(title);
  const faults: (TitleFault | false)[] = [
    (chars < TITLE.chars.min || chars > TITLE.chars.max) && "length",
    led.length > 0 && !led.includes(true) && "term",
    !hasSpecific(title, a) && "specific",
    !a.asks && asksQuestion(title, language) && "question",
    carriesYear(title) && "year",
    hasBanned(title, a) && "banned",
    closestTitle(title, a.titles) !== null && "overlap",
    counted !== null && (a.options === undefined ? a.counts?.includes(counted) === false : counted !== a.options) && "count",
    clauseCut(title, a) && "clause",
    a.business !== undefined && a.business.length > 0 && !a.business.some((name) => names(title, name)) && "business",
    a.type !== "offering" && a.terms.length > 0 && a.terms.every((term) => priceLed(title, term)) && "promise_figure",
    a.terms.some((term) => appendsClaim(title, term)) && "claim",
  ];
  return faults.filter((fault) => fault !== false);
}

/**
 * The figures a meta description states that the body does not (issue 1507:
 * a description said "$1,597", AEO Engine's price, on a page that never
 * did). Both are read in the page's language (D66), so "1.597 €" is 1597 on
 * a German page and "five" is 5. A year passes where it is the page's own —
 * the year it was published or updated. A single digit with no currency or
 * percent beside it is a count the page sets out, not a figure it states.
 */
export function descriptionFiguresMissing(
  description: string,
  markdown: string,
  a: { language?: Language; years?: readonly number[] } = {}
): string[] {
  const language = a.language ?? "en";
  const body = valuesStated(renderOf(markdown), language, languagePack(language).numberWords);
  const years = new Set((a.years ?? []).map(String));
  return figuresOf(description, language)
    .filter((figure) => {
      if (/^(?:19|20)\d\d$/.test(figure.raw) && years.has(figure.raw)) return false;
      return isStatedFigure(description, figure, language);
    })
    .filter((figure) => !figure.values.some((value) => body.has(value)))
    .map((figure) => figure.raw);
}

/** How a page's figures are read: its language, and its own year. */
const figureReading = (a: TitleRuleInputs): { language: Language; years: number[] } => ({ language: languageOf(a), years: [a.year] });

/** What the title, the H1 and the description fail, in a fixed order. The
 *  H1 is the title: another wording passes only where it is the title's near
 *  twin and holds every rule the title holds. */
export function titleFaults(title: string, a: TitleRuleInputs, heading: string = title): TitleFault[] {
  const apart = heading.trim() !== title.trim() && (titleOverlap(heading, title) < TITLE.headingMin || wordingFaults(heading, a).length > 0);
  return [
    ...wordingFaults(title, a),
    ...(apart ? (["heading"] as const) : []),
    ...(a.description.trim() === "" ? (["description"] as const) : []),
  ];
}

/** The figures the title or its description states that no source holds, each with what the fix call is told:
 *  `traceable_numerals` reads them beside the body's. */
export function titleFigures(title: string, a: TitleRuleInputs, markdown: string): { figure: string; note: string }[] {
  const owned = figureUnowned(title, a);
  const missing = descriptionFiguresMissing(a.description, markdown, figureReading(a));
  return [
    ...(owned === null ? [] : [{ figure: owned, note: "title: a figure beside a product's name must be one that product's own pages state, or the business's own where the title names the business too; state no figure that belongs to another" }]),
    ...missing.map((figure) => ({ figure, note: `description: every figure it states is one the body states; "${figure}" is not in the body` })),
  ];
}

/** Whether a title lacks its specific and nothing else. */
export const specificOnly = (faults: readonly TitleFault[]): boolean => faults.length === 1 && faults[0] === "specific";

export function checkTitle(a: { title: string; heading?: string; rule: TitleRuleInputs | null }): RuleFailure | null {
  if (a.rule === null) return null;
  const rule = a.rule;
  // A planned title stands.
  const all: TitleFault[] = rule.planned === true ? [] : titleFaults(a.title, rule, a.heading);
  // The specific is tried for and never stops a page on its own.
  const faults = rule.settled === true && specificOnly(all) ? [] : all;
  return faults.length === 0 ? null : { rule: "title", detail: { rule: "title", faults } };
}
