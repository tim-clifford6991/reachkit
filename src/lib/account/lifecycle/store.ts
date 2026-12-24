// BUILD §4.7, §10, §14 — every row the two irreversible actions and the
// purge touch, behind one interface.
//
// The shape is `src/lib/account/store.ts`'s and `billing/store.ts`'s: three
// answers (`ok: false` for a store that could not be read, an empty list or
// a `null` for one that holds nothing), one `dbAdmin()` cast at one
// boundary.
//
// **`dbAdmin()` throughout, and that is load-bearing rather than
// convenient** (ADR-051 point 3). Deletion stamps a tombstone, and every RLS
// policy in this schema carries `deleted_at is null` — so the moment
// `deleteAccount` has stamped it, the account's own rows are invisible to
// `db()`. The mail this path then composes, and the purge that comes thirty
// days later, would both find nothing at all through the request-scoped
// client. The admin client is the only way either reaches a tombstoned
// account, and that is precisely why unreachability is enforced by the row
// policy and never by a caller remembering to filter.
//
// **The purge is the only deleter.** `purgeStep` below is the one place in
// this product that issues a `DELETE` against a customer's rows; no foreign
// key in this schema carries a cascade that could do it by accident, and
// `tests/account/lifecycle/schema.test.ts` holds that true.
import { dbAdmin, type Database, type TablesUpdate } from "@/lib/db";
import { OWN_FETCH_SOURCE, RENDERED_FETCH_SOURCE } from "@/lib/measure/own-fetch";
import type { SearchVerification } from "@/lib/publish/destinations/hosted/search-engines";
import { hasPublicReport } from "@/lib/scan/removal";
import { siteZone } from "@/lib/scan/weekly/week";
import { gscClient, gscPool } from "@/lib/vendors/gsc";
import { isOwnHost } from "@/lib/publish/destinations/hosted/label";
import { removeProjectDomain } from "@/lib/vendors/vercel/domains";
import { identityAuth } from "../identity/auth";
import { everyRow } from "@/lib/db/rows";

/** The purge's last step: the account's Supabase Auth user (#468). Named
 *  as a table so `PURGE_ORDER` stays one list a reader can check. */
export const AUTH_USERS_TABLE = "auth.users";

/** The account's hosted addresses on the hosting project, named as a table for the same reason. */
export const HOSTED_HOSTS_TABLE = "vercel.project_domains";

export type PurgeTable = keyof Database["public"]["Tables"] | typeof AUTH_USERS_TABLE | typeof HOSTED_HOSTS_TABLE;

export interface LifecycleSiteRow {
  readonly id: string;
  readonly user_id: string;
  readonly timezone: string;
}

export interface LifecycleAccountRow {
  readonly id: string;
  readonly email: string;
  readonly name?: string | null;
  readonly deleted_at: string | null;
  readonly purge_due_at: string | null;
}

/** One page still live at a destination, as the take-down loop reads it. */
export interface LivePublicationRow {
  readonly draft_id: string;
  readonly destination: string;
  readonly live_url: string | null;
}

export interface DestinationIdRow {
  readonly id: string;
  readonly kind: string;
  readonly hostname: string | null;
}

export type Ok = { ok: true } | { ok: false };

export interface PurgeScope {
  readonly siteIds: readonly string[];
  readonly scanIds: readonly string[];
  /** The domains those scans are of, whose public reports the purge removes. */
  readonly domains: readonly string[];
  /** Hostnames the account's hosted destinations hold that no other account's live one does. */
  readonly hostedHosts: readonly string[];
  /** The account's domains that no other account's site holds, whose paid readings go. */
  readonly ownDomains: readonly string[];
  /** The page reads of the free scans of those domains; the free report itself stays public. */
  readonly freeReadIds: readonly string[];
}

export interface LifecycleStore {
  site(siteId: string): Promise<{ ok: true; site: LifecycleSiteRow | null } | { ok: false }>;
  account(userId: string): Promise<{ ok: true; account: LifecycleAccountRow | null } | { ok: false }>;

  /** Every page of a site that is live at a destination right now:
   *  published, and not since taken down. */
  livePublications(
    siteId: string
  ): Promise<{ ok: true; publications: readonly LivePublicationRow[] } | { ok: false }>;

  /** The site's destination rows, so a still-live report can name the
   *  destination by its own id rather than by its kind. */
  destinations(
    siteId: string
  ): Promise<{ ok: true; destinations: readonly DestinationIdRow[] } | { ok: false }>;

  /** Whether the website's free report stays public once the account is gone. A read that fails answers yes, so it is said and not hidden. */
  freeReportStays(siteId: string): Promise<boolean>;

