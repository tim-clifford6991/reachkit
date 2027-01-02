// SPEC §3 — a customer's chosen name, bought for them once they have paid and said who owns it, or all of the first payment given back.
// `name_orders` is the whole record: every step is stored there before the next one spends. So a run that died, or a second
// run, reads where the name stands, and a purchase that got no clear answer is looked up, never asked for again.
import { killSwitchEngaged } from "@/jobs/kill-switch";
import { NAME_ORDER } from "@/lib/config/constants";
import type { SoldName } from "@/lib/account/checkout/origin";
import { euros } from "@/lib/account/offer/launch";
import { dbAdmin, type Tables, type TablesUpdate } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { reportIncident, tellOnce } from "@/lib/mail/ops/incident";
import { sendEmail } from "@/lib/mail/send";
import { buildNameLost, buildNameRegistered, type LostBecause } from "@/lib/mail/templates/account";
import type { OpsIncident } from "@/lib/mail/templates/ops";
import { mailWaits, noteUnsent } from "@/lib/mail/unsent";
import { formatDate } from "@/lib/presentation/format";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { buyYear, endingAsksMore, nameOffer, purchaseStands, renewalQuote, teamNames, type NotBought, type Registrant } from "@/lib/vendors/vercel/registrar";
import { stripe, type Stripe } from "../stripe/client";
import { accountMode } from "../stripe/mode";
import { endSubscriptionNow } from "./end-now";
import { readConfirmation, TEST_ORDER } from "./name-confirm";
import { allBackOn, askAgain } from "./name-owner";
import { nameYearEuros } from "./name-year";
import { billingStore, type BillingRow } from "./store";

const HELD = "id, user_id, name, state, quote_usd, paid_eur, invoice_id, registrant, order_id, refund_eur, held_because, held_at, failed_because, lost_mails, details_at, terms_accepted_at, ordered_at, registered_at, placed_at, failed_at, all_back_at, refunded_at" as const;
type Order = Omit<Tables<"name_orders">, "email" | "next_usd" | "chosen_at" | "paid_at" | "confirm_email" | "confirm_by" | "confirmed_at" | "offline_at">;
type Settled = { readonly done: true } | { readonly degraded: string };
const DONE: Settled = { done: true };

/** Held once on an answer that may only mean Vercel could not tell. */
const NOT_CONFIRMED = "not-confirmed";

const since = (at: string | null, now: Date): number => (at === null ? Infinity : (now.getTime() - Date.parse(at)) / 60_000);
const stamp = () => new Date().toISOString();

/** A paid name of one customer, newest first; none where they chose none, or all of it went back. */
async function paidName(userId: string) {
  const { data, error } = await dbAdmin().from("name_orders").select("name, state, paid_eur, next_usd").eq("user_id", userId).or("state.eq.registered,refunded_at.is.null").order("chosen_at", { ascending: false }).limit(1);
  if (error !== null) throw new Error(`name order: ${error.message}`);
  return data[0] ?? null;
}

export const nameOf = async (userId: string): Promise<string | null> => (await paidName(userId))?.name ?? null;

export interface NameShown {
  readonly name: string;
  /** What its first year cost, in whole euros. */
  readonly paid: number;
  /** The day its year ends; `null` until it is registered, or where Vercel could not be read. */
  readonly until: Date | null;
  /** A later year at today's price; `null` where that could not be read. */
  readonly later: number | null;
}

/** A customer's name as Billing states it. One that could not be bought is on Overview, where they answer. */
export async function nameShown(userId: string): Promise<NameShown | null> {
  const order = await paidName(userId);
  if (order === null || order.state === "failed") return null;
  const shown = { name: order.name, paid: order.paid_eur! };
  if (order.state !== "registered") return { ...shown, until: null, later: nameYearEuros(Number(order.next_usd)) };
  const [held, usd] = await Promise.all([teamNames().catch(() => []), renewalQuote(order.name).catch(() => null)]);
  return { ...shown, until: held.find(({ name }) => name === order.name)?.expiresAt ?? null, later: usd === null ? null : nameYearEuros(usd) };
}

