// BUILD §2.5 — the sign-in prompt's sentences.
// Every address gets the same answer, `signin.link_requested` (SPEC §3).
import type { CopyPartition } from "../registry.ts";

export const SIGNIN_COPY = Object.freeze({
  "signin.heading": "Welcome Back",
  // After a payment: the first where it is known to have gone through, the second where it is not.
  "signin.heading.paid": "Payment Received",
  "signin.heading.checkout": "Check Your Email",
  "signin.body": "Enter the email you paid with. We’ll send you a sign-in link.",
  // A return from Checkout that could not sign the buyer in: true whether or not the payment went through, and on a reload days later.
  "signin.checkout_return": "If you paid, we email you a sign-in link after the payment. Please don’t pay again.",
  // A return whose account is open but could not be signed in: the payment is known to have gone through.
  "signin.checkout_paid": "Your payment went through and your account is ready.",
  // The same where a website's name was bought too.
  "signin.checkout_paid.site": "Open the mail we just sent you. We buy your name after one more step.",
  "signin.field.label": "Your email",
  "signin.field.placeholder": "you@example.com",
  "signin.submit.label": "Send My Sign-In Link",

  // SPEC §3: one line for every address, saying nothing about whether it has an account; separate
  // answers would tell a stranger who has one.
  "signin.link_requested": "If that address has an account, a sign-in link is on its way.",
  "signin.address.invalid": "That doesn’t look like an email address. Check it and try again.",
  "signin.link_dead": "A link works once, within 24 hours, until a newer one replaces it. Nothing in your account changed.",

  // ── The two answered arms ───────────────────
  // The address beside `signin.sent.to` is what the visitor typed, echoed back, never one this
  // screen looked up.
  "signin.sent.head": "Check Your Inbox",
  "signin.sent.to": "Sent to",
  "signin.sent.subject": "Subject",
  "signin.sent.until": "Works until",
  // `{time}` is the send time plus `SIGNIN_LINK_TTL_H`, less the reuse window, on the reader's clock.
  "signin.sent.until.time": "Tomorrow, {time}",
  /** The control returns to the empty field: the reader who presses it typed the wrong address, and
   * does not want a second link to the same place. */
  "signin.sent.resend": "Use a Different Email",
  // An address the mail vendor stopped after a bounce or complaint: no link can arrive, so the way in is support.
  "signin.blocked.head": "We Can’t Email This Address",
  "signin.blocked.line": "Mail to {email} was refused before, so we stopped sending to it. Write to {support} from another address, and we’ll help you sign in.",
  "signin.expired.head": "This Link No Longer Works",
  "signin.expired.submit": "Send a New Link",
  "signin.expired.field": "The email you paid with",
  // A link opened by a scanner or a prefetch is left unspent, so the line says it still works.
  "signin.link_open": "Your link is still good. Enter your email and we'll send one that opens straight in here.",

  /** Under the sent facts: before a reader goes looking in a spam folder. */
  "signin.sent.terms": "Not there in a minute? Check your spam folder.",
}) satisfies CopyPartition;
