// src/lib/account/billing/store.ts — BUILD §13
//
// Every row this module reads or writes, behind one interface, so the
// suites can supply a store instead of a database and so no file below
// holds a query of its own. The shape is `src/lib/account/store.ts`'s and
// `src/lib/mail/leads/store.ts`'s, deliberately: same three-answer
// discipline, same `dbAdmin()` cast at one boundary.
//
// **Nothing here throws.** Every method says what it did or says it could
// not. A store that cannot be read is a different fact from a store that
// holds nothing, and callers can only tell the two
// apart if "we could not tell" survives as its own answer.
//
// It reads through `dbAdmin()` throughout. A tombstoned row is hidden from `db()` by the policy,
// and the one question this module must still answer about a deleted account is whether to keep
// serving its pages — a question a policy that hid the row would answer wrong by hiding it.
import { isOwnerEmail } from "@/lib/account/owner";
import { dbAdmin, type TablesUpdate } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { pagesLive } from "@/lib/measure/publications";
import { siteZone } from "@/lib/scan/weekly/week";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { accessEndedAt, hasEnded, renews, type AccessAccount } from "./status";

/** The `users` row, as billing reads it. Narrow on purpose: a column not
 *  named here cannot be read by accident. `plan_status` is on the list
 *  because §4.7's card states what Stripe last said; the gate reads it
 *  through `payingSiteCount`, not through this row. */
export interface BillingRow {
  readonly id: string;
  readonly email: string;
  readonly checkout_session_id: string | null;
  readonly plan_status: string;
  readonly stripe_customer_id: string | null;
  readonly stripe_subscription_id: string | null;
  readonly paid_through: string;
  readonly cancelled_at: string | null;
  readonly last_subscription_event_id: string | null;
  readonly deleted_at: string | null;
}

/** What a subscription event writes. Every member is a value the vendor
 *  reported; nothing here is derived from another member. */
export interface SubscriptionFacts {
  /** `null` leaves the stored id alone. */
  readonly stripe_subscription_id: string | null;
  /** `null` leaves the stored date alone. */
  readonly paid_through: Date | null;
  readonly plan_status: string;
  /** The vendor event this write came from, or `null` where it came from
   *  something that is not an event (a resume the customer asked for). The
   *  column records the last *event* applied, so a write with no event id
   *  leaves whatever is there alone. */
  readonly eventId: string | null;
}

/** A subscription put in the place of the one the account held. */
export interface TakenSubscription {
  /** The subscription the account held when it was read. */
  readonly from: string | null;
  readonly subscriptionId: string;
  /** The Stripe customer that paid, so the portal, a refund and Start Again find this subscription. */
  readonly customerId: string;
  readonly paidThrough: Date;
  readonly planStatus: string;
  /** Stripe already has it set to end, so a stored cancellation stands. */
  readonly ends: boolean;
}

/** One site, as the hosted-retention clock reads it, with the one column of
 *  its owner that decides whether the window ever begins. */
export interface HostingRow {
  readonly id: string;
  readonly user_id: string;
  readonly hosted_serving_ends_at: string | null;
  readonly hosting_end_notice_at: string | null;
  readonly hosting_end_reminder_at: string | null;
  /** The site's zone, which every day this module tells a customer about is
   *  expressed in. */
  readonly timezone: string;
  readonly owner_deleted_at: string | null;
  readonly owner_email: string;
  readonly owner_paid_through: string;
  readonly owner_plan_status: string;
  readonly owner_cancelled_at: string | null;
  readonly owner_stripe_subscription_id: string | null;
  /** Whether a hosted page went live and was not taken down: an address saved in setup has no page to lose yet. */
  readonly hasHostedPages: boolean;
}

/** One page delivered to a site, as the month's card counts it: when it went live itself, and whether it was a refresh. */
export interface PeriodPageRow {
  readonly published_at: string;
  readonly refresh: boolean;
}

/** Which of the two notices is owed. Two names, never a count: which one is missing is what an
 * operator needs to know. */
export type HostingNotice = "access_ended" | "seven_days";

export interface BillingStore {
  /** How many sites' accounts have access at `at` (`accessEndedAt`), of `siteId` alone where given: for one site or, less
   *  every test site but the owner's own, for the day's spend ceiling. */
  payingSiteCount(at: Date, siteId?: string): Promise<{ ok: true; count: number } | { ok: false }>;

  account(userId: string): Promise<{ ok: true; account: BillingRow | null } | { ok: false }>;

