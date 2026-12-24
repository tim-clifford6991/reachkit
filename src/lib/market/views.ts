// src/lib/market/views.ts — BUILD §6.6
//
// The narrow structural reads the pure market leaves take from shapes another leaf owns. Nothing
// here is a second declaration of one of those shapes: each interface below is a *subset* of the
// fields the owning leaf declares, so the owner's real value satisfies it structurally, with no
// import and no conversion at the call site.
//
// Why the subsets exist at all. `deriveRivals`, `buildPresenceCard`,
// `buildAiAnswersCard` and `checkCoherence` count over SERPs the scan has
// already bought — §6.6's "Zero extra cost". That promise is held
// structurally: none of those modules resolves an import into
// `src/lib/vendors/`, `src/lib/costs/` or `src/lib/llm/`, so none of them
// has a function to call that could spend anything, and their tests assert
// exactly that over the module source. A type-only import of the vendor's
// `SerpResult` would be erased before the bundle exists and could not
// itself buy anything, but it would put the import path back into the
// files whose absence is the proof — so the shape is restated here, once,
// rather than four times inside four leaves.
//
// `MarketSerpOrganic` is the one organic-only view, and `src/lib/market/coherence/check.ts` reads
// this one.
//
// `SelectedSearchView` and `QuestionView` are the same arrangement for the two shapes
// `src/lib/market/questions/{select,phrase}.ts` declare: the card builders here read a search's
// keyword and volume and a question's wording, id and phrasing, and nothing else of either. When
// those files land, their values satisfy these views unchanged.

/** The organic-only read: `checkCoherence` counts appearances of a domain
 *  across top tens and never touches an AI Overview. Position is not part
 *  of it — a SERP is bought at depth 10 and fixed there
 *  (`src/lib/vendors/dataforseo/transport.ts`), so every organic row on it
 *  is a top-ten row. */
export interface MarketSerpOrganic {
  organic: readonly { domain: string; url?: string }[];
}

/** One organic row, as the leaves that need a *rank* read it — the
 *  presence card's `topHolder` is the first result on the first page, marked where it is a source. */
export interface MarketOrganicRow {
  position: number;
  domain: string;
  /** The page's address and title, where the read carried them: a row whose page is an article
   * about others is read as its publisher's. */
  url?: string;
  title?: string;
}

/** The AI Overview of one SERP as the market leaves read it: whether Google served one at all, and
 * which domains it cited. The vendor's own `asynchronousAiOverview` flag is deliberately absent —
 * it prices the call and says nothing about the answer, and no card here may branch on it. Which
 * AI answers a card could see at all is its `coverage`, decided by the caller. */
export interface MarketAiOverview {
  present: boolean;
  referenceDomains: readonly string[];
  /** The addresses it cited, where the response carried them. */
  referenceUrls?: readonly string[];
  /** Its answer's text, where it was kept. */
  text?: string;
  /** The overview's sources were not loaded by this read, so nothing is known about whom it names.
   * Every leaf here reads it as not measured. */
  unread?: true;
}

/** One battery engine's answer, as the AI-answers card reads it (§6.2's
 *  ChatGPT std and AI Mode std): whether the engine answered at all and
 *  which domains it cited. The vendor's `AiAnswer` satisfies this
 *  structurally, exactly as `MarketSerp` is satisfied by `SerpResult`.
 *
 *  **`text` is deliberately absent, and its absence is the point.** The
 *  engine's own prose is generated text; a card with a field to carry it
 *  is a card a surface could render it from unlabelled, which `CLAUDE.md`
 *  forbids ("No generated prose anywhere except draft page content,
 *  always labelled"). What the product measures about an AI answer is
 *  whether it appeared and whom it named — both of which are here. */
export interface MarketAiAnswer {
  answered: boolean;
  citedDomains: readonly string[];
  /** What it cited and said, where they were read: what a brand named without a link is read from. */
  citedUrls?: readonly string[];
  text?: string;
}

/** A bought SERP, as the rival derivation and the two cards read it. */
export interface MarketSerp extends MarketSerpOrganic {
  organic: readonly MarketOrganicRow[];
  aiOverview: MarketAiOverview;
  /** When this answer was bought, where the pass holding it did not buy it (SPEC §2) — an ISO
   * instant off the ledger row the cache served. Absent is the ordinary case: this pass paid for
   * it. The AI-answers card reads it to say "reused from {date}" and nothing else here branches on
   * it; `SerpResult` satisfies this member structurally, as it does every other one. */
  reusedFrom?: string;
  /** The businesses Google's local pack shows, by their own sites (SPEC §6). A place in it is found
   * for the search as a top-ten result is. Absent where it showed none. */
  localPack?: readonly { domain: string }[];
}

/** One of the searches the market set selected — the keyword the SERP was bought for and its
 * monthly volume. Volume is read to *order* and to *label* the presence card's absent-from list
 * and is never summed. */
export interface SelectedSearchView {
  keyword: string;
  volume: number;
}

/** One of the twelve questions, as the AI-answers matrix reads it. The matrix keys its rows on `id`
 * and carries `text`, `phrasing` and the search's `keyword` — never the volume, which has no field
 * to travel in on that card. */
export interface QuestionView {
  id: string;
  text: string;
  phrasing: "template" | "model";
  search: SelectedSearchView;
}
