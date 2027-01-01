// SPEC §7 — the confirmed business profile.
//
// "**What a page is written from.** The confirmed business profile — what the
// business does, sells and promises, who it serves, its vocabulary — joins
// the writer's inputs."
//
// **Confirmed, not derived.** `../types.ts`'s `SiteProfile` is what the crawl
// and the brief read off the site, and a pass may overwrite it. What this file describes is that reading *after* the customer's own
// decisions have been applied over it — which items they took out, which
// they put in, and their own wording of what the business does. That is the
// thing the writer is entitled to, and the thing Settings shows.
//
// **Every field here is a field something already stores**: `site_profiles.products`, `.claims`,
// `.voice.vocabulary`, and the market in force's job, buyer and words. A field with nothing in it
// is absent, and the screen says the site has not been read for it rather than drawing an empty row.
import type { OwnFacts } from "../knowledge/own";
import type { FounderAnswers } from "../knowledge/types";

/** The list-shaped fields, as one tuple: the edits table is keyed by these names and the screens draw
 * them. Every name is the stored field's own; `vocabulary` is the union of the voice's and the
 * market's (`confirm.ts`). */
export const BUSINESS_LISTS = [
  "products",
  "claims",
  "audienceTerms",
  "vocabulary",
] as const;

export type BusinessList = (typeof BUSINESS_LISTS)[number];

/** One item of one list: read off the site, or typed by the customer. */
export interface BusinessItem {
  readonly text: string;
  readonly source: "site" | "yours";
}

/** What ReachKit believes about the business, after the customer's
 *  decisions.
 *
 *  Every member is nullable or empty where nothing has been read, and that
 *  is load-bearing: `job` is `null` on a site whose market has not been
 *  measured, and the screen states that rather than offering an empty
 *  sentence to reword. */
export interface BusinessProfile {
  /** What the business does, in one sentence — the market reading's `job`,
   *  or the customer's own wording where they have reworded it. */
  readonly job: { readonly text: string; readonly source: "site" | "yours" } | null;
  /** The lists, each already merged and filtered. */
  readonly lists: Readonly<Record<BusinessList, readonly BusinessItem[]>>;
  /** How many of the site's pages were read, and when. `null` where no
   *  profile has ever been written for the domain. */
  readonly pagesRead: number | null;
  readonly readAt: Date | null;
}

/** One passage ReachKit may quote, as the screen offers it.
 *
 *  The passages are read live from measured page text
 *  (`src/lib/generate/pipeline/grounding.ts`) and are never stored, so what
 *  is stored about them is only which ones the customer switched off. */
export interface QuotableFact {
  readonly passage: string;
  /** The page it was read from. */
  readonly url: string;
  /** How many of the site's measured pages this passage was found on. One, for a passage that
   * appears on one page, which is the ordinary case. */
  readonly pages: number;
  /** Whether ReachKit may quote it. `false` is the customer's switch. */
  readonly on: boolean;
}

/** The customer's stored decisions, as `site_profile_edits` holds them. */
export interface BusinessEdits {
  readonly removed: Readonly<Partial<Record<BusinessList, readonly string[]>>>;
  readonly added: Readonly<Partial<Record<BusinessList, readonly string[]>>>;
  readonly job: string | null;
  readonly factsOff: readonly string[];
  /** SPEC §5: the founder's answers. Theirs, so no refresh touches them. */
  readonly answers: FounderAnswers;
  /** What the business says of itself on Your Business. Theirs too, kept in the answers' column. */
  readonly own: OwnFacts;
}

/** No decisions at all — the state of a site whose customer has never
 *  corrected anything. Every read falls back to it, so no caller has to
 *  distinguish "no row" from "an empty row". */
export const NO_EDITS: BusinessEdits = Object.freeze({
  removed: Object.freeze({}),
  added: Object.freeze({}),
  job: null,
  factsOff: Object.freeze([]),
  answers: Object.freeze({}),
  own: Object.freeze({}),
});
