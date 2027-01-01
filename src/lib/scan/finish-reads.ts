// A weekly pass's twelve searches whose queued task outlived its ceiling are read after it, from the task its post paid for.
// The report is rewritten and re-scored through `rescoreRow`/`rescore_scan`, checksum-guarded, keeping the old one under `report.previous`.
import { ownOf } from "@/lib/host";
import { PAID_SERP_FANOUT } from "@/lib/config/constants";
import type { VendorFailure } from "@/lib/costs";
import { measured, measuredZero, unmeasured, type Measured } from "@/lib/measure/measured";
import { promptSiteName } from "@/lib/market/prompts/names";
import type { SerpResult } from "@/lib/vendors/dataforseo/types";
import { storedSiteName } from "@/lib/site-profile/site-name";
import { cardsOf, reachOfReport } from "./cards";
import { readStoredReport, type StoredReport } from "./report";
import { invalidateReport } from "./report-cache";
import type { StoredRead } from "./home-reads";
import { rescoreRow, same, type ReportChange, type ScanWrite, type StoredScanRow } from "./rescore";
import { answersSectionOf, sectionMissingOf } from "./sections";

/** One search the pass chose and did not read: its place among the twelve. */
export interface UnreadSearch {
  index: number;
  keyword: string;
}

/** A paid cell with no settled failure: its task may still be out. */
const stillOwed = (cell: { kind: string; because?: string } | undefined): boolean => cell?.kind === "unmeasured" && (cell.because === undefined || cell.because === "deadline");

/** The searches of a paid report with no settled answer: a task posted just before the seal leaves its cell as it was. */
export function unreadSearches(report: Pick<StoredReport, "questions" | "serps">): UnreadSearch[] {
  const out: UnreadSearch[] = [];
  (report.questions.kind === "unmeasured" ? [] : report.questions.value).forEach((question, index) => {
    if (stillOwed(report.serps[index])) out.push({ index, keyword: question.search.keyword });
  });
  return out;
}

// ── The job ─────────────────────────────────────────────────────────────

export interface FinishStore {
  row(scanId: string): Promise<StoredScanRow | null>;
  homeReads(domain: string): Promise<readonly StoredRead[]>;
  siteName(domain: string): Promise<string | null>;
  /** `rescore_scan`: false where the report changed after it was read. */
  writeScan(write: ScanWrite): Promise<boolean>;
}

export interface FinishVendor {
  /** One question's SERP, as the pass asked it. Nothing is bought. */
  read(a: { query: string; untilMs: number; onFailure: (failure: VendorFailure) => void }): Promise<Measured<SerpResult>>;
}

export type FinishResult =
  | { finished: true; asked: number; read: number; /** False where no read has settled yet. */ written: boolean }
  | { finished: false; because: "no_report" | "unreadable" };

/** A value as `jsonb` holds it: dates as ISO strings. */
function stored<T>(value: T): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

/** Reads and writes of a report before a round gives up: a re-score writes each scan once a run, so a second is rare. */
export const WRITE_ATTEMPTS = 3;

/** The members the rewrite may move, compared with the stored report. */
const MEMBERS = ["serps", "verdict", "complete", "onPage", "siteIssues", "rivals", "sources", "presence", "aiAnswers"] as const;

/** Reads the searches a pass left unread, once, and rewrites its report. A report that changed under the write is read again and the same reads
 *  merged onto it, so nothing paid for is lost or asked twice. */
export async function finishReads(
  a: { scanId: string; now: Date; version: string; untilMs: number },
  store: FinishStore,
  vendor: FinishVendor
): Promise<FinishResult> {
  const opened = await openReport(a.scanId, store);
  if ("because" in opened) return { finished: false, because: opened.because };
  const { report, row } = opened;

  // 1. The unread searches, read once.
  const unread = unreadSearches(report);
  const at = report.questions.at;
  const cells = new Map<number, Measured<SerpResult>>();
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const search = unread[next];
      next += 1;
      if (search === undefined) return;
      const heard: { failure: VendorFailure | null } = { failure: null };
      let cell: Measured<SerpResult>;
      try {
        cell = await vendor.read({
          query: search.keyword,
          untilMs: a.untilMs,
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
      // A cell nothing was posted for keeps what the pass wrote.
      if (cell.kind === "unmeasured" && heard.failure === null && !("because" in (report.serps[search.index] ?? {}))) continue;
      cells.set(search.index, cell);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PAID_SERP_FANOUT, unread.length) }, () => worker()));

  // A report none of whose tasks has settled is left as it was.
  const pending = (cell: Measured<SerpResult>) => cell.kind === "unmeasured" && cell.because === "deadline";
  const all = [...cells.values()];
  if (all.every(pending)) return { finished: true, asked: all.length, read: 0, written: false };

  // 2. Merged onto the report as it stands, read again where it changed under the write.
  let held: OpenedReport = opened;
  for (let attempt = 1; ; attempt += 1) {
    const written = await mergeReads(a, held, cells, store);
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
  row: StoredScanRow;
  blob: Record<string, unknown>;
  report: StoredReport;
}