/** Keeps the name a checkout is about to sell, under its start's id. One already paid is never changed. */
export async function nameChosen(a: { email: string; name: SoldName }): Promise<void> {
  const { start: id, name, usd, nextUsd } = a.name, chosen = { email: a.email, name, quote_usd: usd, next_usd: nextUsd, chosen_at: stamp() };
  const kept = await dbAdmin().from("name_orders").upsert({ id, state: "chosen", ...chosen }, { onConflict: "id", ignoreDuplicates: true });
  const { error } = kept.error !== null ? kept : await dbAdmin().from("name_orders").update(chosen).eq("id", id).eq("state", "chosen");
  if (error !== null) throw new Error(`name order: ${error.message}`);
}

/** A chosen name's checkout was paid. The payment says what was sold, so a redelivery and a row that is gone both end the same. False asks for a redelivery. */
export async function namePaid(a: { userId: string; email: string; name: SoldName; invoiceId: string | null }): Promise<boolean> {
  if (a.invoiceId === null) return false;
  await nameChosen(a);
  const { error } = await dbAdmin().from("name_orders").update({ state: "paid", user_id: a.userId, invoice_id: a.invoiceId, paid_eur: a.name.first, paid_at: stamp() }).eq("id", a.name.start).eq("state", "chosen");
  if (error !== null) throw new Error(`name order: ${error.message}`);
  // The row as it reads now is the answer.
  const now = await one("id", a.name.start);
  return now !== null && now.state !== "chosen";
}

/** The names a step is owed on. Under the kill switch none is bought, and one already ordered is still followed. */
export async function namesOwed(): Promise<readonly string[]> {
  const waiting = killSwitchEngaged() ? "ordered" : "details,ordered";
  const { data, error } = await everyRow(() =>
    dbAdmin().from("name_orders").select("id").or(`state.in.(${waiting}),and(state.eq.failed,refunded_at.is.null),and(state.eq.registered,placed_at.is.null),and(state.eq.registered,refund_eur.gt.0,refunded_at.is.null)`).order("id")
  );
  if (error !== null) throw new Error(`namesOwed: ${error.message}`);
  return data.map(({ id }) => id);
}

async function one(column: "id" | "user_id" | "invoice_id", value: string): Promise<Order | null> {
  const { data, error } = await dbAdmin().from("name_orders").select(HELD).eq(column, value).order("chosen_at", { ascending: false }).limit(1);
  if (error !== null) throw new Error(`name order: ${error.message}`);
  return data[0] ?? null;
}

/** Writes only while the order is still in the state it was read in; false where another run has moved it. */
async function move(order: Order, change: TablesUpdate<"name_orders">): Promise<boolean> {
  const { data, error } = await dbAdmin().from("name_orders").update(change).eq("id", order.id).eq("state", order.state).is("refunded_at", null).select("id");
  if (error !== null) throw new Error(`name order: ${error.message}`);
  return data.length > 0;
}

type Because = Extract<OpsIncident, { occasion: "name-order" }>["because"];
const tell = (name: string, because: Because, why?: string): Promise<boolean> =>
  tellOnce("name-order", `${name}/${because}`, (event) => reportIncident({ occasion: "name-order", name, because, ...(why === undefined ? {} : { why }) }, undefined, event));

const isContact = (why: string): boolean => why.startsWith("contact.");

/** Takes one name as far as it can go now. */
export async function settleName(id: string, now: Date): Promise<Settled> {
  const order = await one("id", id);
  if (order === null || order.user_id === null) return DONE;
  const read = await billingStore().account(order.user_id);
  if (!read.ok || read.account === null) return { degraded: "name-account-unread" };
  const account = read.account;
  if (order.state === "details") return buy(order, account, now);
  if (order.state === "ordered") return follow(order, account, now);
  if (order.state === "failed") return order.refunded_at === null ? lost(order, account, now) : DONE;
  if (order.state === "registered") return order.placed_at === null ? place(order, account) : difference(order, account);
  return DONE;
}

