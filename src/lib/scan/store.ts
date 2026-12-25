// BUILD §4.1, §6.5: the composition that omits no section, and the one transaction that flips the current-report pointer.
// `assembleReport` is pure and total: one required member per section, so a missing section is a compile error. It computes and re-shapes nothing,
// deriving only `complete` and `version`, and reads no clock: the report's one date is the caller's `verdict.measuredAt`.
// `storeCurrentReport` writes the row and flips the pointer in one transaction (`store_current_report`), since the partial unique index forces
// two statements that cannot be two PostgREST round trips. A pass that `failed`, read nothing or was paid never sets `is_current` nor clears the previous one: it is the public report.
// Every change to `scans.status` or `scans.report` on a standing row is written here: `setScanStatus`, `writeReport`, and the two
// functions that move both in one transaction (`store_current_report`, `rescore_scan`).
import { dbAdmin, type Database, type Json } from "@/lib/db";
import type { CoherenceVerdict } from "@/lib/market/coherence/check";
import type { CorrectionState } from "@/lib/market/coherence/state";
import type { MarketSet } from "@/lib/market/questions/market-set";
import type { Question } from "@/lib/market/questions/phrase";
import type { RivalCandidate } from "@/lib/market/rivals/derive";
import type { RivalSize } from "@/lib/market/rivals/size";
import type { Measured } from "@/lib/measure/measured";
import type { OnPageFacts } from "@/lib/measure/parse";
import type { Drivers } from "@/lib/measure/score";
import type { Verdict } from "@/lib/measure/verdict";
import type { AccessRules } from "@/lib/egress/types";
import type { SiteIssuesSection } from "@/lib/site-issues/types";
import type { RankedRow, SerpResult } from "@/lib/vendors/dataforseo/types";
import type { CanonicalDomain } from "./domain";
import type { AI_READER_AGENTS } from "@/lib/config/constants";
import { checked } from "./fetch-facts";
import { challengedHomesOrThrow, unreadByProtection } from "./challenged";
import { oneScan, readStoredReport, REPORT_VERSION } from "./report";
import { invalidateReport } from "./report-cache";
import type { ScanWrite } from "./rescore-port";
import { withoutRawRules } from "./sections";
import { shownScore } from "./shown-score";
import type {
  AiAnswersSection,
  PageQuestionsSection,
  FreePageSection,
  MarketPromptAnswer,
  PromptsSection,
  PresenceSection,
  StoppedReason,
  StoredReport,
  SupplySection,
  Tier,
} from "./report";

/** One required member per section: an unmeasurable section is present with its `Measured` arms saying so, since an absent key and `not_attempted`
 *  read the same; required makes that a compile error, not a convention. */
export interface ReportSections {
  scanId: string;
  domain: CanonicalDomain;
  tier: Tier;
  stoppedReason: StoppedReason;
  fromIncompleteRescan: boolean;
  /** The one date governing the whole blob, `verdict.measuredAt`; there is no second, so they cannot drift. */
  verdict: Verdict;
  blockedAgents: readonly (typeof AI_READER_AGENTS)[number][];
  aiAnswers: AiAnswersSection | null;
  /** The page questions, or `null` on a pass that asked none: required, since a missing key would mean "nobody handed this over". */
  pageQuestions: PageQuestionsSection | null;
  presence: PresenceSection | null;
  supply: SupplySection;
  freePage: FreePageSection | null;
  market: Measured<MarketSet>;
  questions: Measured<Question[]>;
  serps: readonly Measured<SerpResult>[];
  rivals: Measured<RivalCandidate[]>;
  rivalSizes: Measured<RivalSize[]>;
  ownRanked: Measured<number>;
  ownRankedRows: readonly RankedRow[];
  sources: readonly string[];
  onPage: Measured<OnPageFacts>;
  robots: Measured<AccessRules>;
  siteIssues: SiteIssuesSection | null;
  coherence: CoherenceVerdict;
  correctionState: CorrectionState;
  /** The category the pass was handed, or `null` where it seeded from the profile. */
  measuredCategory: string | null;
  /** The buyer prompts a pass asked, empty where none; the blob omits the member then. */
  marketPrompts: readonly MarketPromptAnswer[];
  /** The tracked prompts a weekly pass asked, `null` where none; the blob omits the member then. */
  prompts: PromptsSection | null;
}

