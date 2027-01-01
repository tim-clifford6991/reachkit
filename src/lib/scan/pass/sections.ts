// src/lib/scan/pass/sections.ts — what a pass accumulates, the stage arguments, and the helpers every stage shares.
import type { CostContext } from "@/lib/costs";
import type { MarketConclusion } from "@/lib/market/infer/types";
import type { BatteryAnswers } from "@/lib/market/questions/matrix";
import type { PageQuestionCandidate } from "@/lib/market/questions/tracked";
import { marketSetOf, type MarketSet, type NeedRows, type SuggestionRow } from "@/lib/market/questions/market-set";
import type { Question } from "@/lib/market/questions/template";
import type { Profile } from "@/lib/market/questions/profile";
import type { SelectedSearch } from "@/lib/market/questions/select";
import { poolFrom, type PoolRow } from "@/lib/market/questions/widen";
import type { RivalCandidate } from "@/lib/market/rivals/derive";
import type { PresenceCard } from "@/lib/market/rivals/presence";
import type { RivalSize } from "@/lib/market/rivals/size";
import { DEFAULT_LOCALE, type Locale } from "@/lib/locale/locales";
import type { DomainMeasurement } from "@/lib/measure";
import { measured, unmeasured, type Measured } from "@/lib/measure/measured";
import type { CacheScope, RankedRow, SerpResult } from "@/lib/vendors/dataforseo/types";
import type { Bounds } from "../ceilings";
import type { CanonicalDomain } from "../domain";
import type { ThinFootprint } from "../search-footprint";
import type { PageQuestionsSection, RetiredPageQuestion, AiAnswersSection, MarketPromptAnswer, PromptsSection, Tier } from "../report";
import { proofOf, type Proof } from "@/lib/opportunities/winnability/bars";
import type { CrawlReading } from "@/lib/site-issues/checks";
import type { CrawledPage } from "@/lib/site-profile/crawl-page";
import type { StageName } from "../stages";
import type { TierParameters } from "./tier";

// ── The sections a pass accumulates ─────────────────────────────────────

export interface Sections {
  measurement: DomainMeasurement | null;
  profile: Measured<Profile>;
  /** `search` where the profile was read from the site's listing in search because bot protection kept the reader off its pages; `null` otherwise. */
  marketFrom: "search" | null;
  /** Why that listing named no market, where it did not: the pass then
   *  guesses none, and the report keeps the reason. */
  marketThin: ThinFootprint | null;
  marketRows: Measured<readonly SuggestionRow[]>;
  /** The rows of the buyer's needs, which no selection reads. */
  needRows: readonly NeedRows[];
  selected: SelectedSearch[];
  questions: Measured<Question[]>;
  serps: Measured<SerpResult>[];
  /** §6.2's battery, one entry per question in question order, parallel to `serps`. It reaches the blob only as the AI-answers card's engine columns:
   *  the engines' prose has no member to travel in. */
  battery: BatteryAnswers[];
  /** The page questions, beside the twelve and never inside them: a page question in `serps` or `battery` would move a published score by being asked.
   *  Two parallel arrays, in the order asked. */
  pageAsked: PageQuestionCandidate[];
  pageBattery: BatteryAnswers[];
  /** The pages whose question ran out of weeks this pass. */
  pageRetired: RetiredPageQuestion[];
  /** The market's rivals the page questions' answers are read for; `null` where none is concluded or it could not be read. */
  pageRivals: readonly { name: string; domain: string }[] | null;
  /** The composed section, rebuilt by `score` beside the AI-answers card. */
  pageQuestions: PageQuestionsSection | null;
  /** The site's name as an AI answer is read for it (`promptSiteName`), from this pass's profile; `null` until built, then the domain's label is read. */
  siteName: string | null;
  rivals: Measured<RivalCandidate[]>;
  /** §6.6's sizing: the customer's rivals (`checking_your_presence`), then this pass's own top-ten domains (`scoring`).
   *  A pass that read neither keeps `freshSections`' arm, never a zero, which would satisfy every winnability bar.
   *  One entry per domain; a fresh measurement replaces a carried-forward one. */
  rivalSizes: Measured<RivalSize[]>;
  /** The rows sizing read, by rival; the thin-market pool selects over them. `null` until attempted, which also stops a second sizing. */
  rivalRows: Map<string, readonly RankedRow[]> | null;
  /** What the site has proven before this pass bought its market; it stands for the own size where the database holds none. */
  proven: Proof;
  sources: readonly string[];
  aiAnswers: AiAnswersSection | null;
  presence: PresenceCard | null;
  /** The site profile's one crawl, as SPEC §9's checks read it. `null` until
   *  the crawl has run — and after a crawl that raised, which the checks
   *  report as not run rather than as a site with no issues. */
  siteCrawl: CrawlReading | null;
  /** The pages that crawl read, as the market conclusion reads them. `null` until the crawl has run. */
  pagesRead: readonly Pick<CrawledPage, "url" | "title" | "h1" | "text" | "unread">[] | null;
  /** The category this pass concluded, or read from the site at its market
   *  stage, and measured under; the report records it as `measuredCategory`. */
  concludedCategory: string | undefined;
  /** The market this pass concluded and measures, where it concluded one: its buyer prompts are built from it. */
  market: MarketConclusion | null;
  /** The founder's own answer about who buys, which the prompts name over the inferred buyer. `null` where none. */
  founderBuyer: string | null;
  /** The rivals whose ranked rows may join this pass's pool: those concluded for the market in force. `null` admits every tracked rival.
   *  A rival chosen under an earlier market is not evidence about this one. */
  poolRivals: ReadonlySet<string> | null;
  /** The market's buyer prompts, asked of AI Mode beside the twelve and stored for the rival conclusion; never in the score. */
  marketPrompts: MarketPromptAnswer[];
  /** The tracked prompts this pass asked and what each answer said; `null` where none. */
  prompts: PromptsSection | null;
  /** True once the report is being composed: an uncancellable call may answer after its stage was abandoned, and its paid answer is kept until here.
   *  After it, `composeReport` reads `sections`, and a write would mutate a composed report. */
  sealed: boolean;
}

