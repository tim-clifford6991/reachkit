// src/lib/account/provisioning/due-work.ts — BUILD §13
//
// The two due-work queries behind the backstops, so that a founder who has paid is written to at 15
// minutes and has an open account within the hour, whatever the webhook did.
//
// Both take an explicit `now`. Due-ness is then a pure function of a clock
// this module is handed, testable at 14:59 and 15:01 without travelling in
// time and without a scheduler.
//
// **The two read different places, and the difference is the point.**
//
//   · `paymentsAwaitingSignIn` reads our own `users` rows: a payment that
//     reached us, an account that opened, and nobody signed in. The clock
//     it compares against is `users.created_at` rather than the charge
//     instant. The row is written by the webhook within seconds of the
//     charge, so the two differ by the webhook's own latency; and where the
//     webhook never ran there is no row at all, which is precisely the case
//     the *other* query covers. Reading the vendor every fifteen minutes to
//     recover those seconds would be a vendor listing per tick, forever,
//     for no fact anybody acts on.
//
//   · `paymentsWithoutAccounts` reads the vendor: a completed session with
//     no `users` row is, by construction, invisible to our own tables. This
//     is the only query in the product that must go to Stripe to find out
//     what we do not have.
//
// Neither writes anything. `chase.ts` and `backstop.ts` own what happens to
// what these return.
import { PAYMENT_BACKSTOP_LOOKBACK_H, PAYMENT_BACKSTOP_MINUTES, PAYMENT_CHASE_MINUTES } from "@/lib/config/constants";
import { isOwnerAlias } from "../owner";
import { accountStore } from "../store";
import { stripe, type Stripe } from "../stripe/client";

/** Every account whose payment completed at least `PAYMENT_CHASE_MINUTES`
 *  ago, at which nobody has signed in and which has not already been
 *  chased. Returned as checkout session ids, which is what
 *  `chaseSignIn` takes. */
export async function paymentsAwaitingSignIn(now: Date): Promise<readonly string[]> {
  const before = new Date(now.getTime() - PAYMENT_CHASE_MINUTES * 60 * 1000);
  const read = await accountStore().accountsAwaitingSignIn(before);
  // An unread store is not an empty one: the runner reports the throw, and the next tick asks again.
  if (!read.ok) throw new Error("accounts awaiting sign-in unreadable");
  return read.accounts
    .map((account) => account.checkout_session_id)
    .filter((sessionId): sessionId is string => sessionId !== null);
}

/** Every completed Checkout Session charged at least
 *  `PAYMENT_BACKSTOP_MINUTES` ago for which no account exists. */
export async function paymentsWithoutAccounts(now: Date): Promise<readonly string[]> {
  const cutoff = Math.floor((now.getTime() - PAYMENT_BACKSTOP_MINUTES * 60 * 1000) / 1000);
  // A lower bound as well as an upper one: without it this listing walks
  // every session this product has ever taken, every tick, forever.
  const floor = cutoff - PAYMENT_BACKSTOP_LOOKBACK_H * 60 * 60;

  // A vendor that cannot list throws: the runner reports it, where an empty list would hide the backstop going blind.
  const sessions = await stripe().checkout.sessions.list({
    created: { gte: floor, lte: cutoff },
    status: "complete",
    limit: 100,
    // The subscription rides the same listing, so a second purchase
    // already settled is recognised without a further vendor call.
    expand: ["data.subscription"],
  });

  const store = accountStore();
  const due: string[] = [];
  for (const session of sessions.data) {
    if (paidAt(session) > cutoff) continue;
    const existing = await store.accountByCheckoutSession(session.id);
    // An unreadable store must not make a session look unprovisioned: the
    // backstop would then try to open an account that already exists.
    if (!existing.ok) continue;
    if (existing.account !== null) continue;
    if (await secondPurchaseSettled(session)) continue;
    if (await restartApplied(session)) continue;
    due.push(session.id);
  }
  return due;
}

/** When the buyer paid, in Stripe's seconds. The listing is bounded by when the checkout opened, which can be hours
 *  earlier; the subscription is created as it completes. */
function paidAt(session: Stripe.Checkout.Session): number {
  const { subscription } = session;
  return subscription !== null && typeof subscription === "object" ? subscription.created : session.created;
}

/** A second purchase whose subscription has already been cancelled.
 *
 * A second payment from an address that already has an account never gets
 * an account of its own, so without this it stays "a payment without an
 * account" for the whole listing window: every tick for a day handed it to
 * the backstop, which cancelled again and mailed the founder again. The
 * cancellation is the stamp — it is the vendor's own record that
 * `duplicates.ts` has done its part, and the listing already carries it.
 * Both halves are required: a first payment whose subscription was
 * cancelled still has no account, and it is still owed one. */
async function secondPurchaseSettled(session: Stripe.Checkout.Session): Promise<boolean> {
  const subscription = session.subscription;
  if (subscription === null || typeof subscription !== "object") return false;
  if (subscription.status !== "canceled") return false;
  const email = session.customer_details?.email ?? null;
  if (email === null) return false;
  // Paid from one of our own test addresses: provisioning cancelled it, account or not.
  if (isOwnerAlias(email)) return true;
  const holder = await accountStore().accountByEmail(email);
  // Unreadable is not settled: the backstop runs, and provisioning's own
  // constraints decide.
  return holder.ok && holder.account !== null;
}

/** A restart opens no account of its own: it is done once the account holds its subscription. */
async function restartApplied(session: Stripe.Checkout.Session): Promise<boolean> {
  const subscription = session.subscription;
  if (session.metadata?.originKind !== "restart" || subscription === null) return false;
  const { billingStore } = await import("@/lib/account/billing");
  const held = await billingStore().accountBySubscription(typeof subscription === "string" ? subscription : subscription.id);
  return held.ok && held.account !== null;
}
