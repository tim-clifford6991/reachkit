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
import type { ReadPage } from "./read-page";

/** What the row keeps (`drafts.meta.adds`), and the calendar and the draft screen list. */
export interface AddsRecord {
  specifics: string[];
  /** Fewer than `ADDS.min`: recorded, never a stop. */
  short: boolean;
}

/** Every value already stated, and again under its kind where it is a price or a share. */
type Said = ReadonlySet<string>;

// A currency's code stands on either side of its amount ("EUR 49", "49 EUR"), and a round one may end in a dash ("49,-").
const PRICE_BEFORE_RE = /(?:[$€£¥]|(?<!\p{L})(?:usd|eur|euro|gbp|chf|cad|aud))\s*$/iu;
const PRICE_AFTER_RE = /^(?:\s*(?:[$€£¥]|(?:usd|eur|euros?|gbp|chf|cad|aud|dollars?|pounds?|franken|pfund)(?!\p{L}))|[.,][-–—]{1,2}(?!\s?\d))/iu;
const SHARE_AFTER_RE = /^\s*(?:%|(?:percent|per cent|prozent)(?!\p{L}))/iu;

const keyed = (text: string, language: Language) =>
  figuresOf(text, language).map((figure) => {
    const end = figure.at + figure.raw.length, before = text.slice(Math.max(0, figure.at - 12), figure.at), after = text.slice(end, end + 12);
    return { ...figure, kind: PRICE_BEFORE_RE.test(before) || PRICE_AFTER_RE.test(after) ? "price " : SHARE_AFTER_RE.test(after) ? "share " : "" };
  });

interface Read {
  /** The top results, each read whole; `null` where one was not. */
  top: readonly Pick<ReadPage, "text" | "rest">[] | null;
  livePages: readonly { markdown: string }[] | null;
  facts: readonly SourcedFact[];
  knowledge: PromptKnowledge | undefined;
  language: Language;
  /** The country's own language, which its other pages may be in. */
  spoken: Language;
}

/** What the top results and the site's own pages already state; `null` where either was not read, so nothing is claimed
 *  over them. A founder's answer is on no page, so it is not among them. */
function saidElsewhere(a: Read): Said | null {
  if (a.top === null || a.top.length === 0 || a.livePages === null) return null;
  const known = Object.values(a.knowledge ?? {}).flatMap((list: unknown) => (Array.isArray(list) ? list : []).filter((item: { from?: string }) => item.from !== "founder").map((item) => JSON.stringify(item)));
  const texts = new Set([...a.top.map((page) => `${page.text} ${page.rest ?? ""}`), ...a.livePages.map((page) => renderOf(page.markdown)), ...a.facts.filter((fact) => fact.report !== true).map((fact) => fact.sourceText), ...known]);
  const said = new Set<string>();
  // A page may write its prices the English way ("49.90 €" on a German page).
  for (const language of new Set<Language>([a.language, a.spoken, "en"])) {
    for (const text of texts) {
      for (const value of valuesStated(text, language, languagePack(language).numberWords)) said.add(value);
      for (const figure of keyed(text, language)) for (const value of figure.values) said.add(`${figure.kind}${value}`);
    }
  }
  return said;
}

function added(markdown: string, said: Said, language: Language): AddsRecord {
  // An amount with cents is the same with or without its sign: a menu writes "3,20".
  const stated = (kind: string, value: string): boolean => said.has(`${kind}${value}`) || (value.includes(".") && said.has(value));
  const adds = (text: string): boolean =>
    keyed(text, language).some((figure) => (figure.kind !== "" || (isStatedFigure(text, figure, language) && !isYear(figure.raw))) && !figure.values.some((value) => stated(figure.kind, value)));
  const specifics = [...new Set(sentencesOf(markdown).map((sentence) => sentence.text))].filter((text) => !text.startsWith("|") && adds(text));
  return { specifics: specifics.slice(0, ADDS.max), short: specifics.length < ADDS.min };
}

/** Counts what a written page adds, by its own sentences; `null` is not measured. The pages are compared on the first
 *  count and once a draft. A count that throws never costs the page: it is logged and not measured. */
export function pageAdds(read: () => Promise<Read>): (markdown: string) => Promise<AddsRecord | null> {
  let held: Promise<{ said: Said | null; language: Language }> | undefined;
  return async (markdown) => {
    try {
      const { said, language } = await (held ??= read().then((a) => ({ said: saidElsewhere(a), language: a.language })));
      return said === null ? null : added(markdown, said, language);
    } catch (error) {
      console.warn(JSON.stringify({ event: "draft_adds_uncounted", error: String(error).slice(0, 200) }));
      return null;
    }
  };
}

/** What a stored page adds, less any sentence an edit took off it; `null` where it was never measured, as on a page
 *  whose list was counted before figures were compared. */
export function addsOn(meta: unknown, markdown: string): string[] | null {
  const specifics = (meta as { adds?: { specifics?: unknown } } | null)?.adds?.specifics;
  if (!Array.isArray(specifics)) return null;
  const now = new Set(sentencesOf(markdown).map((sentence) => sentence.text));
  return specifics.filter((text): text is string => now.has(text as string));
}
