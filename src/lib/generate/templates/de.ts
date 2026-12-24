// src/lib/generate/templates/de.ts — the templates' words for a German page
// (SPEC §6, owner D66).
//
// A template's sections and tasks are instructions to the writer and are the
// same for every language: the writer is told the page's language once
// (`pack.locale`). What a language has of its own is here: the rules a
// German page follows beside the house rules.
import type { TemplateWords } from "./types";

export const DE_TEMPLATES: TemplateWords = {
  rules: [
    "Write the whole page in German: the title, the heading, the description, and every section, takeaway and FAQ entry. Address the reader as the business's own pages and `voice` do, with \"Sie\" or with \"du\"; where they do not show, use \"Sie\", and never mix the two.",
    "Where a rule asks for sentence case, write German capitalisation: nouns and the first word keep their capital and nothing else has one. A search or a question typed in lower case takes them too where it becomes a heading or a title.",
    "Quote a fact in the words and the language its page states it in. Write prices, dates and numbers as German does (\"1.299 €\", \"3. Mai 2026\") without changing a figure or its currency.",
  ],
};
