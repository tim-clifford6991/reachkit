// src/lib/account/provisioning/provision.ts — BUILD §13
//
// One verified completed payment becomes exactly one account, one site and
// one running subscription.
//
// §13, in order: "upsert user, create site (domain null if scanless — asked
// at setup), stamp lead converted, send magic link → /setup." The onboarding
// deep pass is not started here: setup's Check and finish send it, once the
// founder has confirmed their rivals, under the `setup-${siteId}` key.
//
// **Two idempotency keys, and they mean different things.**
//   · `users.checkout_session_id` — this payment, seen before. A replay.
//     Nothing was bought twice, so nothing happens.
//   · `lower(users.email)` — this person, seen before. With nothing running,
//     their account comes back on this subscription; with one running, it is a
//     second purchase, cancelled and told, which `duplicates.ts` holds.
// Both are database constraints, so a race between two deliveries is
// decided by the database rather than by whichever handler read first.
//
// **Nothing here fabricates a domain.** The site's domain is the one the report behind the purchase
// measured, read from the scan row that `resolveOrigin` already checked. A scanless purchase makes
// a site with a null domain (§13's own words) until setup asks for an address, and the payer's
// email domain is never read as one.
//
// **`plan_status` is set at the insert; `paid_through` immediately after it.** `users.paid_through`
// is the whole of the access gate, and provisioning is its first writer, through `openSubscription`
// at step 2b. It is a second write and not a column on the insert on purpose: the value comes from
// the *subscription*, which is a second vendor object, and a retrieve that failed must still leave
// an account open rather than refusing a paid customer their account over a date a webhook will
// supply seconds later. The column's own default keeps the row legal in that window, and the result
// asks for a redelivery, whose replay branch opens it.
import { recordCheckoutFacts, type CheckoutFacts } from "../checkout/record";
import { capture } from "@/lib/analytics";
import { takePlace } from "@/lib/account/offer/places";
import { reportPaid } from "@/lib/mail/ops/paid";
import type { CameBack } from "@/lib/mail/templates/magic-link";
import { recordOpsEvent } from "@/lib/ops/events";
import { invalidateOffer } from "@/lib/scan/report-cache";
import { accountStore } from "../store";
import { domainOfPurchase, keepsWebsite, tellSharedWebsite } from "../website";
import type { StripeMode } from "../stripe/client";
import { crossesMode, isTestAddress, sessionMode } from "../stripe/mode";
import { handleSecondPurchase } from "./duplicates";
import { convertLead } from "./lead-conversion";
import { oncePerCheckout } from "./once";
import { sendSignInLink, type SignInMailOutcome } from "./sign-in-mail";

export interface ProvisionResult {
  readonly userId: string | null;
  readonly siteId: string | null;
  readonly created: boolean;
  readonly duplicate?: "replay" | "second_purchase";
  /** Why nothing was created, where nothing was. Never a vendor string. */
  readonly refused?: "session_not_complete" | "vendor" | "store" | "test_mode";
  /** A temporary failure left this payment unfinished; a redelivery finishes it. */
  readonly retry?: boolean;
  readonly signIn?: SignInMailOutcome;
  /** A website's name was bought too, so one more step is ahead before we buy it. */
  readonly named?: boolean;
  /** When Stripe opened the paid session (seconds), wherever it was read. */
  readonly openedAt?: number;
}