interface Payment {
  /** `back` is a part returned, `gone` all of it, or a dispute. */
  readonly stands: "paid" | "unpaid" | "back" | "gone";
  /** False in Stripe's test mode. */
  readonly live: boolean;
  /** What is still with us, in cents. */
  readonly left: number;
  readonly subscription: string | null;
}

/** What Stripe says now of the payment that bought the name. */
async function payment(order: Order, account: BillingRow): Promise<Payment> {
  const vendor = stripe(accountMode(account)), invoice = await vendor.invoices.retrieve(order.invoice_id!);
  const named = invoice.parent?.subscription_details?.subscription ?? null;
  const read = { live: invoice.livemode === true, subscription: typeof named === "string" ? named : (named?.id ?? null) };
  if (invoice.status !== "paid") return { ...read, stands: "unpaid", left: 0 };
  const paid = await vendor.invoicePayments.list({ invoice: order.invoice_id!, status: "paid", limit: 10, expand: ["data.payment.payment_intent.latest_charge"] });
  const charges = paid.data.flatMap(({ payment: { payment_intent: intent } }): Stripe.Charge[] => {
    const charge = typeof intent === "object" ? intent?.latest_charge : null;
    return typeof charge === "object" && charge !== null ? [charge] : [];
  });
  const left = charges.reduce((sum, charge) => sum + charge.amount - charge.amount_refunded, 0);
  if (charges.length === 0) return { ...read, stands: "unpaid", left };
  if (left <= 0 || charges.some((charge) => charge.disputed)) return { ...read, stands: "gone", left };
  return { ...read, stands: charges.some((charge) => charge.amount_refunded > 0) ? "back" : "paid", left };
}

async function buy(order: Order, account: BillingRow, now: Date): Promise<Settled> {
  // The registrar's terms are the owner's to accept, and a purchase cannot be undone.
  if (order.terms_accepted_at === null) return DONE;
  const paid = await payment(order, account);
  if (paid.stands === "unpaid") return DONE;
  if (paid.stands !== "paid" || account.deleted_at !== null) return close(order);
  if (order.held_because !== null && isContact(order.held_because) && Date.parse(order.held_at!) >= Date.parse(order.details_at!)) {
    // The same details would be refused again, so it waits for new ones.
    await tell(order.name, "contact", order.held_because);
    return askAgain(order, account.email);
  }
  if (since(order.held_at, now) < NAME_ORDER.retryMin && order.held_because !== null && !isContact(order.held_because)) return DONE;

  const [{ isOwnHost }, { accountStore }] = await Promise.all([import("@/lib/publish/destinations/hosted/label"), import("../store")]);
  const holders = await accountStore().domainHeld(order.name, account.id);
  if (!holders.ok) return { degraded: "name-holders-unread" };
  if (isOwnHost(order.name) || holders.by.length > 0) return fail(order, "taken");
  if (await endingAsksMore(order.name)) return fail(order, "refused");
  const offer = await nameOffer(order.name);
  // "Not available" is also Vercel's answer where it could not tell, so only the next hourly try saying it again ends the order.
  if (offer === null) {
    if (order.held_because === NOT_CONFIRMED) return fail(order, "taken");
    await move(order, { held_because: NOT_CONFIRMED, held_at: now.toISOString() });
    return DONE;
  }
  if (order.held_because === NOT_CONFIRMED) await move(order, { held_because: null, held_at: null });
  const asks = nameYearEuros(offer.usd);
  if (asks === null || asks > order.paid_eur! - (order.refund_eur ?? 0)) return fail(order, "price");

  const { data: claim, error } = await dbAdmin().rpc("name_order_claim", { p_id: order.id, p_usd: offer.usd, p_at: now.toISOString(), p_cap: NAME_ORDER.perDay });
  if (error !== null) throw new Error(`name order: ${error.message}`);
  if (claim === "capped") await tell(order.name, "day-limit");
  if (claim === "taken") return fail(order, "taken");
  if (claim !== "claimed") return DONE;

  const claimed: Order = { ...order, state: "ordered", ordered_at: now.toISOString(), quote_usd: offer.usd, order_id: null };
  const bought = paid.live ? await buyYear(order.name, offer.usd, order.registrant as unknown as Registrant) : { orderId: TEST_ORDER };
  if (bought === "unclear") return DONE;
  if (!("orderId" in bought)) return refused(claimed, bought, now);
  await move(claimed, { order_id: bought.orderId });
  return follow({ ...claimed, order_id: bought.orderId }, account, now);
}