  /** The tombstone and the promised date, written together. ADR-051: this
   *  writes two columns and issues no `DELETE` of any kind. `stamped` is
   *  false where the account was already deleted. */
  stampTombstone(userId: string, a: { deletedAt: Date; purgeDueAt: Date }): Promise<{ ok: true; stamped: boolean } | { ok: false }>;

  /** Ends every session the account holds — Supabase Auth's
   *  `admin.signOut(token, "global")` with the asking session's own token
   *  (#468). */
  endSessions(userId: string, at: Date): Promise<Ok>;

  /** The churn list's row for this address, which the purge never removes. */
  keepChurnedContact(a: { email: string; name: string | null; at: Date }): Promise<Ok>;

  /** Tombstoned accounts whose promised date has arrived. */
  accountsDueForPurge(now: Date): Promise<{ ok: true; userIds: readonly string[] } | { ok: false }>;

  /** One delete, by one foreign key. `message` names what refused, so a
   *  purge that cannot remove a row is a fact rather than a silence. */
  purgeStep(a: {
    table: PurgeTable;
    column: string;
    values: readonly string[];
  }): Promise<{ ok: true } | { ok: false; message: string }>;

  /** Clears the link from each scan outside these sites to these scans, so a free correction or retry of one does not hold it. */
  unlinkScans(a: { siteIds: readonly string[]; scanIds: readonly string[] }): Promise<{ ok: true } | { ok: false; message: string }>;

  /** The ids a purge needs to reach the rows that hang off them. */
  purgeScope(userId: string): Promise<{ ok: true; scope: PurgeScope } | { ok: false }>;
}

/** PostgREST returns at most this many rows a read, and a long `in` list overruns the URL. */
const PAGE = 1000;
const IDS_PER_DELETE = 100;

/** What only a paid pass reads off a customer's pages, emptied where the row's name and logo stand on the domain's free report. */
const PAID_READINGS_EMPTY = { knowledge: {}, products: [], claims: [], voice: null } satisfies TablesUpdate<"site_profiles">;

/** No account has this id: it fills a founder place whose holder is erased, as the column takes no null. */
const ERASED_USER_ID = "00000000-0000-0000-0000-000000000000";

