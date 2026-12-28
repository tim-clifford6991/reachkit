// SPEC §5 — the connect steps a buyer sends to whoever runs their web address: the record and the provider's steps
// exactly as the record block draws them (`guideView`), and no link into the buyer's account.
import type { CopyKey } from "@/lib/presentation/copy";
import type { GuideView } from "@/lib/publish/destinations/hosted/dns-guide";
import type { CopyVars, MailBlock } from "../../blocks/types";
import { recordBlocks } from "../record";

const SUBJECT = { add: "mail.webPerson.subject", check: "mail.webPerson.check.subject" } as const satisfies Record<string, CopyKey>;
const HEADING = { add: "mail.webPerson.heading", check: "mail.webPerson.check.heading" } as const satisfies Record<string, CopyKey>;
const PREHEADER = "mail.webPerson.preheader" satisfies CopyKey;
const INTRO = "mail.webPerson.intro" satisfies CopyKey;
const SAFE = { add: "mail.webPerson.safe", check: "mail.webPerson.check.safe" } as const satisfies Record<string, CopyKey>;
const DONE = "mail.webPerson.done" satisfies CopyKey;
const DONE_AGAIN = "settings.destination.check.wait" satisfies CopyKey;
const REASON = "mail.reason.webPerson" satisfies CopyKey;
const FULL_NAME = "setup.destination.guide.full-name" satisfies CopyKey;

export interface WebPersonMail {
  readonly subject: CopyKey;
  readonly subjectVars: CopyVars;
  readonly preheader: CopyKey;
  readonly blocks: readonly MailBlock[];
  readonly reason: CopyKey;
  readonly reasonVars: CopyVars;
}

/** `email` is the buyer's own address. `again` is an address live before, whose buyer gets no second connected mail. */
export function buildWebPersonMail(a: { domain: string; host: string; email: string; again?: boolean; view: GuideView }): WebPersonMail {
  const domain = { domain: a.domain };
  const job = a.view.edit === null ? "add" : "check";
  return {
    subject: SUBJECT[job],
    subjectVars: domain,
    preheader: PREHEADER,
    reason: REASON,
    reasonVars: domain,
    blocks: [
      { block: "heading", text: HEADING[job], vars: domain },
      { block: "paragraph", text: INTRO, vars: { email: a.email, host: a.host } },
      { block: "paragraph", text: SAFE[job] },
      ...recordBlocks(a.view),
      { block: "paragraph", text: FULL_NAME, vars: { host: a.host } },
      ...(a.view.edit === null ? [] : [{ block: "paragraph", text: a.view.edit.key, vars: a.view.edit.vars } as const]),
      ...a.view.steps.map((step): MailBlock => ({ block: "paragraph", text: step.key, vars: step.vars })),
      { block: "paragraph", text: a.again === true ? DONE_AGAIN : DONE },
    ],
  };
}