/** An ordered name: by its order, or, where no answer gave one, by whether the team holds it now. */
async function follow(order: Order, account: BillingRow, now: Date): Promise<Settled> {
  const late = since(order.ordered_at, now) >= NAME_ORDER.patienceMin;
  let stands = order.order_id === TEST_ORDER ? "completed" : order.order_id === null ? "pending" : await purchaseStands(order.order_id);
  if (typeof stands === "object") return refused(order, stands, now);
  // With no order to read, or one that never ends, the team's own names decide.
  if (stands === "pending" && (late || order.order_id === null) && (await teamNames()).some(({ name }) => name === order.name)) stands = "completed";
  if (stands === "completed") {
    // The address and phone go the moment the registry has them.
    const change = { state: "registered", registered_at: stamp(), registrant: null, held_because: null };
    return (await move(order, change)) ? place({ ...order, ...change }, account) : DONE;
  }
  if (!late) return DONE;
  // We settle a lost answer by hand: bought in Vercel, which the next run finds, or refunded in Stripe, which ends it here.
  if ((await payment(order, account)).stands !== "paid") return close(order);
  await tell(order.name, "unclear");
  return DONE;
}

/** The registered name goes on the site and its customer is told, then a cheaper name's difference goes back. */
async function place(order: Order, account: BillingRow): Promise<Settled> {
  // A name bought only in test mode is nobody's, so no site is moved to it.
  if (order.order_id !== TEST_ORDER) {
    const { homepageStep } = await import("@/lib/ops/homepage");
    const put = await homepageStep({ kind: "homepage", email: account.email, step: "name", domain: order.name });
    if (put.status >= 500) return { degraded: "name-not-placed" };
    if (put.status !== 200) {
      // Setup still open, or access over: it waits for the customer. Anything else needs us.
      if (put.body.error !== "setup_unfinished" && put.body.error !== "no_access") await tell(order.name, "site");
      return difference(order, account);
    }
  }
  const event = `name-registered/${order.id}`, waits = await mailWaits(event);
  if (waits === null) {
    const confirm = order.order_id === TEST_ORDER ? "confirmed" : await readConfirmation(order).catch((error: unknown) => (console.error(JSON.stringify({ event: "name_confirmation_unread", order: order.id, detail: String(error) })), null));
    // The mail says what is left to confirm, so it waits until Vercel can tell.
    if (confirm === "soon") return difference(order, account);
    if (confirm === null) {
      // Money owed never waits for what only a mail needs.
      await difference(order, account);
      return { degraded: "name-confirmation-unread" };
    }
    const held = order.order_id === TEST_ORDER ? undefined : (await teamNames()).find(({ name }) => name === order.name);
    const aYearOn = new Date(order.registered_at!);
    aYearOn.setUTCFullYear(aYearOn.getUTCFullYear() + 1);
    const until = held?.expiresAt ?? aYearOn;
    const sent = await sendEmail({ kind: "account", to: account.email, event, ...buildNameRegistered({ name: order.name, until: formatDate(until, "UTC"), confirm: confirm === "confirmed" ? null : { email: confirm.email, date: formatDate(confirm.by, "UTC") } }) });
    if (!sent.sent && !(await noteUnsent(event, sent.reason))) return { degraded: "name-mail-unsent" };
  }
  if (waits !== "rests") {
    // Not `move`: the difference may have gone back on an earlier run, and the mail is still told once.
    const { error } = await dbAdmin().from("name_orders").update({ placed_at: stamp() }).eq("id", order.id).eq("state", "registered");
    if (error !== null) throw new Error(`name order: ${error.message}`);
  }
  return difference(order, account);
}

