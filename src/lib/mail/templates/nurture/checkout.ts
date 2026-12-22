// The checkout-not-finished mail, sent as a `nurture` mail outside the three notes: nothing was charged, the page is written, and reply.
import { WEEK_PLAN } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";
import { optOutControlFor, type LeadMail } from "../first-page";
import { noteVars, sellingBlocks } from "./selling";

const SUBJECT = "mail.nurture.subject.checkout" satisfies CopyKey;
const PREHEADER = "mail.nurture.preheader.checkout" satisfies CopyKey;
const REASON = "mail.reason.nurture" satisfies CopyKey;
const TITLE = "mail.nurture.reason.checkout.title" satisfies CopyKey;
const LINE = "mail.nurture.reason.checkout.line" satisfies CopyKey;
const PAGE = "mail.nurture.reason.checkout.page" satisfies CopyKey;
const REPLY = "mail.nurture.reason.checkout.reply" satisfies CopyKey;

/** `search` is the one the lead's free page answers, `null` where none was written; `left` the founding places open, `null` where not read. */
export function buildCheckout(a: { email: string; domain: string; at: Date; search: string | null; left: number | null }): LeadMail {
  const vars = noteVars(a.domain, a.at, WEEK_PLAN.days);
  return {
    subject: SUBJECT,
    subjectVars: { domain: a.domain },
    preheader: PREHEADER,
    preheaderVars: vars,
    reason: REASON,
    blocks: [
      { block: "offerBand", at: a.at },
      { block: "heading", level: 1, text: TITLE, vars },
      { block: "paragraph", text: LINE, vars },
      ...(a.search === null ? [] : [{ block: "paragraph", text: PAGE, vars: { ...vars, search: a.search } } as const]),
      ...sellingBlocks({ domain: a.domain, at: a.at, vars, left: a.left }),
      { block: "paragraph", text: REPLY },
    ],
    optOut: optOutControlFor(a.email),
  };
}
