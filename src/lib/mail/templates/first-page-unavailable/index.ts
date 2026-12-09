// BUILD §4.2 — REQ-010 criterion 7's written statement that no page is coming, and why. Unstoppable: it closes the founder's request.
// No `pageBody` arm at all, so a half-written page never arrives wearing an apology. The cause arrives as a `CopyKey` from
// `leads/giveaway.ts`'s map, which the report also reads. Read ADR-041 before removing the opt-out: it stops what comes next.
import type { CopyKey } from "@/lib/presentation/copy";
import { offerLine, optOutControlFor, reportHref, type LeadMail } from "../first-page";

/** Named once, so the string-literal sweep never reads a key field as a written sentence. */
const SUBJECT = "mail.firstPageUnavailable.subject" satisfies CopyKey;
const PREHEADER = "mail.firstPageUnavailable.preheader" satisfies CopyKey;
const ACTION = "mail.report.action" satisfies CopyKey;
const PILL = "free-page.badge" satisfies CopyKey;
// The hosted page's own no-page title, true for all four causes.
const HEADING = "first-page.failed.title" satisfies CopyKey;

export function buildFirstPageUnavailable(a: {
  email: string;
  domain: string;
  causeLine: CopyKey;
  at?: Date;
}): LeadMail {
  return {
    subject: SUBJECT,
    preheader: PREHEADER,
    // The cause, then the day's price and the way back to the report, whose Start opens checkout.
    blocks: [
      { block: "pill", text: PILL },
      { block: "heading", level: 1, text: HEADING },
      { block: "notice", text: a.causeLine },
      offerLine(a.at ?? new Date()),
      { block: "action", label: ACTION, href: reportHref(a.domain) },
    ],
    optOut: optOutControlFor(a.email),
  };
}
