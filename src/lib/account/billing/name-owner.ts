// SPEC §3 — who a bought name is registered to, and where that name stands for its customer. Saving the owner is what lets
// `name-order.ts` buy: it writes `details` with the OK to the registrar's terms, and nothing else here spends.
import { NAME_ORDER, SITE_PRICE_EUR_CENTS, SITE_START } from "@/lib/config/constants";
import { priceCentsAt } from "@/lib/account/offer/launch";
import { dbAdmin, type Json } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { EVER, reportIncident, tellOnce } from "@/lib/mail/ops/incident";
import { sendEmail } from "@/lib/mail/send";
import { buildNameOwner, type LostBecause } from "@/lib/mail/templates/account";
import type { AccountMail } from "@/lib/mail/templates/magic-link";
import { mailWaits, noteUnsent } from "@/lib/mail/unsent";
import { formatDate } from "@/lib/presentation/format";
import { DAY_MS } from "@/lib/scan/weekly/week";
import type { Registrant } from "@/lib/vendors/vercel/registrar";
import { planOfUser } from "./plan-price";
import { hasEnded } from "./status";
import { billingStore } from "./store";

/** How `held_because` names a detail of the owner the registry refused. */
const CONTACT = "contact.";
type Settled = { readonly done: true } | { readonly degraded: string };

/** Where a chosen name stands, from its record alone. */
export type NameStand = { readonly name: string } & (
  | { readonly at: "paying" }
  /** `refused`: the one detail the registry did not take, beside all they gave. */
  | { readonly at: "asked"; readonly refused: string | null; readonly given: Partial<Registrant> | null }
  | { readonly at: "buying" }
  | { readonly at: "registered"; readonly until: Date }
  /** `paid`, what the name cost in whole euros; `back`, the whole first payment in cents; `by`, the day it goes back without an answer. */
  | { readonly at: "lost"; readonly because: LostBecause; readonly paid: number; readonly back: number; readonly by: Date }
  | { readonly at: "back"; readonly back: number; readonly refunded: boolean }
);

/** `null` where the account chose no name, or its payment went back another way. */
export async function nameStands(userId: string): Promise<NameStand | null> {
  const found = await dbAdmin().from("name_orders").select("name, state, paid_eur, paid_at, registrant, held_because, failed_at, failed_because, registered_at, all_back_at, refunded_at").eq("user_id", userId).order("chosen_at", { ascending: false }).limit(1);
  if (found.error !== null) throw new Error(`name owner: ${found.error.message}`);
  const order = found.data[0];
  if (order === undefined) return paying(userId);
  const { name, state } = order;
  if (state === "registered") {
    const until = new Date(order.registered_at!);
    until.setUTCFullYear(until.getUTCFullYear() + 1);
    return { name, at: "registered", until };
  }
  if (order.all_back_at !== null) return { name, at: "back", back: await firstPayment(userId, order), refunded: order.refunded_at !== null };
  if (order.refunded_at !== null) return null;
  if (state === "failed") return { name, at: "lost", because: order.failed_because as LostBecause, paid: order.paid_eur!, back: await firstPayment(userId, order), by: allBackOn(order.failed_at!) };
  const refused = state === "details" && order.held_because?.startsWith(CONTACT) === true ? order.held_because.slice(CONTACT.length) : null;
  return state === "paid" || refused !== null ? { name, at: "asked", refused, given: order.registrant as Partial<Registrant> | null } : { name, at: "buying" };
}

/** The day all of a failed name's payment goes back without an answer. */
export const allBackOn = (failedAt: string): Date => new Date(Date.parse(failedAt) + NAME_ORDER.allBackDays * DAY_MS);

/** Whether the account's name was not bought and no other is on its way, from our record alone. */
export async function nameLost(userId: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("name_orders").select("state").eq("user_id", userId).order("chosen_at", { ascending: false }).limit(1);
  if (error !== null) throw new Error(`name owner: ${error.message}`);
  return data[0]?.state === "failed";
}

/** The account can be open a moment before its name is marked paid. */
async function paying(userId: string): Promise<NameStand | null> {
  const start = await dbAdmin().from("site_starts").select("id").eq("user_id", userId).order("created_at", { ascending: false }).limit(1);
  const order = start.data?.[0] === undefined ? { data: [], error: start.error } : await dbAdmin().from("name_orders").select("name").eq("id", start.data[0].id).eq("state", "chosen").limit(1);
  if (order.error !== null) throw new Error(`name owner: ${order.error.message}`);
  return order.data[0] === undefined ? null : { name: order.data[0].name, at: "paying" };
}

