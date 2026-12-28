// BUILD §4.3 — asks a founder who paid to finish setup, as a block list only. The sign-in link to
// the setup screen is the whole mail, so `href` is passed in and an unissued link sends nothing
// (`reminders.ts`). No opt-out (`stoppable: false`): an unsubscribe that reached it would strand a
// paying customer outside the product.
import { measured } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";
import type { GuideView } from "@/lib/publish/destinations/hosted/dns-guide";
import type { ListRow, MailBlock } from "../../blocks/types";
import { signInAction } from "../magic-link";
import { recordBlocks } from "../record";

// Keys named once, so the string-literal sweep never reads a key field as a written sentence.
const SUBJECT = "mail.setupReminder.subject" satisfies CopyKey;
const HEADING = "mail.setupReminder.heading" satisfies CopyKey;
const STEP = "mail.setupReminder.step" satisfies CopyKey;
const PREHEADER = "mail.setupReminder.preheader" satisfies CopyKey;
const PAGE_FIRST = "flow.paid.line" satisfies CopyKey;
const ACTION = "mail.setupReminder.action" satisfies CopyKey;
const REASON = "mail.reason.setupReminder" satisfies CopyKey;
const WRITTEN = "mail.setupReminder.written" satisfies CopyKey;
const LINE_SUBJECT = "mail.setupReminder.line.subject" satisfies CopyKey;
const LINE_HEADING = "mail.setupReminder.line.heading" satisfies CopyKey;
const CHECK_SUBJECT = "mail.setupReminder.check.subject" satisfies CopyKey;
const CHECK_HEADING = "mail.setupReminder.check.heading" satisfies CopyKey;
const CHECK_LINE = "mail.setupReminder.check.body" satisfies CopyKey;
const SAFE = "setup.connect.safe" satisfies CopyKey;
const CONNECT = "mail.setupReminder.connectAny" satisfies CopyKey;
const CONNECT_ACTION = "setup.connect.title" satisfies CopyKey;
const ROW_PAY = "mail.setupReminder.row.pay" satisfies CopyKey;
const ROW_SETUP = "mail.setupReminder.row.setup" satisfies CopyKey;
const ROW_LIVE = "mail.setupReminder.row.live" satisfies CopyKey;
const DONE = "stage.status.done" satisfies CopyKey;
const NEEDS_YOU = "calendar.stage.needs-you" satisfies CopyKey;
const NEXT = "stage.status.next" satisfies CopyKey;
const FOUNDER = "mail.founder.setup" satisfies CopyKey;
const FOUNDER_PLACE = "mail.founder.setup.place" satisfies CopyKey;

// Payment done, setup is the reader's turn, the first page follows: one status word per row, as setup's own progress reads.
const STEPS: readonly ListRow[] = [
  { label: ROW_PAY, pill: { text: DONE } },
  { label: ROW_SETUP, pill: { text: NEEDS_YOU } },
  { label: ROW_LIVE, pill: { text: NEXT } },
];

export interface SetupReminderMail {
  readonly subject: CopyKey;
  readonly preheader: CopyKey;
  readonly blocks: readonly MailBlock[];
  /** SPEC §8's "why it arrived"; the shell renders none until it is written. */
  readonly reason: CopyKey;
}

/** A stamped site that is not live is asked for the one missing step, Connect. `record` is the record its host still
 *  needs; `null` where that is not what is missing. */
export interface ConnectPending {
  readonly written: boolean;
  readonly record: { readonly host: string; readonly view: GuideView } | null;
}

function connectBlocks({ written, record }: ConnectPending): MailBlock[] {
  return [
    ...(written ? [{ block: "paragraph", text: WRITTEN } as const] : []),
    ...(record === null
      ? [{ block: "paragraph", text: CONNECT } as const]
      : [...(record.view.edit === null ? [] : [{ block: "paragraph", text: CHECK_LINE } as const]), ...recordBlocks(record.view), ...(record.view.edit !== null ? [] : [{ block: "paragraph", text: SAFE, vars: { host: record.host } } as const])]),
  ];
}

/** `place` is whether the account holds a founding place; unread is `false`, so no call is offered. `pageFirst`: bought from their free page, already written. */
export function buildSetupReminder(a: { signInHref: string; connect?: ConnectPending; at: Date; place?: boolean; pageFirst?: boolean }): SetupReminderMail {
  const line = a.connect !== undefined && a.connect.record !== null;
  // A line already there is wrong, so the mail says that and never asks for one.
  const check = a.connect?.record != null && a.connect.record.view.edit !== null;
  const heading = check ? CHECK_HEADING : line ? LINE_HEADING : HEADING;
  return {
    subject: check ? CHECK_SUBJECT : line ? LINE_SUBJECT : SUBJECT,
    // Setup is done on the connect arm, so its inbox line is the step left.
    preheader: a.connect !== undefined ? CONNECT : a.pageFirst === true ? PAGE_FIRST : PREHEADER,
    reason: REASON,
    blocks: [
      ...(a.connect === undefined ? [{ block: "pill", text: STEP, vars: { step: 2, steps: STEPS.length } } as const] : []),
      // Opens on its subject line, as the other sequence mails do.
      { block: "heading", text: heading },
      ...(a.connect === undefined
        ? [{ block: "list", items: measured(STEPS, a.at), emptyLine: HEADING } as const]
        : connectBlocks(a.connect)),
      ...signInAction(a.connect === undefined ? ACTION : CONNECT_ACTION, a.signInHref),
      { block: "founder", text: a.place === true ? FOUNDER_PLACE : FOUNDER },
    ],
  };
}