export async function provisionFromPayment(sessionId: string): Promise<ProvisionResult> {
  // 1. The facts the session collected, read before anything is created. A session that did not
  //    complete stops here and opens nothing.
  const mode = await sessionMode(sessionId);
  const recorded = await recordCheckoutFacts(sessionId, mode);
  if (!recorded.ok) {
    const refused = recorded.reason === "session_incomplete_facts" ? "vendor" : recorded.reason;
    logProvision({ sessionId, outcome: refused });
    const retry = recorded.reason === "vendor" && recorded.transient === true;
    return { userId: null, siteId: null, created: false, refused, retry };
  }
  const facts = recorded.facts;
  // A test payment opens the test customer and nobody else; a main one at its address buys nothing, and is cancelled and told.
  const forTest = await isTestAddress(facts.email);
  if (mode === "test" && (facts.livemode || !forTest)) {
    logProvision({ sessionId, outcome: "test_mode" });
    return { userId: null, siteId: null, created: false, refused: "test_mode" };
  }
  if (mode === "main" && forTest) return secondPurchase(sessionId, facts, null, mode);
  // Before anything is written, cancelled or mailed: even `ensureUser` below ends the customer's last sign-in link.
  if (!facts.livemode) {
    const held = facts.origin.kind === "restart" ? await (await import("@/lib/account/billing")).billingStore().account(facts.origin.userId) : await accountStore().accountByEmail(facts.email);
    const refused = !held.ok ? "store" : (await crossesMode(mode, facts.livemode, held.account)) ? "test_mode" : null;
    if (refused !== null) {
      logProvision({ sessionId, outcome: refused });
      return { userId: null, siteId: null, created: false, refused, retry: refused === "store" };
    }
  }
  if (facts.origin.kind === "restart") return comeBack(sessionId, facts, facts.origin.userId, mode);

  // 2. The account. The insert is the idempotency check: two deliveries
  //    racing each other both attempt it and the database decides. A replay
  //    already seen is answered first, because the insert's `ensureUser`
  //    mints a link for a known address and so kills the one already sent.
  const store = accountStore();
  const seen = await store.accountByCheckoutSession(sessionId);
  // An unread row may be a replay, whose sent link the insert would end.
  if (!seen.ok) return storeFailed(sessionId);
  if (seen.account !== null) return replayOf(sessionId, seen.account, facts, mode);
  const known = await store.accountByEmail(facts.email);
  if (!known.ok) return storeFailed(sessionId);
  if (known.account !== null) return comeBack(sessionId, facts, known.account.id, mode);
  const inserted = await store.insertAccount({
    email: facts.email,
    checkoutSessionId: sessionId,
    stripeCustomerId: facts.stripeCustomerId,
  });

  if (!inserted.ok && inserted.conflict === "checkout_session_id") {
    const existing = await store.accountByCheckoutSession(sessionId);
    return replayOf(sessionId, existing.ok ? existing.account : null, facts, mode);
  }

  // Another payment from the address opened its account since the read above.
  if (!inserted.ok && inserted.conflict === "email") {
    const since = await store.accountByEmail(facts.email);
    if (!since.ok) return storeFailed(sessionId);
    return since.account === null ? secondPurchase(sessionId, facts, null, mode) : comeBack(sessionId, facts, since.account.id, mode);
  }

  if (!inserted.ok) return storeFailed(sessionId);

  const userId = inserted.id;

  // 2b. The gate. `users.paid_through` is the whole of the access
  //     gate, and this is where it stops being the column's default and becomes the subscription's
  //     own period end. It is done here rather than left to `customer.subscription.created` because
  //     the two deliveries are not ordered: an account opened after that event had already been
  //     dropped for having no account would sit on the default until its first renewal.
  let opened = true;
  if (facts.subscriptionId !== null) {
    const { openSubscription } = await import("@/lib/account/billing");
    const opening = await openSubscription({ userId, subscriptionId: facts.subscriptionId, mode });
    opened = opening.ok || !opening.transient;
  }

  // 2c. The founder place.
  const place = await holdPlace(sessionId, userId, facts);

  // 3. The site. Its domain is the report's, else that of the free page mailed to the payer's address, or null where there was neither.
  const bought = await boughtBy(facts), { domain } = bought;
  const site = await insertSiteOf(userId, bought, facts, mode);
  const marked = await siteSold(userId, site.siteId, facts);

  // 4. The lead converted, so the nurture sequence stops at its next touch; the report's own leads too, whatever address paid.
  await convertLead({ email: facts.email, scanId: facts.origin.kind === "report" ? facts.origin.scanId : null }, new Date());

  // 5. The sign-in link, inside the minute.
  const signIn = await sendSignInLink({ userId, email: facts.email, afterPayment: { siteId: site.siteId, place, subscriptionId: facts.subscriptionId, mode, name: facts.origin.kind === "site" ? facts.origin.name : null } });

  logProvision({ sessionId, outcome: "created" });
  // The second of the three product events. Awaited — this runs inside the webhook's own work and
  // nothing downstream waits on it — and the seam swallows every failure, so a vendor that is down
  // never makes a provisioned account look unprovisioned.
  // Neither counts the test customer, who paid nothing.
  if (mode === "main") {
    await capture("paid", { subject: userId });
    // Only the account's first opening tells the owner, so a redelivery or a retried provisioning mails nothing.
    await reportPaid({ place, subscriptionId: facts.subscriptionId, domain });
  }

  return { userId, siteId: site.siteId, created: true, named: namedIn(facts), signIn, openedAt: facts.openedAt, retry: !opened || site.retry || !marked };
}

function storeFailed(sessionId: string): ProvisionResult {
  logProvision({ sessionId, outcome: "store" });
  return { userId: null, siteId: null, created: false, refused: "store", retry: true };
}

/** A second subscription beside a running one: `duplicates.ts` cancels it and tells them. */
async function secondPurchase(sessionId: string, facts: CheckoutFacts, userId: string | null, mode: StripeMode, closed = false): Promise<ProvisionResult> {
  const cancelled = await handleSecondPurchase({ sessionId, email: facts.email, customerId: facts.stripeCustomerId, userId, closed, mode });
  logProvision({ sessionId, outcome: "second_purchase" });
  return {
    userId,
    siteId: await siteOf(userId),
    created: false,
    duplicate: "second_purchase",
    openedAt: facts.openedAt,
    // A refused cancel bills again every month; a redelivery tries it again.
    retry: cancelled === "not cancelled",
  };
}

