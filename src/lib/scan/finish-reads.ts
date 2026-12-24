// A free pass that ends with chosen searches unread (`not_attempted` or `undeterminable`) stores `finishingReads` and sends `scan/finish-reads`.
// That job reads only those searches, once, with the pass's own query, locale and settings, cache first, on the pass's own ledger under the 12¢ free cap; no second budget.
// The report is rewritten and re-scored through `rescoreRow`/`rescore_scan`, checksum-guarded, keeping the old one under `report.previous`.
// Stored scans are never read again by this: that would be new DataForSEO spend. Only a report a pass marked is finished.
// A weekly pass's searches, the twelve's and its page questions', whose queued task outlived its ceiling are read the same way after it, from the task its post paid for (`finishLateSerps`).
import { ownOf } from "@/lib/host";
import { CACHE_WINDOWS_D, CAPS, PAID_SERP_FANOUT, TIMING, VENDOR } from "@/lib/config/constants";
import type { CostContext, VendorFailure } from "@/lib/costs";
import { measured, measuredZero, unmeasured, type Measured } from "@/lib/measure/measured";
import type { Locale } from "@/lib/locale/locales";
import { promptSiteName } from "@/lib/market/prompts/names";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import { storedSiteName } from "@/lib/site-profile/site-name";
import { cardsOf, reachOfReport } from "./cards";
import { localeOfReport, readStoredReport, type StoredReport } from "./report";
import { invalidateReport } from "./report-cache";
import { same, type ReportChange } from "./rescore";
import type { StoredRead } from "./home-reads";
import type { ScanWrite, StoredScanRow } from "./rescore-port";
import { rescoreRow } from "./rescore-row";
import { answersSectionOf, sectionMissingOf, withLateSerp } from "./sections";

/** One search the pass chose and did not read: its place among the twelve, or among the page questions. */
export interface UnreadSearch {
  index: number;
  keyword: string;
  /** A page question's, with the depth its result was bought to. */
  page?: { depth: number };
}

/** A paid cell with no settled failure: its task may still be out. */
const stillOwed = (cell: { kind: string; because?: string } | undefined): boolean => cell?.kind === "unmeasured" && (cell.because === undefined || cell.because === "deadline");

/** The searches of a report that were chosen and not read. A search the
 *  vendor answered with nothing is read; on a free report the two arms that say
 *  nobody knows are unread, on a paid one any cell with no settled failure, since a task posted just before the seal leaves its cell as it was. */
export function unreadSearches(report: Pick<StoredReport, "tier" | "questions" | "serps" | "pageQuestions">): UnreadSearch[] {
  const out: UnreadSearch[] = [];
  (report.questions.kind === "unmeasured" ? [] : report.questions.value).forEach((question, index) => {
    const serp = report.serps[index];
    const unread =
      report.tier !== "free"
        ? stillOwed(serp)
        : serp === undefined || (serp.kind === "unmeasured" && (serp.reason === "not_attempted" || serp.reason === "undeterminable"));
    if (unread) out.push({ index, keyword: question.search.keyword });
  });
  if (report.tier !== "free") {
    report.pageQuestions?.rows.forEach((row, index) => {
      if (stillOwed(row.cell)) out.push({ index, keyword: row.question.search, page: { depth: row.depth ?? VENDOR.serpDepth } });
    });
  }
  return out;
}

/** What the free cap still holds after `spentCents`. */
function leftCents(spentCents: number): number {
  return Math.max(0, CAPS.FREE_C - spentCents);
}

/** The marker a free pass stores where it left searches unread and the cap
 *  still holds money to read them with; `null` otherwise, and then nothing is
 *  sent. */
export function finishingOf(
  report: Pick<StoredReport, "tier" | "questions" | "serps" | "pageQuestions">,
  spentCents: number,
  at: Date
): { searches: number; since: Date } | null {
  const searches = unreadSearches(report).length;
  if (report.tier !== "free" || searches === 0 || leftCents(spentCents) <= 0) return null;
  return { searches, since: at };
}

// ── The job ─────────────────────────────────────────────────────────────

/** A `scans` row as this job reads it: the re-score's row, plus what the row
 *  has already spent. */
export interface FinishRow extends StoredScanRow {
  costCents: number | null;
}

export interface FinishStore {
  row(scanId: string): Promise<FinishRow | null>;
  homeReads(domain: string): Promise<readonly StoredRead[]>;
  siteName(domain: string): Promise<string | null>;
  /** The market's rivals an answer is read for; `null` where no market is concluded. */
  rivals(siteId: string): Promise<readonly { name: string; domain: string }[] | null>;
  /** `rescore_scan`: false where the report changed after it was read. */
  writeScan(write: ScanWrite): Promise<boolean>;
}

