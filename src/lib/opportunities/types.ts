// BUILD §7 — the closed opportunity surface: types and one frozen table, so a new kind, family or
// acceptance form is a compile error at every call site. The words for the winnability handles are
// `BAND_LABELS.winnability`'s.
import type { BATTERY_ENGINES } from "@/lib/config/constants";
import type { Measured } from "@/lib/measure/measured";
import type { FitFact } from "@/lib/site-profile/knowledge/read";
import type { TopicAngle } from "@/lib/market/questions/angle";
import type { HotClaim, HotReason } from "@/lib/hot/detect";
import type { ContentType } from "./content-type";
import type { SearchTrend } from "@/lib/vendors/dataforseo/types";

/** Every type a stored row holds. A pass derives the first three and a change to a live page is a `refresh_page`; the
 *  others are kept so an old row, and the page published from it, still reads. */
export type OpportunityType =
  | "answer_page"
  | "keyword_page"
  | "comparison_page"
  | "format_page"
  | "expand_page"
  | "answerable_page"
  | "refresh_page"
  | "unblock"
  | "fix_page"
  | "listed_page";

export type Family = "write" | "improve" | "fix" | "earn";

/** The one mapping. `Readonly<Record<OpportunityType, Family>>` is the annotation and not `satisfies`: totality over
 *  the enum is the property that matters, so a missing member is a compile error here rather than a runtime
 *  `undefined` somewhere downstream. The database mirrors this map in a check constraint — a constrained mirror,
 *  never a second source of truth. */
export const FAMILY_OF: Readonly<Record<OpportunityType, Family>> = Object.freeze({
  answer_page: "write",
  keyword_page: "write",
  comparison_page: "write",
  format_page: "write",
  expand_page: "improve",
  answerable_page: "improve",
  refresh_page: "improve",
  unblock: "fix",
  fix_page: "fix",
  listed_page: "earn",
});

/** The families whose topics are new pages: the ones a day is written from. */
export const NEW_PAGES = ["write", "earn"] as const satisfies readonly Family[];

/** §7's three asset kinds: "a new post, a new page, or an update to an existing page". Declared here beside
 *  `FAMILY_OF` because it is the same sort of fact — a closed vocabulary the database mirrors and never owns. */
export type AssetKind = "post" | "page" | "update";

/** Which kind of asset each opportunity type publishes; `null` publishes none. No type yields `post`: choosing which
 *  Write type is a post is the owner's. Total over the enum, so a new type is a compile error here. */
export const ASSET_KIND_OF: Readonly<Record<OpportunityType, AssetKind | null>> = Object.freeze({
  answer_page: "page",
  keyword_page: "page",
  comparison_page: "page",
  format_page: "page",
  expand_page: "update",
  answerable_page: "update",
  refresh_page: "update",
  unblock: null,
  fix_page: "update",
  listed_page: "page",
});

/** Why an Improve row changes a live page. A stored row can hold an older kind or cause, which nothing reads. */
export type Shortfall =
  | { kind: "position"; position: Measured<number> }
  /** One of ReachKit's own live pages is changed. `since` is the day its current version went live. */
  | {
      kind: "due";
      cause: RefreshCause;
      since: Measured<Date>;
      /** SPEC §7: the newer live page this refresh links to. Present where `cause` is `link`, and
       * only there. `replaces` is the address that page moved from, which this page links: the
       * update points that link at `url`. */
      link?: { url: string; title: string; replaces?: string };
    }
  /** SPEC §7: one of ReachKit's own live pages is rewritten for a new search, at its own address.
   * The row's `targetQuery` is the new search, and the page is written as that search's own type,
   * not as a refresh of what is live. */
  | { kind: "retarget" };

/** Why a live page of ours is changed: a newer related page went live that it does not link, or its customer saved
 *  changed words for it. */
export type RefreshCause = "link" | "edited";

/** SPEC §6.2's answer columns, taken from the constants so this leaf, which every screen reads, keeps no edge into the market leaf. */
export type AnswerEngine = (typeof BATTERY_ENGINES)[number];

