// A checkout is delivered more than once, by Stripe, the return page and the backstop, sometimes at the same time, so a
// mail about it is claimed before it is sent. `job_error_mails` holds the claim, as it does for the owner's other mails.
import { EVER, tellOnce } from "@/lib/mail/ops";

/** Runs `send` once per checkout under `name`. One that did not go gives the claim back, so the next delivery sends it. */
export async function oncePerCheckout(name: string, checkoutId: string, send: (event?: string) => Promise<boolean>): Promise<void> {
  await tellOnce(name, checkoutId, send, EVER);
}
