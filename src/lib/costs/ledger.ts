// BUILD §6.5 — the ledger write — every vendor call recorded before it is answered.
// One row for every call that reached the vendor, a parse failure included; this module writes the two figures it is given.
import { isProduction } from "@/lib/config/now";
import { dbAdmin } from "@/lib/db";
import type { TextClient } from "@/lib/measure/text-store";
import { DAY_MS } from "@/lib/scan/weekly/week";

/** One `fetches` row, declared here because the generated types do not hold
 *  the table. `payload` is `unknown`; each caller knows its own shape.
 *  Money is cents to four decimals (`numeric(12,4)`), the unit of `CAPS` and
 *  the price book: the column rounds it, and nothing here does. */
export interface FetchesRow {
  id: string;
  scan_id: string;
  source: string;
  cache_key: string;
  policy_version: number;
  cost_cents: number;
  reserved_cents: number;
  payload: unknown;
  /** How long the call took in ms, the time waited where it was abandoned.
   *  `null` is a row that was not timed, never one that took no time. */
  duration_ms: number | null;
  /** What the vendor says it charged for this call, in cents, read from its
   *  response. `null` where the response carried no charge —
   *  a model call, an own-page read, a row from before the column. Never an
   *  estimate: that is `cost_cents`. */
  billed_cents: number | null;
  /** Whose spend and why. The database fills `site_id`,
   *  `activity` and `outcome` on insert from the scan and the payload; the
   *  writer names `activity` only for a draft's calls, and `draft_id` once
   *  the draft has a row. */
  site_id: string | null;
  activity: string;
  draft_id: string | null;
  outcome: "ok" | "failed" | "timeout";
  created_at: string;
}

interface QueryResult<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
}

interface MinimalQueryBuilder<T> extends PromiseLike<QueryResult<T>> {
  select(columns: string): MinimalQueryBuilder<T>;
  eq(column: string, value: string | number): MinimalQueryBuilder<T>;
  gt(column: string, value: string): MinimalQueryBuilder<T>;
  gte(column: string, value: string): MinimalQueryBuilder<T>;
  order(column: string, opts: { ascending: boolean }): MinimalQueryBuilder<T>;
  limit(count: number): MinimalQueryBuilder<T>;
  insert<R extends object>(row: R): MinimalQueryBuilder<T>;
  update<R extends object>(values: R): MinimalQueryBuilder<T>;
  in(column: string, values: readonly string[]): MinimalQueryBuilder<T>;
}

interface MinimalClient {
  from<T>(table: string): MinimalQueryBuilder<T>;
}

/** The one cast past the generated `Database` type, for a table it does not hold. */
export function untypedFetches(client: ReturnType<typeof dbAdmin>): MinimalClient {
  return client as unknown as MinimalClient;
}

/** Writes one `fetches` row: the ledger, cache and raw store in one. Never
 *  called for a cache hit, which costs nothing. */
export async function writeFetchRow(row: {
  /** The row's id, chosen by the writer so a draft's cost
   *  context can name its earlier rows once the draft has a row. */
  id?: string;
  scanId: string;
  source: string;
  cacheKey: string;
  policyVersion: number;
  reservedCents: number;
  costCents: number;
  payload: unknown;
  /** The elapsed milliseconds of the call this row records. */
  durationMs?: number;
  /** The vendor's own charge, where its response carried one. */
  billedCents?: number;
  /** `draft` for a draft's calls, `topup` for a short week's top-up; absent, the database reads
   *  the activity off the scan. */
  activity?: "draft" | "topup" | "weekly";
  draftId?: string;
}): Promise<void> {
  const id = row.id ?? crypto.randomUUID();
  const base = {
    id,
    scan_id: row.scanId,
    source: row.source,
    cache_key: row.cacheKey,
    policy_version: row.policyVersion,
    reserved_cents: row.reservedCents,
    cost_cents: row.costCents,
    payload: storable(row.payload),
    ...(row.durationMs === undefined ? {} : { duration_ms: Math.round(row.durationMs) }),
  };
  const added = {
    ...(row.billedCents === undefined ? {} : { billed_cents: row.billedCents }),
    ...(row.activity === undefined ? {} : { activity: row.activity }),
    ...(row.draftId === undefined ? {} : { draft_id: row.draftId }),
  };
  const insert = (values: object) => untypedFetches(dbAdmin()).from<FetchesRow>("fetches").insert(values);
  let { error } = await insert({ ...base, ...added });
  if (error && Object.keys(added).length > 0 && lacksAddedColumn(error)) {
    // A deploy ahead of its migration: the row is the ledger and the cache, so it is written without the newer columns rather than lost.
    console.warn(JSON.stringify({ event: "fetches_column_missing", source: row.source, columns: Object.keys(added), message: error.message }));
    ({ error } = await insert(base));
  }
  if (error) {
    throw new Error(`ledger.ts: insert into fetches failed: ${error.message}`);
  }
  const textVersion = process.env.RK_TEXT_VERSION;
  if (textVersion) {
    const { keepText } = await import("@/lib/measure/text-store");
    await keepText(dbAdmin() as unknown as TextClient, { id, scan_id: row.scanId, source: row.source }, row.payload, textVersion);
  }
}

