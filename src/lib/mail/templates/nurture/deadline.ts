// The launch's three deadline mails, sent as `nurture` notes: each names the absolute end beside a clock the server draws at each open.
import { NURTURE_MAX_TOUCHES, WEEK_PLAN } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";
import type { CopyVars, MailBlock } from "../../blocks/types";
import type { OptOutControl } from "../../shell/compose";
import { optOutControlFor } from "../first-page";
import { noteVars, pageFrame, sellingBlocks, type NotePage } from "./selling";

/** Opening day, 72 hours left, last day. */
export type DeadlineMail = "open" | "three" | "last";

// The opening day's preheader is the offer card's own lock line.
const OPEN_PREHEADER = "offer.locked.never" satisfies CopyKey;
const OPEN_BODY = "mail.deadline.open.body.1" satisfies CopyKey;
const THREE_BODY = "mail.deadline.three.body.2" satisfies CopyKey;
const LAST_BODY = "mail.deadline.last.body.1" satisfies CopyKey;
const LAST_AFTER = "mail.deadline.last.body.2" satisfies CopyKey;
const FOUNDER = "mail.founder.deadline.open" satisfies CopyKey;
const FOUNDER_FULL = "mail.founder.deadline.open.full" satisfies CopyKey;

export interface DeadlineLetter {
  subject: CopyKey;
  subjectVars: CopyVars;
  preheader: CopyKey;
  preheaderVars: CopyVars;
  blocks: readonly MailBlock[];
  reason: CopyKey;
  reasonVars: CopyVars;
  optOut: OptOutControl;
}

/** Each mail's lines between its headline and the deadline; only the opening day's draws the page, where one was written. */
function bodyOf(mail: DeadlineMail, vars: CopyVars, page: NotePage | null): MailBlock[] {
  switch (mail) {
    case "open":
      return [{ block: "paragraph", text: OPEN_BODY, vars }, ...(page === null ? [] : [pageFrame(page)])];
    case "three":
      return [{ block: "paragraph", text: THREE_BODY, vars }];
    case "last":
      return [
        { block: "paragraph", text: LAST_BODY, vars },
        { block: "paragraph", text: LAST_AFTER, vars },
      ];
  }
}

/** `left` is the founding places open when sent, `null` where the count was not read; `page` is the lead's free page for the opening day, `null` where none.
 *  `note` is which of the lead's notes this is, so the footer's count holds for a fourth. */
export function buildDeadline(a: { email: string; domain: string; mail: DeadlineMail; at: Date; left: number | null; page: NotePage | null; note?: number }): DeadlineLetter {
  const vars = noteVars(a.domain, a.at, WEEK_PLAN.days);
  return {
    subject: `mail.deadline.${a.mail}.subject`,
    subjectVars: vars,
    preheader: a.mail === "open" ? OPEN_PREHEADER : `mail.deadline.${a.mail}.preheader`,
    preheaderVars: vars,
    blocks: [
      { block: "offerBand", at: a.at },
      { block: "heading", level: 1, text: `mail.deadline.${a.mail}.heading`, vars },
      ...bodyOf(a.mail, vars, a.page),
      // The last two mails' headlines already count the days, so their deadline line is the end itself.
      ...sellingBlocks({ domain: a.domain, at: a.at, vars, left: a.left, timer: a.mail !== "open" }),
      // The bonuses line only while a place is known open; an unread count is read as full.
      ...(a.mail === "open" ? [{ block: "founder", text: a.left !== null && a.left > 0 ? FOUNDER : FOUNDER_FULL, vars } as const] : []),
    ],
    reason: "mail.reason.deadline",
    reasonVars: { domain: a.domain, touches: Math.max(NURTURE_MAX_TOUCHES, a.note ?? 0) },
    optOut: optOutControlFor(a.email),
  };
}