export function supabaseLifecycleStore(): LifecycleStore {
  return {
    async site(siteId) {
      const { data, error } = await dbAdmin()
        .from("sites")
        .select("id, user_id, timezone")
        .eq("id", siteId)
        .limit(1);
      if (error !== null || data === null) return { ok: false };
      const row = data[0];
      return { ok: true, site: row === undefined ? null : { ...row, timezone: siteZone(row.timezone) } };
    },

    async account(userId) {
      const { data, error } = await dbAdmin()
        .from("users")
        .select("id, email, name, deleted_at, purge_due_at")
        .eq("id", userId)
        .limit(1);
      if (error !== null || data === null) return { ok: false };
      return { ok: true, account: data[0] ?? null };
    },

    async livePublications(siteId) {
      const { data, error } = await everyRow(() =>
        dbAdmin().from("publications").select("draft_id, destination, live_url, published_at, unpublished_at").eq("site_id", siteId).not("published_at", "is", null).is("unpublished_at", null).order("id")
      );
      if (error !== null || data === null) return { ok: false };
      return { ok: true, publications: data };
    },

    async destinations(siteId) {
      const { data, error } = await dbAdmin()
        .from("destinations")
        .select("id, kind, hostname")
        .eq("site_id", siteId);
      if (error !== null || data === null) return { ok: false };
      return { ok: true, destinations: data };
    },

    async freeReportStays(siteId) {
      const { data, error } = await dbAdmin().from("sites").select("domain").eq("id", siteId).limit(1);
      if (error !== null || data === null) return true;
      const domain = data[0]?.domain ?? null;
      return domain !== null && (await hasPublicReport(domain).catch(() => true));
    },

    async stampTombstone(userId, a) {
      const { data, error } = await dbAdmin()
        .from("users")
        .update({
          deleted_at: a.deletedAt.toISOString(),
          purge_due_at: a.purgeDueAt.toISOString(),
        })
        .eq("id", userId)
        // Stamped once. A second deletion of the same account does not move
        // a date already promised.
        .is("deleted_at", null)
        .select("id");
      return error === null ? { ok: true, stamped: (data?.length ?? 0) > 0 } : { ok: false };
    },

    async endSessions(userId) {
      // Imported at the call: it reaches `next/headers`, which only a
      // request has, and this store is also the purge job's.
      const { signOutEverywhere } = await import("../identity/session");
      const ended = await signOutEverywhere(userId);
      return ended.ok ? { ok: true } : { ok: false };
    },

    async keepChurnedContact(a) {
      const { error } = await dbAdmin()
        .from("churned_contacts")
        .upsert(
          {
            email: a.email.toLowerCase(),
            name: a.name,
            churned_at: a.at.toISOString(),
            reason: "account_deleted",
          },
          { onConflict: "email" }
        );
      return error === null ? { ok: true } : { ok: false };
    },

    async accountsDueForPurge(now) {
      const { data, error } = await everyRow(() =>
        dbAdmin().from("users").select("id, deleted_at, purge_due_at").not("deleted_at", "is", null).not("purge_due_at", "is", null).lte("purge_due_at", now.toISOString()).order("id")
      );
      if (error !== null || data === null) return { ok: false };
      return { ok: true, userIds: data.map((row) => row.id) };
    },

    async purgeStep(a) {
      if (a.values.length === 0) return { ok: true };
      // The account's `auth.users` row (#468): not a table this client can
      // reach, so it goes through the admin API, one user at a time. A user
      // already gone is done, which keeps the purge resumable.
      if (a.table === AUTH_USERS_TABLE) {
        for (const id of a.values) {
          const gone = await identityAuth().deleteUser(id);
          if (!gone.ok) return { ok: false, message: "the auth user could not be deleted" };
        }
        return { ok: true };
      }
      if (a.table === HOSTED_HOSTS_TABLE) {
        for (const hostname of a.values) {
          if (!(await leaveSearchConsole(hostname))) return { ok: false, message: "a Search Console property could not be removed" };
          const gone = await removeProjectDomain(hostname);
          if (!gone.ok) return { ok: false, message: "a hosted address could not be released" };
        }
        return { ok: true };
      }
      if (a.table === "site_profiles") {
        for (const domain of a.values) {
          const free = await dbAdmin().from("scans").select("id").eq("domain", domain).is("site_id", null).limit(1);
          if (free.error !== null) return { ok: false, message: free.error.message };
          const profile = dbAdmin().from(a.table);
          const { error } = free.data.length > 0 ? await profile.update(PAID_READINGS_EMPTY).eq("domain", domain) : await profile.delete().eq("domain", domain);
          if (error !== null) return { ok: false, message: error.message };
        }
        return { ok: true };
      }
      if (a.table === "offer_spots") {
        const held = await dbAdmin().from(a.table).select("place").in("user_id", [...a.values]);
        if (held.error !== null) return { ok: false, message: held.error.message };
        for (const { place } of held.data) {
          // The subscription is the row's key, so each erased place needs its own.
          const { error } = await dbAdmin().from(a.table).update({ user_id: ERASED_USER_ID, subscription_id: `erased:${place}` }).eq("place", place);
          if (error !== null) return { ok: false, message: error.message };
        }
        return { ok: true };
      }
      for (let i = 0; i < a.values.length; i += IDS_PER_DELETE) {
        const { error } = await dbAdmin()
          .from(a.table)
          .delete()
          .in(a.column, a.values.slice(i, i + IDS_PER_DELETE));
        if (error !== null) return { ok: false, message: error.message };
      }
      return { ok: true };
    },

    async unlinkScans(a) {
      for (const column of ["supersedes_scan_id", "remeasure_of"]) {
        for (let i = 0; i < a.scanIds.length; i += IDS_PER_DELETE) {
          const { error } = await dbAdmin()
            .from("scans")
            .update({ [column]: null } as TablesUpdate<"scans">)
            .in(column, a.scanIds.slice(i, i + IDS_PER_DELETE))
            .or(`site_id.is.null,site_id.not.in.(${a.siteIds.join(",")})`);
          if (error !== null) return { ok: false, message: error.message };
        }
      }
      return { ok: true };
    },

    async purgeScope(userId) {
      const sites = await dbAdmin()
        .from("sites")
        .select("id, domain")
        .eq("user_id", userId);
      if (sites.error !== null || sites.data === null) return { ok: false };
      const siteIds = sites.data.map((row) => row.id);
      const scanIds: string[] = [];
      const domains = new Set(sites.data.flatMap((row) => row.domain ?? []));
      for (let from = 0; siteIds.length > 0; from += PAGE) {
        const page = await dbAdmin()
          .from("scans")
          .select("id, domain")
          .in("site_id", siteIds)
          .order("id")
          .range(from, from + PAGE - 1);
        if (page.error !== null || page.data === null) return { ok: false };
        scanIds.push(...page.data.map((row) => row.id));
        for (const row of page.data) domains.add(row.domain);
        if (page.data.length < PAGE) break;
      }
      const hostedHosts = await hostedHostsOf(siteIds);
      const ownDomains = await unsharedDomains([...domains], userId);
      const freeReadIds = ownDomains === null ? null : await freeReadsOf(ownDomains);
      if (hostedHosts === null || ownDomains === null || freeReadIds === null) return { ok: false };
      return { ok: true, scope: { siteIds, scanIds, domains: [...domains], hostedHosts, ownDomains, freeReadIds } };
    },
  };
}

