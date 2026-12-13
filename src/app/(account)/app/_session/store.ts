// BUILD §4.4 — the `/app` session's own reads beside the account: the
// visit stamp and the day panel's draft-ownership check. The account and its
// site arrive with the session (`@/lib/account/identity`).
//
// The generated `Database` type lags the migrations, so this module reaches
// Postgres through one narrow, explicitly cast builder, as
// `src/app/(account)/setup/_setup/store.ts` and `src/lib/publish/db.ts` do.
import { dbAdmin } from "@/lib/db";

interface MinimalResult<T> {
  data: T[] | null;
  error: { message: string } | null;
}

interface MinimalQuery<T> extends PromiseLike<MinimalResult<T>> {
  select(columns: string): MinimalQuery<T>;
  eq(column: string, value: unknown): MinimalQuery<T>;
  in(column: string, values: readonly unknown[]): MinimalQuery<T>;
  limit(n: number): MinimalQuery<T>;
}

interface MinimalClient {
  from<T>(table: string): MinimalQuery<T>;
}

/** SPEC §8 (#569): an /app visit ends an idle spell. The retention store
 *  writes at most once an hour; this is the session's door to it. */
export async function recordAccountSeen(userId: string, at: Date): Promise<void> {
  const { retentionStore } = await import("@/lib/mail/retention");
  await retentionStore().recordSeen(userId, at);
}

/** The live demo's site, by its bound domain; `null` where none is read. */
export async function demoSite(
  domain: string
): Promise<{ id: string; domain: string; timezone: string | null; created_at: string } | null> {
  const client = dbAdmin() as unknown as MinimalClient;
  const { data, error } = await client
    .from<{ id: string; domain: string; timezone: string | null; created_at: string }>("sites")
    .select("id, domain, timezone, created_at")
    .eq("domain", domain)
    .limit(1);
  if (error !== null || data === null) return null;
  return data[0] ?? null;
}

/** A site's waiting and live drafts, at most 200, for the live demo's build. */
export async function shownDraftIds(siteId: string): Promise<string[]> {
  const client = dbAdmin() as unknown as MinimalClient;
  const { data } = await client.from<{ id: string }>("drafts").select("id").eq("site_id", siteId).in("state", ["in_review", "approved", "published"]).limit(200);
  return (data ?? []).map((row) => row.id);
}

/**
 * Whether this site owns this draft.
 *
 * The ownership question the day panel's writes ask before they move
 * anything. It is a `select` keyed on the pair, so a draft belonging to
 * another account does not come back and there is no row in hand for a
 * later `if` to forget — the same shape the draft view's own read uses.
 *
 * A read that fails answers `false`. A write is refused on a fact we could
 * not establish, which costs the customer one retry; the other direction
 * moves another account's page.
 */
export async function siteOwnsDraft(siteId: string, draftId: string): Promise<boolean> {
  const client = dbAdmin() as unknown as MinimalClient;
  const { data, error } = await client
    .from<{ id: string }>("drafts")
    .select("id")
    .eq("id", draftId)
    .eq("site_id", siteId)
    .limit(1);
  if (error !== null || data === null) return false;
  return data.length > 0;
}
