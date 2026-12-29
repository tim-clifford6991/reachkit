// SPEC §8, Retention — when each touch is due, as pure functions over the rows; senders re-ask these at send time.
//
//   trigger          kind            due                                   stops
//   cancelled        cancellation    cancelled, not mailed since; with     resume
//                                    access and hosted pages over, hosting-end is the one mail
//   (access ended)   hosting-end     `account/billing/hosting-notices.ts`  resume
//   access +30 d     win-back        cancelled, access ended ≥ 30 d ago,   resume; never repeats
//                                    never sent, not the owner's account
import { accessEndedAt, type AccessAccount } from "@/lib/account/billing";
import { RETENTION_MAIL } from "@/lib/config/constants";
import { DAY_MS } from "@/lib/scan/weekly/week";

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
  return ended !== null && a.now.getTime() - ended.getTime() >= RETENTION_MAIL.winbackAfterAccessDays * DAY_MS;
}
