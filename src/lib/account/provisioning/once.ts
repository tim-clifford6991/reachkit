// A checkout is delivered more than once, by Stripe, the return page and the backstop, sometimes at the same time, so a
// mail about it is claimed before it is sent. `job_error_mails` holds the claim, as it does for the owner's other mails.
import { claimOwnerMail, releaseOwnerMail } from "@/lib/mail/ops";

/** Runs `send` once per checkout under `name`. One that did not go gives the claim back, so the next delivery sends it. */
export async function oncePerCheckout(name: string, checkoutId: string, send: () => Promise<boolean>): Promise<void> {
  const key = { jobId: name, errorName: checkoutId, day: "1970-01-01" };
  // Where the claim cannot be made the mail still goes: told twice is better than never.
  const claimed = await claimOwnerMail(key, new Date()).catch(() => null);
  if (claimed === false) return;
  if (!(await send()) && claimed === true) await releaseOwnerMail(key).catch(() => undefined);
}