export interface FinishVendor {
  /** The pass's own ledger: opens on the row's `cost_cents` under the free
   *  cap and adds this spend to it at close. */
  spend<T>(scanId: string, body: (cost: CostContext) => Promise<T>): Promise<T>;
  /** One question's SERP, as the free pass asks it. */
  read(
    cost: CostContext,
    a: { query: string; depth?: number; locale: Locale; domain: string; untilMs: number; onFailure: (failure: VendorFailure) => void }
  ): Promise<Measured<SerpResult>>;
}

export type FinishResult =
  | { finished: true; asked: number; read: number; /** False where no read has settled yet. */ written: boolean }
  | { finished: false; because: "no_report" | "nothing_to_finish" | "unreadable" };

/** A value as `jsonb` holds it: dates as ISO strings. */
function stored<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

/** Reads and writes of a report before a round gives up: a re-score writes each scan once a run, so a second is rare. */
export const WRITE_ATTEMPTS = 3;

/** The members the rewrite may move, compared with the stored report. */
const MEMBERS = ["serps", "verdict", "complete", "onPage", "siteIssues", "rivals", "sources", "presence", "coherence", "aiAnswers"] as const;

/**
 * Reads the searches a free pass left unread, once, and rewrites its report.
 *
 * Idempotent: the marker is the request, and the write that answers it sets
 * the marker to `null` under the checksum read here. A second delivery finds
 * no marker and does nothing; a retried step is served what the first bought
 * from the cache at 0¢. A report that changed under the write is read again and
 * the same reads merged onto it, so nothing paid for is lost or asked twice.
 */
export async function finishReads(
  a: { scanId: string; now: Date; version: string; untilMs?: number },
  store: FinishStore = databaseFinish(),
  vendor: FinishVendor = vendorFinish()
): Promise<FinishResult> {
  const opened = await openReport(a.scanId, store);
  if ("because" in opened) return { finished: false, because: opened.because };
  const { report, row } = opened;

  // 1. The unread searches, read once, with what the cap still holds.
  const unread = unreadSearches(report);
  const at = report.questions.at;
  const cells = new Map<number, Measured<SerpResult>>();
  const pageCells = new Map<number, Measured<SerpResult>>();
  if (unread.length > 0 && (report.tier !== "free" || leftCents(row.costCents ?? CAPS.FREE_C) > 0)) {
    // A free pass measured in its town finishes its reads there too, not in the country.
    const place = report.locale?.place;
    const locale = place === undefined ? localeOfReport(report) : { ...localeOfReport(report), place };
    const untilMs = a.untilMs ?? Date.now() + TIMING.paidPassCeilingS * 1000;
    await vendor.spend(a.scanId, async (cost) => {
      let next = 0;
      const worker = async (): Promise<void> => {
        for (;;) {
          const search = unread[next];
          next += 1;
          if (search === undefined) return;
          // Only a free report's reads buy; a paid one's collect what its posts already paid for.
          if (report.tier === "free" && cost.capHit()) continue;
          const heard: { failure: VendorFailure | null } = { failure: null };
          let cell: Measured<SerpResult>;
          try {
            cell = await vendor.read(cost, {
              query: search.keyword,
              ...(search.page === undefined ? {} : { depth: search.page.depth }),
              locale,
              domain: report.domain,
              untilMs,
              onFailure: (failure) => {
                heard.failure = failure;
              },
            });
          } catch {
            cell = unmeasured("undeterminable", at);
          }
          if (cell.kind === "unmeasured" && heard.failure !== null) {
            cell = unmeasured(cell.reason, cell.at, heard.failure.vendorFailure);
          }
          // A paid cell nothing was posted for keeps what the pass wrote.
          if (report.tier !== "free" && cell.kind === "unmeasured" && heard.failure === null && !("because" in ((search.page === undefined ? report.serps[search.index] : report.pageQuestions?.rows[search.index]?.cell) ?? {}))) continue;
          (search.page === undefined ? cells : pageCells).set(search.index, cell);
        }
      };
      await Promise.all(Array.from({ length: Math.min(PAID_SERP_FANOUT, unread.length) }, () => worker()));
    });
  }

  // A paid report none of whose tasks has settled is left as it was.
  const pending = (cell: Measured<SerpResult>) => cell.kind === "unmeasured" && cell.because === "deadline";
  const all = [...cells.values(), ...pageCells.values()];
  if (!opened.marked && all.every(pending)) return { finished: true, asked: all.length, read: 0, written: false };

  // 2. Merged onto the report as it stands, read again where it changed under the write.
  let held: OpenedReport = opened;
  for (let attempt = 1; ; attempt += 1) {
    const written = await mergeReads(a, held, { cells, pageCells }, store);
    if (written === null) return { finished: false, because: "unreadable" };
    if (written.done) {
      invalidateReport(report.domain);
      const read = all.filter((cell) => cell.kind !== "unmeasured").length;
      console.log(JSON.stringify({ event: "finish_reads", scanId: row.id, tier: report.tier, asked: all.length, read, left: all.filter(pending).length, written: true, measured: written.measured, of: written.of }));
      return { finished: true, asked: all.length, read, written: true };
    }
    if (attempt === WRITE_ATTEMPTS) throw new Error("the report kept changing under the write");
    const again = await openReport(a.scanId, store);
    if ("because" in again) return { finished: false, because: again.because };
    held = again;
  }
}

