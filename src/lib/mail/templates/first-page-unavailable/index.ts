// BUILD §4.2 — REQ-010 criterion 7's written statement that no page is coming, and why. Unstoppable: it closes the founder's request.
// No `pageBody` arm at all, so a half-written page never arrives wearing an apology. The cause arrives as a `CopyKey` from
// `leads/giveaway.ts`'s map, which the report also reads. Read ADR-041 before removing the opt-out: it stops what comes next.
import { measured } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";
import type { ListRow } from "../../blocks/types";
import { offerLine, optOutControlFor, reportHref, type LeadMail } from "../first-page";
import type { NoteFacts } from "../nurture";

/** Named once, so the string-literal sweep never reads a key field as a written sentence. */
const SUBJECT = "mail.firstPageUnavailable.subject" satisfies CopyKey;
const PREHEADER = "mail.firstPageUnavailable.preheader" satisfies CopyKey;
const ACTION = "mail.report.action" satisfies CopyKey;
const PILL = "free-page.badge" satisfies CopyKey;
// The hosted page's own no-page title, true for all four causes.
const HEADING = "first-page.failed.title" satisfies CopyKey;
const MISSING = "report.list.title" satisfies CopyKey;
const MISSING_ONE = "report.list.title.one" satisfies CopyKey;
const ROW = "mail.weekly.next.item" satisfies CopyKey;
const VOLUME = "report.missing.volume" satisfies CopyKey;
/** The missing searches it lists; the report holds the rest. */
const ROWS = 3;

export function buildFirstPageUnavailable(a: {
  email: string;
  domain: string;
  causeLine: CopyKey;
  /** The report's missing searches; none draws no list. */
  missing: NoteFacts["missing"];
  at?: Date;
}): LeadMail {
  const at = a.at ?? new Date();
  const rows: ListRow[] = a.missing.slice(0, ROWS).map((row) => ({
    label: ROW,
    vars: { search: row.search },
    ...(row.volume === null || row.volume <= 0 ? {} : { detail: [{ text: VOLUME, vars: { volume: row.volume.toLocaleString("en-US") } }] }),
  }));
  return {
    subject: SUBJECT,
    subjectVars: { domain: a.domain },
    preheader: PREHEADER,
    // The cause, the searches buyers don't find the site for, then the day's price and the way back to the report, whose Start opens checkout.
    blocks: [
      { block: "pill", text: PILL },
      { block: "heading", level: 1, text: HEADING },
      { block: "notice", text: a.causeLine },
      // The report's own name for this list, with its full count.
      ...(rows.length === 0
        ? []
        : [
            { block: "heading", level: 2, text: a.missing.length === 1 ? MISSING_ONE : MISSING, vars: { count: a.missing.length } } as const,
            { block: "list", items: measured(rows, at), emptyLine: MISSING_ONE } as const,
          ]),
      offerLine(at),
      { block: "action", label: ACTION, href: reportHref(a.domain) },
    ],
    optOut: optOutControlFor(a.email),
  };
}
