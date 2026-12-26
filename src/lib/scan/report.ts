// BUILD §4.1, §6.3: the stored report, declared once, and the one read of it (`readCurrentReport`).
// The blob is what `/scan/{domain}` renders and what the pass recorded: the record half (market, twelve, SERPs, rivals, coherence) is read by
// the correction, by a deep pass reusing a fresh free scan inside its cache windows (§6.4), and by anyone reproducing a report.
// A section that could not be produced is present and says so: `null` for the screen's, `unmeasured` for the record's; never an absent key.
// The engines' own prose is never stored: only whether an engine answered and whom it named.
// Each fact has one home. The category is `market`'s (`categoryOf`). The twelve keep two shapes: `questions` is the measurement, and
// `aiAnswers.rows[].question` the screen's projection behind `GeneratedText`, written only by `storedQuestionOf` at assembly.
// `coherence` is a member of the blob, not of `MarketSet`.
// Only the current version is read (`readStoredReport`); a new version needs its own step that rewrites the stored reports first.
import { measuredLocale, type Country, type Locale } from "@/lib/locale/locales";
import { AI_READER_AGENTS, TIMING, type PROMPT_ENGINES } from "@/lib/config/constants";
import type { AccessRules } from "@/lib/egress/types";
import type { SiteIssuesSection } from "@/lib/site-issues/types";
import type { CoherenceVerdict } from "@/lib/market/coherence/check";
import type { CorrectionState } from "@/lib/market/coherence/state";
import type { EngineCell } from "@/lib/market/questions/matrix";
import type { MarketSet } from "@/lib/market/questions/market-set";
import type { PromptKind } from "@/lib/market/prompts/generate";
import { questionsAsked } from "@/lib/market/prompts/rate";
import type { AnswerStatement } from "@/lib/market/prompts/misstated-types";
import type { Question } from "@/lib/market/questions/phrase";
import type { RivalCandidate } from "@/lib/market/rivals/derive";
import type { RivalSize } from "@/lib/market/rivals/size";
import type { PresenceCard } from "@/lib/market/rivals/presence";
import type { Measured } from "@/lib/measure/measured";
import type { Proven } from "@/lib/market/footprint";
import type { OnPageFacts } from "@/lib/measure/parse";
import type { GeneratedText } from "@/lib/presentation/generated";
import type { Verdict } from "@/lib/measure/verdict";
import type { RankedRow, SerpResult } from "@/lib/vendors/dataforseo/types";
import { readPastProtection } from "./challenged";
import type { CanonicalDomain } from "./domain";

export type Tier = "free" | "deep" | "weekly";

/** The tiers a signed-in site's screens count as its pass; a free re-scan carrying the site's id is not one. */
export const SITE_PASS_TIERS = ["weekly", "deep"] as const satisfies readonly Tier[];

/** How a pass ended: the values `scans.stopped_reason` is constrained to. `site_unreadable` is a pass whose first stage could not read the home document,
 *  so nothing after it is attempted and it is never called `complete`. */
export type StoppedReason = "complete" | "time_ceiling" | "spend_ceiling" | "site_unreadable" | "failed";

/** The one blob version this build writes; an unknown version throws, since `null` would read as "no report". */
export const REPORT_VERSION = 15;

/** One cell of the AI-answers matrix: one question, one measured SERP (`matrix.ts` owns it). `unmeasured` lowers the denominator and is never a place the customer was ignored. */
export type AnswerCell =
  | {
      kind: "answered";
      citedDomains: readonly string[];
      namesCustomer: boolean;
      /** The site's own pages this answer cited, which a page's verdict reads before crediting it. Absent where the addresses were not read
       *  (older cells): absent is not empty and decides nothing. */
      ownUrls?: readonly string[];
      /** The answer names the site (`classifyReferences`' mention, from its text or a cited address elsewhere). Absent where it does not, and on older cells. */
      named?: true;
    }
  | { kind: "no_answer" }
  | {
      kind: "unmeasured";
      reason: "undeterminable" | "not_attempted";
      /** What the engine last said, where heard: a vendor failure's kind, never a message. Optional: "Retry this part" and the engine column read it
       *  to say why a column is blank rather than drawing a miss. */
      because?: string;
    };

