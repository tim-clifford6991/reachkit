// SPEC §8, Retention — the `win-back` mail. Every sentence is a key, and `sendEmail` refuses an empty subject or body.
import { RETENTION_MAIL, WEEK_PLAN } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";
import type { MailBlock } from "../../blocks/types";
import { appHref, type RetentionMail } from "../../retention/mail";
import { optOutControlFor } from "../first-page";

const SUBJECT = "mail.winback.subject" satisfies CopyKey;
const HEADING = "mail.winback.heading" satisfies CopyKey;
const OFFLINE = "mail.winback.badge" satisfies CopyKey;
const LINE = "mail.winback.line.priced" satisfies CopyKey;
const PREHEADER = "mail.winback.preheader" satisfies CopyKey;
const GONE_SUBJECT = "mail.winback.offline.subject" satisfies CopyKey;
const GONE_HEADING = "mail.winback.offline.heading" satisfies CopyKey;
const GONE_PREHEADER = "mail.winback.offline.preheader" satisfies CopyKey;
const ACTION = "mail.winback.action" satisfies CopyKey;
const REASON = "mail.reason.winback" satisfies CopyKey;
const FOUNDER = "mail.founder.winback" satisfies CopyKey;

/** The customer's latest live page, as stored: its Title Case title, first lines and address, and whether it is offline. */
export interface WinbackPage {
  readonly draftId: string;
  readonly title: string;
  readonly markdown: string;
  readonly liveUrl: string;
  readonly offline: boolean;
}

/** Once, 30 days after access ended: that their pages are offline where they are, their page as it stands, and the day's price with Start Again, on the billing tab. */
export function buildWinback(a: { email: string; at: Date; page?: WinbackPage | null }): RetentionMail {
  const page: MailBlock[] =
    a.page == null
      ? []
      : [
          {
            block: "pageBody",
            pageTitle: a.page.title,
            written: true,
            markdown: a.page.markdown,
            address: a.page.liveUrl,
            pageHref: appHref(`/app/draft/${encodeURIComponent(a.page.draftId)}`),
            ...(a.page.offline ? { badge: OFFLINE } : {}),
          },
        ];
  const gone = a.page?.offline === true;
  return {
    subject: gone ? GONE_SUBJECT : SUBJECT,
    preheader: gone ? GONE_PREHEADER : PREHEADER,
    blocks: [
      { block: "heading", text: gone ? GONE_HEADING : HEADING },
      ...page,
      { block: "paragraph", text: LINE, vars: { weekPages: String(WEEK_PLAN.days) } },
      // The price a checkout started at send would pay, with the mail's one button inside it.
      { block: "priceBlock", at: a.at, action: { label: ACTION, href: appHref("/app/settings/account#billing") } },
      { block: "founder", text: FOUNDER },
    ],
    reason: REASON,
    reasonVars: { days: RETENTION_MAIL.winbackAfterAccessDays },
    optOut: optOutControlFor(a.email),
  };
}
