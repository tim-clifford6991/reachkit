// SPEC §7 (D42) — the templates, by type. Total over the type, so a
// new type is a compile error here.
import type { WrittenType } from "@/lib/opportunities/content-type";
import type { Language } from "@/lib/locale/locales";
import { DE_TEMPLATES } from "./de";
import { documentation } from "./documentation";
import { howTo } from "./how-to";
import { insights } from "./insights";
import { listicle } from "./listicle";
import { offering } from "./offering";
import { ideas, qa } from "./qa";
import { research } from "./research";
import type { Template, TemplateWords } from "./types";

export type { PackNeed, PackRequirement, SectionFacts, Template } from "./types";

export const TEMPLATES: Readonly<Record<WrittenType, Template>> = Object.freeze({
  listicle,
  how_to: howTo,
  documentation,
  research,
  qa,
  insights,
  offering,
});

/** The template a pack is written to: its type's, or a Q&A's on ideas or a method. */
export const templateOf = (pack: { type: WrittenType; ideas?: true }): Template => (pack.ideas === true ? ideas : TEMPLATES[pack.type]);

/** Each language's own template words. English has none: the templates are
 *  written in it. Adding a language is one file like `./de.ts` and one row
 *  here. */
const TEMPLATE_WORDS: Readonly<Partial<Record<Language, TemplateWords>>> = Object.freeze({ de: DE_TEMPLATES });

/** A type's title formulas in `language`, or `null` where the template's
 *  own (English) stand. */
export function titleFormulas(type: WrittenType, language: Language): { titles: readonly string[]; titleNever?: string } | null {
  return TEMPLATE_WORDS[language]?.titles[type] ?? null;
}

/** The rules a page in `language` follows beside the house rules. */
export function languageRules(language: Language): readonly string[] {
  return TEMPLATE_WORDS[language]?.rules ?? [];
}

/** How many sections a template's page may carry, over its repeats. */
export function sectionBounds(template: Template): { min: number; max: number } {
  return template.sections.reduce(
    (sum, section) => ({ min: sum.min + (section.repeat?.min ?? 1), max: sum.max + (section.repeat?.max ?? 1) }),
    { min: 0, max: 0 }
  );
}

/** The one "enough sources" number of a type's page: its own, or its query's own type's where the ladder fell from one that asks more. */
export const sourcesNeed = (type: WrittenType, own?: WrittenType): number => Math.max(TEMPLATES[type].sources, own === undefined ? 0 : TEMPLATES[own].sources);