  accountBySubscription(
    subscriptionId: string
  ): Promise<{ ok: true; account: BillingRow | null } | { ok: false }>;

  accountByStripeCustomer(
    customerId: string
  ): Promise<{ ok: true; account: BillingRow | null } | { ok: false }>;

  /** The subscription facts onto one account. Writes exactly the four
   *  columns `SubscriptionFacts` names and no other. `holding`: only while the account still holds
   *  that subscription, so a late event never undoes a newer one. */
  writeSubscriptionFacts(
    userId: string,
    facts: SubscriptionFacts,
    holding?: string | null
  ): Promise<{ ok: true } | { ok: false }>;

  /** Puts a paid subscription and its customer on the account, in one write. `taken` is false where
   *  another payment or a deletion got there first. */
  takeSubscription(userId: string, a: TakenSubscription): Promise<{ ok: true; taken: boolean } | { ok: false }>;

  /** Stamps or clears the cancellation. `at` of `null` clears it — resume
   *  and cancellation are one column written two ways, never two columns
   *  that could disagree about whether a plan is running. `holding` as above. */
  stampCancelled(userId: string, at: Date | null, holding?: string | null): Promise<{ ok: true } | { ok: false }>;

  /** One site's hosting row. `null` where there is no such site. */
  hosting(siteId: string): Promise<{ ok: true; site: HostingRow | null } | { ok: false }>;

  /** Every site owned by one account. Resume clears the retention clock on
   *  all of them; cancellation reads them to answer "have you any hosted
   *  pages at all". */
  hostingForAccount(userId: string): Promise<{ ok: true; sites: readonly HostingRow[] } | { ok: false }>;

  /** Sites whose first notice has not gone and whose paid-through day has passed. `hosting-end.ts` decides
   *  which of them have ended. */
  sitesPastPaidThrough(now: Date): Promise<{ ok: true; sites: readonly HostingRow[] } | { ok: false }>;

  /** Sites whose serving stops on or before `before`: the reminder's window. */
  sitesServingEndingBy(before: Date): Promise<{ ok: true; sites: readonly HostingRow[] } | { ok: false }>;

  /** Clears the day serving stops and both notice stamps, for a customer who came back. */
  clearHostingEnd(siteId: string): Promise<{ ok: true } | { ok: false }>;

  /** One notice's stamp and the day it told, in one write. Written only after the mail seam reports a send. */
  stampHostingNotice(
    siteId: string,
    which: HostingNotice,
    at: Date,
    stopsOn: Date
  ): Promise<{ ok: true } | { ok: false }>;

  /** The pages delivered to a site in `[from, to)` that are still up, and what every weekly or deep pass finished in that span stored for the counts. */
  period(
    siteId: string,
    from: Date,
    to: Date
  ): Promise<
    | { ok: true; pages: readonly PeriodPageRow[]; reports: readonly unknown[] }
    | { ok: false }
  >;
}

const HELD = "stripe_subscription_id";

const BILLING_COLUMNS =
  "id, email, checkout_session_id, plan_status, stripe_customer_id, stripe_subscription_id, paid_through, cancelled_at, last_subscription_event_id, deleted_at";

/** The join `sites` needs to answer both hosting questions in one read.
 *  PostgREST spells an embedded parent this way; the two owner columns are
 *  flattened by `toHostingRow` so no caller below meets the nesting. */
const HOSTING_COLUMNS =
  "id, user_id, hosted_serving_ends_at, hosting_end_notice_at, hosting_end_reminder_at, timezone, users!inner(deleted_at, email, paid_through, plan_status, cancelled_at, stripe_subscription_id), publications(destination, published_at, unpublished_at)";

interface HostingJoinRow {
  id: string;
  user_id: string;
  hosted_serving_ends_at: string | null;
  hosting_end_notice_at: string | null;
  hosting_end_reminder_at: string | null;
  timezone: string | null;
  users: AccessAccount;
  publications: { destination: string; published_at: string | null; unpublished_at: string | null }[] | null;
}

function toHostingRow(row: HostingJoinRow): HostingRow {
  return {
    id: row.id,
    user_id: row.user_id,
    hosted_serving_ends_at: row.hosted_serving_ends_at,
    hosting_end_notice_at: row.hosting_end_notice_at,
    hosting_end_reminder_at: row.hosting_end_reminder_at,
    timezone: siteZone(row.timezone),
    owner_deleted_at: row.users.deleted_at,
    owner_email: row.users.email,
    owner_paid_through: row.users.paid_through,
    owner_plan_status: row.users.plan_status,
    owner_cancelled_at: row.users.cancelled_at,
    owner_stripe_subscription_id: row.users.stripe_subscription_id,
    hasHostedPages: (row.publications ?? []).some((page) => page.destination === "hosted" && page.published_at !== null && page.unpublished_at === null),
  };
}

