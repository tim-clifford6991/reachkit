// SPEC §7 — what a new page adds: the sentences stating a figure that neither the top results read for its search nor
// another page of the site states. A figure is the one specific code can tell in every language: a price, a share, a
// measurement, a count or a term in numbers. A specific with no figure in it is not counted, and nothing here is a stop.
import { ADDS } from "@/lib/config/constants";
import { languagePack } from "@/lib/locale/language";
import type { Language } from "@/lib/locale/locales";
import { isYear } from "../rules/brief";
import { figuresOf, isStatedFigure, valuesStated } from "../rules/figures";
import { renderOf, sentencesOf } from "../rules/text";
import type { PromptKnowledge } from "../voice/profile-block";
import type { SourcedFact } from "./grounding";
import type { MarketResearch } from "./research";

/** What the row keeps (`drafts.meta.adds`), and the calendar and the draft screen list. */
export interface AddsRecord {
  specifics: string[];
  /** Fewer than `ADDS.min`: recorded, never a stop. */
  short: boolean;
}

/** Every value already stated, and again under its kind where it is a price or a share. */
export type Said = ReadonlySet<string>;

const kindOf = (before: string, after: string): "" | "price " | "share " =>
  /[$€£¥]\s*$/u.test(before) || /^\s*(?:[€$£¥]|(?:usd|eur|euros?|gbp|dollars?|pounds?)(?!\p{L}))/iu.test(after)
    ? "price "
    : /^\s*(?:%|(?:percent|per cent|prozent)(?!\p{L}))/iu.test(after)
      ? "share "
      : "";

const keyed = (text: string, language: Language) =>
  figuresOf(text, language).map((figure) => ({ ...figure, kind: kindOf(text.slice(0, figure.at), text.slice(figure.at + figure.raw.length)) }));

/** What the top results and the site's own pages already state; `null` where either was not read, so nothing is claimed
 *  over them. A founder's answer is on no page, so it is not among them. */
export function saidElsewhere(a: {
  topResults: MarketResearch["topResults"];
  livePages: readonly { markdown: string }[] | null;
  facts: readonly SourcedFact[];
  knowledge: PromptKnowledge | undefined;
  language: Language;
}): Said | null {
  if ((a.topResults ?? []).length === 0 || a.livePages === null) return null;
  const read = Object.values(a.knowledge ?? {}).flatMap((list: unknown) => (Array.isArray(list) ? list : []).filter((item: { from?: string }) => item.from !== "founder").map((item) => JSON.stringify(item)));
  const texts = new Set([...a.topResults!.map((page) => page.text), ...a.livePages.map((page) => renderOf(page.markdown)), ...a.facts.filter((fact) => fact.report !== true).map((fact) => fact.sourceText), ...read]);
  const said = new Set<string>();
  // A page may write its prices the English way ("49.90 €" on a German page).
  for (const language of new Set<Language>([a.language, "en"])) {
    for (const text of texts) {
      for (const value of valuesStated(text, language, languagePack(language).numberWords)) said.add(value);
      for (const figure of keyed(text, language)) for (const value of figure.values) said.add(`${figure.kind}${value}`);
    }
  }
  return said;
}

/** What a written page adds, by its own sentences; `undefined` is not measured. */
export function pageAdds(markdown: string, said: Said | null, language: Language): AddsRecord | undefined {
  if (said === null) return undefined;
  // An amount with cents is the same with or without its sign: a menu writes "3,20".
  const stated = (kind: string, value: string): boolean => said.has(`${kind}${value}`) || (value.includes(".") && said.has(value));
  const adds = (text: string): boolean =>
    keyed(text, language).some((figure) => isStatedFigure(text, figure, language) && !isYear(figure.raw) && !figure.values.some((value) => stated(figure.kind, value)));
  const specifics = [...new Set(sentencesOf(markdown).map((sentence) => sentence.text))].filter((text) => !text.startsWith("|") && adds(text));
  return { specifics: specifics.slice(0, ADDS.max), short: specifics.length < ADDS.min };
}

/** What a stored page adds, less any sentence an edit took off it; `null` where it was never measured, as on a page
 *  whose list was counted before figures were compared. */
export function addsOn(meta: unknown, markdown: string): string[] | null {
  const specifics = (meta as { adds?: { specifics?: unknown } } | null)?.adds?.specifics;
  if (!Array.isArray(specifics)) return null;
  const now = new Set(sentencesOf(markdown).map((sentence) => sentence.text));
  return specifics.filter((text): text is string => now.has(text as string));
}