/** Where one engine stood on this target's question when the pass measured it: it named this site,
 * it answered and named others, it answered and named no one, it served no answer, or nobody asked
 * it. Five states and no number — the screen states which, and never counts them into a figure. A
 * row stored before `names_no_one` existed keeps its `names_others`, so readers accept both. */
export type EngineStanding = "names_you" | "names_others" | "names_no_one" | "no_answer" | "unmeasured";

export interface TargetEngine {
  engine: AnswerEngine;
  standing: EngineStanding;
}

/** What this page is optimising for beyond its search and volume, copied at creation so the screens still read right
 *  after the next Monday: the search's difficulty, the ceiling the site was judged against, and each engine's standing. */
export interface TargetFacts {
  /** The search's own difficulty, 0–100. `unmeasured` where the vendor gave
   *  none — the honest arm, never a 0, which reads as "nothing to beat". */
  difficulty: Measured<number>;
  /** `difficultyCeiling(difficultyFootprint(ownRanked, proven))` at creation — what the number above is judged against. */
  ceiling: number;
  /** One entry per engine the pass carried, in `BATTERY_ENGINES` order. */
  engines: readonly TargetEngine[];
  /** The top ten's smallest ranked count, which the band is recomputed from; `unmeasured` where neither a count nor a difficulty sized it. */
  topTen?: Measured<number>;
}

/** The search's trend as the vendor gave it, and when it was read. Absent where it gave none: never a 0. */
export type ReadTrend = SearchTrend & { at: Date };

/** The business a Write page is written to overtake; `null` where only sources hold its search. */
export type WriteRival = { domain: string; url: Measured<string>; position: Measured<number> };

/** What a draft's research read: the top-result addresses it quoted, the rivals in force whose pages it read, and its searches. */
export type StoppedInputs = { topResults: string[]; rivals: string[]; searches: string[] };

/** What the one judgement stored of a topic: when, its place among the topics judged then (0 the best), who the page is for and what it adds. */
export type Judged = { at: Date; rank: number; reader?: string; adds?: string };

/** §7's evidence, by family; every value is copied at creation, so an explanation still reads right after the next pass.
 *  `choice` is the one judgement's; `priced` when its search was last priced with none found; `same` the address of the page of the site judged to answer it, which holds it;
 *  `asked` the day's own question: the mark of the topic and the live pages it was asked of, and whether one answers it. */
export type Evidence = { choice?: Judged; priced?: Date; same?: string; asked?: { as: string; repeat: boolean } } & (
  | {
      family: "write";
      query: string;
      volume: Measured<number>;
      rival: WriteRival | null;
      /** Absent on a row derived before it. */
      target?: TargetFacts;
      /** A "People also ask" question or related search the site's stored SERP for `term` showed, bought at `serpAt`:
       *  demand observed, not measured. `newSince` is the earlier week's read of `term` that did not show it. */
      askedBeside?: { term: string; serpAt: Date; newSince?: Date };
      /** The best place the founder's own Search Console showed the website at for it, when this was derived. */
      shown?: { place: number };
      trend?: ReadTrend;
      /** The search comparing rivals that this comparison with the business stands in for. */
      inPlaceOf?: string;
      /** The tracked prompt whose answer gave a competitor and not the site, which this search words (`ai_gap`). */
      prompt?: { id: string; text: string };
      /** SPEC §6 *Where topics come from*: which signal found it, the competitor, and the stored row that shows the site absent. */
      win?: { signal: "answer" | "prompt" | "cited" | "ranked"; competitor: string; absent: string };
      /** The search's stored results page asks for a provider's own page (`derive/top-ten-kind.ts` `offeringTopTen`),
       *  so it is written as an offering page. Absent where it does not, or no fresh one is stored. */
      shape?: "offering";
      /** The passage of the business's own that ties the topic to it. */
      fitFact?: FitFact | null;
      /** The angle the page keeps (`market/questions/angle.ts`); `null` where none passed or its question was widened. */
      angle?: TopicAngle | null;
      hot?: { claims: HotClaim[]; reason?: HotReason; changes?: boolean }; // A timely page's event: the reports its pack cites, its reason, whether it changes what a buyer does.
    }
  | {
      family: "improve";
      query: string;
      volume: Measured<number>;
      pageUrl: string;
      shortfall: Shortfall;
      /** Absent on a row derived before it. */
      target?: TargetFacts;
    }
  /** No pass derives one: what an old row stored is not read. */
  | { family: "fix" }
  | {
      /** SPEC §0's Earn trigger: a source named a rival and not the customer. `source` is the surface that did so,
       *  copied at creation like every other value here — never a party anyone writes to. */
      family: "earn";
      query: string;
      volume: Measured<number>;
      source: { surface: "ai_answer" | "search_result"; ref: string };
      rival: { domain: string };
      target?: TargetFacts; // Absent on a row derived before it.
      shape?: "offering"; // As a Write row's.
      trend?: ReadTrend;
      fitFact?: FitFact | null;
      angle?: TopicAngle | null;
    }
);

