// src/lib/locale/language/types.ts — what one language supplies (SPEC §6). Adding a language is one
// more file of this shape and one row of `LANGUAGES`; no stage of a pass names a language itself.
import type { BusinessKind } from "@/lib/market/kinds";
import type { Language } from "../locales";

/**
 * The words a search's shape is read by, each a regular-expression
 * alternation over lower-case text with its punctuation taken out. A shape
 * is recognised in every language at once (`./shapes.ts`), so a word listed
 * here must not be an everyday word of another supported language.
 * A `…Start` entry matches at the start of the search only.
 */
export interface ShapeWords {
  best: string;
  versus: string;
  alternatives: string;
  price: string;
  integration: string;
  /** A how or a why, at the start. */
  askStart: string;
  /** A pain: something is wrong, broken or needs fixing. */
  pain: string;
  /** The anchored how-to, at the start. */
  howToStart: string;
  /** The offering nouns: software, tool, app, platform. */
  solution: string;
  /** What is, why, who, when, where — at the start. */
  informationalStart: string;
  definition: string;
  /** Compare, comparison, review. */
  compare: string;
  /** How-to as a page: the anchored form, at the start. */
  guideStart: string;
  /** How-to as a page: steps, set up, install, tutorial. */
  guide: string;
  /** What a search asks for is a method, not a product: strategies, tips, ways to. */
  methods: string;
  insights: string;
  /** Documentation as a page, at the start: what is, how does. */
  documentationStart: string;
  documentation: string;
  /** A question about price inside a sentence. */
  asksPrice: string;
  /** A statement of what a buyer agrees to: an exclusion, a minimum, cancelling, a refund. */
  buyingTerms: string;
  /** What a sale comes with, a price's figure aside: how it is delivered and what is taken off. */
  offerTerms: string;
  /** The words of an address, spaces between them, of a section that sells to other businesses, and of one that sells to homes. */
  tradeSection: string;
  homeSection: string;
  /** A buyer or a search named as a business, and as a person at home. */
  tradeBuyers: string;
  homeBuyers: string;
  /** A result that sells a service by the engagement: an agency, a consultancy, a list of either. */
  agency: string;
  /** A question about a word itself — its meaning, a synonym, how it is said: another sense than a
   * product's name. */
  wordSense: string;
  /** A title's tail that joins one more thing on: "and", "including", "plus" at the start. */
  appended: string;
  /** The same anywhere in a tail: "also", "too", "instead". */
  addedOn: string;
  /** A clause run on after a title's search with no break: "that", "which", "who" at the start. */
  relative: string;
}

/** The tracked buyer prompts' wording (SPEC §6), one language's. Each takes the market's own words
 * and returns the prompt as a buyer asks it. */
export interface PromptWording {
  category: {
    best(category: string): string;
    recommended(synonym: string): string;
    newTo(category: string): string;
    worthPaying(category: string): string;
    bestReviewed(category: string): string;
    shortlist(category: string): string;
  };
  persona: readonly ((buyer: string, category: string) => string)[];
  comparison: {
    compare(first: string, second: string, category: string): string;
    alternatives(first: string, buyer: string): string;
    better(second: string, third: string, category: string): string;
    value(category: string, first: string, second: string, third: string): string;
  };
  /** The buyer without its qualifying clause, as it sits inside a prompt. */
  buyerHead(buyer: string): string;
  /** The market's name as these sentences open with it, where the language
   *  writes it another way there (a German noun's capital). Absent, it is
   *  used as it is. */
  named?(name: string): string;
}

/** The kinds of page a site's own address or heading can name. */
export type PageKind =
  | "legal" | "contact" | "pricing" | "about" | "blog" | "features" | "product"
  | "docs" | "changelog" | "customers" | "reviews" | "book" | "quote";

/** One turn of phrase a model reaches for, as the prose check counts it. */
export interface TellPhrase {
  pattern: string;
  re: RegExp;
  /** A single word, counted with the rest and never a construction a page repeats. */
  word?: true;
}

export interface LanguagePack {
  language: Language;
  /** Where a noun keeps its capital mid-sentence, which the English sentence-case repair would lower: the polite
   *  forms, whose capital is right too. Absent, only names keep one. */
  nounCapitals?: { polite: RegExp };
  /** Where one word can name a whole market ("Buchhaltungssoftware"), as nouns are joined. */
  joinsWords?: true;
  /** The habits a reader knows a generated page by (SPEC §7). */
  machine: {
    /** What the prose check counts. */
    tells: readonly TellPhrase[];
    /** The same habits, as the writer is told to avoid them. */
    avoid: readonly string[];
  };
  /** The path words and the headings a site in this language names its own
   *  pages by, beside the English ones every site may use. */
  pages: {
    paths: Readonly<Partial<Record<PageKind, readonly string[]>>>;
    headings: Readonly<Partial<Record<PageKind, readonly string[]>>>;
  };
  shapes: ShapeWords;
  /** Function words: dropped before two searches are compared. */
  stopWords: ReadonlySet<string>;
  /** Words that carry a search's shape and not its subject. */
  genericTokens: ReadonlySet<string>;
  /** Words a price-only search may hold beside the product's name. */
  priceFiller: ReadonlySet<string>;
  /** Price words, which all name the one price topic. */
  priceWords: ReadonlySet<string>;
  /** How the head of a search is read, for a business measured in its town: what the buyer is
   * looking for, the last word before any of `before`, past any word of `local`. */
  offering: {
    /** The words a search's object ends before: "coffee shop *near* the
     *  station", "cafés *for* brunch". */
    before: ReadonlySet<string>;
    /** Words that say where or when, never what: "city centre", "open now". */
    local: ReadonlySet<string>;
    /** Words that name a provider or a service in any trade: what a local
     *  buyer looks for besides the business's own category. */
    providers: readonly string[];
  };
  /** A word without its plural or its case ending. */
  stem(token: string): string;
  /** Whether a word of a search is one of the words the business is known
   *  by. German joins words, so a part of a compound counts there. */
  supports(token: string, support: ReadonlySet<string>): boolean;
  /** The numbers written as words, each at its own value: "five" is 5 (a figure compared with the
   * body). */
  numberWords: readonly string[];
  /** How a new page's address writes this language's own letters in ASCII, where the language has a
   * convention that differs from dropping the accent (SPEC §6): German writes "ä" as "ae". Lower
   * case; a letter not here loses its accent. */
  slugLetters: Readonly<Record<string, string>>;
  /** How a model's reading says it was given nothing to read: an alternation. */
  unreadReading: string;