/** Stores what a later free read of a paid queued task returned on the row its post wrote; no second row is written.
 *  The outcome is rewritten with it (the database sets it on insert only), so an answer that arrived late is use, not failed spend. */
export async function storeCollected(rowId: string, payload: unknown): Promise<void> {
  const failure = typeof payload === "object" && payload !== null && "vendorFailure" in payload ? (payload as { vendorFailure: unknown }).vendorFailure : undefined;
  const outcome: FetchesRow["outcome"] = failure === undefined ? "ok" : failure === "timeout" ? "timeout" : "failed";
  const { error } = await untypedFetches(dbAdmin()).from<FetchesRow>("fetches").update({ payload: storable(payload), outcome }).eq("id", rowId);
  if (error) throw new Error(`ledger.ts: update of fetches failed: ${error.message}`);
}

/** Names the draft a cost context's earlier rows were spent
 *  for, once that draft has a row. Never throws: the rows are the ledger
 *  and stand either way, and a page is not lost because its calls could
 *  not be named. A database the migration has not reached has no column to
 *  name them in; anything else is said on the log. */
export async function nameDraftOnRows(rowIds: readonly string[], draftId: string): Promise<void> {
  if (rowIds.length === 0) return;
  try {
    const { error } = await untypedFetches(dbAdmin())
      .from<FetchesRow>("fetches")
      .update({ activity: "draft", draft_id: draftId })
      .in("id", rowIds);
    if (error && !lacksAddedColumn(error)) {
      console.warn(JSON.stringify({ event: "draft_rows_unnamed", draftId, rows: rowIds.length, message: error.message }));
    }
  } catch (error) {
    console.warn(JSON.stringify({ event: "draft_rows_unnamed", draftId, rows: rowIds.length, message: error instanceof Error ? error.message : String(error) }));
  }
}

/** How long an own or rendered page read keeps its html; past it the facts and text kept from it stand in. */
export const PAGE_HTML_KEPT_DAYS = 30;
// One batch's ceiling: reads listed, payload moved and time spent, so a batch stays small beside production traffic.
const PRUNE_READS = 10;
const PRUNE_BYTES = 4_000_000;
const PRUNE_MS = 20_000;
// After any failure the prune waits this long, so a struggling database is not asked again by the next batch.
const PRUNE_BACKOFF_MS = 6 * 3_600_000;

interface DueRead { id: string; scan_id: string; source: string; cache_key: string; stored_bytes: number; has_facts: boolean; has_text: boolean }
interface Rows<T> extends PromiseLike<QueryResult<T>> { upsert(row: object, opts: { onConflict: string; ignoreDuplicates: boolean }): Rows<T> }
interface PruneClient extends MinimalClient { rpc<T>(fn: string, args: object): PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }> }

function ok<T>(result: { data: T | null; error: { message: string; code?: string } | null }): T | null {
  if (result.error !== null) throw Object.assign(new Error(result.error.message), { name: `db_${result.error.code ?? "error"}` });
  return result.data;
}

/** Empties the html of page reads older than the window, the cutoff fixed for the UTC day, one payload at a time
 *  under a byte and time budget, once each read's facts and text are kept. Production only: dev shares the database,
 *  and a row derived by dev's code would outlive the html it came from. Any failure is one `ops_events` row and a
 *  6 h pause, never a retry. True when it emptied something, so another batch may wait. */
