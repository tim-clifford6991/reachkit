// SPEC §8, Retention — the `win-back` mail. Every sentence is a key, and `sendEmail` refuses an empty subject or body.
import { RETENTION_MAIL, WEEK_PLAN } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";
import { appHref, type RetentionMail } from "../../retention/mail";
import { optOutControlFor } from "../first-page";
import { offerPriceAt } from "../nurture";

const SUBJECT = "mail.winback.subject" satisfies CopyKey;
const LINE = "mail.winback.line" satisfies CopyKey;
const PREHEADER = "mail.winback.preheader" satisfies CopyKey;
const ACTION = "mail.winback.action" satisfies CopyKey;
const REASON = "mail.reason.winback" satisfies CopyKey;

/** Once, 30 days after access ended: the way to Resume, on the billing tab. */
export function buildWinback(a: { email: string; at?: Date }): RetentionMail {
  return {
    subject: SUBJECT,
    preheader: PREHEADER,
    blocks: [
      { block: "heading", text: SUBJECT },
      { block: "paragraph", text: LINE, vars: { weekPages: String(WEEK_PLAN.days), offer: offerPriceAt(a.at ?? new Date()) } },
      { block: "action", label: ACTION, href: appHref("/app/settings/account#billing") },
    ],
    reason: REASON,
    reasonVars: { days: RETENTION_MAIL.winbackAfterAccessDays },
    optOut: optOutControlFor(a.email),
  };
}