  /** What a page title is checked by (SPEC §7). */
  title: {
    /** How a title is capitalised, as a prompt says it after "in". */
    casing: string;
    /** Words that are not a title's subject. */
    filler: ReadonlySet<string>;
    /** Words that rank a search's subject rather than name it ("most effective", "leading"): an alternation. A title
     *  leads with the search's subject without them. */
    ranking: string;
    /** How a title that asks a question opens: an alternation. */
    asksStart: string;
    /** Of those, the verbs that open a yes-or-no question ("Is", "Can"), which a title never leaves without its mark. */
    asksYesNo: string;
    /** The words that say something costs nothing: an alternation. */
    free: string;
    /** The words that number an episode, an issue or a volume: an
     *  alternation. A number after one is no detail of the business. */
    serial: string;
    /** Phrases a title never uses, lower case. */
    banned: readonly string[];
    /** Words that present news as news, lower case: a page on a dated event never titles itself with one. */
    news: readonly string[];
    /** Filler verbs and stock phrases a title never uses, each an alternation matched on whole
     * words. */
    tropes: readonly string[];
    /** A how-to that promises two things at once ("How to X and Y"): an
     *  alternation matched from the title's start. */
    double: string;
  };

  // ── Searches the product writes itself ──────────────────────────────────
  alternativesSearch(name: string): string;
  versusSearch(first: string, second: string): string;
  priceSearch(name: string): string;
  forBuyerSearch(name: string, buyer: string): string;
  /** How a page's visible line says when it was updated and when published, as regex alternations (SPEC §7). */
  datedLines: { updated: string; published: string };
  /** How a followed original's sentence, which no model call reads, reports another party's finding ("according to X", "X reported that"), never in the first person. */
  reported: RegExp;
  /** A sentence, its source's name written as ¤, that gives the source's word or its study's finding: "according to ¤",
   *  "¤ says", "¤'s July 2025 study of buyers found". Never a mere mention. */
  credits: RegExp;

  // ── A generated page's own words ────────────────────────────────────────
  /** The heading code gives a business section the writer left out. */
  businessHeading(name: string): string;
  /** The line code prints above a how-to's filled-in example, whose table no source backs. */
  madeUp: string;
  /** The business's own measurement, on the page's subject, its day already written out (SPEC §7 *Two pools of facts*). */
  ownData: {
    /** `count` of `total` AI answers named `named` (a competitor where null); not `counted`, a count is all or none, said plainly. */
    answers(date: string, count: number, total: number, counted: boolean, named: string | null): string;
    ranked(date: string, url: string, position: number): string;
    answersSource(date: string): string;
    rankedSource(date: string): string;
  };
  /** How a sentence opens that leans on the one before it, lower case (`standalone_lead`). */
  backReferences: readonly string[];
  /** Where a sentence opens on things the one before it named: "Ask for each of these…", „Fragen Sie nach jedem davon…“. */
  pointsBack: RegExp;
  /** How else a sentence opens whose subject is in the one before it: "Its plans…", „Sie kostet…“ (the polite „Sie erhalten…“ is not one). */
  subjectBefore: RegExp;
  /** Where a sentence points to a day named before it: "start by then", „wer bis dahin bucht“. */
  pointsToDay: RegExp;
  /** Where a sentence makes the product it names first the better pick for a need ("Otterly is the better pick if…"). */
  prefersRival: RegExp;
  /** The words a page speaks in as its business (the first person plural): a sentence in them is the business's claim. */
  ownVoice?: RegExp;
  /** A sentence about the writer's own inputs, or one that corrects itself mid-line, rather than to the reader; a language without one drops none. */
  writerNotes?: RegExp;

  // ── Questions and prompts ───────────────────────────────────────────────
  /** A search as the question a buyer would ask, by its shape. Total. */
  question(keyword: string): string;
  /** One wording for each kind of business (SPEC §6): the same split, asked as that kind's buyer
   * asks. */
  prompts: Readonly<Record<BusinessKind, PromptWording>>;
  /** The wider tracked questions (SPEC §6) no stored question words: a problem the site's pages state, a price, and what the buyers of a kind
   *  that serves one place need there. `name` is the market's, with its place where it has one, and opens the sentence, so any noun reads right. */
  wider: {
    problem(problem: string): string;
    price(name: string): string;
    local: Readonly<Partial<Record<BusinessKind, readonly ((name: string) => string)[]>>>;
  };
  /** The few prompts a deep pass asks beside the twelve. */
  buyerPrompts: {
    best(name: string): string;
    forBuyer(category: string, buyer: string): string;
    job(job: string): string;
    alternatives(rival: string): string;
  };
}