const NOTICE_COLUMN = {
  access_ended: "hosting_end_notice_at",
  seven_days: "hosting_end_reminder_at",
} as const satisfies Record<HostingNotice, string>;

/** The accounts whose site holds the domain. One that ended or was deleted holds nothing. Throws where the read fails. */
export async function accountsHolding(domain: string): Promise<string[]> {
  const { data, error } = await dbAdmin().from("sites").select("user_id, users!inner(email, plan_status, paid_through, cancelled_at, stripe_subscription_id, deleted_at)").eq("domain", domain);
  if (error) throw new Error(`accountsHolding: ${error.message}`);
  const now = new Date();
  return data.filter(({ users }) => users.deleted_at === null && !hasEnded(users, now)).map((site) => site.user_id);
}

/** The accounts whose plan runs and renews at `at`. Throws where the read fails. */
export async function accountsRenewing(at: Date): Promise<ReadonlySet<string>> {
  const { data, error } = await everyRow(() => dbAdmin().from("users").select("id, email, plan_status, paid_through, cancelled_at, stripe_subscription_id, deleted_at").order("id"));
  if (error !== null) throw new Error(`accountsRenewing: ${error.message}`);
  return new Set(data.filter((account) => renews(account) && accessEndedAt(account, at) === null).map((account) => account.id));
}