async function siteOf(userId: string | null): Promise<string | null> {
  const read = userId === null ? null : await accountStore().siteForAccount(userId);
  return read?.ok === true ? read.siteId : null;
}

/** This payment, again. Nothing was bought twice: no mail and no link; the
 *  one write is the subscription an earlier delivery failed to open. */
async function replayOf(
  sessionId: string,
  account: { id: string } | null,
  facts: CheckoutFacts,
  mode: StripeMode
): Promise<ProvisionResult> {
  // A delivery that stopped before the place was written, or failed to write it, finishes it here.
  if (account !== null) await holdPlace(sessionId, account.id, facts);
  const opened = account === null || facts.subscriptionId === null || (await openIfMissing(account.id, facts.subscriptionId, mode));
  const read = account === null ? null : await accountStore().siteForAccount(account.id);
  // A delivery that stopped or failed before the site was written writes it here.
  const site = account !== null && read?.ok === true && read.siteId === null ? await insertSiteOf(account.id, await boughtBy(facts), facts, mode) : { siteId: read?.ok === true ? read.siteId : null, retry: false };
  // A late replay finds a site that may have its own website by now, which is never turned into a homepage.
  const marked = account === null || (await siteSold(account.id, read?.ok === true && read.domain !== null ? null : site.siteId, facts));
  logProvision({ sessionId, outcome: "replay" });
  return {
    userId: account?.id ?? null,
    siteId: site.siteId,
    created: false,
    duplicate: "replay",
    named: namedIn(facts),
    openedAt: facts.openedAt,
    retry: !opened || site.retry || !marked,
  };
}

/** The account's one site, on the purchase's domain, or on none where that website has a customer: setup asks for another, and the owner is told.
 *  A conflict is a racing delivery's site, so only another failure asks for a redelivery. */
async function insertSiteOf(userId: string, bought: Bought, facts: CheckoutFacts, mode: StripeMode): Promise<{ siteId: string | null; retry: boolean }> {
  const store = accountStore();
  const held = bought.domain === null ? { ok: true as const, by: [] } : await store.domainHeld(bought.domain, userId);
  if (!held.ok) return { siteId: null, retry: true };
  let taken = held.by.length > 0;
  const { domain, scanId } = taken ? { domain: null, scanId: null } : bought;
  const site = await store.insertSite({ userId, domain, provisionedFromScanId: scanId, isTest: mode === "test" });
  if (site.ok) {
    // One that could not be asked about, or not cleared, is refused at setup.
    if (domain !== null && (await keepsWebsite({ userId, domain })) === false) {
      await store.clearWebsite(site.id);
      taken = true;
    }
    if (taken && mode === "main") await tellSharedWebsite(facts.stripeCustomerId, bought.domain!);
    return { siteId: site.id, retry: false };
  }
  if (site.conflict !== true) return { siteId: null, retry: true };
  const read = await store.siteForAccount(userId);
  return { siteId: read.ok ? read.siteId : null, retry: false };
}

const namedIn = ({ origin }: CheckoutFacts): boolean => origin.kind === "site" && origin.name !== null;

/** What a website's payment bought beside the pages: its name, and a homepage on `siteId`, null where the site has one. False only where a redelivery should try again. */
async function siteSold(userId: string, siteId: string | null, facts: CheckoutFacts): Promise<boolean> {
  const name = facts.origin.kind === "site" ? facts.origin.name : null;
  const paid = name === null || (await (await import("@/lib/site-start")).startPaid({ userId, email: facts.email, name, invoiceId: facts.invoiceId }));
  return (await markedForHomepage(siteId, facts)) && paid;
}

/** A business that paid for its site has no website, so its site is marked before setup can ask for one; false only where a redelivery should try again. */
async function markedForHomepage(siteId: string | null, facts: CheckoutFacts): Promise<boolean> {
  if (facts.origin.kind !== "site" || siteId === null) return true;
  try {
    await (await import("@/lib/market/homepage-store")).markHomepage(siteId);
    return true;
  } catch (error) {
    console.error(JSON.stringify({ event: "homepage_not_marked", siteId, detail: String(error) }));
    return false;
  }
}

/** A customer who has an account pays again, on Settings or on a public page. With nothing running the subscription goes
 *  onto that account, with no new account, place or owner mail; beside a running one it is a second purchase. */
