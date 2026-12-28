// The one Goodbye mail of a deleted account, sent by the deletion and, where that failed, by the maintenance tick.
import { sendEmail } from "@/lib/mail/send";
import { buildGoodbye } from "@/lib/mail/templates/account";
import type { GoodbyeFacts } from "@/lib/mail/unsent";
import { lifecycleStore } from "./store";

/** `null` once sent, or where the purge has taken the address or the customer has since come back; otherwise why it did not go. */
export async function sendGoodbye(userId: string, facts: GoodbyeFacts): Promise<string | null> {
  const read = await lifecycleStore().account(userId);
  if (!read.ok) return "store";
  if (read.account === null || read.account.deleted_at === null) return null;
  const { stillLive, ...said } = facts;
  const mail = buildGoodbye({ ...(stillLive === 0 ? {} : { stillLive }), ...said });
  // The user id as the event makes a second send of one deletion a no-op.
  const sent = await sendEmail({
    kind: "account",
    to: read.account.email,
    subject: mail.subject,
    blocks: mail.blocks,
    userId,
    event: `goodbye/${userId}`,
  });
  return sent.sent ? null : sent.reason;
}