export function supabaseBillingStore(): BillingStore {
  async function oneAccount(
    column: string,
    value: string
  ): Promise<{ ok: true; account: BillingRow | null } | { ok: false }> {
    const { data, error } = await dbAdmin()
      .from("users")
      .select(BILLING_COLUMNS)
      .eq(column, value)
      .limit(1);
    if (error) return { ok: false };
    return { ok: true, account: data?.[0] ?? null };
  }

  return {
    async payingSiteCount(at, siteId) {
      // A site with no account is excluded by the inner join, so the gate fails closed.
      const { data, error } = await everyRow(() => {
        const sites = dbAdmin().from("sites").select("id, domain, is_test, users!inner(email, plan_status, paid_through, cancelled_at, stripe_subscription_id, deleted_at)");
        return (siteId === undefined ? sites : sites.eq("id", siteId)).order("id");
      });
      if (error) return { ok: false };
      // The owner's own site is marked as a test site too, and counts as one.
      const test = (site: (typeof data)[number]) => isTestCustomer(site.domain) || (site.is_test && !isOwnerEmail(site.users.email));
      return { ok: true, count: data.filter((site) => (siteId !== undefined || !test(site)) && accessEndedAt(site.users, at) === null).length };
    },

    account: (userId) => oneAccount("id", userId),
    accountBySubscription: (subscriptionId) => oneAccount("stripe_subscription_id", subscriptionId),
    accountByStripeCustomer: (customerId) => oneAccount("stripe_customer_id", customerId),

    async writeSubscriptionFacts(userId, facts, holding) {
      const write = dbAdmin()
        .from("users")
        .update({
          ...(facts.stripe_subscription_id === null ? {} : { stripe_subscription_id: facts.stripe_subscription_id }),
          ...(facts.paid_through === null ? {} : { paid_through: facts.paid_through.toISOString() }),
          plan_status: facts.plan_status,
          ...(facts.eventId === null ? {} : { last_subscription_event_id: facts.eventId }),
        })
        .eq("id", userId);
      const { data, error } = await (holding === undefined ? write : write.filter(HELD, holding === null ? "is" : "eq", holding)).select("id");
      return error || (holding !== undefined && data.length === 0) ? { ok: false } : { ok: true };
    },

    async takeSubscription(userId, a) {
      const { data, error } = await dbAdmin()
        .from("users")
        .update({
          stripe_subscription_id: a.subscriptionId,
          stripe_customer_id: a.customerId,
          paid_through: a.paidThrough.toISOString(),
          plan_status: a.planStatus,
          ...(a.ends ? {} : { cancelled_at: null }),
        })
        .eq("id", userId)
        .filter(HELD, a.from === null ? "is" : "eq", a.from)
        .is("deleted_at", null)
        .select("id");
      return error ? { ok: false } : { ok: true, taken: data.length > 0 };
    },

    async stampCancelled(userId, at, holding) {
      const write = dbAdmin()
        .from("users")
        .update({ cancelled_at: at === null ? null : at.toISOString() })
        .eq("id", userId);
      const { data, error } = await (holding === undefined ? write : write.filter(HELD, holding === null ? "is" : "eq", holding)).select("id");
      return error || (holding !== undefined && data.length === 0) ? { ok: false } : { ok: true };
    },

    async hosting(siteId) {
      const { data, error } = await dbAdmin()
        .from("sites")
        .select(HOSTING_COLUMNS)
        .eq("id", siteId)
        .limit(1);
      if (error) return { ok: false };
      const row = data?.[0];
      return { ok: true, site: row === undefined ? null : toHostingRow(row) };
    },

    async hostingForAccount(userId) {
      const { data, error } = await dbAdmin()
        .from("sites")
        .select(HOSTING_COLUMNS)
        .eq("user_id", userId);
      if (error) return { ok: false };
      return { ok: true, sites: (data ?? []).map(toHostingRow) };
    },

    async sitesPastPaidThrough(now) {
      const { data, error } = await everyRow(() => dbAdmin()
        .from("sites")
        .select(HOSTING_COLUMNS)
        .is("hosting_end_notice_at", null)
        .lte("users.paid_through", now.toISOString())
        .order("id"));
      if (error) return { ok: false };
      return { ok: true, sites: (data ?? []).map(toHostingRow) };
    },

    async sitesServingEndingBy(before) {
      const { data, error } = await everyRow(() => dbAdmin()
        .from("sites")
        .select(HOSTING_COLUMNS)
        .not("hosted_serving_ends_at", "is", null)
        .lte("hosted_serving_ends_at", before.toISOString())
        .order("id"));
      if (error) return { ok: false };
      return { ok: true, sites: (data ?? []).map(toHostingRow) };
    },

    async clearHostingEnd(siteId) {
      const patch = { hosted_serving_ends_at: null, hosting_end_notice_at: null, hosting_end_reminder_at: null };
      const { error } = await dbAdmin().from("sites").update(patch).eq("id", siteId);
      return error ? { ok: false } : { ok: true };
    },

    async stampHostingNotice(siteId, which, at, stopsOn) {
      const { error } = await dbAdmin()
        .from("sites")
        .update({ [NOTICE_COLUMN[which]]: at.toISOString(), hosted_serving_ends_at: stopsOn.toISOString() } as TablesUpdate<"sites">)
        .eq("id", siteId);
      return error ? { ok: false } : { ok: true };
    },

    async period(siteId, from, to) {
      const [pages, weekly, deep] = await Promise.all([
        everyRow(() => dbAdmin()
          .from("publications")
          .select("id, live_url, published_at, unpublished_at, drafts!inner(scheduled_for, transitions, correction:meta->correction, opportunities!inner(type))")
          .eq("site_id", siteId)
          .eq("delivery_state", "delivered")
          .gte("published_at", from.toISOString())
          .order("id")),
        // The small copy the database keeps of a weekly report holds every key counted here; whole reports take seconds from a cold disk.
        everyRow(() => dbAdmin()
          .from("scans")
          .select("id, tile_reads")
          .eq("site_id", siteId)
          .eq("tier", "weekly")
          .in("status", ["done", "degraded"])
          .not("report", "is", null)
          .gte("created_at", from.toISOString())
          .lt("created_at", to.toISOString())
          .order("id")),
        // A deep pass has no such copy.
        everyRow(() => dbAdmin()
          .from("scans")
          .select("id, report")
          .eq("site_id", siteId)
          .eq("tier", "deep")
          .in("status", ["done", "degraded"])
          .not("report", "is", null)
          .gte("created_at", from.toISOString())
          .lt("created_at", to.toISOString())
          .order("id")),
      ]);
      if (pages.error || weekly.error || deep.error) return { ok: false };
      return {
        ok: true,
        // Read past `to`: a page of the period may stand as a version that went live after it.
        pages: pagesLive(pages.data.map((row) => ({ ...row, published_at: row.published_at! })))
          .filter(({ page }) => Date.parse(page.published_at) < to.getTime())
          .map(({ page }) => ({ published_at: page.published_at, refresh: page.drafts.opportunities.type === "refresh_page" })),
        reports: [...weekly.data.map((row) => row.tile_reads), ...deep.data.map((row) => row.report)],
      };
    },
  };
}

let store: BillingStore | null = null;

/** The store every function in this module reads. Lazily constructed, so
 *  importing this module does not construct a client. */
export function billingStore(): BillingStore {
  if (store === null) store = supabaseBillingStore();
  return store;
}
