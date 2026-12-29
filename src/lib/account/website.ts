// SPEC §3: a website has one customer, decided without a lock. Each side writes its claim before it looks, so of two claims
// at the same moment at least one sees the other, and only an account that sees no other keeps the website.
import { isDeepStrictEqual } from "node:util";
import { dbAdmin, type TablesUpdate } from "@/lib/db";
import { reportIncident } from "@/lib/mail/ops/incident";
import { recordCheckoutFacts, type CheckoutFacts } from "./checkout/record";
import { oncePerCheckout } from "./provisioning/once";
import { accountStore } from "./store";
import { accountMode } from "./stripe/mode";

const LOOKS = 6;
const LOOK_MS = 250;

/** Whether the account keeps the website it has just claimed; `null` where the store cannot say. The lower id waits for the other to step
 *  back, so two at once leave one; a customer who was there first never steps back. */
export async function keepsWebsite(a: { userId: string; domain: string }): Promise<boolean | null> {
  for (let look = 1; ; look += 1) {
    const read = await accountStore().domainHeld(a.domain, a.userId);
    if (!read.ok) return null;
    if (read.by.length === 0) return true;
    if (look === LOOKS || read.by.some((other) => other < a.userId)) return false;
    await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
  }
}

/** The domain of the scan the checkout metadata named; the payer's email domain is never read as one. */
export async function domainOfPurchase(origin: CheckoutFacts["origin"]): Promise<string | null> {
  if (origin.kind !== "report") return null;
  const read = await accountStore().scan(origin.scanId);
  return read.ok ? (read.scan?.domain ?? null) : null;
}

/** The website the account holds, else the one its payment named, where another account holds it; `null` where none does, or it cannot be read. */
export async function websiteHeldByAnother(a: { userId: string; domain: string }): Promise<string | null> {
  const website = a.domain === "" ? await websitePaidFor(a.userId) : a.domain;
  if (website === null) return null;
  const read = await accountStore().domainHeld(website, a.userId);
  return read.ok && read.by.length > 0 ? website : null;
}

/** Provisioning leaves a site without a website that has a customer, so only the checkout still says which it was. */
async function websitePaidFor(userId: string): Promise<string | null> {
  const read = await (await import("./billing")).billingStore().account(userId);
  if (!read.ok || read.account === null || read.account.checkout_session_id === null) return null;
  // Setup waits for this before it draws, so a slow Stripe may not hold it.
  const paid = await recordCheckoutFacts(read.account.checkout_session_id, accountMode(read.account), { timeout: 5000, maxNetworkRetries: 0 });
  return paid.ok ? domainOfPurchase(paid.facts.origin) : null;
}

/** Puts a refused website's site back: only what the refused save wrote and nothing has saved over since. False where it could not. */
export async function putWebsiteBack(siteId: string, wrote: TablesUpdate<"sites"> & { domain: string }, was: TablesUpdate<"sites">): Promise<boolean> {
  const read = await dbAdmin().from("sites").select("domain, category, country, language, competitors, market").eq("id", siteId).limit(1);
  const now = read.data?.[0];
  let error = read.error;
  if (now?.domain === wrote.domain) {
    const back = (Object.keys(wrote) as (keyof typeof now)[]).filter((column) => isDeepStrictEqual(now[column], wrote[column]));
    // Matched on the website too, so a newer one landing between the two calls stands.
    ({ error } = await dbAdmin().from("sites").update(Object.fromEntries(back.map((column) => [column, was[column]])) as TablesUpdate<"sites">).eq("id", siteId).eq("domain", wrote.domain));
  }
  if (error !== null) console.error(JSON.stringify({ event: "website_not_put_back", siteId, detail: error.message }));
  return error === null;
}

/** Tells the owner of an account whose website has another customer; the test customer paid nothing. */
export async function tellHeld(userId: string, website: string): Promise<void> {
  const read = await (await import("./billing")).billingStore().account(userId);
  if (read.ok && read.account !== null && read.account.stripe_customer_id !== null && accountMode(read.account) === "main") await tellSharedWebsite(read.account.stripe_customer_id, website);
}

/** Tells the owner, once per Stripe customer, of a website that has another customer. Nothing is refunded or ended. */
export async function tellSharedWebsite(customerId: string, website: string): Promise<void> {
  await oncePerCheckout("payment/shared-website", customerId, () => reportIncident({ occasion: "refund-by-hand", because: "shared-website", customerId, website }));
}