/** Pages, website and name, in cents: as Stripe holds the plan, else at the price of the hour its checkout was open. */
async function firstPayment(userId: string, order: { paid_eur: number | null; paid_at: string | null }): Promise<number> {
  const plan = await planOfUser(userId), opened = new Date(Date.parse(order.paid_at!) - SITE_START.checkoutMin * 60_000);
  return (plan === null ? priceCentsAt(opened) + SITE_PRICE_EUR_CENTS : plan.cents + (plan.siteCents ?? 0)) + order.paid_eur! * 100;
}

/** The owner of a paid name, and their OK to the registrar's terms, both given by this one press. A name already on its way is never changed. */
export async function ownerSaved(userId: string, registrant: Registrant, now: Date): Promise<void> {
  const at = now.toISOString();
  const { error } = await dbAdmin()
    .from("name_orders")
    .update({ state: "details", registrant: registrant as unknown as Json, details_at: at, terms_accepted_at: at, held_because: null, held_at: null })
    .eq("user_id", userId)
    .in("state", ["paid", "details"])
    .is("refunded_at", null)
    .or(`state.eq.paid,held_because.like.${CONTACT}*`);
  if (error !== null) throw new Error(`name owner: ${error.message}`);
}

/** Paid names whose owner is still unknown after `NAME_ORDER.ownerMailDays`. */
export async function ownersMissing(now: Date): Promise<readonly string[]> {
  const since = new Date(now.getTime() - NAME_ORDER.ownerMailDays * DAY_MS).toISOString();
  const { data, error } = await everyRow(() => dbAdmin().from("name_orders").select("id").eq("state", "paid").is("refunded_at", null).lte("paid_at", since).order("id"));
  if (error !== null) throw new Error(`name owner: ${error.message}`);
  return data.map(({ id }) => id);
}

/** Asks for the owner once by mail, and tells us once after `NAME_ORDER.ownerCallDays`, so a person can call. */
export async function askForOwner(id: string, now: Date): Promise<Settled> {
  const { data, error } = await dbAdmin().from("name_orders").select("name, user_id, paid_at").eq("id", id).eq("state", "paid").limit(1);
  if (error !== null) throw new Error(`name owner: ${error.message}`);
  const order = data[0];
  if (order === undefined) return { done: true };
  const read = await billingStore().account(order.user_id!), { name } = order, paidAt = new Date(order.paid_at!);
  if (!read.ok) return { degraded: "name-account-unread" };
  if (read.account === null || read.account.deleted_at !== null || hasEnded(read.account, now)) return { done: true };
  if (now.getTime() - paidAt.getTime() >= NAME_ORDER.ownerCallDays * DAY_MS) {
    await tellOnce("name-order", `${id}/details`, (event) => reportIncident({ occasion: "name-order", name, because: "details" }, undefined, event), EVER);
  }
  return mailOnce(`name-details/${id}`, read.account.email, buildNameOwner({ name, paidOn: formatDate(paidAt, "UTC") }));
}

/** The registry refused a detail: its owner is asked once for each set they gave. */
export async function askAgain(order: { id: string; name: string; details_at: string | null }, email: string): Promise<Settled> {
  return mailOnce(`name-refused/${order.id}/${order.details_at}`, email, buildNameOwner({ name: order.name, paidOn: null }));
}

/** Whether `mailOnce` has sent the mail for `event`. A read that fails throws, so nobody is charged on a guess. */
export async function wasMailed(event: string): Promise<boolean> {
  const { data, error } = await dbAdmin().from("job_error_mails").select("job_id").eq("job_id", "name-owner").eq("error_name", event).eq("day", EVER);
  if (error !== null) throw new Error(`wasMailed: ${error.message}`);
  return data.length > 0;
}

/** One mail for each `event`, whatever reruns; one that fails is tried again until it stops (SPEC §8). */
export async function mailOnce(event: string, to: string, mail: AccountMail): Promise<Settled> {
  if ((await mailWaits(event)) !== null) return { done: true };
  const failed: string[] = [];
  await tellOnce("name-owner", event, async () => {
    const sent = await sendEmail({ kind: "account", to, event, ...mail });
    if (!sent.sent) failed.push(sent.reason);
    return sent.sent;
  }, EVER);
  return failed[0] === undefined || (await noteUnsent(event, failed[0])) ? { done: true } : { degraded: "name-mail-unsent" };
}
