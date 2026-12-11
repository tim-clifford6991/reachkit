// The public report's read, for `/scan/{domain}` and its share image. Both
// are rendered once per change and served from the CDN, so the rendered page
// is the cache and this reads the current row as it stands. The engine reads
// `readCurrentReport`, never this.
import { readPastProtection } from "./challenged";
import { readStoredReport, type StoredReport } from "./report";

interface QueryResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

// `is_current` is not in the generated `Database` type.
interface MinimalQueryBuilder<T> extends PromiseLike<QueryResult<T>> {
  select(columns: string): MinimalQueryBuilder<T>;
  eq(column: string, value: string): MinimalQueryBuilder<T>;
  is(column: string, value: boolean): MinimalQueryBuilder<T>;
  limit(n: number): MinimalQueryBuilder<T>;
}

/** The domain's current report as the public page shows it, or `null`. A read that fails throws. */
export async function readShownReport(domain: string): Promise<StoredReport | null> {
  const { dbAdmin } = await import("@/lib/db");
  const { data, error } = await (dbAdmin() as unknown as { from<R>(table: string): MinimalQueryBuilder<R> })
    .from<{ report: unknown }>("scans")
    .select("report")
    .eq("domain", domain)
    .is("is_current", true)
    .limit(1);
  if (error) throw new Error(`readShownReport: ${error.message}`);
  const blob = data?.[0]?.report;
  return blob === null || blob === undefined ? null : readPastProtection(readStoredReport(blob));
}