interface OpenedReport {
  row: FinishRow;
  blob: Record<string, unknown>;
  report: StoredReport;
  /** A free pass's request to finish it. */
  marked: boolean;
}

/** The report as stored now, or why there is nothing to finish on it. */
async function openReport(scanId: string, store: FinishStore): Promise<OpenedReport | Extract<FinishResult, { finished: false }>> {
  const row = await store.row(scanId);
  if (row === null || row.report === null || typeof row.report !== "object") return { finished: false, because: "no_report" };
  const blob = row.report as Record<string, unknown>;
  const marked = blob.finishingReads !== undefined && blob.finishingReads !== null;
  if (!marked && blob.tier === "free") return { finished: false, because: "nothing_to_finish" };
  try {
    const bare = { ...blob };
    for (const key of ["previous", "previousColumns", "rescoredAt", "rescoredBy"]) delete bare[key];
    return { row, blob, report: readStoredReport(bare), marked };
  } catch {
    return { finished: false, because: "unreadable" };
  }
}

/** The report with the new cells in place of the unread ones, scored again and written under its checksum: `done` is false where it changed since it was read, `null` where it cannot be scored. */
async function mergeReads(
  a: { now: Date; version: string },
  { row, blob, report, marked }: OpenedReport,
  { cells, pageCells }: Record<"cells" | "pageCells", ReadonlyMap<number, Measured<SerpResult>>>,
  store: FinishStore
): Promise<{ done: boolean; measured: number; of: number } | null> {
  const at = report.questions.at;
  const merged: Record<string, unknown> = marked ? { ...blob, finishingReads: null } : { ...blob };
  const twelve = report.questions.kind === "unmeasured" ? [] : report.questions.value;
  const serps = twelve.map((_, i) => cells.get(i) ?? report.serps[i] ?? unmeasured<SerpResult>("not_attempted", at));
  merged.serps = stored(serps);
  const siteName = promptSiteName(await store.siteName(report.domain), report.domain);
  const pageChanges: ReportChange[] = [];
  if (report.pageQuestions !== null && pageCells.size > 0) {
    const section = report.pageQuestions;
    const read = { ownDomain: ownOf({ domain: section.ownDomain, answersAt: report.answersAt }), siteName, town: report.locale?.place?.name, rivals: row.siteId === null ? null : await store.rivals(row.siteId) };
    const rows = section.rows.map((held, i) => {
      const cell = pageCells.get(i);
      return cell === undefined ? held : withLateSerp(held, cell, read);
    });
    merged.pageQuestions = stored({ ...section, rows });
    for (const i of pageCells.keys()) pageChanges.push({ path: ["pageQuestions", "rows", i], value: stored(rows[i]) });
  }

  // A pass that stopped before it counted anything stored no cards; they are
  // counted here as its scoring stage would have counted them.
  if (report.presence === null && twelve.length > 0) {
    const cards = cardsOf({
      serps,
      questions: twelve,
      rivalSizes: report.rivalSizes,
      ownDomain: ownOf(report),
      reach: reachOfReport(report),
      siteName,
      town: report.locale?.place?.name,
      coverage: "async_included",
    });
    merged.presence = stored(cards.presence);
    merged.rivals = stored({ kind: "measured", value: cards.rivals, at });
    merged.sources = stored(cards.sources);
    merged.coherence = stored(cards.coherence);
    merged.aiAnswers = stored(
      answersSectionOf({ card: cards.card, questions: report.questions, rivals: cards.rivals, ownDomain: ownOf(report), measuredAt: at })
    );
  }

  // Scored again through the re-score's path, over the merged report.
  const scored = rescoreRow(
    { ...row, report: merged },
    await store.homeReads(report.domain),
    { siteName, answers: [] }
  );
  if (!("result" in scored)) return null;
  const after = scored.result.after;
  // Decided again as `statusOf` decides a pass: reads that were only still out no longer degrade it; a cap's refusal, or one not kept, still does.
  const done = scored.result.status === "degraded" && blob.capRefused === false && report.stoppedReason === "complete" && !sectionMissingOf({ ...report, ...after, serps });

  const changes: ReportChange[] = marked ? [{ path: ["finishingReads"], value: null }, ...pageChanges] : pageChanges;
  for (const key of MEMBERS) {
    const now = key === "serps" ? merged.serps : stored(after[key]);
    if (!same(blob[key], now)) changes.push({ path: [key], value: now });
  }

  const written = await store.writeScan({
    id: row.id,
    md5: row.md5,
    changes,
    score: scored.result.score,
    status: done ? "done" : scored.result.status,
    drivers: scored.result.drivers,
    at: a.now.toISOString(),
    by: `finish-reads@${a.version}`,
  });
  return { done: written, measured: serps.filter((serp) => serp.kind !== "unmeasured").length, of: serps.length };
}

