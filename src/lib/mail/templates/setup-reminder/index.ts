// BUILD §4.3 — asks a founder who paid to finish setup, as a block list only (ADR-040).
// The sign-in link to the setup screen is the whole mail (REQ-025 c6), so `href` is passed in and an unissued link sends nothing (`reminders.ts`).
// No opt-out (`stoppable: false`): an unsubscribe that reached it would strand a paying customer outside the product (ADR-042).
import { measured } from "@/lib/measure/measured";
import type { CopyKey } from "@/lib/presentation/copy";
import type { ListRow, MailBlock } from "../../blocks/types";

// Keys named once, so the string-literal sweep never reads a key field as a written sentence.
const SUBJECT = "mail.setupReminder.subject" satisfies CopyKey;
const HEADING = "mail.setupReminder.heading" satisfies CopyKey;
const STEP = "mail.setupReminder.step" satisfies CopyKey;
const PREHEADER = "mail.setupReminder.preheader" satisfies CopyKey;
const ACTION = "mail.setupReminder.action" satisfies CopyKey;
const REASON = "mail.reason.setupReminder" satisfies CopyKey;
const WRITTEN = "mail.setupReminder.written" satisfies CopyKey;
const CONNECT_AT = "mail.setupReminder.connect" satisfies CopyKey;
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

/** A stamped site that is not live is asked for the one missing step, Connect, by its DNS provider where that is known. */
export interface ConnectPending {
  readonly written: boolean;
  readonly provider: string | null;
}

function connectBlocks(c: ConnectPending): MailBlock[] {
  const step: MailBlock =
    c.provider === null
      ? { block: "paragraph", text: CONNECT }
      : { block: "paragraph", text: CONNECT_AT, vars: { provider: c.provider } };
  return c.written ? [{ block: "paragraph", text: WRITTEN }, step] : [step];
}

/** `place` is whether the account holds a founding place; unread is `false`, so no call is offered. */
export function buildSetupReminder(a: { signInHref: string; connect?: ConnectPending; at: Date; place?: boolean }): SetupReminderMail {
  return {
    subject: SUBJECT,
    // Setup is done on the connect arm, so its inbox line is the step left.
    preheader: a.connect === undefined ? PREHEADER : CONNECT,
    reason: REASON,
    blocks: [
      ...(a.connect === undefined ? [{ block: "pill", text: STEP, vars: { step: 2, steps: STEPS.length } } as const] : []),
      // Opens on its subject line, as the other sequence mails do.
      { block: "heading", text: HEADING },
      ...(a.connect === undefined
        ? [{ block: "list", items: measured(STEPS, a.at), emptyLine: HEADING } as const]
        : connectBlocks(a.connect)),
      { block: "action", label: a.connect === undefined ? ACTION : CONNECT_ACTION, href: a.signInHref },
      { block: "founder", text: a.place === true ? FOUNDER_PLACE : FOUNDER },
    ],
  };
}