async function comeBack(sessionId: string, facts: CheckoutFacts, userId: string, mode: StripeMode): Promise<ProvisionResult> {
  const { restartFromCheckout } = await import("@/lib/account/billing");
  const outcome = facts.subscriptionId === null ? "refused" : await restartFromCheckout({ userId, customerId: facts.stripeCustomerId, subscriptionId: facts.subscriptionId, mode });
  if (outcome === "refused" || outcome === "closed") return secondPurchase(sessionId, facts, userId, mode, outcome === "closed");
  logProvision({ sessionId, outcome: `restart_${outcome}` });
  const read = await accountStore().siteForAccount(userId);
  const siteId = read.ok ? read.siteId : null;
  const back = { userId, siteId, created: false, openedAt: facts.openedAt };
  if (outcome !== "applied" || !read.ok) return { ...back, retry: outcome !== "over" };
  // An account that came back without a website is asked about its business too.
  if (!(await siteSold(userId, read.domain === null ? siteId : null, facts))) return { ...back, retry: true };
  // An ended account blocks no one, so its website may have a new customer by now.
  if (mode === "main" && read.domain !== null) {
    const held = await accountStore().domainHeld(read.domain, userId);
    if (held.ok && held.by.length > 0) await tellSharedWebsite(facts.stripeCustomerId, read.domain);
  }

  await convertLead({ email: facts.email, scanId: facts.origin.kind === "report" ? facts.origin.scanId : null }, new Date());
  // Start Again returns to Settings signed in; a public page leaves them signed out, so the mail is their way in. The
  // address typed at checkout proves no mailbox, so the return itself never signs them in.
  if (facts.origin.kind !== "restart") {
    await oncePerCheckout("payment/came-back", sessionId, async () => (await sendSignInLink({ userId, email: facts.email, cameBack: await standingOf(siteId) })).sent);
  }
  return { ...back, retry: false };
}

/** What the coming-back mail may say of their pages: whether any is live on an address we host, and whether publishing is on. */
async function standingOf(siteId: string | null): Promise<CameBack> {
  if (siteId === null) return { hosting: false, paused: false };
  const [{ lifecycleStore }, { publishingSwitch }] = await Promise.all([import("../lifecycle/store"), import("@/lib/publish/switch")]);
  const [live, on] = await Promise.all([lifecycleStore().livePublications(siteId), publishingSwitch(siteId)]);
  return { hosting: live.ok && live.publications.some((page) => page.destination === "hosted"), paused: on === false };
}

/** The founder place, judged at when the checkout opened, the instant its price was set by. A failed write is the owner's to see, never the buyer's. */
async function holdPlace(sessionId: string, userId: string, facts: CheckoutFacts): Promise<number | null> {
  const at = new Date(facts.openedAt * 1000);
  const place = await takePlace({ userId, subscriptionId: facts.subscriptionId, email: facts.email, livemode: facts.livemode, at });
  if (typeof place === "number") invalidateOffer();
  if (place !== "failed") return typeof place === "number" ? place : null;
  logProvision({ sessionId, outcome: "offer_place_failed" });
  await recordOpsEvent("offer_place_failed", "offer_spots", `…${sessionId.slice(-6)}`);
  return null;
}

/** Opens the subscription unless the account already holds one; false only where a redelivery could succeed. */
async function openIfMissing(userId: string, subscriptionId: string, mode: StripeMode): Promise<boolean> {
  const { billingStore, openSubscription } = await import("@/lib/account/billing");
  const held = await billingStore().account(userId);
  if (!held.ok) return false;
  // Any subscription, not this one alone: a customer who came back holds a newer one.
  if (held.account?.stripe_subscription_id != null) return true;
  const opening = await openSubscription({ userId, subscriptionId, mode });
  return opening.ok || !opening.transient;
}

interface Bought {
  readonly domain: string | null;
  readonly scanId: string | null;
}

/** What the purchase brings: the page or report behind its Start, and the finished free page of that website or that address, whichever Start it was. */
async function boughtBy(facts: CheckoutFacts): Promise<Bought> {
  // No website, so a free page made for this address brings none.
  if (facts.origin.kind === "site") return { domain: null, scanId: null };
  const domain = await domainOfPurchase(facts.origin), scanId = facts.origin.kind === "report" ? facts.origin.scanId : null;
  try {
    const { markBoughtHere, pageOfBuyer } = await import("@/lib/free-page/live");
    if (scanId !== null && (await (await import("@/lib/free-page/store")).finishedPage(scanId)) !== null) {
      await markBoughtHere(scanId);
      return { domain, scanId };
    }
    return (await pageOfBuyer({ email: facts.email, domain })) ?? { domain, scanId };
  } catch (error) {
    console.error(JSON.stringify({ event: "free_page_not_brought", detail: String(error) }));
    return { domain, scanId };
  }
}

function logProvision(fields: { sessionId: string; outcome: string }): void {
  // The session id's tail and the outcome: a whole id signs in on its checkout return. No address, VAT number or link.
  console.log(JSON.stringify({ event: "provision", sessionId: `…${fields.sessionId.slice(-6)}`, outcome: fields.outcome }));
}