// ── The database and the vendor ─────────────────────────────────────────

/** The database, imported at the call: a job reaches this module. */
export function databaseFinish(): FinishStore {
  async function client() {
    const { dbAdmin } = await import("@/lib/db");
    return dbAdmin();
  }
  return {
    async row(scanId) {
      const { data, error } = await (await client())
        .from("scans")
        .select("id, domain, created_at, status, score, drivers, report, report_md5, site_id, is_current, cost_cents, free_page_state")
        .eq("id", scanId)
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const s = data?.[0];
      if (s === undefined) return null;
      const spent = Number(s.cost_cents);
      return {
        id: s.id,
        domain: s.domain,
        createdAt: s.created_at,
        status: s.status as FinishRow["status"],
        score: s.score,
        drivers: s.drivers,
        md5: s.report_md5!,
        report: s.report,
        siteId: s.site_id,
        isCurrent: s.is_current === true,
        freePageState: s.free_page_state,
        // An unreadable total is the whole cap spent.
        costCents: s.cost_cents === null || !Number.isFinite(spent) ? null : spent,
      };
    },
    homeReads: (domain) => databaseRescoreReads(domain),
    async siteName(domain) {
      const { data, error } = await (await client())
        .from("site_profiles")
        .select("domain, site_name, home_title:inventory->0->>title")
        .eq("domain", domain)
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const row = data?.[0];
      // Read by the name rule, so a placeholder, a protection's page or a call to action is never the name an answer is read for.
      return row === undefined ? null : storedSiteName(row, row.home_title);
    },
    async rivals(siteId) {
      const { readSiteMarket } = await import("@/lib/market/infer/stored");
      // Unreadable leaves the rivals unread, as in the pass; never none.
      return readSiteMarket(siteId).then((site) => site?.stored.current?.rivals ?? null, () => null);
    },
    async writeScan(w) {
      const { databaseRescore } = await import("./rescore-db");
      return databaseRescore().writeScan(w);
    },
  };
}

async function databaseRescoreReads(domain: string): Promise<readonly StoredRead[]> {
  const { databaseRescore } = await import("./rescore-db");
  return databaseRescore().homeReads(domain);
}

/** The free pass's own ledger and its own SERP read: the same query, locale,
 *  queue, AI Overview and cache window as `askTheTwelve`. The one bound that
 *  differs is the request's: nobody is waiting, so a read gets a paid pass's
 *  `paidSerpAbortMs` rather than the 10 s that timed it out. */
export function vendorFinish(): FinishVendor {
  return {
    async spend(scanId, body) {
      const { withStoredPassSpend } = await import("./ceilings");
      return withStoredPassSpend({ scanId, cap: "FREE" }, body);
    },
    async read(cost, a) {
      const { serpOrganic } = await import("@/lib/vendors/dataforseo/serp");
      return serpOrganic(cost, {
        query: a.query,
        locale: a.locale,
        mode: "std",
        // eslint-disable-next-line local/serp-normal-queue -- the free report's unread searches, finished while its visitor waits.
        priority: "high",
        pollMs: VENDOR.waitedQueuePollIntervalS * 1000,
        loadAsyncAiOverview: true,
        scope: { domain: a.domain },
        freshnessDays: CACHE_WINDOWS_D.serp,
        abortMs: VENDOR.paidSerpAbortMs,
        untilMs: a.untilMs,
        onFailure: a.onFailure,
      });
    },
  };
}