/** §7's acceptance test, verbatim: "top 20 for Q" / "named on question P". Written once at creation
 *  and never rewritten — the database's `before update` trigger is that invariant, not this type. */
export type Acceptance =
  | { form: "top20"; query: string }
  | { form: "named_on"; question: string };

/** §7's three bands. Internal handles; the words are `BAND_LABELS`'. */
export type Winnability = "winnable" | "reach" | "not-yet";

/** The band a target outsized for this site carries (SPEC §6's right-sizing law). It holds nothing: the judgement is told of it. */
export const OUTSIZED: Winnability = "not-yet";

/** SPEC §0 *Business fit*: 0–3, how much the business's own offering is the answer to a search.
 * Judged once by the pass and stored (§6). */
export type BusinessFit = 0 | 1 | 2 | 3;

/** Where a topic came from, in the order SPEC §6 offers them: an AI answer that names a rival and
 * not the site; a search anchored on the product; a problem it solves; a plain category search;
 * and a category's "best X", which ranks last. Decided in code from the search and its evidence —
 * never by the model, and never from an intent kind. */
export type TopicSource = "ai_gap" | "product" | "problem" | "category" | "best_x" | "earned";

/** SPEC §7 *honesty by page type*: how the business may appear on a Write or an Earn page.
 * `./page-type.ts` decides it; the database mirrors the set in a check constraint. */
export type PageType = "product" | "market_comparison" | "answer";

export type OpportunityStatus = "open" | "queued" | "done" | "dismissed";

/** Why a row may not fill a day, as handles: the `eligible()` answers, plus the state of a row
 * nothing has assessed yet. The database's check constraint still admits the handles merged away,
 * which only rows not assessed since keep. The words a screen shows are the copy registry's, never
 * these. */
export type UnreadyReason =
  | "not_assessed"
  /** Held back by its own record: its draft was stopped for the last time or skipped, its cluster
   * was judged not working, or its URL was retired. Absorbs `cluster_suppressed` and
   * `url_retired`. */
  | "resting"
  /** One of the site's own pages already answers the topic. Absorbs `already_covered`. */
  | "destination_cannot_address"
  /** The business is not the answer: a stored fit below the gate, or none yet for a market that changed. */
  | "low_fit";

export interface Opportunity {
  id: string;
  siteId: string;
  scanId: string;
  type: OpportunityType;
  family: Family;
  /** Null only on an old Fix row, which targets no search. */
  targetQuery: string | null;
  /** Proposed slug (write) · the page's own URL (improve) · the URL a fault was found on (fix). */
  targetRef: string;
  /** The proposed title, for a Write target that has one. Model-labelled through `refineType`, and therefore never
   *  rendered raw — a surface reaches it through `GeneratedText`. */
  title: string | null;
  volume: Measured<number> | null;
  evidence: Evidence;
  acceptance: Acceptance;
  /** Null only on an old Fix row, which is unbanded. */
  fitBand: Winnability | null;
  /** SPEC §0 business fit, as the pass that judged it stored it. Absent or `null` on a row no pass
   * has judged. */
  businessFit?: BusinessFit | null;
  /** Where the topic came from. Absent or `null` as above. */
  source?: TopicSource | null;
  /** SPEC §7 *honesty by page type*: how the business may appear on the page, as stored. Absent or
   * `null` on a row that writes no new page, or one from before the column — `pageTypeOf` then
   * reads it off the type, the search and the source. */
  pageType?: PageType | null;
  status: OpportunityStatus;
  /** The search's words with order, form and brands dropped (`clusterKey`): the database keeps one open topic for each. */
  clusterKey: string | null;
  /** The searches the judgement found this topic already answers. */
  absorbedQueries: readonly string[];
  /** §6: "A day is filled only by an opportunity that passes readiness." Stored, so the reason a row was passed over
   *  survives the pass that decided it; exactly one of these two carries the answer. */
  ready: boolean;
  unreadyReason: UnreadyReason | null;
  /** SPEC §7: the moment a rested topic may fill a day again. Absent or past: it is not resting. */
  restUntil?: Date | null;
  createdAt: Date;
  /** SPEC §7: the type the day's page is written as where it is not the row's own; the commit stores it as `plan_write_as`. */
  writeAs?: Exclude<ContentType, "update">;
  /** Why the week committed it, where it is in the committed week. */
  planReason?: PlanReason | null;
}