/** Everything outstanding, before any stage has run. `not_attempted` is
 *  the honest arm for work a ceiling may yet stop: it says we did not get
 *  to it, which no 0 and no empty list can say. */
export function freshSections(at: Date): Sections {
  return {
    measurement: null,
    profile: unmeasured("not_attempted", at),
    marketFrom: null,
    marketThin: null,
    marketRows: unmeasured("not_attempted", at),
    needRows: [],
    selected: [],
    sealed: false,
    questions: unmeasured("not_attempted", at),
    serps: [],
    battery: [],
    pageAsked: [],
    pageBattery: [],
    pageRetired: [],
    pageRivals: null,
    pageQuestions: null,
    siteName: null,
    rivals: unmeasured("not_attempted", at),
    rivalSizes: unmeasured("not_attempted", at),
    rivalRows: null,
    proven: proofOf(null),
    sources: [],
    aiAnswers: null,
    presence: null,
    siteCrawl: null,
    pagesRead: null,
    concludedCategory: undefined,
    market: null,
    founderBuyer: null,
    poolRivals: null,
    marketPrompts: [],
    prompts: null,
  };
}

// ── Failure inside one stage ────────────────────────────────────────────

export interface StageFailure {
  readonly stageFailed: true;
}

const STAGE_FAILED: StageFailure = Object.freeze({ stageFailed: true });

export function failed(value: unknown): value is StageFailure {
  return typeof value === "object" && value !== null && "stageFailed" in value;
}

/** Runs one unit of a stage's work and turns a raised error into the arm
 *  that is true of it — the source did not answer. The ceilings' own arms
 *  are never reached this way: a ceiling is read from `Bounds` *before*
 *  the work runs and yields `not_attempted`, which is a different claim. */
export async function attempt<T>(stage: string, work: () => Promise<T>): Promise<T | StageFailure> {
  try {
    return await work();
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "stage_undeterminable",
        stage,
        because: error instanceof Error ? error.message : String(error),
      })
    );
    return STAGE_FAILED;
  }
}

// ── The six stages ──────────────────────────────────────────────────────

export interface StageArgs {
  scanId: string;
  bounds: Bounds;
  cost: CostContext;
  domain: CanonicalDomain;
  tier: Tier;
  parameters: TierParameters;
  sections: Sections;
  /** Whose site this pass measures. */
  siteId: string;
  /** The pass's own start, so a stage that needs a date before the home
   *  document has been read has one that is not `new Date()`. */
  startedAt: Date;
  onStage?: (stage: StageName) => void | Promise<void>;
  /** `RunScanArgs.category`, carried to the market stage. */
  category?: string;
  /** The site's stored locale. Stages read `localeOfPass`, never this. */
  locale?: Locale;
  /** `RunScanArgs.asksTrackedPrompts`. */
  asksTrackedPrompts?: boolean;
  /** `RunScanArgs.measuredSince`, as days before the pass started: the oldest stored read this pass may be served. */
  sinceDays?: number;
}