/** Re-exported so a screen or fixture can name the type without a runtime edge into the market leaf: `_fixture/states.ts` is reachable from
 *  middleware, and importing `matrix.ts` there pulls `node:net` into the Edge bundle and fails the build. */
export type { EngineCell } from "@/lib/market/questions/matrix";

/** One question as the screen stores it: the number the list shows, the wording behind `GeneratedText` (reached only through `renderQuestion`),
 *  and the search it was phrased from. The projection of `questions`, not a second home. No volume: a field that does not exist cannot be rendered. */
export interface StoredQuestion {
  /** 1-based, the number the list shows beside the question. */
  n: number;
  wording: GeneratedText;
  /** The search this question was derived from. */
  search: string;
}

/** BUILD §4.1 module 2, left card: `AiAnswersCard` plus the measurement date the source chip shows. */
export interface AiAnswersSection {
  /** n — the denominator: searches whose AI answer could be read at all. */
  measuredSearches: number;
  /** m of n — searches an AI answer actually appeared on. */
  answeredSearches: number;
  /** Counted over m, never over n. */
  customerCitations: number;
  measuredAt: Date;
  /** The customer's own domain, so the matrix can label its own row. */
  ownDomain: string;
  /** Rival rows of the dot matrix, in the order the presence card orders
   *  them; one cell per row per question. */
  rivals: readonly { domain: string; cells: readonly AnswerCell[] }[];
  /** One row per question. `cell` is the AI-Overview column the card renders; `engines` is §6.2's three columns with that cell first. */
  rows: readonly { question: StoredQuestion; cell: AnswerCell; engines: readonly EngineCell[] }[];
  /** Which AI answers this card could see, a state the disclosure renders: the free twelve count Google's actual AI answers (`async_included`);
   *  a market correction buys none within the 12¢ cap, so its card counts only what Google had cached (`cached_only`). */
  coverage: "async_included" | "cached_only";
  /** When the answers on this card were bought where this pass did not buy them (a re-scan answered from `fetches` inside §6.4's window),
   *  carried from the ledger row through the SERP and card. The oldest such date, so the card never claims an answer is fresher than it is;
   *  `null` where every answer was this pass's, or the report predates it. Not `coverage`: that says which answers it could see. */
  reusedFrom: string | null;
}

/** The page questions, beside the twelve and never inside them: `aiAnswers` is what the cards and counts are over, so a page question there
 *  would move a published score because the product wrote a page. The score's AI Presence reads each row's `cell` beside the twelve's on purpose.
 *  `null` where the pass asked none (free and onboarding passes, no live page, older reports); never an empty section. */
export interface PageQuestionsSection {
  measuredAt: Date;
  /** The site's own registrable domain, so a row is read for a mention without deciding what "the site" is twice. */
  ownDomain: string;
  /** How many questions this pass tracked in all, stored so a screen states the number the pass obeyed even after the cap changes. */
  tracked: number;
  /** `TRACKED_QUESTIONS_MAX` as this pass read it, for the same reason. */
  cap: number;
  rows: readonly PageQuestionRow[];
  /** The pages whose question left the set this week: a page's verdict reads it, and it says which week a retired question stopped. */
  retired: readonly RetiredPageQuestion[];
  /** The re-score read this section's stored answers for rivals: it reads none again, filled or not. Absent where it has not. */
  rivalsRead?: true;
}

