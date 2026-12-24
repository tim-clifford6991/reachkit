// SPEC §8, Retention — the `cancellation` mail. Every sentence is a key, and `sendEmail` refuses an empty subject or body.
import { offerSlots, phaseAt } from "@/lib/account/offer/launch";
import type { CopyKey } from "@/lib/presentation/copy";
import type { MailBlock } from "../../blocks/types";
import { appHref, type RetentionMail } from "../../retention/mail";

const SUBJECT = "mail.cancellation.subject" satisfies CopyKey;
const HEADING = "mail.cancellation.heading" satisfies CopyKey;
const LINE = "mail.cancellation.line" satisfies CopyKey;
const PAGES = "mail.cancellation.pages" satisfies CopyKey;
const RESUME = "mail.cancellation.resume" satisfies CopyKey;
const RESUME_KEEP = "mail.cancellation.resume.keep" satisfies CopyKey;
const RESUME_ACTION = "settings.billing.resume" satisfies CopyKey;
const LOSS = { launch: "mail.cancellation.launchPrice", standing: "mail.cancellation.launchPrice.standing" } as const satisfies Record<string, CopyKey>;
const PREHEADER = "mail.cancellation.preheader" satisfies CopyKey;
const ENDED = { heading: "mail.account.hosting_end.access_ended.heading", stays: "mail.account.hosting_end.export_stays", again: "mail.winback.action" } as const satisfies Record<string, CopyKey>;
const FOUNDER = "mail.founder.cancelled" satisfies CopyKey;

/** Cancelled, with the day access ends in the customer's zone, `null` once it has: then the way back is Start Again; `launchPrice` is set only for a subscriber on the launch Price,
 *  whose loss is named above the way back, as the launch phase at `at` tells it; `pagesOfflineOn` only where pages are hosted. */
export function buildCancellation(a: { accessEndsOn: string | null; pagesOfflineOn?: string | null; launchPrice: string | null; at: Date }): RetentionMail {
  const pages: MailBlock[] = !a.pagesOfflineOn ? [] : [{ block: "paragraph", text: PAGES, vars: { pagesOfflineOn: a.pagesOfflineOn } }];
  if (a.accessEndsOn === null) {
    const blocks: MailBlock[] = [{ block: "heading", text: ENDED.heading }, ...pages, ...(pages.length === 0 ? [] : [{ block: "paragraph", text: ENDED.stays } satisfies MailBlock]), { block: "founder", text: FOUNDER },
      { block: "action", label: ENDED.again, href: appHref("/app/settings/account#billing"), variant: "primary" }];
    return { subject: SUBJECT, preheader: PREHEADER, blocks };
  }
  const vars = { accessEndsOn: a.accessEndsOn };
  const loss: MailBlock[] =
    a.launchPrice === null ? [] : [{ block: "paragraph", text: LOSS[phaseAt(a.at).phase], vars: { ...vars, price: a.launchPrice, endsOn: offerSlots(a.at).endsOn } }];
  return {
    subject: SUBJECT,
    preheader: PREHEADER,
    blocks: [
      { block: "heading", text: HEADING },
      { block: "paragraph", text: LINE, vars },
      ...pages,
      ...loss,
      // Above the resume line and its button, so the mail still ends on its way back.
      { block: "founder", text: FOUNDER },
      { block: "paragraph", text: a.launchPrice === null ? RESUME : RESUME_KEEP, vars },
      // Bordered, not solid: the reader has just chosen to leave.
      { block: "action", label: RESUME_ACTION, href: appHref("/app/settings/account#billing"), variant: "secondary" },
    ],
  };
}
