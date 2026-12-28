// BUILD §9 — the `destinations` rows, read and written in one place. Live is `deleted_at is null`:
// a released row is kept because publications point at it, and a partial unique index keeps a site
// to one live row.
import { cache } from "react";
import { dbAdmin, type TablesUpdate } from "@/lib/db";
import type { DestinationHealth, DestinationKind, HealthReason } from "../types";

/** The row as read here, with nowhere for a vendor message to live. */
export interface DestinationRecord {
  id: string;
  site_id: string;
  kind: DestinationKind;
  health: DestinationHealth;
  health_reason: HealthReason | null;
  health_changed_at: string;
  broken_mail_sent_at: string | null;
  last_checked_at: string;
  deleted_at: string | null;
  /** SPEC §5: the host the pages are served at and the domain list's word for it; null with no host of its own. */
  hostname: string | null;
  hostname_state: "pending_dns" | "live" | null;
}

/** The one select list, written once so no caller can widen it. */
export const RECORD_COLUMNS =
  "id, site_id, kind, health, health_reason, health_changed_at, broken_mail_sent_at, last_checked_at, deleted_at, hostname, hostname_state";

/** One destination by id, live or released. */
export async function readDestination(destinationId: string): Promise<DestinationRecord | null> {
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select(RECORD_COLUMNS)
    .eq("id", destinationId)
    .limit(1);
  if (error !== null || data === null) return null;
  return (data[0] ?? null) as DestinationRecord | null;
}

/** The live row with what only a screen asks of it: when its host was set up and checked, and its search engines' tokens. */
interface LiveDestination extends DestinationRecord {
  created_at: string | null;
  hostname_checked_at: string | null;
  search_verification: { google?: { token?: unknown; sitemapAt?: unknown } } | null;
}

/** A site's live destinations, oldest first, read once per request, since every part of a screen asks; a job or an action reads afresh each time. */
export const readLiveDestinations = cache(async (siteId: string): Promise<{ data: LiveDestination[] | null; error: { message: string } | null }> => {
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select(`${RECORD_COLUMNS}, created_at, hostname_checked_at, search_verification`)
    .eq("site_id", siteId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  return { data: data as unknown as LiveDestination[] | null, error };
});

/** Where a site's hosted pages are served: the one reader of its host, with the domain list's last word and no vendor
 *  call. It is here, not in `hosted/hostname.ts`, so the edge's graph avoids the vendor seam. `null` with no hosted host:
 *  such a site has no address. Never checked reads `pending_dns`. */
export async function hostedHostFor(siteId: string): Promise<HostedHost | null> {
  return hostedHostIn((await readLiveDestinations(siteId)).data);
}

interface HostedHost { id: string; hostname: string; state: "pending_dns" | "live"; ok: boolean; reason: HealthReason | null; checkedAt: Date | null; since: Date | null }

/** `hostedHostFor` over rows already read, for a caller that must tell a failed read from no host. Pure. */
export function hostedHostIn(rows: readonly LiveDestination[] | null): HostedHost | null {
  const row = rows?.find((one) => one.kind === "hosted");
  const hostname = row?.hostname?.trim().toLowerCase() ?? "";
  if (row === undefined || hostname === "") return null;
  const asked = dateOrNull(row.hostname_checked_at);
  // The vendor is not asked about a live host, so its hourly check is the later date.
  const checked = row.hostname_state === "live" ? dateOrNull(row.last_checked_at) : null;
  return {
    id: row.id,
    hostname,
    state: row.hostname_state ?? "pending_dns",
    ok: row.health === "ok",
    reason: row.health_reason,
    checkedAt: checked !== null && (asked === null || checked > asked) ? checked : asked,
    since: dateOrNull(row.created_at),
  };
}

/** A stored stamp, or `null` where it is absent or unreadable. */
export function dateOrNull(at: string | null | undefined): Date | null {
  const ms = at == null ? Number.NaN : Date.parse(at);
  return Number.isNaN(ms) ? null : new Date(ms);
}

/** `readLiveDestinations` as a list, as surfaces render one, kept to one by the index. */
export async function liveDestinations(siteId: string): Promise<DestinationRecord[]> {
  const { data, error } = await readLiveDestinations(siteId);
  return error !== null || data === null ? [] : data;
}

/** Whether an address still has to be connected, so no page can be served at it: the one answer for the daily loop, the
 *  app and the breakage mail. No host at all is not connected either. */
export function addressWaiting(row: Pick<DestinationRecord, "hostname" | "hostname_state">): boolean {
  return row.hostname === null || row.hostname_state !== "live";
}

/** A row whose address is not live, asked in the update itself: an older check's miss never lands on one that went live meanwhile. */
export const STILL_NOT_LIVE = "hostname_state.is.null,hostname_state.neq.live";

/** Records a check. `health_changed_at` moves only on a change, since the breakage mail's 24 hours count from it;
 *  `last_checked_at` always moves. Reaching `ok` clears `broken_mail_sent_at`, so the next breakage mails again. */
export async function writeHealth(a: {
  destinationId: string;
  health: DestinationHealth;
  reason: HealthReason | null;
  checkedAt: Date;
  changed: boolean;
  /** The check began on an address that was not live, so its miss is kept only while that holds. */
  beganNotLive?: boolean;
}): Promise<void> {
  const values: TablesUpdate<"destinations"> = {
    health: a.health,
    health_reason: a.reason,
    last_checked_at: a.checkedAt.toISOString(),
  };
  if (a.changed) values.health_changed_at = a.checkedAt.toISOString();
  if (a.health === "ok") values.broken_mail_sent_at = null;
  const update = dbAdmin().from("destinations").update(values).eq("id", a.destinationId);
  await (a.beganNotLive === true && a.health !== "ok" ? update.or(STILL_NOT_LIVE) : update);
}

/** Stamps the once-per-breakage guard after the mail seam has the mail, never before, or a failed send is never told. */
export async function markBreakageMailSent(destinationId: string, at: Date): Promise<void> {
  await dbAdmin()
    .from("destinations")
    .update({ broken_mail_sent_at: at.toISOString() })
    .eq("id", destinationId);
}
