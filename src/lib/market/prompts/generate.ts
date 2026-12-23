// src/lib/market/prompts/generate.ts — the AI panel (SPEC §6, owner ruling 73, 2026-11-22): what the weekly pass asks the AI engines,
// drawn by rule from the searches the site is measured on, never worded by us. Pure: no I/O.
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
}

const clean = (text: string): string => text.replace(/\s+/g, " ").trim();

/** Whether two searches ask one buyer question. */
export type SameQuestion = (a: string, b: string) => boolean;

/** The items without those that reword one before them. Each is held against the kept ones alone: a chain of joins is not one question. */
export function distinctOf<T extends { text: string }>(items: readonly T[], same: SameQuestion): T[] {
  return items.reduce<T[]>((kept, item) => (kept.some((each) => same(each.text, item.text)) ? kept : [...kept, item]), []);
}

/** The panel: the distinct questions among the first `TRACKED_PROMPTS.PANEL` of the twelve and the runners-up by the same selection
 *  score, with no item that names the business or a rival. A repeat's slot stays empty, so it is never spent on a lower search. A
 *  business that serves one place is asked its question there. */
export function panelOf(a: {
  searches: readonly string[];
  questions: readonly string[];
  siteName: string;
  rivals: readonly { name: string; domain: string }[];
  language: Language;
  place?: Place;
  same: SameQuestion;
}): GeneratedPrompt[] {
  const names = [a.siteName, ...a.rivals.flatMap((rival) => [rival.name, brandOf(rival.domain)])].filter((name) => clean(name).length > 1);
  const free = (text: string): boolean => text !== "" && !namesAnyOf(text, names, a.language);
  let questions = [...new Set(a.questions.map(clean))].filter(free).map((text) => ({ id: text, text }));
  const searches = [...new Set(a.searches.map((search) => clean(search).toLowerCase()))].filter(free).slice(0, TRACKED_PROMPTS.PANEL);
  return distinctOf(searches.map((text) => ({ text })), a.same).map(({ text }) => {
    // A question goes to one item only, so one answer is never counted as two.
    const question = closestPrompt(text, questions)?.text;
    questions = questions.filter((each) => each.text !== question);
    return { kind: "search", text, ...(question === undefined ? {} : { question: askedIn(question, a.place) }) };
  });
}
