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
const ENDED = { heading: "mail.account.hosting_end.access_ended.heading", stays: "mail.account.hosting_end.export_stays" } as const satisfies Record<string, CopyKey>;
const FOUNDER = "mail.founder.cancelled" satisfies CopyKey;

/** Cancelled, with the day access ends in the customer's zone, `null` once it has: then nothing is said to last or to be resumed before a day; `launchPrice` is set only for a subscriber on the launch Price,
 *  whose loss is named above the way back, as the launch phase at `at` tells it; `pagesOfflineOn` only where pages are hosted. */
export function buildCancellation(a: { accessEndsOn: string | null; pagesOfflineOn?: string | null; launchPrice: string | null; at: Date }): RetentionMail {
  const pages: MailBlock[] = !a.pagesOfflineOn ? [] : [{ block: "paragraph", text: PAGES, vars: { pagesOfflineOn: a.pagesOfflineOn } }];
  if (a.accessEndsOn === null) {
    const blocks: MailBlock[] = [{ block: "heading", text: ENDED.heading }, ...pages, { block: "paragraph", text: ENDED.stays }, { block: "founder", text: FOUNDER }];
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
      // Above the resume line, so the mail still ends on its way back.
      { block: "founder", text: FOUNDER },
      { block: "paragraph", text: a.launchPrice === null ? RESUME : RESUME_KEEP, vars },
    ],
  };
}