/** Nothing was bought. Only the name's own fault ends it: for ours, or a detail of its owner, it waits in `details` and the customer hears of no lost name. */
async function refused(order: Order, why: NotBought, now: Date): Promise<Settled> {
  if ("no" in why) return fail(order, why.no);
  await move(order, { state: "details", ordered_at: null, order_id: null, held_because: why.held, held_at: now.toISOString() });
  await tell(order.name, isContact(why.held) ? "contact" : "ours", why.held);
  return DONE;
}

/** Not possible: the customer chooses another name or takes all of it back. Their details stay for the next try. */
async function fail(order: Order, because: LostBecause): Promise<Settled> {
  await tell(order.name, "failed");
  await move(order, { state: "failed", failed_at: stamp(), failed_because: because, lost_mails: 0, ordered_at: null, order_id: null, refund_eur: null });
  return DONE;
}

/** The payment went back or is disputed, or the account is gone: nothing is bought for it and nothing more is given back. */
async function close(order: Order): Promise<Settled> {
  await tell(order.name, "payment");
  await move(order, { ...(order.state === "registered" ? {} : { state: "failed" }), refunded_at: stamp(), registrant: null });
  return DONE;
}

/** A name that could not be bought waits for its customer's answer, told of twice; with none, all of it goes back. */
async function lost(order: Order, account: BillingRow, now: Date): Promise<Settled> {
  const paid = await payment(order, account);
  if (order.all_back_at !== null) return allBack(order, account, paid);
  if (paid.stands === "gone" || paid.stands === "unpaid" || account.deleted_at !== null) return close(order);
  const failed = Date.parse(order.failed_at!), days = (now.getTime() - failed) / DAY_MS, next = NAME_ORDER.lostMailDays[order.lost_mails];
  if (next !== undefined) {
    if (days < next) return DONE;
    const event = `name-lost/${order.id}/${order.name}/${order.lost_mails}`, waits = await mailWaits(event);
    if (waits === "rests") return DONE;
    if (waits === null) {
      const mail = buildNameLost({ name: order.name, because: order.failed_because as LostBecause, price: euros(paid.left), by: formatDate(allBackOn(order.failed_at!), "UTC") });
      const sent = await sendEmail({ kind: "account", to: account.email, event, ...mail });
      if (!sent.sent && !(await noteUnsent(event, sent.reason))) return { degraded: "name-mail-unsent" };
    }
    await move(order, { lost_mails: order.lost_mails + 1 });
    return DONE;
  }
  if (days < NAME_ORDER.allBackDays || !(await choose(order, { all_back_at: now.toISOString() }))) return DONE;
  return allBack(order, account, paid);
}

/** The plan ends first, so a refund that fails on the way never leaves it charging; then the whole first payment goes back. */
async function allBack(order: Order, account: BillingRow, paid: Payment): Promise<Settled> {
  if (paid.subscription !== null && paid.subscription === account.stripe_subscription_id && account.plan_status !== "canceled") {
    const ended = await endSubscriptionNow(account.id, undefined, { subscription: paid.subscription });
    if (!ended.ok) return { degraded: `name-plan-${ended.reason}` };
  }
  return giveBack(order, account, paid, paid.left);
}

