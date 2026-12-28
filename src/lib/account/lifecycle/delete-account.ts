// BUILD §4.7, §13, §14 — delete account: signed out, subscription ended,
// tombstone stamped, the churn row kept, and one Goodbye mail.
//
// The order the clauses fall due, each step a precondition of the next:
//
//  1. every subscription ends **at once**, "with no further charge and no
//     remaining paid access", through the billing module's own seam; first,
//     so no failure leaves pages down while billing continues;
//  2. the take-down loop runs, taking pages down at their destinations;
//  3. the tombstone and the promised purge date are stamped together (two columns, and no `DELETE`
//     of any kind);
//  4. every session is ended; the tombstone alone already refuses each one;
//  5. the name and address go on the churn list, which the purge never reads;
//  6. one Goodbye `account` mail goes to the address being deleted, naming
//     any page still live and the DNS record that is no longer needed.
//
// **Up to the tombstone, a step that fails stops the ones after it**, and
// pressing again finishes the run. After it the account is gone, so a failure
// is logged and the Goodbye still goes. A tombstone stamped after a
// take-down that never ran would leave the customer's pages live at their
// own destinations with no ReachKit surface left to say so.
//
// **There is no second switch for hosted serving.** `servingStateOf`
// reads the tombstone directly and answers `account_deleted` from the moment
// it is stamped, which outranks the retention window and means that window
// never begins — so neither hosting notice is ever due for this site.
//
// **The mail is composed after the tombstone**, and that only works because deletion is a tombstone
// rather than a delete: the rows are present and hidden, and `dbAdmin()` is the one client that
// still reaches them.
import { ERASURE_DAYS } from "@/lib/config/constants";
import { formatMailDate } from "@/lib/mail/blocks/format";
import { oweMail } from "@/lib/mail/unsent";
import { invalidateHosted } from "@/lib/publish/destinations/hosted/cache";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { endSubscriptionNow } from "../billing";
import { sendGoodbye } from "./goodbye";
import { lifecycleStore } from "./store";
import { unpublishEverything, type UnpublishAllResult } from "./unpublish-all";

export interface DeleteAccountResult {
  readonly signedOut: true;
  readonly subscriptionEndedAt: Date;
  readonly stillLive: UnpublishAllResult["stillLive"];
  readonly purgeDueAt: Date;
  /** Whether the Goodbye went now; where it could not, its reason is stored and the maintenance tick tries again. */
  readonly mailSent: boolean;
}

export type DeleteAccount =
  | { ok: true; result: DeleteAccountResult }
  | { ok: false; reason: "store" | "no_site" | "unpublish" | "subscription" | "already_deleted" };

export async function deleteAccount(a: {
  siteId: string;
  now?: Date;
}): Promise<DeleteAccount> {
  const now = a.now ?? new Date();
  const store = lifecycleStore();

  const read = await store.site(a.siteId);
  if (!read.ok) return { ok: false, reason: "store" };
  if (read.site === null) return { ok: false, reason: "no_site" };
  const userId = read.site.user_id;

  const account = await store.account(userId);
  if (!account.ok || account.account === null) return { ok: false, reason: "store" };

  // 1 — every subscription, at once. `hasActiveAccess` is false from here, and a retry finds it already ended.
  const ended = await endSubscriptionNow(userId, now, "every");
  if (!ended.ok) return { ok: false, reason: "subscription" };

  // 2 — the take-down.
  const takenDown = await unpublishEverything({ siteId: a.siteId, userId, now });
  if (!takenDown.ok) return { ok: false, reason: "unpublish" };

  // 3 — the tombstone and the promised date, stored rather than computed.
  const purgeDueAt = new Date(now.getTime() + ERASURE_DAYS * DAY_MS);
  const stamped = await store.stampTombstone(userId, { deletedAt: now, purgeDueAt });
  if (!stamped.ok) return { ok: false, reason: "store" };
  // Another confirmation finished first: its date and its Goodbye stand.
  if (!stamped.stamped) {
    // A payment that landed meanwhile runs a new plan: pressing again ends it.
    const since = await store.account(userId);
    return { ok: false, reason: since.ok && since.account?.deleted_at !== null ? "already_deleted" : "subscription" };
  }
  // Every cached address on the site answers 410 from the next request.
  invalidateHosted({ siteId: a.siteId });

  // 4 — every session, not this one alone.
  const sessions = await store.endSessions(userId, now);
  if (!sessions.ok) console.error(JSON.stringify({ event: "deleted_account_sessions_unended", userId }));

  // 5 — the churn list, kept past the purge; a failure is logged and never undoes the deletion.
  const kept = await store.keepChurnedContact({
    email: account.account.email,
    name: account.account.name ?? null,
    at: now,
  });
  if (!kept.ok) console.error(JSON.stringify({ event: "churned_contact_unwritten", userId }));

  // 6 — one Goodbye, always.
  const stillLive = takenDown.result.stillLive;
  const destinations = await store.destinations(a.siteId);
  const host = destinations.ok ? destinations.destinations.find((row) => row.kind === "hosted" && row.hostname !== null)?.hostname : null;
  const facts = {
    ...(host == null ? {} : { host }),
    ...((await store.freeReportStays(a.siteId)) ? { freeReport: true as const } : {}),
    stillLive: stillLive.reduce((sum, row) => sum + row.liveUrls.length, 0),
    erasedBy: formatMailDate(purgeDueAt, read.site.timezone),
  };
  const unsent = await sendGoodbye(userId, facts);
  if (unsent !== null) await oweMail({ mail: "goodbye", id: userId, facts }, unsent, a.siteId);

  return {
    ok: true,
    result: {
      signedOut: true,
      subscriptionEndedAt: ended.endedAt,
      stillLive,
      purgeDueAt,
      mailSent: unsent === null,
    },
  };
}
