// SPEC §3 — a customer's own name, one year at a time: quoted, charged at double, and renewed on our card only once that charge is paid.
// Stripe's invoice for the year is the whole record: its metadata holds the quote, when the renewal was asked and the order it
// became, and every step is written there before the next one spends. So a run that died, or a second run, reads where the year
// stands and pays for nothing twice.
import { NAME_YEAR, USD_PER_EUR } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { formatDate } from "@/lib/presentation/format";
import { reportIncident, tellOnce } from "@/lib/mail/ops/incident";
import { sendEmail } from "@/lib/mail/send";
import { buildNamePrice, buildNameYear } from "@/lib/mail/templates/account";
import type { OpsIncident } from "@/lib/mail/templates/ops";
import { mailWaits, noteUnsent } from "@/lib/mail/unsent";
import { copy } from "@/lib/presentation/copy";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { autoRenewOff, renewalOrder, renewalQuote, renewYear, teamNames } from "@/lib/vendors/vercel/registrar";
import { stripe, type Stripe } from "../stripe/client";
import { accountMode } from "../stripe/mode";
import { isTransient, unlessMissing } from "../stripe/transient";
import { mailOnce, wasMailed } from "./name-owner";
import { endsAt } from "./period";
import { billingStore, type BillingRow } from "./store";

/** One customer's name that is near its expiry, or that would renew by itself. */
interface HeldName {
  readonly userId: string;
  readonly name: string;
  /** The day it expires, `YYYY-MM-DD`, which also names the year being paid for. */
  readonly expires: string;
  readonly autoRenews: boolean;
}

type Kept = { readonly done: true } | { readonly degraded: string };
const DONE: Kept = { done: true };

const daysLeft = (expires: string, now: Date): number => (Date.parse(expires) - now.getTime()) / DAY_MS;

/** Whether what Stripe sent is one of these invoices. */
export function isNameYear(object: unknown): boolean {
  return typeof (object as { metadata?: { name_year?: unknown } | null }).metadata?.name_year === "string";
}

/** Double the registry's price, in whole euros rounded up. */
const doubled = (usd: number): number => Math.ceil(Number(((2 * usd) / USD_PER_EUR.rate).toFixed(6)));

/** What the customer pays for a year. `null` over the registry cap. */
export function nameYearEuros(usd: number): number | null {
  return usd / USD_PER_EUR.rate > NAME_YEAR.registryCapEur ? null : doubled(usd);
}

/** The customers' names to look at today, each as JSON. Only a site whose homepage we keep has one: our own names, and any other
 *  the team holds, are never touched. With no such site, Vercel is not asked. */
export async function namesDue(now: Date): Promise<readonly string[]> {
  const { data, error } = await everyRow(() => dbAdmin().from("sites").select("user_id, domain").not("market->homepage", "is", null).order("id"));
  if (error !== null) throw new Error(`namesDue: ${error.message}`);
  const holders = new Map(data.flatMap((site) => (site.domain ? [[site.domain, site.user_id] as const] : [])));
  if (holders.size === 0) return [];
  return (await teamNames()).flatMap(({ name, expiresAt, autoRenews }) => {
    const userId = holders.get(name);
    if (userId === undefined || expiresAt === null) return [];
    const held: HeldName = { userId, name, expires: expiresAt.toISOString().slice(0, 10), autoRenews };
    return autoRenews || daysLeft(held.expires, now) <= NAME_YEAR.windowDays ? [JSON.stringify(held)] : [];
  });
}

function tell(n: HeldName, because: Extract<OpsIncident, { occasion: "name-renewal" }>["because"]): Promise<boolean> {
  return tellOnce("name-renewal", `${n.name}/${because}`, (event) => reportIncident({ occasion: "name-renewal", name: n.name, expires: n.expires, because }, undefined, event));
}

/** One name's night. In its last week we are told whatever stopped it, a read that failed included. */
export async function keepName(subject: string, now: Date): Promise<Kept> {
  const n = JSON.parse(subject) as HeldName;
  const lastWeek = async () => (daysLeft(n.expires, now) <= NAME_YEAR.urgentDays ? tell(n, "last-week") : undefined);
  try {
    const kept = await keep(n, now);
    if (kept === "left" || kept === "renewed") return DONE;
    await lastWeek();
    return kept === "waits" ? DONE : { degraded: `name-${kept}` };
  } catch (error) {
    await lastWeek();
    throw error;
  }
}