/** One published page's own question as this pass asked it, shaped like the AI-answers row so one reader draws both. */
export interface PageQuestionRow {
  /** The publication this question belongs to: its identity across weeks, and what a page's verdict is keyed by. */
  publicationId: string;
  /** Where the page is, as it was live this week. */
  liveUrl: string;
  /** Numbered on from the twelve (13, 14, …): the screen draws one list of tracked questions. */
  question: StoredQuestion;
  cell: AnswerCell;
  engines: readonly EngineCell[];
  /** The organic rows of the Google result bought for this question, to the depth bought, which the page's verdict reads its place from.
   *  `null` where unreadable this week; absent on older rows. */
  organic?: readonly { url: string; position: number; title?: string }[] | null;
  /** How deep `organic` was bought; absent on a row bought ten deep. */
  depth?: number;
}

export interface RetiredPageQuestion {
  publicationId: string;
  liveUrl: string;
  /** The question as asked, in plain text: read to say which question stopped, never rendered as a question to a customer. */
  question: string;
  /** How many weekly passes asked it and heard nothing: the number that reached `PAGE_QUESTION_RETIRE_WEEKS`. */
  weeksWithoutMention: number;
}

/** BUILD §4.1 module 2, right card: `PresenceCard` re-exported, not re-declared. It has no member for rival size, revenue, traffic value,
 *  funding, headcount, projected return, severity or market total: the card's honesty bound is having nowhere to put a violation. */
export type PresenceSection = PresenceCard;

/** BUILD §4.1 module 3's count that is not on the verdict; blocked readers is `Verdict.blockedReaders`, one measurement, one home. */
export interface SupplySection {
  missingPages: Measured<number>;
}

/** BUILD §4.1 module 5: page 1 of N, offered for an address. `title` is model text, reached through `renderGenerated`. */
export interface FreePageSection {
  opportunityId: string;
  title: GeneratedText;
  slug: GeneratedText;
  /** The search the page targets and its monthly volume: the page's own target, not a per-question volume. */
  target: { keyword: string; volume: number };
  beats: string | null; // the rival this page is written to overtake, where there is one
  /** The opportunity type, rendered as written by the copy key for it. */
  format: string;
  totalPages: number; // how many pages the scan found in total: "page 1 of {N}"
  built?: readonly { heading: string; from: readonly string[] }[]; // each H2 of the written page and the urls it was written from
  counts?: { pagesRead: number }; // stored when written; a page written before has none
}

/** What `GET /scan/{domain}` renders. One date governs the whole blob:
 *  `verdict.measuredAt` — every figure under it is that scan's. */
export interface StoredReport {
  version: number; // the blob is versioned; readers branch on nothing else
  scanId: string;
  /** The one canonical domain key. */
  domain: CanonicalDomain;
  /** The other domain its home page answers at, which is the site too (`ownOf`). Absent where none, `null` where a re-score withdrew it. */
  answersAt?: string | null;
  tier: Tier;
  /** False where `stoppedReason` is a ceiling or a failure. */
  complete: boolean;
  stoppedReason: StoppedReason;
  /** The re-scan control reads this: an offer made once, which does not chain. */
  fromIncompleteRescan: boolean;

  verdict: Verdict;
  /** Which answer readers the home document's access rules block, in the pinned list's order (training crawlers are not in it).
   *  Typed from `AI_READER_AGENTS`, so a new agent needs no edit here. `Verdict.blockedReaders` is their count. */
  blockedAgents: readonly (typeof AI_READER_AGENTS)[number][];
  aiAnswers: AiAnswersSection | null;
  /** The page questions, beside the twelve. `null` where none were asked, never an empty section; the score reads `aiAnswers`, not this. */
  pageQuestions: PageQuestionsSection | null;
  presence: PresenceSection | null;
  supply: SupplySection;
  freePage: FreePageSection | null;

  // ── The record: what the pass measured, not what the screen renders ────
  // Read by the correction, a deep pass's reuse of a fresh free scan (§6.4), and anyone reproducing a report.

