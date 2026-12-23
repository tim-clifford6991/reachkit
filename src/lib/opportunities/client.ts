// BUILD §7 — the engine's database client, and the writes by id that clear a site's cached supply count.
// `dbAdmin()`, not `db()`: RLS gives `opportunities` no insert or update policy, and the engine runs in jobs with no
// `auth.uid()`, so a caller scopes its own reads by `site_id`.
import { revalidateTag } from "next/cache";
import { dbAdmin } from "@/lib/db";

interface QueryResult<T> {
  data: T[] | null;
  error: { message: string; code?: string } | null;
}

interface MinimalQueryBuilder<T> extends PromiseLike<QueryResult<T>> {
  select(columns: string): MinimalQueryBuilder<T>;
  insert(rows: object): MinimalQueryBuilder<T>;
  update(values: object): MinimalQueryBuilder<T>;
  eq(column: string, value: string | boolean): MinimalQueryBuilder<T>;
  neq(column: string, value: string): MinimalQueryBuilder<T>;
  is(column: string, value: boolean | null): MinimalQueryBuilder<T>;
  not(column: string, operator: string, value: null): MinimalQueryBuilder<T>;
  in(column: string, values: readonly unknown[]): MinimalQueryBuilder<T>;
  like(column: string, pattern: string): MinimalQueryBuilder<T>;
  or(filters: string): MinimalQueryBuilder<T>;
  gte(column: string, value: string): MinimalQueryBuilder<T>;
  order(column: string, options: { ascending: boolean }): MinimalQueryBuilder<T>;
  limit(count: number): MinimalQueryBuilder<T>;
  range(from: number, to: number): MinimalQueryBuilder<T>;
}

interface MinimalClient {
  from<T>(table: string): MinimalQueryBuilder<T>;
}

/** The one cast: the generated `Database` type lacks this table's newer columns and types `target_query` as
 *  non-nullable, which Fix rows are not. */
export function untyped(): MinimalClient {
  return dbAdmin() as unknown as MinimalClient;
}

/** The tag the cached supply count reads under; every write here clears it for its site. */
export const supplyTag = (siteId: string): string => `supply:${siteId}`;

/** One row's columns written by id, only from a `from` status where given; whether it moved. A failure names the method. */
export async function moveRow(method: string, opportunityId: string, values: object, from?: readonly string[]): Promise<boolean> {
  const query = untyped().from<{ site_id: string }>("opportunities").update(values).eq("id", opportunityId);
  const { data, error } = await (from === undefined ? query : query.in("status", from)).select("site_id");
  if (error) throw new Error(`opportunities.${method}: ${error.message}`);
  for (const row of data ?? []) supplyChanged(row.site_id);
  return (data ?? []).length > 0;
}
export const updateRow = async (...a: Parameters<typeof moveRow>): Promise<void> => void (await moveRow(...a));

/** Never throws: outside a request (a suite, a script) there is no cache to clear, and the count's TTL bounds it. */
export function supplyChanged(siteId: string): void {
  try {
    revalidateTag(supplyTag(siteId), { expire: 0 });
  } catch {}
}