/** Where a name's year stands: `left` owes nothing, and the last two are asked again. */
type Stands = "left" | "waits" | "renewed" | "order-pending" | "account-unread";

/** Turns auto-renew off, then takes the year as far as it can go today. */
async function keep(n: HeldName, now: Date): Promise<Stands> {
  if (n.autoRenews && !(await autoRenewOff(n.name))) {
    // Vercel may be renewing it this moment, so the customer is not charged for a second year.
    await tell(n, "auto-renew");
    return "left";
  }
  if (daysLeft(n.expires, now) > NAME_YEAR.windowDays) return "left";
  const read = await billingStore().account(n.userId);
  if (!read.ok) return "account-unread";
  const account = read.account;
  if (account === null || account.stripe_customer_id === null || accountMode(account) === "test") return "left";
  return takeYear(n, account, account.stripe_customer_id, now);
}

async function takeYear(n: HeldName, account: BillingRow, customer: string, now: Date): Promise<Stands> {
  const all = await stripe().invoices.list({ customer, limit: 100 });
  const tries = all.data.filter((invoice) => invoice.metadata?.name_year === n.name && invoice.metadata.expires === n.expires);
  let invoice = tries.find((each) => each.status !== "void");
  // A year already paid for is renewed even where they have left since: that money is not given back.
  if (invoice?.status !== "paid") {
    const paying = await payingWith(account);
    if (paying === null) {
      if (invoice?.status === "open") await stripe().invoices.voidInvoice(invoice.id);
      return "left";
    }
    if (invoice === undefined || invoice.status === "draft") {
      if (daysLeft(n.expires, now) <= 0) return "waits";
      const opened = await openInvoice(n, account.email, customer, paying.card, invoice, tries.length);
      if (opened === null) return "waits";
      invoice = opened;
    }
    if (invoice.status === "open" && invoice.metadata?.waits === undefined) invoice = await charge(n, invoice);
    if (invoice.status === "open" && invoice.metadata?.waits === "bank" && invoice.metadata.asked === undefined) await askBank(n, account.email, invoice);
    if (invoice.status !== "paid") return "waits";
  }
  return renewPaid(n, invoice);
}

/** The card the running plan is paid with, or `null` where the plan is unpaid, ending or over. Asked of Stripe, since the stored status may be behind. */
async function payingWith(account: BillingRow): Promise<{ card: string | undefined } | null> {
  if (account.stripe_subscription_id === null) return null;
  try {
    const subscription = await stripe().subscriptions.retrieve(account.stripe_subscription_id);
    if (subscription.status !== "active" || endsAt(subscription) !== null) return null;
    const card = subscription.default_payment_method;
    return { card: typeof card === "string" ? card : card?.id };
  } catch (error) {
    unlessMissing(error);
    return null;
  }
}

/** The year's invoice, open and not yet charged; `null` where there is no price we may ask. A draft an earlier run left is finished. */
async function openInvoice(n: HeldName, email: string, customer: string, card: string | undefined, draft: Stripe.Invoice | undefined, earlier: number): Promise<Stripe.Invoice | null> {
  const usd = draft === undefined ? await renewalQuote(n.name) : Number(draft.metadata?.registry_usd);
  const euros = usd === null ? null : nameYearEuros(usd);
  const asked = `name-price/${n.name}/${n.expires}`;
  // That mail says we wait for their yes, so a price that falls later is not charged unasked either.
  if (euros === null || (await wasMailed(asked))) {
    await tell(n, "price");
    if (usd !== null) await mailOnce(asked, email, buildNamePrice({ name: n.name, price: `€${doubled(usd)}`, date: formatDate(new Date(n.expires), "UTC") }));
    return null;
  }
  const invoice =
    draft ??
    (await stripe().invoices.create(
      {
        customer,
        currency: "eur",
        collection_method: "charge_automatically",
        // Stripe's own retries would charge a customer who has left since.
        auto_advance: false,
        pending_invoice_items_behavior: "exclude",
        ...(card === undefined ? {} : { default_payment_method: card }),
        metadata: { name_year: n.name, expires: n.expires, registry_usd: String(usd) },
      },
      { idempotencyKey: `name-year/${n.name}/${n.expires}/${earlier}` }
    ));
  if (invoice.total === 0) {
    await stripe().invoiceItems.create(
      { customer, invoice: invoice.id, currency: "eur", amount: euros * 100, description: copy("mail.account.name_year.line", { name: n.name }) },
      { idempotencyKey: `name-year-item/${invoice.id}` }
    );
  }
  return stripe().invoices.finalizeInvoice(invoice.id, { auto_advance: false });
}

