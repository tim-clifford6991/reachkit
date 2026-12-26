// src/lib/market/prompts/generate.ts — the search half of the tracked questions (SPEC §6): what the weekly pass asks the AI engines
// beside the pages' own questions, drawn by rule from the searches the site is measured on and its wider questions (`./wider.ts`). Pure: no I/O.
import { TRACKED_PROMPTS } from "@/lib/config/constants";
import type { Language, Place } from "@/lib/locale/locales";
import { askedIn } from "@/lib/locale/place";
import { brandOf, namesAnyOf } from "@/lib/market/questions/select";
import { closestPrompt } from "@/lib/opportunities/intent";

/** A panel item is a `search`; the other kinds are the templates an older set or report asked. */
export const PROMPT_KINDS = Object.freeze(["search", "category", "use-case", "persona", "comparison", "problem", "branded"] as const);
export type PromptKind = (typeof PROMPT_KINDS)[number];

export interface GeneratedPrompt {
  kind: PromptKind;
  /** The search as buyers type it, which AI Mode is asked. */
  text: string;
  /** The stored "People also ask" question closest to it, which ChatGPT is asked in its place. */
  question?: string;
  /** Set where it asks of the buyer's wider problem, a price or a local need, and not of the category. */
  wider?: true;
}

const clean = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Whether two searches ask one buyer question. */
export type SameQuestion = (a: string, b: string) => boolean;

/** The items without those that reword one before them. Each is held against the kept ones alone: a chain of joins is not one question. */
export function distinctOf<T extends { text: string }>(items: readonly T[], same: SameQuestion): T[] {
  return items.reduce<T[]>((kept, item) => (kept.some((each) => same(each.text, item.text)) ? kept : [...kept, item]), []);
}

/** The distinct questions among the twelve, at most `TRACKED_PROMPTS.PANEL`, with no item that names the business or a rival. Fewer than
 *  half are wider questions, in the last searches' places, so the count and the asks stay as they were. A repeat's slot stays empty. A business that serves one place is asked its question there. */
export function panelOf(a: {
  searches: readonly string[];
  questions: readonly string[];
  /** The wider questions, best first (`widerQuestions`). */
  wider?: readonly GeneratedPrompt[];
  /** The site's own domain and every competitor stored for it, which no wider question names either. */
  known?: readonly string[];
  siteName: string;
  rivals: readonly { name: string; domain: string }[];
  language: Language;
  place?: Place;
  same: SameQuestion;
}): GeneratedPrompt[] {
  const names = [a.siteName, ...a.rivals.flatMap((rival) => [rival.name, brandOf(rival.domain)])].filter((name) => clean(name).length > 1);
  const free = (text: string): boolean => text !== "" && !namesAnyOf(text, names, a.language);
  const searches = [...new Set(a.searches.map((search) => clean(search).toLowerCase()))].filter(free).slice(0, TRACKED_PROMPTS.PANEL);
  const known = (a.known ?? []).map(brandOf).filter((name) => name.length > 1);
  const distinct = distinctOf(searches.map((text): GeneratedPrompt => ({ kind: "search", text })), a.same);
  const wider = distinctOf([...distinct, ...(a.wider ?? []).filter((item) => free(item.text) && !namesAnyOf(item.text, known, a.language))], a.same).slice(distinct.length).slice(0, Math.max(0, Math.ceil(distinct.length / 2) - 1));
  const taken = new Set(wider.map((item) => item.text));
  let questions = [...new Set(a.questions.map(clean))].filter((text) => free(text) && !taken.has(askedIn(text, a.place))).map((text) => ({ id: text, text }));
  const market = distinct.slice(0, distinct.length - wider.length).map(({ kind, text }): GeneratedPrompt => {
    // A question goes to one item only, so one answer is never counted as two.
    const question = closestPrompt(text, questions)?.text;
    questions = questions.filter((each) => each.text !== question);
    return { kind, text, ...(question === undefined ? {} : { question: askedIn(question, a.place) }) };
  });
  return [...market, ...wider];
}
