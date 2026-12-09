// BUILD §12 — sendEmail(): the one seam every mail leaves through. It composes once and asks exactly the one store the kind's
// `stoppable` row names (ADR-042), never both: merging them would silently take a magic-link customer's sign-in mail away.
// The store is asked immediately before the vendor call, never at schedule time, so a mail switched off in between is not sent.
// The stop control leaves twice: as a link in both bodies and as RFC 8058's headers, since an inbox does not read the body.
// It never throws and retries nothing; the caller's `event` makes a retry of the same occasion one mail.
import type { CopyKey } from "@/lib/presentation/copy";
import type { CopyVars, MailBlock } from "./blocks/types";
import { MAIL_KINDS, type MailKind } from "./kinds";
import { stoppedByPreference } from "./notifications";
import { composeMail, type MeasurementState, type OptOutControl } from "./shell/compose";
import { recipientDigest, sendViaVendor } from "./vendor/resend";

/** The `'toggle'` kinds at the type level, so `userId` becomes required the moment a row changes. */
type ToggleKind = { [K in MailKind]: (typeof MAIL_KINDS)[K]["stoppable"] extends "toggle" ? K : never }[MailKind];

interface SendCommon {
  to: string;
  subject: CopyKey;
  subjectVars?: CopyVars;
  /** The inbox line after the subject, named by the template. */
  preheader?: CopyKey;
  preheaderVars?: CopyVars;
  blocks: readonly MailBlock[];
  /** S20's footer line, named by the template that knows the occasion. */
  reason?: CopyKey;
  /** The reason line's own slots, where its sentence takes one. */
  reasonVars?: CopyVars;
  optOut?: OptOutControl;
  /** Footer links drawn before the stop control. */
  footerLinks?: readonly { label: CopyKey; href: string }[];
  /** A page going live under autopilot at a zero veto window, where the mail is the whole telling
   *  (`MAIL_KINDS['draft-ready'].unsuppressibleWhen`). Only `false`, so no `true` is left lying around. */
  suppressible?: false;
  /** The occasion this mail tells (a draft, a touch, a request), never its text: a retry names the same one, another occasion another. */
  event: string;
  /** Where a reply goes, where it is a person and not our mailbox. */
  replyTo?: string;
}

export type SendInput =
  | (SendCommon & { kind: "weekly"; measurement: MeasurementState; userId: string })
  | (SendCommon & { kind: Exclude<ToggleKind, "weekly">; measurement?: never; userId: string })
  | (SendCommon & { kind: Exclude<MailKind, ToggleKind>; measurement?: never; userId?: string });

export type SendResult =
  | { sent: true; id: string }
  | {
      sent: false;
      reason:
        | "suppressed"
        | "suppression-unreadable"
        | "preference-off"
        | "preference-unreadable"
        | "not-composable"
        | "vendor";
      retryUntil?: Date;
    };

function log(a: {
  kind: MailKind;
  recipient: string;
  outcome: string;
  omitted: number;
  vendorId: string | null;
}): void {
  console.log(JSON.stringify({ event: "mail_seam", ...a }));
}

/** The one store the kind's row chooses, asked once; `false` kinds and unsuppressible sends ask nothing. */
type Stopped = Extract<SendResult, { sent: false }>;

async function consultOneStore(m: SendInput): Promise<Stopped | "send"> {
  if (m.suppressible === false) return "send";

  const stoppable = MAIL_KINDS[m.kind].stoppable;

  if (stoppable === "toggle") {
    // `userId` is required by the type for every `'toggle'` kind.
    const userId = (m as { userId: string }).userId;
    const answer = await stoppedByPreference({ userId, kind: m.kind });
    if (answer === "stopped") return { sent: false, reason: "preference-off" };
    if (answer === "unreadable") return { sent: false, reason: "preference-unreadable" };
    return "send";
  }

  if (stoppable === "opt-out") {
    // Imported at the call so no entry point has to wire the store first; a store that cannot be read answers "unreadable" and fails closed.
    const { suppressionState } = await import("./leads/suppress");
    const answer = await suppressionState(m.to);
    if (answer === "suppressed") return { sent: false, reason: "suppressed" };
    if (answer === "unreadable") return { sent: false, reason: "suppression-unreadable" };
    return "send";
  }

  return "send";
}