/** The report as stored now, or why there is nothing to finish on it. */
async function openReport(scanId: string, store: FinishStore): Promise<OpenedReport | Extract<FinishResult, { finished: false }>> {
  const row = await store.row(scanId);
  if (row === null || row.report === null || typeof row.report !== "object") return { finished: false, because: "no_report" };
  const blob = { ...(row.report as Record<string, unknown>) };
  try {
    for (const key of ["previous", "previousColumns", "rescoredAt", "rescoredBy"]) delete blob[key];
    return { row, blob, report: readStoredReport(blob) };
  } catch {
    return { finished: false, because: "unreadable" };
  }
}

/** The report with the new cells in place of the unread ones, scored again and written under its checksum: `done` is false where it changed since it was read, `null` where it cannot be scored. */
async function mergeReads(
  a: { now: Date; version: string },
  { row, blob, report }: OpenedReport,
  cells: ReadonlyMap<number, Measured<SerpResult>>,
  store: FinishStore
): Promise<{ done: boolean; measured: number; of: number } | null> {
  const at = report.questions.at;
  const merged: Record<string, unknown> = { ...blob };
  const twelve = report.questions.kind === "unmeasured" ? [] : report.questions.value;
  const serps = twelve.map((_, i) => cells.get(i) ?? report.serps[i] ?? unmeasured<SerpResult>("not_attempted", at));
  merged.serps = stored(serps);
  const siteName = promptSiteName(await store.siteName(report.domain), report.domain);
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
    merged.aiAnswers = stored(
      answersSectionOf({ card: cards.card, questions: report.questions, rivals: cards.rivals, ownDomain: ownOf(report), measuredAt: at })
    );
  }

  const scored = rescoreRow({ ...row, report: merged }, await store.homeReads(report.domain), siteName);
  if (scored === null) return null;
  const after = scored.after;
  // Decided again as `statusOf` decides a pass: reads that were only still out no longer degrade it; a cap's refusal, or one not kept, still does.
  const done = scored.status === "degraded" && blob.capRefused === false && report.stoppedReason === "complete" && !sectionMissingOf({ ...report, ...after, serps });

  const changes: ReportChange[] = [];
  for (const key of MEMBERS) {
    const now = key === "serps" ? merged.serps : stored(after[key]);
    if (!same(blob[key], now)) changes.push({ path: [key], value: now });
  }

  const written = await store.writeScan({
    id: row.id,
    md5: row.md5,
    changes,
    score: scored.score,
    status: done ? "done" : scored.status,
    drivers: scored.drivers,
    at: a.now.toISOString(),
    by: `finish-reads@${a.version}`,
  });
  return { done: written, measured: serps.filter((serp) => serp.kind !== "unmeasured").length, of: serps.length };
}

// ── The database and the vendor ─────────────────────────────────────────

/** The database, imported at the call: a job reaches this module. */
function databaseFinish(): FinishStore {
  async function client() {
    const { dbAdmin } = await import("@/lib/db");
    return dbAdmin();
  }
  return {
    async row(scanId) {
      const { data, error } = await (await client())
        .from("scans")
        .select("id, status, drivers, report, report_md5")
        .eq("id", scanId)
        .limit(1);
      if (error !== null) throw new Error(error.message);
      const s = data?.[0];
      if (s === undefined) return null;
      return { id: s.id, status: s.status as StoredScanRow["status"], drivers: s.drivers, md5: s.report_md5!, report: s.report };
    },
    /** A read's stored facts are trusted at the deployed version alone; with none, they are derived from its payload and not kept. */
    async homeReads(domain) {
      const [{ checked, factsLoader }, { deployedFactsVersion }] = await Promise.all([import("./fetch-facts"), import("./challenged")]);
      const rows = checked(await (await client()).from("fetches").select("id, source, created_at").in("source", ["egress.safeFetch", "on_page/instant_pages"]).eq("cache_key", `https://${domain}/`)) ?? [];
      const found = await factsLoader(client, deployedFactsVersion())(rows.map((r) => r.id));
      return rows.flatMap((r) => {
        const facts = found.get(r.id);
        return facts === undefined ? [] : [{ source: r.source as StoredRead["source"], created_at: r.created_at, facts }];
      });
    },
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
    async writeScan(w) {
      const { writeRescored } = await import("./store");
      return writeRescored(await client(), w);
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
    async read(a) {
      const at = new Date();
      const endpoint = "serp/google/organic";
      const stillOut = (taskId?: string) => {
        a.onFailure({ vendorFailure: "deadline", endpoint, billed: true, ...(taskId === undefined ? {} : { taskId }) });
        return unmeasured<SerpResult>("undeterminable", at);
      };
      try {
        const [{ collectSerp, EMPTY_SERP }, { storeCollected }] = await Promise.all([import("@/lib/vendors/dataforseo/serp"), import("@/lib/costs/ledger")]);
        rows ??= held();
        // The pass's own read of this search: research's keys carry no async AI Overview, and a deeper read names its depth.
        const mine = (await rows).filter((row) => row.cache_key.startsWith(`${a.query}|`) && row.cache_key.includes("|aio:async|") && !row.cache_key.includes("|depth:"));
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
