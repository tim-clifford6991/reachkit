// The free first page: what the flow around it hands in and gets back. Every value that is saved or returned is plain JSON.
import type { Country, Language } from "@/lib/locale/locales";

/** Told as it happens, with what a screen may show of it. A call that starts from what was saved tells the finished ones
 *  again. `asked` and `written` run together, so either may be told first. */
export type FirstPageStage =
  /** Every page read so far, as each one arrives. */
  | { at: "reading"; pages: number }
  | { done: "read"; pages: number }
  /** None of the `pagesChecked` pages answers it; 0 where the visitor's own words stand in for the site. */
  | { done: "question"; question: string; pagesChecked: number }
  /** `null`: ChatGPT gave no answer within a minute. That is no failure, and the page is written beside it. */
  | { done: "asked"; chatgpt: ChatGptAnswer | null }
  | { done: "written" }
  | { done: "checked" };

export interface FirstPageInput {
  /** The `scans` row, with no site, that every call is counted on: the page's 45¢ is this row's `cost_cents`, over every retry. */
  scanId: string;
  /** The visitor's website as they typed it. */
  website: string;
  /** What they sell, where and what it costs, in the visitor's own words, where the site could not be read
   *  (`site_unreadable`) or left nothing to write (`no_question`; with what was `saved`, no page repeats one of theirs). The page is then written from this alone. At most `FIRST_PAGE.sentenceChars` of it are read. */
  sentence?: string;
  /** One of the `options` a `question` run gave, written in place of the best. */
  pick?: string;
  /** Where to stop. `read` costs nothing, so it may run before the email address is known; the other two spend. */
  upTo: "read" | "question" | "page";
  /** What the last run saved, or `null`: nothing in it is bought again. */
  saved: FirstPageSaved | null;
  /** Keeps what has been paid for, whole, each time. Awaited before the next step. */
  save(saved: FirstPageSaved): Promise<void>;
  onStage(stage: FirstPageStage): Promise<void>;
}

export type FirstPageResult =
  | { kind: "read"; pages: number }
  | { kind: "question"; question: string; nextQuestions: string[]; /** The questions `pick` may name, best first. */ options: string[]; business: FirstPageBusiness; cents: number }
  | { kind: "page"; page: FirstPage }
  | FirstPageFailure;

export interface FirstPageFailure {
  kind: "failed";
  reason:
    /** Ask what they sell, where and what it costs, then call again with it as `sentence`. */
    | "site_unreadable"
    /** Its text is in a language we do not write in. Ask as for `site_unreadable`. */
    | "other_language"
    /** Every question the site has facts for is answered by a page of theirs, or it holds no facts to answer one. Ask as for
     *  `site_unreadable`, once. */
    | "no_question"
    /** The page was written and a check stopped it. It is never returned. */
    | "stopped_by_check"
    /** The day's free budget is used: call again the next day. */
    | "day_budget_used"
    /** This page's 45¢ are used. */
    | "page_budget_used"
    /** A model or a vendor did not answer: call again with what was saved. */
    | "no_answer";
  /** Why, in plain English, for the owner and the log. The words a visitor reads are the screen's. */
  why: string;
  /** Whether calling again with what was saved can end differently. */
  retry: "now" | "tomorrow" | "no";
  cents: number;
}

export interface FirstPage {
  question: string;
  /** The next pages, best first: two, or fewer where the site has no facts for two more that none of its pages is about. */
  nextQuestions: string[];
  /** The other questions that held, each with the words of the site that answer it best, for the later mails; absent on an older page. */
  laterQuestions?: { question: string; words: string; url: string | null }[];
  chatgpt: ChatGptAnswer | null;
  /** The title and H1, written for the page and never the question word for word. */
  title: string;
  description: string;
  bodyMarkdown: string;
  /** What the page states of the business, each in words found on `url`, the page of theirs it came from. `null`: from what
   *  the visitor told us (`sentence`), and on no page we read. */
  facts: { text: string; url: string | null }[];
  business: FirstPageBusiness;
  /** What a customer would ask that the site does not state. Not reliable yet, so no screen or mail shows it. */
  missing: { show: false; texts: string[] };
  cents: number;
  writtenAt: string;
  /** The `drafts` columns of this page as the paid pipeline writes them, for the page to go live without being written again. */
  draft: { title: string; body_md: string; meta: Record<string, unknown>; grounded_fact: unknown; claim_check: unknown; rule_failures: unknown; hard_rules_passed: boolean };
}

export interface ChatGptAnswer {
  /** When it was asked, ISO. */
  askedAt: string;
  question: string;
  /** Markdown, as returned. */
  text: string;
  /** The businesses and products it names, in its order. */
  names: string[];
  citedDomains: string[];
  namesBusiness: boolean;
}

/** What setup can fill in. Nothing is guessed: what was not read is `null` or empty. */
export interface FirstPageBusiness {
  name: string;
  domain: string;
  country: Country;
  /** The page's own, read of the website's text and not of its country. */
  language: Language;
  /** The one town it serves; `null` where it serves more or sells online. */
  town: string | null;
  /** What it is, in two to five words. */
  category: string;
  sells: string[];
  /** Named as competitors on its own site. ChatGPT's names are in `ChatGptAnswer`. */
  competitors: string[];
  tone: string | null;
}

/** What a retry starts from. Only this module reads inside it. */
export interface FirstPageSaved {
  version: 1;
  [part: string]: unknown;
}
