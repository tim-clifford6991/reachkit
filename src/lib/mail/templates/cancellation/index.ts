// SPEC §8, Retention — the `cancellation` mail. Every sentence is a key, and `sendEmail` refuses an empty subject or body.
import { offerSlots, phaseAt } from "@/lib/account/offer/launch";
import type { CopyKey } from "@/lib/presentation/copy";
import type { MailBlock } from "../../blocks/types";
import type { RetentionMail } from "../../retention/mail";

const SUBJECT = "mail.cancellation.subject" satisfies CopyKey;
const HEADING = "mail.cancellation.heading" satisfies CopyKey;
const LINE = "mail.cancellation.line" satisfies CopyKey;
const PAGES = "mail.cancellation.pages" satisfies CopyKey;
const RESUME = "mail.cancellation.resume" satisfies CopyKey;
const RESUME_KEEP = "mail.cancellation.resume.keep" satisfies CopyKey;
const LOSS = { launch: "mail.cancellation.launchPrice", standing: "mail.cancellation.launchPrice.standing" } as const satisfies Record<string, CopyKey>;
const PREHEADER = "mail.cancellation.preheader" satisfies CopyKey;
const FOUNDER = "mail.founder.cancelled" satisfies CopyKey;

/** Cancelled, with the day access ends in the customer's zone; `launchPrice` is set only for a subscriber on the launch Price,
 *  whose loss is named above the way back, as the launch phase at `at` tells it; `pagesOfflineOn` only where pages are hosted. */
export function buildCancellation(a: { accessEndsOn: string; pagesOfflineOn?: string | null; launchPrice: string | null; at: Date }): RetentionMail {
  const vars = { accessEndsOn: a.accessEndsOn };
  const loss: MailBlock[] =
    a.launchPrice === null ? [] : [{ block: "paragraph", text: LOSS[phaseAt(a.at).phase], vars: { ...vars, price: a.launchPrice, endsOn: offerSlots(a.at).endsOn } }];
  return {
    subject: SUBJECT,
    preheader: PREHEADER,
    blocks: [
      { block: "heading", text: HEADING },
      { block: "paragraph", text: LINE, vars },
      ...(!a.pagesOfflineOn ? [] : [{ block: "paragraph", text: PAGES, vars: { pagesOfflineOn: a.pagesOfflineOn } } satisfies MailBlock]),
      ...loss,
      // Above the resume line, so the mail still ends on its way back.
      { block: "founder", text: FOUNDER },
      { block: "paragraph", text: a.launchPrice === null ? RESUME : RESUME_KEEP, vars },
    ],
  };
}