/** What a cheaper second name left over goes back once that name is registered; the plan runs on. */
async function difference(order: Order, account: BillingRow): Promise<Settled> {
  if (!order.refund_eur || order.refunded_at !== null) return DONE;
  return giveBack(order, account, await payment(order, account), order.refund_eur * 100);
}

/** The refund this app made for an order, which carries the order's id; one made by hand carries none. */
async function ownRefund(order: Order, account: BillingRow): Promise<Stripe.CreditNote | undefined> {
  const notes = await stripe(accountMode(account)).creditNotes.list({ invoice: order.invoice_id!, limit: 100 });
  return notes.data.find((note) => note.metadata?.name_order === order.id);
}

/** Whether all a payment held besides its name has gone back. Read from Stripe as it stands now, and a cheaper name's
 *  difference is counted as the name's, so neither the order of two refunds nor a repeat changes the answer. */
export async function allButNameBack(invoiceId: string, account: BillingRow): Promise<boolean> {
  const order = await one("invoice_id", invoiceId);
  if (order === null) return false;
  const [paid, own] = await Promise.all([payment(order, account), ownRefund(order, account)]);
  return paid.stands !== "unpaid" && paid.left + (own?.amount ?? 0) <= order.paid_eur! * 100;
}

/** Once an order: Stripe is asked for an earlier run's note first, and the key covers two runs at the same moment. */
async function giveBack(order: Order, account: BillingRow, paid: Payment, amount: number): Promise<Settled> {
  if ((await ownRefund(order, account)) === undefined) {
    if (paid.stands === "gone" || paid.left < amount || amount <= 0) return close(order);
    await stripe(accountMode(account)).creditNotes.create({ invoice: order.invoice_id!, amount, refund_amount: amount, metadata: { name_order: order.id } }, { idempotencyKey: `name-order/${order.id}` });
  }
  await move(order, { refunded_at: stamp(), registrant: null });
  return DONE;
}

/** Another name for one that could not be bought, at most as dear; a cheaper one's difference goes back once it is registered.
 *  `not_available` may only mean Vercel could not tell, and it ends nothing: the customer may ask again. */
export async function anotherName(userId: string, name: string, now: Date): Promise<"asked" | "nothing_failed" | "not_available" | "dearer"> {
  const order = await one("user_id", userId);
  if (order === null || order.state !== "failed") return "nothing_failed";
  const offer = await nameOffer(name);
  if (offer === null) return "not_available";
  const asks = nameYearEuros(offer.usd);
  if (asks === null || asks > order.paid_eur!) return "dearer";
  return (await choose(order, { state: "details", name, quote_usd: offer.usd, next_usd: offer.nextUsd, details_at: now.toISOString(), held_because: null, refund_eur: order.paid_eur! - asks })) ? "asked" : "nothing_failed";
}

/** All of the first payment back and the plan ended, for a name that could not be bought; the next run does both. */
export async function nameAllBack(userId: string, now: Date): Promise<boolean> {
  const order = await one("user_id", userId);
  return order !== null && choose(order, { all_back_at: now.toISOString() });
}

/** The one answer to a failed name: where two come at once, the first stands. */
async function choose(order: Order, change: TablesUpdate<"name_orders">): Promise<boolean> {
  const { data, error } = await dbAdmin().from("name_orders").update(change).eq("id", order.id).eq("state", "failed").is("all_back_at", null).is("refunded_at", null).select("id");
  if (error !== null) throw new Error(`name order: ${error.message}`);
  return data.length > 0;
}

/** A name we bought by hand settles the order it was stuck in, so the job buys no second one. */
export async function nameBoughtByHand(userId: string, name: string): Promise<void> {
  const order = await one("user_id", userId);
  if (order === null || order.state === "registered" || order.state === "chosen" || order.all_back_at !== null) return;
  await move(order, { state: "registered", name, registered_at: stamp(), registrant: null });
}