export async function prunePageHtml(now: Date = new Date()): Promise<boolean> {
  const factsVersion = process.env.RK_FACTS_VERSION;
  const textVersion = process.env.RK_TEXT_VERSION;
  if (!isProduction() || !factsVersion || !textVersion) return false;
  const started = Date.now();
  const client = dbAdmin() as unknown as PruneClient;
  try {
    const recent = ok(await client.from<{ id: number }>("ops_events").select("id").eq("kind", "page_html_prune").gte("at", new Date(now.getTime() - PRUNE_BACKOFF_MS).toISOString()).limit(1));
    if ((recent ?? []).length > 0) {
      console.log(JSON.stringify({ event: "page_html_prune", outcome: "backoff" }));
      return false;
    }
    const before = new Date(Date.parse(now.toISOString().slice(0, 10)) - PAGE_HTML_KEPT_DAYS * DAY_MS).toISOString();
    const due = ok(await client.rpc<DueRead[]>("fetches_html_due", { p_before: before, p_limit: PRUNE_READS })) ?? [];
    const [{ pageFactsOf }, { textRowOf }] = await Promise.all([import("@/lib/scan/page-facts"), import("@/lib/measure/text-store")]);
    const dealt: string[] = [];
    let bytes = 0;
    let derived = 0;
    for (const read of due) {
      if (read.has_facts && read.has_text) {
        dealt.push(read.id);
        continue;
      }
      // The first payload goes through whatever its size, so one read over the budget cannot hold the queue.
      if (Date.now() - started >= PRUNE_MS || (bytes > 0 && bytes + read.stored_bytes > PRUNE_BYTES)) break;
      bytes += read.stored_bytes;
      const [row] = ok(await client.from<{ payload: unknown }>("fetches").select("payload").eq("id", read.id)) ?? [];
      if (row === undefined) continue;
      const at = new Date().toISOString();
      // `ignoreDuplicates`: a row kept at an older version stands, as it does wherever the html has gone.
      const keep = (table: string, values: object) => (client.from(table) as unknown as Rows<unknown>).upsert({ fetch_id: read.id, scan_id: read.scan_id, computed_at: at, ...values }, { onConflict: "fetch_id", ignoreDuplicates: true });
      if (!read.has_facts) ok(await keep("fetch_facts", { facts_version: factsVersion, facts: pageFactsOf(read.cache_key, row.payload) }));
      if (!read.has_text) ok(await keep("fetch_text", { text_version: textVersion, ...textRowOf(read.source, row.payload) }));
      derived += 1;
      dealt.push(read.id);
    }
    const pruned = dealt.length === 0 ? 0 : (ok(await client.rpc<number>("fetches_html_prune", { p_ids: dealt })) ?? 0);
    console.log(JSON.stringify({ event: "page_html_pruned", listed: due.length, derived, pruned, bytes, ms: Date.now() - started }));
    return pruned > 0;
  } catch (error) {
    const { failureCode, recordOpsEvent } = await import("@/lib/ops/events");
    await recordOpsEvent("page_html_prune", "fetches", failureCode(error));
    console.warn(JSON.stringify({ event: "page_html_prune", outcome: "failed", message: error instanceof Error ? error.message : String(error) }));
    return false;
  }
}

/** The payload as `jsonb` can hold it: Postgres refuses a
 *  string with a NUL in it ("unsupported Unicode escape sequence"), whoever
 *  sent it — a page, a vendor or a model — and the row is the ledger, so
 *  the character goes and the row is written. */
function storable(payload: unknown): unknown {
  const json = JSON.stringify(payload);
  if (json === undefined || !json.includes("\\u0000")) return payload;
  return JSON.parse(json, (_key, value: unknown) => (typeof value === "string" ? value.replaceAll("\u0000", "") : value));
}

/** PostgREST's answer for a column its schema cache does not hold
 *  (`PGRST204`), or Postgres's own (`42703`), naming one this module added
 *  after the table was first applied. */
const ADDED_COLUMNS = ["billed_cents", "activity", "draft_id"] as const;
function lacksAddedColumn(error: { message: string; code?: string }): boolean {
  // A database without the newest activity value (`23514`) is the same case: the row is kept under the scan's own.
  return (
    (error.code === "PGRST204" || error.code === "42703" || error.code === undefined) &&
    ADDED_COLUMNS.some((column) => error.message.includes(column))
  ) || (error.code === "23514" && error.message.includes("fetches_activity_known"));
}
