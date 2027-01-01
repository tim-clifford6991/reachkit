// SPEC §7 — a page's `<title>`, which is its H1 too. A page keeps its planned title, held only to a figure beside a rival
// that no owner holds; a row with none, or with such a figure, takes its search (`../pipeline/title.ts`). What is left to
// check is whether the title, its heading and its description are there. The wording rules are the planner's
// (`plannedTitleFaults`), which keeps only a title that passes them.
//
// How code reads the planner's rules (drafted, the owner may correct):
//   * **The search's wording in the first 30 characters:** the first three non-filler words of the search, its ranking
//     words ("most effective", "leading") aside, are all in the title, the first starting inside 30 characters.
//   * **A word repeated** has three letters or more, filler aside. **A banned pattern** the search carries is the
//     searcher's own word, no trope.
//   * **A figure's owner:** a title naming a rival states a figure only where that rival's pages hold it, or the
//     business's where the title names it too, or the page counts it.
//   * **A price lead** stands only where the search asks a price or compares products.
//
// Deterministic, no I/O. A failure carries handles, never a sentence.
import { languagePack, SHAPES } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { TITLE } from "@/lib/config/constants";
import { escapeRegExp } from "@/lib/regexp";
import { figuresOf } from "./figures";
import type { RuleFailure } from "./types";

/** What a page's title, heading or description lacks: the title or the description is empty, or the heading is another line. */
export type TitleFault = "title" | "description" | "heading";

/** What a planned title fails: its lead, a banned pattern, a year, a price lead, or a claim about the business joined on. */
type PlannedTitleFault = "term" | "banned" | "year" | "promise_figure" | "claim";

/** Who may own a figure a title states: the names it goes by and its own passages. */
export interface FigureOwner {
  names: readonly string[];
  holds: string;
}

export interface TitleRuleInputs {
  /** The row's own searches, as typed: a figure one states is the searcher's. */
  searches: readonly string[];
  /** The row was planned with this title, which stands. */
  planned?: true;
  /** The page's meta description. */
  description: string;
  /** The page's language (SPEC §6). Absent is English. */
  language?: Language;
  /** On a page whose search compares products, the names the business goes by. Absent on any other page. */
  business?: readonly string[];
  /** Every market rival and the business, each with its own passages, and the counts of the page's own parts. */
  owners: { rivals: readonly FigureOwner[]; business: FigureOwner; page: string };
}

const YEAR_RE = /\b(?:19|20)\d\d\b/g;
const WORD_RE = /[\p{L}\p{N}]+/gu;
/** A year that will read stale: never a price, a size ("2000 sq ft") or a date in history ("before 1978"). */
const DATED = "(?<![$€£¥]\\s?)\\b20[1-4]\\d\\b";
const carriesYear = (title: string): boolean => new RegExp(DATED).test(title);
/** A search or title without its one year, with the brackets or the "in" that held it; as it is where a year is its meaning ("2025 vs 2026", "since 2019"). */
export function undated(text: string): string {
  if ((text.match(new RegExp(DATED, "g")) ?? []).length !== 1 || new RegExp(`\\b(?:since|before|after|by|until|seit|vor|nach|bis)\\s+${DATED}`, "i").test(text)) return text;
  return text.replace(new RegExp(`\\([^()]*${DATED}[^()]*\\)|(?:(?<!\\S)(?:in|for|of|im jahr|für)\\s+)?${DATED}`, "i"), " ").replace(/\s+(?=[\s:,?]|$)/g, "").trim();
}

const languageOf = (a: Pick<TitleRuleInputs, "language">): Language => a.language ?? "en";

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

/** A figure a title that names a rival states that no owner it names holds, nor the page counts. */
export function figureUnowned(title: string, a: TitleRuleInputs): string | null {
  const owners = a.owners;
  const named = (owner: FigureOwner) => owner.names.some((name) => names(title, name));
  if (!owners.rivals.some(named)) return null;
  const language = languageOf(a);
  const held = [{ holds: a.searches.join("\n") }, ...owners.rivals.filter(named), ...(named(owners.business) ? [owners.business] : [])].map((owner) => heldIn(`${owner.holds}\n${owners.page}`, language));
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

function hasBanned(title: string, search: string, language: Language): boolean {
  const pack = languagePack(language);
  const lower = title.toLowerCase();
  // The searcher's own word is no trope.
  const trope = (said: string | undefined): boolean => said !== undefined && !search.toLowerCase().includes(said.trim());
  if (/[[\]|]/.test(title) || pack.title.banned.some((phrase) => lower.includes(phrase) && trope(phrase))) return true;
  if ([...pack.title.tropes.map((each) => wordsPattern(each, false)), wordsPattern(pack.title.double, true)].some((each) => trope(each.exec(lower)?.[0]))) return true;
  return saidTwice(title, language) !== null;
}

const lowered = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** A price leads only a price or comparison page: anywhere else the business's price or a rival's plan is no promise. */
function priceLed(title: string, search: string): boolean {
  const text = lowered(search);
  return /[$€£¥]\s?\d|\d\s?[$€£¥]/u.test(title) && !SHAPES.price.test(text) && !SHAPES.comparison.test(text);
}

/** On a list or comparison search, a clause joined on after the title's break ("— and the tool that…") is a claim about
 *  the business, not the decision the page helps the reader make. */
function appendsClaim(title: string, search: string): boolean {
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
export function plannedTitleFaults(title: string, search: string, language: Language = "en", offering?: { brand: string; says: readonly string[]; common: readonly string[]; audience?: readonly string[] }): PlannedTitleFault[] {
  const faults: (PlannedTitleFault | false)[] = [
    leadsWith(title, search, language) === false && "term",
    (hasBanned(title, search, language) || nameTwice(title, search)) && "banned",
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

/** The number a title counts its options by: a bare whole number among its first three words or
 * opening its clause, else `null`. A year, a price and a share are not one. */
export function countedIn(title: string): number | null {
  for (const word of [...title.trim().split(/\s+/).slice(0, 3), tailOf(title).split(/\s+/)[0] ?? ""]) {
    const bare = /^(\d{1,2})[.:,]?$/.exec(word);
    if (bare !== null) return Number(bare[1]);
  }
  return null;
}

export function checkTitle(a: { title: string; heading?: string; rule: TitleRuleInputs | null }): RuleFailure | null {
  if (a.rule === null) return null;
  const faults: TitleFault[] = [
    ...(a.title.trim() === "" ? (["title"] as const) : []),
    ...((a.heading ?? a.title).trim() !== a.title.trim() ? (["heading"] as const) : []),
    ...(a.rule.description.trim() === "" ? (["description"] as const) : []),
  ];
  return faults.length === 0 ? null : { rule: "title", detail: { rule: "title", faults } };
}