const BANK_ASKS: ReadonlySet<unknown> = new Set(["authentication_required", "invoice_payment_intent_requires_action"]);

/** Charges the invoice once. What it then waits for is stored on it: the customer's bank, or a card that works. */
async function charge(n: HeldName, invoice: Stripe.Invoice): Promise<Stripe.Invoice> {
  try {
    return await stripe().invoices.pay(invoice.id, { off_session: true });
  } catch (error) {
    if (isTransient(error)) throw error;
    const now = await stripe().invoices.retrieve(invoice.id);
    if (now.status !== "open") return now;
    const { code, decline_code } = error as { code?: unknown; decline_code?: unknown };
    const waits = BANK_ASKS.has(code) || BANK_ASKS.has(decline_code) ? "bank" : "card";
    if (waits === "card") await tell(n, "card");
    return stripe().invoices.update(invoice.id, { metadata: { waits } });
  }
}

/** One mail with Stripe's page for this invoice, where the customer confirms the charge to their bank. */
async function askBank(n: HeldName, to: string, invoice: Stripe.Invoice): Promise<void> {
  const event = `name-year/${invoice.id}`;
  if ((await mailWaits(event)) !== null) return;
  const href = invoice.hosted_invoice_url;
  if (href == null) return void (await noteUnsent(event, "no_link"));
  // The day before it expires: the check that renews it runs once a night.
  const by = formatDate(new Date(Date.parse(n.expires) - DAY_MS), "UTC");
  const mail = buildNameYear({ name: n.name, price: `€${invoice.total / 100}`, by, href });
  const sent = await sendEmail({ kind: "account", to, event, subject: mail.subject, subjectVars: mail.subjectVars, preheader: mail.preheader, blocks: mail.blocks });
  if (sent.sent) await stripe().invoices.update(invoice.id, { metadata: { asked: new Date().toISOString() } });
  else await noteUnsent(event, sent.reason);
}

/** The renewal of a paid year, asked of Vercel once. A refusal or a failed order gives the customer their money back. */
async function renewPaid(n: HeldName, invoice: Stripe.Invoice): Promise<Stands> {
  if (invoice.metadata?.refused !== undefined) return refund(n, invoice);
  if (invoice.post_payment_credit_notes_amount > 0) return "waits";
  const { registry_usd, sent } = invoice.metadata ?? {};
  let order = invoice.metadata?.order;
  if (order === undefined) {
    // Asked once with no order kept: it may have gone through, and the expiry has not moved yet.
    if (sent !== undefined) return unclear(n);
    await stripe().invoices.update(invoice.id, { metadata: { sent: new Date().toISOString() } });
    const renewed = await renewYear(n.name, Number(registry_usd));
    if (renewed === "unclear") return unclear(n);
    if (renewed === "busy") {
      // An empty value takes the key off, so the next try asks again.
      await stripe().invoices.update(invoice.id, { metadata: { sent: "" } });
      throw new Error("vercel registrar: too many requests");
    }
    if (renewed === "refused") return refund(n, invoice);
    order = renewed.orderId;
    await stripe().invoices.update(invoice.id, { metadata: { order } });
  }
  const stands = await renewalOrder(order);
  if (stands === "failed") return refund(n, invoice);
  return stands === "completed" ? "renewed" : "order-pending";
}

async function unclear(n: HeldName): Promise<"waits"> {
  await tell(n, "unclear");
  return "waits";
}

/** Gives the year's charge back. What is owed is stored before it is paid, so a run that stops on the way is finished by the next. */
async function refund(n: HeldName, invoice: Stripe.Invoice): Promise<"waits"> {
  if (invoice.metadata?.refused === undefined) await stripe().invoices.update(invoice.id, { metadata: { refused: new Date().toISOString() } });
  if (invoice.post_payment_credit_notes_amount === 0) {
    await stripe().creditNotes.create({ invoice: invoice.id, amount: invoice.total, refund_amount: invoice.total }, { idempotencyKey: `name-year-refund/${invoice.id}` });
  }
  if (invoice.metadata?.told === undefined) {
    await tell(n, "refunded");
    await stripe().invoices.update(invoice.id, { metadata: { told: new Date().toISOString() } });
  }
  return "waits";
}
