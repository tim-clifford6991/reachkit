// SPEC §8, Retention — the `payment-failed` mail. Every sentence is a key, and `sendEmail` refuses an empty subject or body.
import { HOSTED_RETENTION_DAYS } from "@/lib/config/constants";
import { measured } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";
import type { ListRow } from "../../blocks/types";
import { appHref, type RetentionMail } from "../../retention/mail";

const SUBJECT = "mail.paymentFailed.subject" satisfies CopyKey;
const NEEDS_YOU = "calendar.stage.needs-you" satisfies CopyKey;
const HEADING = "mail.paymentFailed.heading" satisfies CopyKey;
const LINE = "mail.paymentFailed.line" satisfies CopyKey;
const PREHEADER = "mail.paymentFailed.preheader" satisfies CopyKey;
const ACTION = "mail.paymentFailed.action" satisfies CopyKey;
const NEW = "mail.paymentFailed.row.new" satisfies CopyKey;
const PAUSED = "mail.paymentFailed.row.new.pill" satisfies CopyKey;
const LIVE = "mail.paymentFailed.row.live" satisfies CopyKey;
const LIVE_DAYS = "mail.paymentFailed.row.live.detail" satisfies CopyKey;
const STILL_LIVE = "mail.paymentFailed.row.live.pill" satisfies CopyKey;
const ROW_PRICE = "mail.paymentFailed.row.price" satisfies CopyKey;
const PRICE_KEPT = "mail.paymentFailed.row.price.pill" satisfies CopyKey;

/** The renewal failed: the customer's own price, what pauses and what stays, and the way to the billing tab. `launch` is a
 *  subscription on the launch price, which it keeps while it stays. */
export function buildPaymentFailed(a: { price: string; launch: boolean; at: Date }): RetentionMail {
  const kept: ListRow = { label: ROW_PRICE, vars: { price: a.price }, pill: { text: PRICE_KEPT } };
  const rows: ListRow[] = [
    { label: NEW, pill: { text: PAUSED } },
    { label: LIVE, detail: [{ text: LIVE_DAYS, vars: { liveDays: HOSTED_RETENTION_DAYS } }], pill: { text: STILL_LIVE } },
    ...(a.launch ? [kept] : []),
  ];
  return {
    subject: SUBJECT,
    preheader: PREHEADER,
    blocks: [
      { block: "pill", text: NEEDS_YOU },
      { block: "heading", text: HEADING },
      { block: "paragraph", text: LINE, vars: { price: a.price } },
      { block: "list", items: measured(rows, a.at), emptyLine: LINE },
      { block: "action", label: ACTION, href: appHref("/app/settings/account#billing") },
    ],
  };
}
