// SPEC §3: a website has one customer, decided without a lock. Each side writes its claim before it looks, so of two claims
// at the same moment at least one sees the other, and only an account that sees no other keeps the website.
import { reportIncident } from "@/lib/mail/ops/incident";
import { oncePerCheckout } from "./provisioning/once";
import { accountStore } from "./store";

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

/** Tells the owner, once per Stripe customer, of a payment for a website that has a customer. Nothing is refunded or ended. */
export async function tellSharedWebsite(customerId: string, website: string): Promise<void> {
  await oncePerCheckout("payment/shared-website", customerId, () => reportIncident({ occasion: "refund-by-hand", because: "shared-website", customerId, website }));
}
