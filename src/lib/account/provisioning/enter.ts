// src/lib/account/provisioning/enter.ts — SPEC §3 Checkout lands signed in
//
// After Stripe Checkout, the buyer is sent to `/auth/checkout` with the
// session id. This is what that route runs: open the account if the
// webhook has not already, then sign them in and say whether setup is
// still ahead.
//
// **The webhook remains the provisioning path.** This calls the same
// `provisionFromPayment` it does, so a race is a replay, not a second
// account. Signing in here is what "redirected directly to onboarding"
// means — the magic-link mail is for later visits, not this one.
//
// **It signs in once, soon after paying.** The id outlives the visit, in
// browser history and Stripe's dashboard, so a later visit, or one after
// the account's first sign-in, is `spent` and asks for a mailed link.
import { CHECKOUT_RETURN_WINDOW_MS } from "@/lib/config/constants";
import { issueLink, redeemLink, type CookieIO } from "../identity";
import { accountStore } from "../store";
import { provisionFromPayment } from "./provision";

export type EnterAfterPayment =
  | { ok: true }
  | { ok: false; because: "not_paid" | "no_account" | "no_session" | "spent"; named?: boolean };

export async function enterAfterPayment(
  sessionId: string,
  io: CookieIO,
  now: Date = new Date()
): Promise<EnterAfterPayment> {
  const provisioned = await provisionFromPayment(sessionId);
  if (provisioned.userId === null) return { ok: false, because: "not_paid" };

  const read = await accountStore().accountByCheckoutSession(sessionId);
  if (!read.ok || read.account === null) return { ok: false, because: "no_account" };
  const { first_signed_in_at, created_at } = read.account;
  // Stripe's own time too: an account first opened by this visit is new, the payment may not be.
  const startedAt = Math.min(Date.parse(created_at), (provisioned.openedAt ?? Number.NaN) * 1000);
  if (first_signed_in_at !== null || !(startedAt + CHECKOUT_RETURN_WINDOW_MS > now.getTime())) {
    return { ok: false, because: "spent" };
  }

  const issued = await issueLink({
    userId: provisioned.userId,
    to: read.account.email,
    purpose: "sign_in",
  });
  if (!issued.issued) return { ok: false, because: "no_session", named: provisioned.named === true };

  const redeemed = await redeemLink(io, {
    tokenHash: issued.tokenHash,
    type: "magiclink",
    userId: provisioned.userId,
  });
  if (!redeemed.ok) return { ok: false, because: "no_session", named: provisioned.named === true };
  // Another visit or a mailed link signed in first; its cookie is never written.
  if (!redeemed.firstSignIn) return { ok: false, because: "spent" };

  return { ok: true };
}
