// SPEC §7 — what a content type's template is.
//
// A template is data: what a page of the type does for its reader, the room its facts give it, the blocks it must carry,
// its length, and what the context pack must hold before a word is written. The writer makes the page's own outline;
// `sections` measure that room, and name the ones code does something with. Nothing here is a customer-facing sentence.
import type { WrittenType } from "@/lib/opportunities/content-type";

export interface TemplateSection {
  /** The section's handle, recorded with the page (`drafts.meta.sections`). */
  key: string;
  /** A section the page carries several of, one after another. Absent is
   *  exactly one. */
  repeat?: { min: number; max: number };
  /** The section that holds the page's table. */
  block?: "table";
  /** A section the page carries only where the pack holds at least `min`
   *  of these facts, and never otherwise (E10). */
  onlyWith?: { facts: SectionFacts; min: number };
}

/** What a section that is carried only on its facts is written from: the
 *  knowledge base's inclusions, the places the business's own pages state,
 *  its differentiators or promises, the proof its pages state, their passages on buying terms, all their passages, and
 *  the row's `fitFact` (§6). */
export type SectionFacts = "inclusions" | "places" | "difference" | "proof" | "terms" | "passages" | "fit";

/** One thing the context pack must hold. Each is checked in code
 *  (`../pipeline/pack.ts`), and its `need` names what is missing. */
export type PackRequirement =
  /** Options to compare, the customer among them: `min - 1` rivals whose own pricing or feature
   * page yielded a claim the table can hold (`../pipeline/table.ts`). */
  | { need: "options"; min: number }
  /** The customer's own price, from the knowledge base or its pages. */
  | { need: "own_price" }
  /** One point of difference from the knowledge base or a founder's answer. */
  | { need: "difference" }
  /** `min` business facts or more, one at least in the target's words. */
  | { need: "facts_on_topic"; min: number }
  /** Claims read off more distinct public pages than the body must cite (`sourcesNeed`): what a page built from cited outside facts is built from. */
  | { need: "outside_sources" }
  /** The site's latest complete pass with `min` measured questions. */
  | { need: "measured_questions"; min: number }
  /** A figure that changed since the site's last research page. */
  | { need: "changed_figures" }
  /** Web results published inside `days`, each with its date and a claim. */
  | { need: "recent_results"; min: number; days: number }
  /** No template's: on a "vs" between rivals that leaves out the business,
   *  a claim about each rival off its own site, a study or a primary source. */;

/** What a pack lacked, by handle: a requirement's need, or `facts_few` where `facts_on_topic` failed on its count of facts
 *  rather than on the topic's words, so only a site short of facts is told to add them. */
export type PackNeed = PackRequirement["need"] | "facts_few";

export interface Template {
  type: WrittenType;
  /** What a page of this type does for its reader, as the writer is told it. */
  does: string;
  sections: readonly TemplateSection[];
  blocks: {
    /** A comparison table: the customer's row and this many rivals. */
    table?: { rivals: number };
    /** A numbered list of this many steps. */
    steps?: { min: number; max: number };
    /** Buyer questions stored beside the page, each one of `pack.questions`. `null`: the page's own
     *  questions are its FAQ data and it stores no others. */
    faq: { max: number } | null;
    /** The fewest takeaways, where the type asks fewer than `PAGE_BLOCKS.takeaways.min`. */
    takeaways?: { min: number };
  };
  /** Words of body text. `kept` is a kept product page's own ceiling. */
  length: { floor: number; ceiling: number; kept?: number };
  /** Whether stage 2 reads public pages for this type. */
  research: boolean;
  /** The independent pages its body is asked to cite (`sourcesNeed`): a brief ask, a reserved room and a warning, never a stop. */
  sources: number;
  packMustHold: readonly PackRequirement[];
}

/**
 * What one language other than English supplies for the templates (SPEC §6): the rules a page in
 * that language follows beside the house rules. English is the templates as they are written.
 */
export interface TemplateWords {
  rules: readonly string[];
}