/** Why a candidate did not become an opportunity, so a silent supply drought is told apart from a market with nothing in it. */
export interface RejectionCount {
  /** An equivalent open or queued opportunity already exists. */
  duplicate_open: number;
  /** A new page on a search naming the business itself, which wants its own site. */
  own_brand: number;
}

export function noRejections(): RejectionCount {
  return { duplicate_open: 0, own_brand: 0 };
}

/** `opportunities.plan_reason`: why the week holds the page. */
export interface PlanReason {
  /** Who the page is for and what it adds, a sentence each. */
  reader?: string;
  adds?: string;
  /** Google already showed the website for the search, by the founder's own Search Console. */
  shown?: true;
  /** What a week committed before the one judgement stored in their place. */
  parts?: { part: string; n?: number; volume?: number; fit?: number }[];
  /** What the commit read of its research: `queued` where none is cached, `short` under its type's pass mark, by part. */
  research?: { state: "met" | "at_margin" | "queued" | "short"; R: number | null; Q: number | null; F: number | null; estWords: number | null; urls: string[]; short?: string[] };
  /** The dated event a timely page is on (SPEC §7 *A page for what is new in the market*); from an earlier daily placement, a page's first day before one moved it, and the pages it moved out of the week. */
  hot?: HotReason;
  moved?: { from: string; search: string };
  movedOut?: { search: string; day: string }[];
}

export interface Ranked {
  opportunityId: string;
  reason: PlanReason;
  /** Where the day writes the topic as another type. */
  writeAs?: PlanWriteAs;
}

export const PLAN_WRITE_AS = ["listicle", "how_to", "qa", "documentation", "offering"] as const; // the five `plan_write_as`'s check allows
export type PlanWriteAs = (typeof PLAN_WRITE_AS)[number];

/** Whether a rested topic is still inside its rest at `now` (SPEC §7). */
export function isResting(o: Pick<Opportunity, "restUntil">, now: Date): boolean {
  return o.restUntil != null && now.getTime() < o.restUntil.getTime();
}

/** A refresh of one of ReachKit's own live pages. */
export function isOwnRefresh(o: Pick<Opportunity, "evidence">): boolean {
  return o.evidence.family === "improve" && (o.evidence.shortfall.kind === "due" || isRetarget(o));
}

/** A live page of ours rewritten for a new search. The evidence is stored jsonb, so a row without
 * one is read as not one. */
export function isRetarget(o: { evidence?: Evidence | null }): boolean {
  const evidence = o.evidence as { family?: unknown; shortfall?: { kind?: unknown } } | null | undefined;
  return evidence?.family === "improve" && evidence.shortfall?.kind === "retarget";
}

/** The newer live page a planned `link` refresh adds a link to, as its row records it; `null` on every other row. */
export function linkBackOf(o: { evidence?: unknown }): { url: string; title: string } | null {
  const shortfall = (o.evidence as { shortfall?: { cause?: unknown; link?: { url?: unknown; title?: unknown; replaces?: unknown } | null } } | null | undefined)?.shortfall;
  const link = shortfall?.cause === "link" ? shortfall.link : undefined;
  return typeof link?.url === "string" && typeof link.title === "string" && link.replaces == null ? { url: link.url, title: link.title } : null;
}
