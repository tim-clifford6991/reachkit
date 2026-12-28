// SPEC §7 — the templates, by type. Total over the type, so a new type is a compile error here.
import type { WrittenType } from "@/lib/opportunities/content-type";
import type { Language } from "@/lib/locale/locales";
import { DE_TEMPLATES } from "./de";
import { documentation } from "./documentation";
import { firstPage } from "./first-page";
import { howTo } from "./how-to";
import { insights } from "./insights";
import { listicle } from "./listicle";
import { offering } from "./offering";
import { pair } from "./pair";
import { ideas, qa } from "./qa";
import { research } from "./research";
import type { ContextPack } from "../pipeline/pack";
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

/** The template a pack is written to: its type's, a Q&A's on ideas or a method, a comparison's with one competitor, or the free first page's. */
export const templateOf = (pack: { type: WrittenType; ideas?: true; pair?: string; first?: ContextPack["first"]; profile?: ContextPack["profile"] }): Template => (pack.first !== undefined ? firstPage(pack.first.pages, (pack.profile?.knowledge?.proof.length ?? 0) > 0) : pack.ideas === true ? ideas : pack.pair !== undefined ? pair : TEMPLATES[pack.type]);

/** Each language's own template words. English has none: the templates are
 *  written in it. Adding a language is one file like `./de.ts` and one row
 *  here. */
const TEMPLATE_WORDS: Readonly<Partial<Record<Language, TemplateWords>>> = Object.freeze({ de: DE_TEMPLATES });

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
