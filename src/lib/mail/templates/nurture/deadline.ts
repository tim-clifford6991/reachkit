// The launch's two deadline mails, sent as `nurture` notes: each names the absolute end.
import { NURTURE_MAX_TOUCHES, WEEK_PLAN } from "@/lib/config/constants";
import type { CopyKey } from "@/lib/presentation/copy";
import type { CopyVars, MailBlock } from "../../blocks/types";
import type { OptOutControl } from "../../shell/compose";
import { optOutControlFor } from "../first-page";
import { noteVars, sellingBlocks } from "./selling";

/** 72 hours left, last day. */
export type DeadlineMail = "three" | "last";

const PREHEADER = "mail.deadline.preheader" satisfies CopyKey;
const THREE_BODY = "mail.deadline.three.body.2" satisfies CopyKey;
const LAST_BODY = "mail.deadline.last.body.1" satisfies CopyKey;
const LAST_AFTER = "mail.deadline.last.body.2" satisfies CopyKey;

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

/** Each mail's lines between its headline and the price. */
function bodyOf(mail: DeadlineMail, vars: CopyVars): MailBlock[] {
  switch (mail) {
    case "three":
      return [{ block: "paragraph", text: THREE_BODY, vars }];
    case "last":
      return [
        { block: "paragraph", text: LAST_BODY, vars },
        { block: "paragraph", text: LAST_AFTER, vars },
      ];
  }
}

export function buildDeadline(a: { email: string; domain: string; mail: DeadlineMail; at: Date; href?: string }): DeadlineLetter {
  const vars = noteVars(a.domain, a.at, WEEK_PLAN.days);
  return {
    subject: `mail.deadline.${a.mail}.subject`,
    subjectVars: vars,
    preheader: PREHEADER,
    preheaderVars: vars,
    blocks: [
      { block: "heading", level: 1, text: `mail.deadline.${a.mail}.heading`, vars },
      ...bodyOf(a.mail, vars),
      ...sellingBlocks(a.domain, a.at, a.href),
    ],
    reason: a.href === undefined ? "mail.reason.deadline" : "flow.mail.reason.plain",
    reasonVars: { domain: a.domain, touches: NURTURE_MAX_TOUCHES },
    optOut: optOutControlFor(a.email),
  };
}