/** Pure and total: a copy plus the two derived fields. No arithmetic, no
 *  clock, no I/O, and every section in the result is the very value it was
 *  handed. */
export function assembleReport(s: ReportSections): StoredReport {
  return {
    version: REPORT_VERSION,
    scanId: s.scanId,
    domain: s.domain,
    tier: s.tier,
    complete: s.stoppedReason === "complete",
    stoppedReason: s.stoppedReason,
    fromIncompleteRescan: s.fromIncompleteRescan,
    verdict: s.verdict,
    blockedAgents: s.blockedAgents,
    aiAnswers: s.aiAnswers,
    pageQuestions: s.pageQuestions,
    presence: s.presence,
    supply: s.supply,
    freePage: s.freePage,
    market: s.market,
    questions: s.questions,
    serps: s.serps,
    rivals: s.rivals,
    rivalSizes: s.rivalSizes,
    ownRanked: s.ownRanked,
    ownRankedRows: s.ownRankedRows,
    sources: s.sources,
    onPage: s.onPage,
    robots: s.robots,
    siteIssues: s.siteIssues,
    coherence: s.coherence,
    correctionState: s.correctionState,
    measuredCategory: s.measuredCategory,
    ...(s.marketPrompts.length === 0 ? {} : { marketPrompts: s.marketPrompts }),
    ...(s.prompts === null ? {} : { prompts: s.prompts }),
  };
}

export type ScanStatus = "done" | "degraded" | "failed";
type RowStatus = "running" | ScanStatus;
type ScanUpdate = Database["public"]["Tables"]["scans"]["Update"];

/** Moves one row to `to` only while it stands at `from`, with the columns that change beside it, and answers whether it moved:
 *  a writer that comes late finds the row already ended and changes nothing. */