  /** §6.7 steps 1–2: the profile, the measured market and its size, which fail together, so one `Measured` wraps the set. */
  market: Measured<MarketSet>;
  /** The twelve, with the selected search each was phrased from: the measurement the opportunity ranking and the paid pass's frozen set read.
   *  `aiAnswers.rows[].question` is its projection, not a second home. */
  questions: Measured<Question[]>;
  /** The bought top-tens, one per question, in question order. Every card above was counted over exactly these. */
  serps: readonly Measured<SerpResult>[];
  rivals: Measured<RivalCandidate[]>;
  /** §6.6's sizing, one entry per rival sized, read only by §7's winnability through `rankedCountsFromSizes`.
   *  `unmeasured`, never `[]`, where not sized: an empty array would say we sized the rivals and there are none. */
  rivalSizes: Measured<RivalSize[]>;
  /** The customer's own ranked count from this pass (rows, not the 0–100 sub-measure): §6.6 bands rivals against it and §7's bars are
   *  `max(500, 5× it)` and `max(100, 2× it)`. Capped by the rows bought, which understates it and so tightens both bars. */
  ownRanked: Measured<number>;
  /** The rows `ownRanked` counts: each search the customer ranks for, its position and url, bought once. Improve reads its update candidates here.
   *  Empty where the call failed, and on reports before it was kept. */
  ownRankedRows: readonly RankedRow[];
  /** The biggest search the site has proven this pass (§0 *Footprint*), never below the last; absent on an older report, read as 0. */
  proven?: Proven | null;
  /** §6.6's platform partition — the "sources" half. Stored, not rendered in MVP. */
  sources: readonly string[];
  onPage: Measured<OnPageFacts>;
  robots: Measured<AccessRules>;
  /** SPEC §9's nine technical-issue checks over the crawled pages. `null` only on a report older than the checks; a pass that ran them carries reasons. */
  siteIssues: SiteIssuesSection | null;
  /** §6.7 step 5. Unwrapped: it already carries its own failure arm, and a wrapper would give consumers two `unknown`s. */
  coherence: CoherenceVerdict;
  /** The correction state, stored on the scan row too. */
  correctionState: CorrectionState;
  /** The category this pass measured under: the confirmed one it was handed (`readSiteCategory`, or the correction's), or `null` where it seeded from the profile.
   *  Stored, not derived, because `categoryOf(market)` is the inferred category; the pending-change comparison (`measuredAnswers`) reads only this.
   *  `null` on older reports, which claims nothing. */
  measuredCategory: string | null;
  /** The market's buyer prompts a deep pass asked AI Mode beside the twelve, with cited domains and the start of the text: the evidence its rivals
   *  are concluded from. Absent where none were asked; the score and cards never read it. */
  marketPrompts?: readonly MarketPromptAnswer[];
  /** The tracked buyer prompts a weekly pass asked and what each answer said: the source of the mention rate, share of voice and *your pages cited*. */
  prompts?: PromptsSection;
  /** The country and language this pass measured in, where not the United States and English or where the site said something unmeasured.
   *  `fellBack` is that something, which the report says in one line. Absent where measured in the United States, in English, with nothing fallen back. */
  locale?: ReportLocale;
  /** The city a local business's home page structured data states, which setup fills its question with. Absent where none. */
  statedPlace?: { name: string; region?: string };
  /** `search` where the market, questions and AI answers were read from the site's appearance in search because bot protection kept the reader off.
   *  The report says so in one line. */
  marketFrom?: "search";
  /** A free pass stored this report with chosen searches unread, and `scan/finish-reads` is reading them: how many and since when; its write nulls it. */
  finishingReads?: { searches: number; since: Date } | null;
  /** True where a cap or ceiling refused a paid call of the pass, so its late reads never make it `done`. Absent on a report stored before it was kept. */
  capRefused?: boolean;
  /** Where the re-score rewrote this report with the current code: when, at which commit, and the columns as first stored, so it can be undone. */
  rescoredAt?: Date;
  rescoredBy?: string;
  previous?: unknown;
  previousColumns?: unknown;
}