/** The founder block's name, read here once so no template reads a database; an unread name draws the line alone. */
async function withFounderName(blocks: readonly MailBlock[]): Promise<readonly MailBlock[]> {
  const name = await import("@/lib/brand/founder").then(({ founderName }) => founderName()).catch(() => null);
  return blocks.map((block) => (block.block === "founder" ? { ...block, name } : block));
}

export async function sendEmail(input: SendInput): Promise<SendResult> {
  const founder = input.blocks.some((block) => block.block === "founder");
  const m: SendInput = founder ? { ...input, blocks: await withFounderName(input.blocks) } : input;
  const recipientEarly = recipientDigest(m.to);

  let composed: Awaited<ReturnType<typeof composeMail>>;
  try {
    composed = await compose(m);
    // SPEC §8, "unwritten keys send nothing": a mail sent once must not go out with an empty part.
    if ([composed.subject, composed.html, composed.text].some((part) => part.trim() === "")) {
      throw new Error("sendEmail: the mail has an empty subject or body.");
    }
  } catch (error) {
    // Reported as its own reason, not thrown: an unwritten line must not fail the job, and is never papered over with an empty line.
    log({
      kind: m.kind,
      recipient: recipientEarly,
      outcome: "not-composable",
      omitted: 0,
      vendorId: null,
    });
    console.warn(
      JSON.stringify({ event: "mail_not_composable", kind: m.kind, detail: String(error) })
    );
    return { sent: false, reason: "not-composable" };
  }

  const recipient = recipientEarly;
  const omitted = composed.omitted.length;

  const consulted = await consultOneStore(m);
  if (consulted !== "send") {
    log({ kind: m.kind, recipient, outcome: consulted.reason, omitted, vendorId: null });
    return consulted;
  }

  const result = await sendViaVendor({
    kind: m.kind,
    to: m.to,
    subject: composed.subject,
    html: composed.html,
    text: composed.text,
    // RFC 8058: the headers go out exactly where the mail carries a stop control, so an unstoppable kind never claims it can.
    listUnsubscribe: m.optOut?.oneClickHref,
    event: m.event,
    ...(m.replyTo === undefined ? {} : { replyTo: m.replyTo }),
    ...(founder ? { founder: true as const } : {}),
  });

  if (result.ok) {
    log({ kind: m.kind, recipient, outcome: "sent", omitted, vendorId: result.id });
    return { sent: true, id: result.id };
  }

  // A permanent rejection is `reason: 'vendor'` with no `retryUntil`, so a caller's retry window ends early.
  log({ kind: m.kind, recipient, outcome: "vendor", omitted, vendorId: null });
  return result.retryUntil === undefined
    ? { sent: false, reason: "vendor" }
    : { sent: false, reason: "vendor", retryUntil: result.retryUntil };
}

/** The compose call, so `sendEmail` reads as one path. `measurement` is required for `'weekly'` only, so the arms are written out.
 *  Async only for React Email's renderer; nothing here reaches the vendor. */
function compose(m: SendInput): ReturnType<typeof composeMail> {
  return m.kind === "weekly"
    ? composeMail({
        kind: m.kind,
        subject: m.subject,
        subjectVars: m.subjectVars,
        preheader: m.preheader,
        preheaderVars: m.preheaderVars,
        blocks: m.blocks,
        reason: m.reason,
        reasonVars: m.reasonVars,
        optOut: m.optOut,
        footerLinks: m.footerLinks,
        measurement: m.measurement,
      })
    : composeMail({
        kind: m.kind,
        subject: m.subject,
        subjectVars: m.subjectVars,
        preheader: m.preheader,
        preheaderVars: m.preheaderVars,
        blocks: m.blocks,
        reason: m.reason,
        reasonVars: m.reasonVars,
        optOut: m.optOut,
        footerLinks: m.footerLinks,
      });
}

/** One import for the seam. `copy` is not re-exported: callers compose with keys, never sentences. */
export type { MailKind } from "./kinds";
export { MAIL_KINDS } from "./kinds";
export type { MailBlock } from "./blocks/types";
export type { MeasurementState, OptOutControl } from "./shell/compose";
export { composeMail } from "./shell/compose";