export async function setScanStatus(
  scanId: string,
  from: RowStatus | readonly RowStatus[],
  to: RowStatus,
  beside: { created_at?: string; finished_at?: string; stopped_reason?: StoppedReason } = {}
): Promise<boolean> {
  const row = dbAdmin().from("scans").update({ status: to, ...beside }).eq("id", scanId);
  const { data, error } = await (typeof from === "string" ? row.eq("status", from) : row.in("status", from)).select("id");
  if (error) throw new Error(`setScanStatus: could not move ${scanId} to ${to}: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Rewrites one stored report, only while the row holds the re-score this copy was read from; `false` where a re-score landed since. */
export async function writeReport(scanId: string, report: Record<string, unknown>): Promise<boolean> {
  const row = dbAdmin().from("scans").update({ report: report as ScanUpdate["report"] }).eq("id", scanId);
  const read = report.rescoredAt;
  const { data, error } = await (typeof read === "string" ? row.eq("report->>rescoredAt", read) : row.is("report->>rescoredAt", null)).select("id");
  if (error) throw new Error(`writeReport: could not rewrite ${scanId}: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Stores the domain's public report as it reads now, before the page reads that could change it are erased. The score and the drivers
 *  a re-score starts from move with it. Throws where the reads or the row cannot be reached. */
export async function storePublicReportAsRead(domain: string): Promise<void> {
  const row = await oneScan<{ id: string; report: unknown; drivers: Json }>("id, report, drivers", "domain", domain);
  if (row === undefined) return;
  let report: StoredReport;
  try {
    report = readStoredReport(row.report);
  } catch {
    // A report this build cannot read is shown to nobody.
    return;
  }
  if (report.onPage.kind === "unmeasured" || !(await challengedHomesOrThrow([{ domain, at: report.onPage.at }])).has(domain)) return;
  const unread = unreadByProtection(report);
  const { foundations, answerability } = unread.verdict.factors;
  const drivers = row.drivers === null ? null : { ...(row.drivers as object), foundations, answerability };
  const { error } = await dbAdmin()
    .from("scans")
    .update({ report: unread as unknown as Json, score: shownScore(unread), drivers: drivers as unknown as Json })
    .eq("id", row.id);
  if (error) throw new Error(`storePublicReportAsRead: could not write ${row.id}: ${error.message}`);
}

/** Rewrites a stored report without its raw robots rules, under the checksum it was read with; its new checksum, or `null` where the report changed since. */
async function dropRawRules(client: ReturnType<typeof dbAdmin>, w: ScanWrite): Promise<string | null> {
  const [row] = checked(await client.from("scans").select("report").eq("id", w.id)) ?? [];
  if (row === undefined) return null;
  const report = withoutRawRules(row.report as Record<string, unknown>) as Json;
  return checked(await client.from("scans").update({ report }).eq("id", w.id).eq("report_md5", w.md5).select("report_md5"))?.[0]?.report_md5 ?? null;
}

/** The re-score's write, through the run's own client: `false` where the report changed after it was read. */
export async function writeRescored(client: ReturnType<typeof dbAdmin>, w: ScanWrite): Promise<boolean> {
  const md5 = w.rawRules === true ? await dropRawRules(client, w) : w.md5;
  if (md5 === null) return false;
  const ok = checked(
    await client.rpc("rescore_scan", {
      p_id: w.id,
      p_md5: md5,
      p_changes: w.changes.map((c) => ({ path: c.path.map(String), value: c.value as Json })),
      // A null score is stored as null; the generated argument types leave null out.
      p_score: w.score as number,
      p_status: w.status,
      p_drivers: w.drivers as unknown as Json,
      p_at: w.at,
      p_by: w.by,
    })
  );
  return ok === true;
}

/** Total over `stoppedReason` × `degraded`, with no arm that swallows a
 *  fourth case: a failure is `failed` whatever else was true; a pass that
 *  a ceiling stopped, or that the cap made skip work, is `degraded`;
 *  everything else is `done`. */
export function statusOf(a: { stoppedReason: StoppedReason; degraded: boolean }): ScanStatus {
  if (a.stoppedReason === "failed") return "failed";
  if (a.degraded || a.stoppedReason !== "complete") return "degraded";
  return "done";
}

/**
 * Writes the scan row and moves the current-report pointer in one
 * transaction, and returns the status the pipeline reports.
 *
 * The flip is the commit point. A report whose pass `failed` or read nothing
 * is still written — the row records what happened — but stored `failed` and
 * never current, so the previous report and its date stay where they were.
 */
export async function storeCurrentReport(a: {
  report: StoredReport;
  siteId?: string;
  supersedesScanId?: string;
  /** The four measured quantities the score was composed from. Stored on
   *  the row, never in the blob and never on a surface. */
  drivers: Drivers;
  /** The cost seam's own `degraded()`, carried and not recomputed. */
  degraded: boolean;
  /** The caller's own verdict that the pass measured nothing it can stand on. */
  failed?: true;
  costCents: number;
}): Promise<{ scanId: string; status: ScanStatus }> {
  // A home page never attempted means a cap or a stop came first and nothing was read; one the site refused is a finding and stays.
  const readNothing = a.report.onPage.kind === "unmeasured" && a.report.onPage.reason === "not_attempted";
  const status = a.failed === true || readNothing ? "failed" : statusOf({ stoppedReason: a.report.stoppedReason, degraded: a.degraded });

  const { error } = await dbAdmin().rpc("store_current_report", {
    p_scan_id: a.report.scanId,
    p_domain: a.report.domain,
    // The function takes null for these three; the generated argument types leave null out.
    p_site_id: (a.siteId ?? null) as string,
    p_tier: a.report.tier,
    p_status: status,
    p_score: shownScore(a.report) as number,
    p_drivers: a.drivers as unknown as Json,
    p_report: a.report as unknown as Json,
    // The figure the seam settled, not rounded to a cent: `cost_cents` is `numeric(12,4)`.
    p_cost_cents: a.costCents,
    p_stopped_reason: a.report.stoppedReason,
    p_correction_state: a.report.correctionState,
    p_supersedes_scan_id: (a.supersedesScanId ?? null) as string,
    p_make_current: a.report.tier === "free" && status !== "failed",
  });
  if (error) throw new Error(`storeCurrentReport: ${error.message}`);

  logStore({ scanId: a.report.scanId, status, stoppedReason: a.report.stoppedReason });
  invalidateReport(a.report.domain);
  return { scanId: a.report.scanId, status };
}

function logStore(fields: { scanId: string; status: ScanStatus; stoppedReason: StoppedReason }): void {
  console.log(JSON.stringify({ event: "report_stored", ...fields }));
}