export interface ReportLocale extends Locale {
  fellBack?: { country: string | null; language: string | null };
  /** The other markets the site's home page declares, as BCP-47 tags
   *  without the measured one (`marketsServed`). Absent where it declares
   *  none, and on every report read before it was counted. */
  alsoServes?: readonly string[];
  /** Which evidence named the town a free scan measured in (`PLACE_FROM`). Absent where none, or a paid pass settled the place. */
  placeFrom?: "address" | "area_served" | "address_text" | "page_text";
  /** `default` where the pass read neither the home page nor a country in the address, so it measured in the default, guessed. */
  basis?: "default";
  /** On a guessed pass, the other supported country the site's own Google
   *  listing reads as (`listingLocaleOf`). */
  listingReads?: Country;
}

/** How many searches the report says it is still reading at `now`, or `null`: no marker, or one older than the line's window,
 *  since a job that never ran is not a promise kept for ever. */
export function stillReading(report: Pick<StoredReport, "finishingReads">, now: Date): number | null {
  const marker = report.finishingReads;
  if (marker === undefined || marker === null) return null;
  const since = new Date(marker.since).getTime();
  if (!(now.getTime() - since < TIMING.finishReadsNoticeS * 1000)) return null;
  return marker.searches;
}

export const localeOfReport: (report: Pick<StoredReport, "locale">) => Locale = measuredLocale;

/** The engines a tracked prompt is asked on. */
export type PromptEngine = (typeof PROMPT_ENGINES)[number];

/** One answer to one tracked prompt as read: whether it named or linked the site, which of its pages it cited and which rivals it named.
 *  Never the prose, never a position. */
export interface PromptAnswer {
  promptId: string;
  engine: PromptEngine;
  /** 1-based: which of the week's asks of this prompt on this engine. */
  run: number;
  named: boolean;
  linked: boolean;
  ownUrls: readonly string[];
  rivals: readonly string[];
  /** The cited addresses that hold "alternative": buyers asking it were shown a rival's alternatives. Absent where none, and on older answers. */
  alternatives?: readonly string[];
  /** The pages it cited on other sites, their homes left out. Absent where none, and on an answer no pass or re-score has read since. */
  cited?: readonly string[];
  /** The prices, counts and countries it gave the business, each with the few words around it. Absent where none, and on older answers. */
  states?: readonly AnswerStatement[];
  /** The name it gave may be another business's, so it is not counted. Absent where not, and on older answers. */
  possiblyOther?: true;
}

/** One weekly pass's tracked prompts. */
export interface PromptsSection {
  /** The name the answers were read for. */
  siteName: string;
  /** The set as this pass asked it. */
  asked: readonly { id: string; kind: PromptKind; text: string; question?: string; wider?: true }[];
  /** How many asks the set is: prompts × engines × runs. */
  asks: number;
  /** The asks that answered. One that did not is absent, so it leaves the rate's denominator and is never a miss. */
  answers: readonly PromptAnswer[];
  /** When the set asked was rebuilt whole; a week with another mark asked another set, and the rolling rate leaves it out. */
  restartedAt?: string;
}

/** What one pass checked: the searches it read a result page for, and the tracked questions it put to AI (`questionsAsked`). */
export function askedOf(report: Pick<StoredReport, "serps" | "prompts" | "pageQuestions">): { searches: number; questions: number | null } {
  return {
    searches: report.serps.filter((serp) => serp.kind !== "unmeasured").length,
    questions: questionsAsked(report),
  };
}

/** One buyer prompt as its AI answer read. */
export interface MarketPromptAnswer {
  prompt: string;
  citedDomains: readonly string[];
  namesSite: boolean;
  /** The start of the answer's text: it names products it does not link. */
  excerpt: string;
}

// ── Reading a stored blob ─────────────────────────────────────────────────

/** A strict ISO-8601 instant, exactly as `Date.prototype.toJSON` writes
 *  one. Narrow on purpose: a customer's own keyword or heading cannot
 *  match it by accident. */
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

/** Rebuilds a parsed `jsonb` value with every ISO instant back as a
 *  `Date` — `measuredAt` and every `Measured.at` under it. Total: it never
 *  throws and never drops a key. */
