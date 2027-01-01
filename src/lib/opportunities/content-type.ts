// SPEC §7 — the content types, read off what the row stores, so no model decides one. An update is `ASSET_KIND_OF`'s; a
// hot page is current insights; then an offering shape, the search's first shape below, a rising search, the type's own.
import { RISING_QUARTERLY_PCT } from "@/lib/config/constants";
import { SHAPES } from "@/lib/locale/language";
import { ASSET_KIND_OF, isRetarget, type Opportunity, type OpportunityType } from "./types";

export type ContentType = "listicle" | "how_to" | "documentation" | "research" | "qa" | "insights" | "update" | "offering";

/** The types a page is written as: a live page is never written again. */
export type WrittenType = Exclude<ContentType, "update">;

export const CONTENT_TYPES: readonly WrittenType[] = Object.freeze([
  "listicle",
  "how_to",
  "documentation",
  "research",
  "qa",
  "insights",
  "offering",
]);

// The shapes, in every supported language at once: `SHAPES` is built from each language's own words.
const LISTICLE_SHAPES = SHAPES.listicle;
const HOW_TO_SHAPES = SHAPES.guide;
const INSIGHTS_SHAPES = SHAPES.insights;
const DOCUMENTATION_SHAPES = SHAPES.documentation;

/** The new pages whose results page may make them offering pages. */
export const SHAPED: ReadonlySet<OpportunityType> = new Set(["keyword_page", "answer_page", "listed_page"]);

/** The type a new page's opportunity type gives it where its search has no
 *  shape of its own. */
const TYPE_BY_OPPORTUNITY: Readonly<Partial<Record<OpportunityType, ContentType>>> = Object.freeze({
  comparison_page: "listicle",
  format_page: "listicle",
  listed_page: "listicle",
  answer_page: "qa",
  keyword_page: "qa",
});

/** A "vs" that names no known product (`sourceOf`) compares two ideas or methods: it is explained and answered, never
 *  listed. A stored page type stands before the source, which an AI-answer gap does not word. */
export function comparesIdeas(o: Partial<Pick<Opportunity, "targetQuery" | "source" | "pageType">>): boolean {
  return SHAPES.versus.test((o.targetQuery ?? "").toLowerCase()) && (o.pageType == null ? o.source === "category" : o.pageType === "answer");
}

const wordsOf = (query: string | null | undefined): string => (query ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const OTHER_SHAPES = [LISTICLE_SHAPES, HOW_TO_SHAPES, INSIGHTS_SHAPES];

/** A search about ideas, not products: two set against each other, a method by name ("strategies for", "ways to"), or what
 *  a thing of the market is. Its topic is explained from the sources that own the facts, whatever type its row stores;
 *  documentation is left for a search that names the site's or a rival's own product (`sourceOf`). */
export function explainsTopic(o: Parameters<typeof comparesIdeas>[0]): boolean {
  const text = wordsOf(o.targetQuery);
  if (comparesIdeas(o) || (SHAPES.methods.test(text) && !SHAPES.comparison.test(text) && !SHAPES.howTo.test(text))) return true;
  // A price alone makes a row's source `product`: what a thing costs is the market's, not the site's documentation.
  return DOCUMENTATION_SHAPES.test(text) && !OTHER_SHAPES.some((shape) => shape.test(text)) && (o.source !== "product" || SHAPES.price.test(text));
}

/** A search up by `RISING_QUARTERLY_PCT` or more on the quarter, or a question first seen this week. Stored jsonb: a
 *  missing field is not rising. */
export function isRising(evidence: Opportunity["evidence"] | null | undefined): boolean {
  if (evidence?.family !== "write" && evidence?.family !== "earn") return false;
  const quarterly = evidence.trend?.quarterly;
  return (typeof quarterly === "number" && quarterly >= RISING_QUARTERLY_PCT) || (evidence.family === "write" && evidence.askedBeside?.newSince != null);
}

/** `null` only for an `unblock`, which publishes no asset. A live page rewritten for a new search
 * is still published as an update of its address, and is written as the new search's own type. */
export function contentTypeOf(
  o: Pick<Opportunity, "type" | "targetQuery"> & Partial<Pick<Opportunity, "source" | "pageType">> & { evidence?: Opportunity["evidence"] | null }
): ContentType | null {
  const asset = ASSET_KIND_OF[o.type];
  if (asset === null) return null;
  if (asset === "update" && !isRetarget(o)) return "update";
  const ideas = explainsTopic(o);
  if (o.type === "comparison_page" && !ideas) return "listicle";
  if (o.evidence?.family === "write" && o.evidence.hot !== undefined) return "insights";
  if (SHAPED.has(o.type) && o.evidence !== undefined && o.evidence !== null && "shape" in o.evidence && o.evidence.shape === "offering") return "offering";
  if (ideas) return "qa";
  const text = wordsOf(o.targetQuery);
  if (LISTICLE_SHAPES.test(text) && !SHAPES.task.test(text)) return "listicle";
  if (HOW_TO_SHAPES.test(text)) return "how_to";
  if (INSIGHTS_SHAPES.test(text) || isRising(o.evidence)) return "insights";
  if (DOCUMENTATION_SHAPES.test(text)) return "documentation";
  return TYPE_BY_OPPORTUNITY[o.type] ?? "qa";
}