/** The country and language this pass measures in: what stage one settled, the site's stored answer else its home page. Nothing is bought before that,
 *  so the fallback below reaches no vendor call. */
export function localeOfPass(a: Pick<StageArgs, "sections" | "locale">): Locale {
  return a.sections.measurement?.locale ?? a.locale ?? DEFAULT_LOCALE;
}

/** One pass's cost context narrowed to a purse, as `stageBounds` narrows `Bounds`: steps that re-read `capHit()` respect it unchanged.
 *  It never widens anything; every cap is still read and spend ledgered through the wrapped context. A cache hit costs no purse. */
export function withPurse(cost: CostContext, cents: number): CostContext {
  const spentAtEntry = cost.spentCents();
  const capHit = (): boolean => cost.capHit() || cost.spentCents() - spentAtEntry >= cents;
  return {
    cap: cost.cap,
    recordFetch: (call) => cost.recordFetch({ mayBuy: () => !capHit(), ...call }),
    capHit,
    spentCents: () => cost.spentCents(),
    degraded: () => cost.degraded(),
  };
}

/** SPEC §6 thin markets: the ranked rows this pass already bought. */
export function poolOf(sections: Sections): PoolRow[] {
  const sized = sections.rivalRows ?? new Map<string, readonly RankedRow[]>();
  const admitted = sections.poolRivals;
  const rivals = admitted === null ? sized : new Map([...sized].filter(([domain]) => admitted.has(domain)));
  return poolFrom({ own: sections.measurement?.ownRankedRows ?? [], rivals });
}

/** Whose purchase this pass's vendor calls are: its site's. Never shared, since cost is stated per customer. */
export function cacheScope(a: StageArgs): CacheScope {
  return { site: a.siteId };
}

/** The tier's SERP window, narrowed to the pass's own period: a weekly pass's AI input is never a SERP bought before its week. */
export function serpWindowOf(a: StageArgs): number {
  const days = a.parameters.serpWindowDays;
  return a.sinceDays === undefined ? days : Math.min(days, a.sinceDays);
}

/** The instant this pass's ceiling runs out, for a call that waits inside itself: standard-queue polls run to `VENDOR.stdQueueDeadlineMin`,
 *  far past a paid pass's ceiling and invocation, where no between-calls check reaches. So the deadline goes in with the call; read at the call, never carried. */
export function untilCeiling(bounds: Bounds, parameters: TierParameters): number {
  return Date.now() + Math.max(0, bounds.remainingMs() - parameters.askReserveS * 1000);
}

/** The wall clock one SERP request may hold: the tier's bound, never more than its ceiling leaves. */
export function serpAbortFor(pass: Bounds, parameters: TierParameters): number {
  return Math.max(1, Math.min(parameters.serpAbortMs, pass.remainingMs()));
}

/** The battery nobody bought: both engines on the arm that says we did not
 *  get to them. It is what a ceiling leaves behind — never a `zero`, which would claim the
 *  engines were asked and said nothing. */
export function noBattery(at: Date): BatteryAnswers {
  return { aiMode: unmeasured("not_attempted", at), chatgpt: unmeasured("not_attempted", at) };
}

/** The market the report records, from what the pass has read so far: where questions were chosen from the ranked pool instead,
 *  the market is that pool. */
export function marketOf(s: Sections, at: Date): Measured<MarketSet> {
  if (s.profile.kind === "unmeasured") {
    // Where the site's listing in search named no market, the record says which way it fell short.
    return unmeasured(s.profile.reason, at, s.marketThin ?? undefined);
  }
  if (s.marketRows.kind === "unmeasured") return marketFromPool(s, at);
  return { kind: s.marketRows.kind, value: marketSetOf({ profile: s.profile.value, suggestions: s.marketRows.value, pool: poolOf(s), needs: s.needRows }), at };
}

function marketFromPool(s: Sections, at: Date): Measured<MarketSet> {
  const rows = s.marketRows;
  if (s.profile.kind === "unmeasured" || rows.kind !== "unmeasured") throw new Error("marketFromPool: a profile and unread suggestions only");
  const pool = poolOf(s);
  if (pool.length === 0 || s.selected.length === 0) return unmeasured(rows.reason, at);
  return measured(marketSetOf({ profile: s.profile.value, suggestions: [], pool, needs: s.needRows }), at);
}