/** A hostname another account's live destination now holds is theirs to serve, and one of ReachKit's own is ours, so neither is released. */
async function hostedHostsOf(siteIds: readonly string[]): Promise<readonly string[] | null> {
  if (siteIds.length === 0) return [];
  const own = await dbAdmin()
    .from("destinations")
    .select("hostname")
    .in("site_id", siteIds)
    .eq("kind", "hosted")
    .not("hostname", "is", null);
  if (own.error !== null || own.data === null) return null;
  const hosts = [...new Set(own.data.map((row) => row.hostname))].filter((host) => !isOwnHost(host));
  if (hosts.length === 0) return [];
  const live = await dbAdmin()
    .from("destinations")
    .select("hostname, site_id")
    .in("hostname", hosts)
    .is("deleted_at", null);
  if (live.error !== null || live.data === null) return null;
  const elsewhere = new Set(live.data.filter((row) => !siteIds.includes(row.site_id)).map((row) => row.hostname));
  return hosts.filter((host) => !elsewhere.has(host));
}

/** Another account's site on the same domain reads the same profile and began with the same free scans, so both stay for it. */
async function unsharedDomains(domains: readonly string[], userId: string): Promise<readonly string[] | null> {
  if (domains.length === 0) return [];
  const { data, error } = await dbAdmin().from("sites").select("domain").in("domain", domains).neq("user_id", userId);
  if (error !== null || data === null) return null;
  const shared = new Set(data.map((row) => row.domain));
  return domains.filter((domain) => !shared.has(domain));
}

/** All but the read that shows an old free report as unread behind bot protection: without it the public report would change. */
async function freeReadsOf(domains: readonly string[]): Promise<readonly string[] | null> {
  if (domains.length === 0) return [];
  const scans = await dbAdmin().from("scans").select("id").in("domain", domains).is("site_id", null);
  if (scans.error !== null || scans.data === null) return null;
  const kept = await readsPublicReportsRestOn(domains);
  if (kept === null) return null;
  const ids: string[] = [];
  for (const scan of scans.data) {
    for (let from = 0; ; from += PAGE) {
      const reads = await dbAdmin()
        .from("fetches")
        .select("id")
        .eq("scan_id", scan.id)
        .in("source", [OWN_FETCH_SOURCE, RENDERED_FETCH_SOURCE])
        .order("id")
        .range(from, from + PAGE - 1);
      if (reads.error !== null || reads.data === null) return null;
      ids.push(...reads.data.map((row) => row.id).filter((id) => !kept.has(id)));
      if (reads.data.length < PAGE) break;
    }
  }
  return ids;
}

/** The public report is the domain's newest finished free scan: a read an older one rests on would change it if kept. */
async function readsPublicReportsRestOn(domains: readonly string[]): Promise<ReadonlySet<string> | null> {
  const [{ challengedHomeReads }, { onPageAtOf }] = await Promise.all([import("@/lib/scan/challenged"), import("@/lib/scan/rescore-row")]);
  const kept = new Set<string>();
  for (const domain of domains) {
    const { data, error } = await dbAdmin()
      .from("scans")
      .select("finished_at, report")
      .eq("domain", domain)
      .is("site_id", null)
      .in("status", ["done", "degraded"])
      .not("report", "is", null)
      .order("finished_at", { ascending: false, nullsFirst: false })
      .limit(1);
    if (error !== null || data === null) return null;
    // The report page asks as of the home read, the listing as of the scan's finish.
    for (const at of data.flatMap((scan) => [onPageAtOf(scan.report), scan.finished_at])) {
      if (at === null) continue;
      const reads = await challengedHomeReads([{ domain, at: new Date(at) }]).catch(() => null);
      if (reads === null) return null;
      for (const id of reads.values()) kept.add(id);
    }
  }
  return kept;
}

/** Takes a hosted address out of the Google account its destination row names; an account no longer in the pool has none to give back. */
async function leaveSearchConsole(hostname: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("destinations").select("search_verification").eq("hostname", hostname).not("search_verification", "is", null);
  if (error !== null || data === null) return false;
  const held = new Set(data.map((row) => (row.search_verification as SearchVerification | null)?.google?.account));
  for (const account of gscPool().accounts.filter((each) => held.has(each.client_email))) {
    if (!(await gscClient(account).remove(`https://${hostname.trim().toLowerCase()}/`))) return false;
  }
  return true;
}

let store: LifecycleStore | null = null;

export function lifecycleStore(): LifecycleStore {
  store ??= supabaseLifecycleStore();
  return store;
}
