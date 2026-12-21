// BUILD §4.1: the one read of the removal table, so admission, the correction offer and a removed address's status cannot disagree.
// It also answers whether a site holds a domain, which the claim, the retry, the correction and the report address ask alike.
// Apart from `admission.ts` because the middleware runs on the Edge runtime, which lacks the `node:crypto` admission imports; this imports only the database client.
// It never writes. It throws on an unanswerable read, and each caller decides what that means (admission and the rewrite fail open).
import { dbAdmin } from "@/lib/db";

// Named once, so every read of the takedown list is in this file.
const TABLE = "domain_blocks";

interface DomainBlockRow {
  domain: string;
}

interface QueryResult<T> {
  data: T[] | null;
  error: { message: string } | null;
  count?: number | null;
}

interface MinimalQueryBuilder<T> extends PromiseLike<QueryResult<T>> {
  select(columns: string, options?: { count: "exact" }): MinimalQueryBuilder<T>;
  eq(column: string, value: string): MinimalQueryBuilder<T>;
  order(column: string, options: { ascending: boolean }): MinimalQueryBuilder<T>;
  limit(n: number): MinimalQueryBuilder<T>;
}

interface MinimalClient {
  from<T>(table: string): MinimalQueryBuilder<T>;
}

/** `domain_blocks` is not in the generated `Database` type: this is the cast boundary, nothing else here bypasses it. */
function untyped(client: { from: unknown }): MinimalClient {
  return client as unknown as MinimalClient;
}

/** Whether this domain's report was taken down on the site owner's written
 *  request. One indexed read, against a client the caller already holds. */
export async function isRemovedWith(client: { from: unknown }, domain: string): Promise<boolean> {
  const { data, error } = await untyped(client)
    .from<DomainBlockRow>(TABLE)
    .select("domain")
    .eq("domain", domain)
    .limit(1);
  if (error) throw new Error(error.message);
  return Array.isArray(data) && data.length > 0;
}

/** The same read, for a caller with no client of its own. */
export function isDomainRemoved(domain: string): Promise<boolean> {
  return isRemovedWith(dbAdmin(), domain);
}

/** Whether a customer's site holds this domain: its report and profile are the paid pass's, so no free pass, retry or correction measures it. */
export async function siteHolds(domain: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("sites").select("id").eq("domain", domain).limit(1);
  if (error) throw new Error(`siteHolds: ${error.message}`);
  return (data?.length ?? 0) > 0;
}

/** Whether a current scan holds the domain's report or a scan of it is running, the takedown list aside: the logo route
 *  asks `isDomainRemoved` beside it, so a takedown takes the picture down with the report. */
export async function hasReportOrScan(domain: string): Promise<boolean> {
  const [report, running] = await Promise.all([
    dbAdmin().from("scans").select("id").eq("domain", domain).is("is_current", true).not("report", "is", null).limit(1),
    dbAdmin().from("scans").select("id").eq("domain", domain).eq("status", "running").limit(1),
  ]);
  const error = report.error ?? running.error;
  if (error) throw new Error(`removal: could not read ${domain}'s scans: ${error.message}`);
  return (report.data?.length ?? 0) + (running.data?.length ?? 0) > 0;
}