function reviveDates(value: unknown): unknown {
  if (typeof value === "string") {
    return ISO_INSTANT.test(value) ? new Date(value) : value;
  }
  if (Array.isArray(value)) return value.map(reviveDates);
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [key, member] of Object.entries(value as Record<string, unknown>)) {
      out[key] = reviveDates(member);
    }
    return out;
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The version guard. Throws on a blob this build cannot read, and names the on-disk version and this build's, which are the whole diagnosis.
 *  An older build throws on a newer blob, so production rolls forward only. */
export function readStoredReport(blob: unknown): StoredReport {
  if (!isRecord(blob)) {
    throw new Error("readCurrentReport: the stored report is not an object");
  }
  if (blob.version !== REPORT_VERSION) {
    throw new Error(
      `readCurrentReport: stored report version ${String(blob.version)} is not readable by this build (expected ${REPORT_VERSION})`
    );
  }
  return reviveDates(blob) as StoredReport;
}

/** The stored report, or `null` where none is stored or an older version wrote it, so a page says there is no report instead of failing.
 *  Any other blob this build cannot read still throws: a newer one is there, and `null` would take it off its address. */
export function reportOrNone(blob: unknown): StoredReport | null {
  if (blob === null || blob === undefined) return null;
  if (isRecord(blob) && typeof blob.version === "number" && blob.version < REPORT_VERSION) return null;
  return readStoredReport(blob);
}

/** One `scans` row, the domain's public one or one scan's by id; `columns` may name paths inside the blob. */
export async function oneScan<T>(columns: string, by: "domain" | "id", value: string): Promise<T | undefined> {
  const { dbAdmin } = await import("@/lib/db");
  const query = dbAdmin().from("scans").select(columns).eq(by, value);
  const { data, error } = await (by === "domain" ? query.eq("tier", "free").is("is_current", true) : query).limit(1);
  if (error) throw new Error(`${by === "domain" ? "readCurrentReport" : "readScanReport"}: ${error.message}`);
  return (data as T[] | null)?.[0];
}

/** A site's newest finished pass that holds a report, by site id, so another account's pass on the same website is never read; `domain` narrows it to one address. */
export async function siteScan<T>(columns: string, siteId: string, domain?: string): Promise<T | undefined> {
  const { dbAdmin } = await import("@/lib/db");
  const own = dbAdmin().from("scans").select(columns).eq("site_id", siteId).in("status", ["done", "degraded"]).not("report", "is", null);
  const { data, error } = await (domain === undefined ? own : own.eq("domain", domain)).order("created_at", { ascending: false }).limit(1);
  if (error) throw new Error(`siteScan: ${error.message}`);
  return (data as T[] | null)?.[0];
}

/** What the app and the jobs read: the site's own newest report of its address, or before its first pass the public one. */
export async function readSiteReport(a: { siteId: string; domain: string }): Promise<StoredReport | null> {
  const row = await siteScan<{ report: unknown }>("report", a.siteId, a.domain);
  if (row === undefined) return readCurrentReport(a.domain);
  const report = reportOrNone(row.report);
  return report === null ? null : readPastProtection(report);
}

/** The domain's one public report, its newest finished free scan, or `null`: a customer's paid scan is read through `readSiteReport` alone. */
export async function readCurrentReport(domain: string): Promise<StoredReport | null> {
  const row = await oneScan<{ report: unknown; correction_state: CorrectionState }>("report, correction_state", "domain", domain);
  const report = reportOrNone(row?.report);
  if (!row || report === null) return null;
  // Bot-protection pages read as unmeasured. The correction's state is the row's: it moves after the blob, which keeps the state it was stored with.
  return readPastProtection({ ...report, correctionState: row.correction_state });
}

/** One scan's own stored report by id, or `null`, for a step after the pass that stored it; not the current report, which a later pass may have replaced. */
export async function readScanReport(scanId: string): Promise<StoredReport | null> {
  const row = await oneScan<{ report: unknown }>("report", "id", scanId);
  return reportOrNone(row?.report);
}