/** A ledger row of one of the pass's Google reads: its key and what it holds, a stored answer or the task still out. */
interface HeldSerp {
  id: string;
  cache_key: string;
  payload: unknown;
}

/** A paid pass's reads from the tasks its posts paid for, at 0¢: nothing is posted, so a read that settles late is used and never bought twice. */
export function lateVendor(scanId: string): FinishVendor {
  let rows: Promise<HeldSerp[]> | null = null;
  const held = async (): Promise<HeldSerp[]> => {
    const [{ dbAdmin }, { SERP_SOURCE }] = await Promise.all([import("@/lib/db"), import("@/lib/vendors/dataforseo/serp")]);
    const { data, error } = await dbAdmin().from("fetches").select("id, cache_key, payload").eq("scan_id", scanId).eq("source", SERP_SOURCE);
    if (error !== null) throw new Error(error.message);
    return data ?? [];
  };
  return {
    async spend(id, body) {
      const { withStoredPassSpend } = await import("./ceilings");
      return withStoredPassSpend({ scanId: id, cap: "WEEK" }, body);
    },
    async read(_cost, a) {
      const at = new Date();
      const endpoint = "serp/google/organic";
      const stillOut = (taskId?: string) => {
        a.onFailure({ vendorFailure: "deadline", endpoint, billed: true, ...(taskId === undefined ? {} : { taskId }) });
        return unmeasured<SerpResult>("undeterminable", at);
      };
      try {
        const [{ collectSerp, EMPTY_SERP }, { storeCollected }] = await Promise.all([import("@/lib/vendors/dataforseo/serp"), import("@/lib/costs/ledger")]);
        rows ??= held();
        // The pass's own read of this search, to the depth it was bought: one search may be both the twelve's and a page's. Research's keys carry no async AI Overview.
        const depthOf = (key: string): number => Number(/\|depth:(\d+)/.exec(key)?.[1] ?? VENDOR.serpDepth);
        const mine = (await rows).filter((row) => row.cache_key.startsWith(`${a.query}|`) && row.cache_key.includes("|aio:async|") && depthOf(row.cache_key) === (a.depth ?? VENDOR.serpDepth));
        const answered = (list: unknown) => (Array.isArray(list) ? (list.length === 0 ? measuredZero(EMPTY_SERP, at) : measured(list[0] as SerpResult, at)) : null);
        const stored = mine.map((row) => answered(row.payload)).find((cell) => cell !== null);
        if (stored != null) return stored;
        const row = mine.find((each) => typeof (each.payload as { taskId?: unknown } | null)?.taskId === "string");
        if (row === undefined) return unmeasured("undeterminable", at);
        const taskId = (row.payload as { taskId: string }).taskId;
        const got = await collectSerp(taskId, a.untilMs);
        if (got.kind === "pending") return stillOut(taskId);
        if (got.kind === "failed") {
          // So it is not read again: the task came to nothing.
          await storeCollected(row.id, { vendorFailure: got.failure, endpoint, billed: true });
          a.onFailure({ vendorFailure: got.failure, endpoint, billed: true });
          return unmeasured("undeterminable", at);
        }
        // On the row its post wrote, so a later ask of the same search is served it.
        await storeCollected(row.id, got.rows);
        return answered(got.rows) ?? unmeasured("undeterminable", at);
      } catch {
        return stillOut();
      }
    },
  };
}

/** A weekly pass's searches whose task outlived its ceiling, read and scored into its report: how many it did not read, one or more where it failed, so another round reads them. Never throws. */
export async function finishLateSerps(a: { scanId: string; now: Date; untilMs: number }): Promise<{ left: number }> {
  try {
    const version = (process.env.VERCEL_GIT_COMMIT_SHA ?? "unknown").slice(0, 7);
    const read = await finishReads({ ...a, version }, databaseFinish(), lateVendor(a.scanId));
    return { left: read.finished ? read.asked - read.read : 0 };
  } catch (error) {
    console.log(JSON.stringify({ event: "finish_reads_failed", scanId: a.scanId, because: error instanceof Error ? error.message : String(error) }));
    return { left: 1 };
  }
}
