// SPEC §8, Retention — when each touch is due, as pure functions over the rows; senders re-ask these at send time.
//
//   trigger          kind            due                                   stops
//   cancelled        cancellation    cancelled, not mailed since           resume
//   (access ended)   hosting-end     `account/billing/hosting-notices.ts`  resume
//   access +30 d     win-back        cancelled, access ended ≥ 30 d ago,   resume; never repeats
//                                    never sent, not the owner's account
import { accessEndedAt, type AccessAccount } from "@/lib/account/billing";
import { RETENTION_MAIL } from "@/lib/config/constants";

const MS_PER_DAY = 86_400_000;

export interface RetentionAccount {
  readonly id: string;
  readonly email: string;
  /** The row as the access rule reads it. */
  readonly access: AccessAccount;
  readonly paidThrough: Date;
  readonly cancelledAt: Date | null;
  readonly deletedAt: Date | null;
  readonly cancellationMailedAt: Date | null;
  readonly winbackSentAt: Date | null;
}

function before(a: Date | null, b: Date): boolean {
  return a === null || a.getTime() < b.getTime();
}

export function cancellationDue(account: RetentionAccount): boolean {
  if (account.deletedAt !== null || account.cancelledAt === null) return false;
  return before(account.cancellationMailedAt, account.cancelledAt);
}

export function winbackDue(a: { account: RetentionAccount; now: Date }): boolean {
  const { account } = a;
  if (account.deletedAt !== null || account.cancelledAt === null) return false;
  if (account.winbackSentAt !== null) return false;
  const ended = accessEndedAt(account.access, a.now);
  return ended !== null && a.now.getTime() - ended.getTime() >= RETENTION_MAIL.winbackAfterAccessDays * MS_PER_DAY;
}

/** Whether a stored "last seen" is stale enough for a visit to rewrite it —
 *  so an /app visit is one write an hour, not one per request. */
export function seenIsStale(a: { seenAt: Date | null; now: Date }): boolean {
  if (a.seenAt === null) return true;
  return a.now.getTime() - a.seenAt.getTime() >= RETENTION_MAIL.seenRefreshMinutes * 60_000;
}
