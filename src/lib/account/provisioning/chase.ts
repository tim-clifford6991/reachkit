// src/lib/account/provisioning/chase.ts — BUILD §13
//
// Fifteen minutes after a payment at which nobody has signed in, that
// address is written to again: the payment succeeded, here is a working
// sign-in link and one way to reach a person (SPEC §8 Sent, or stores why).
//
// **It never asks for payment again.** No checkout URL, no price key, no
// purchase call is reachable from this file, and it imports nothing from
// `src/lib/account/checkout/**` — asserted, not remembered. A founder who
// has paid and is waiting must never be shown a buy button; that is the
// moment a person concludes they were charged for nothing.
//
// **No link, no mail.** Every account reached here is open, so a link that
// could not be issued is a failed try: its reason is stored, nothing is
// stamped, and the next tick asks again.
//
// **Stamped, so a tick that runs twice sends once.** The stamp is written
// after the send: a mail sent and not stamped is one duplicate at the next
// tick, and a mail stamped and not sent is a founder who is never written
// to at all.
import { founderPlaceOf } from "@/lib/account/offer/places";
import { MAILED_LINK_REUSE_MIN } from "@/lib/config/constants";
import { sendEmail } from "@/lib/mail/send";
import { buildChaseWithLink } from "@/lib/mail/templates/account";
import { mailWaits, noteUnsent } from "@/lib/mail/unsent";
import { SETUP_LANDING_PATH } from "../identity/addresses";
import { signInLinkTo } from "../identity/links";
import { accountStore } from "../store";

export type ChaseOutcome =
  | { chased: true }
  | { chased: false; because: "no_account" | "already_chased" | "signed_in" | "stopped" | "no_link" | "mail" | "store" };

export async function chaseSignIn(sessionId: string, now: Date = new Date()): Promise<ChaseOutcome> {
  const store = accountStore();
  const read = await store.accountByCheckoutSession(sessionId);
  if (!read.ok) return { chased: false, because: "store" };

  const account = read.account;
  if (account === null) {
    // No account against this payment. That is the backstop's
    // subject, not this one's — and a chase mail here would have nothing
    // true to say about an account.
    return { chased: false, because: "no_account" };
  }
  // Re-checked at send time rather than trusted from the query: fifteen
  // minutes is long enough for somebody to have signed in since.
  if (account.first_signed_in_at !== null) return { chased: false, because: "signed_in" };
  if (account.sign_in_chased_at !== null) return { chased: false, because: "already_chased" };

  const event = `chase/${account.id}`;
  if ((await mailWaits(event)) !== null) return { chased: false, because: "stopped" };

  const href = await signInLinkTo({ userId: account.id, to: account.email, landsOn: SETUP_LANDING_PATH, reuseMin: MAILED_LINK_REUSE_MIN });
  if (href === null) {
    await noteUnsent(event, "no_link");
    return { chased: false, because: "no_link" };
  }
  const place = (await founderPlaceOf(account.id, null))?.place?.place ?? null;
  const mail = buildChaseWithLink({ href, place });

  const sent = await sendEmail({
    kind: "account",
    to: account.email,
    event,
    subject: mail.subject,
    preheader: mail.preheader,
    blocks: mail.blocks,
  });
  if (!sent.sent) {
    await noteUnsent(event, sent.reason);
    return { chased: false, because: "mail" };
  }

  await store.stampSignInChased(account.id, now);
  return { chased: true };
}
