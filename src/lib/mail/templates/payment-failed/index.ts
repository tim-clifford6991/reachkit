// SPEC §8, Retention — the `payment-failed` mail. Every sentence is a key, and `sendEmail` refuses an empty subject or body.
import type { CopyKey } from "@/lib/presentation/copy";
import { appHref, type RetentionMail } from "../../retention/mail";

const SUBJECT = "mail.paymentFailed.subject" satisfies CopyKey;
const HEADING = "mail.paymentFailed.heading" satisfies CopyKey;
const LINE = "mail.paymentFailed.line" satisfies CopyKey;
const STOPS = "mail.paymentFailed.stops" satisfies CopyKey;
const PREHEADER = "mail.paymentFailed.preheader" satisfies CopyKey;
const ACTION = "mail.paymentFailed.action" satisfies CopyKey;

/** The renewal failed: the customer's own price, and the way to the billing tab. */
export function buildPaymentFailed(a: { price: string }): RetentionMail {
  return {
    subject: SUBJECT,
    preheader: PREHEADER,
    blocks: [
      { block: "heading", text: HEADING },
      { block: "paragraph", text: LINE, vars: { price: a.price } },
      { block: "paragraph", text: STOPS },
      { block: "action", label: ACTION, href: appHref("/app/settings/account#billing") },
    ],
  };
}
