// SPEC §8, Retention — the sequence the maintenance tick runs: three triggers, each touch stopped when its condition resolves.
// Due at send time, never queued: each send re-reads the row and re-asks `rules.ts`, so a payment or resume leaves nothing to cancel.
// Each stamp is claimed directly before the send and given back when the mail did not leave. The hosting-end notice is `account/billing`'s.
import { pagesOfflineOn, planOfUser } from "@/lib/account/billing";
import { euros } from "@/lib/account/offer/launch";
import { formatMailDate } from "../blocks/format";
import { sendOnce } from "../once";
import { sendEmail, type SendResult } from "../send";
import { buildCancellation } from "../templates/cancellation";
import { buildPaymentFailed } from "../templates/payment-failed";
import { buildWinback } from "../templates/win-back";
import { cancellationDue, paymentFailedDue, winbackDue } from "./rules";
import { retentionStore, type AccountStamp } from "./store";

export type RetentionKind = "payment-failed" | "cancellation" | "win-back";

export type RetentionOutcome =
  | { sent: true; kind: RetentionKind }
  | { sent: false; kind: RetentionKind; reason: "not-due" | "price-unread" | "hosting-unread" | Extract<SendResult, { sent: false }>["reason"] };

function logTouch(a: { kind: RetentionKind; subjectId: string; outcome: string }): void {
  console.log(JSON.stringify({ event: "retention_touch", ...a }));
}

function notDue(kind: RetentionKind, subjectId: string): RetentionOutcome {
  logTouch({ kind, subjectId, outcome: "not-due" });
  return { sent: false, kind, reason: "not-due" };
}

function withheld(kind: RetentionKind, subjectId: string, result: Extract<SendResult, { sent: false }>): RetentionOutcome {
  logTouch({ kind, subjectId, outcome: result.reason });
  return { sent: false, kind, reason: result.reason };
}

/** Claims the touch's stamp, then sends; a run that lost the claim was not due. */
async function sendTouch(
  a: { kind: RetentionKind; userId: string; column: AccountStamp; now: Date; before?: Date },
  mail: Parameters<typeof sendEmail>[0]
): Promise<RetentionOutcome> {
  const { kind, userId, column, now } = a;
  const store = retentionStore();
  const result = await sendOnce({
    kind,
    subjectId: userId,
    claim: () => store.claimAccount(userId, column, now, a.before),
    send: () => sendEmail(mail),
    release: () => store.releaseAccount(userId, column, now),
  });
  if (result.sent) {
    logTouch({ kind, subjectId: userId, outcome: "sent" });
    return { sent: true, kind };
  }
  return result.reason === "taken" ? notDue(kind, userId) : withheld(kind, userId, result);
}

// ── Due queries: one per trigger, each returning subject ids ─────────────

export async function accountsDuePaymentFailed(): Promise<readonly string[]> {
  return (await retentionStore().pastDueAccounts()).filter(paymentFailedDue).map((a) => a.id);
}

export async function accountsDueCancellation(): Promise<readonly string[]> {
  return (await retentionStore().cancelledAccounts()).filter(cancellationDue).map((a) => a.id);
}

export async function accountsDueWinback(now: Date = new Date()): Promise<readonly string[]> {
  return (await retentionStore().cancelledAccounts())
    .filter((account) => winbackDue({ account, now }))
    .map((account) => account.id);
}

// ── Senders: re-read, re-decide, claim, send ───────────────────────

export async function sendPaymentFailed(userId: string, now: Date = new Date()): Promise<RetentionOutcome> {
  const kind = "payment-failed";
  const store = retentionStore();
  const account = await store.account(userId);
  if (account === null || !paymentFailedDue(account)) return notDue(kind, userId);

  // A price that could not be read is never guessed: no stamp, so the next run sends it.
  const plan = await planOfUser(userId);
  if (plan === null) {
    logTouch({ kind, subjectId: userId, outcome: "price-unread" });
    return { sent: false, kind, reason: "price-unread" };
  }
  const mail = buildPaymentFailed({ price: euros(plan.cents), launch: plan.launch, at: now });
  return sendTouch({ kind, userId, column: "payment_failed_mailed_at", now }, { kind, to: account.email, event: `${userId}/${account.paidThrough.toISOString()}`, ...mail });
}

export async function sendCancellation(userId: string, now: Date = new Date()): Promise<RetentionOutcome> {
  const kind = "cancellation";
  const store = retentionStore();
  const account = await store.account(userId);
  if (account === null || account.cancelledAt === null || !cancellationDue(account)) return notDue(kind, userId);
  // The loss line needs the subscription's Price; an unread one is never guessed: no stamp, so the next run sends it.
  const plan = await planOfUser(userId);
  if (plan === null) {
    logTouch({ kind, subjectId: userId, outcome: "price-unread" });
    return { sent: false, kind, reason: "price-unread" };
  }
  // Hosted pages are never mailed without their offline date: an unread one sends nothing, so the next run sends it.
  const offline = await pagesOfflineOn(userId);
  if (offline === undefined) {
    logTouch({ kind, subjectId: userId, outcome: "hosting-unread" });
    return { sent: false, kind, reason: "hosting-unread" };
  }
  const site = await store.siteOf(userId);
  const mail = buildCancellation({
    accessEndsOn: formatMailDate(account.paidThrough, site?.timezone ?? null),
    pagesOfflineOn: offline === null ? null : formatMailDate(offline, site?.timezone ?? null),
    launchPrice: plan.launch ? euros(plan.cents) : null,
    at: now,
  });
  // Due again after a later cancellation, so the claim takes a stamp older than this one too.
  const at = account.cancelledAt;
  return sendTouch({ kind, userId, column: "cancellation_mailed_at", now, before: at }, { kind, to: account.email, event: `${userId}/${at.toISOString()}`, ...mail });
}

export async function sendWinback(userId: string, now: Date = new Date()): Promise<RetentionOutcome> {
  const kind = "win-back";
  const store = retentionStore();
  const account = await store.account(userId);
  if (account === null || !winbackDue({ account, now })) return notDue(kind, userId);

  // Besides a resume, the address-wide opt-out stops the win-back: `sendEmail` asks the suppression store for this kind.
  // A page that cannot be read costs the frame, never the mail.
  const page = await store.lastPage(userId, now).catch(() => null);
  const mail = buildWinback({ email: account.email, at: now, page });
  return sendTouch({ kind, userId, column: "winback_sent_at", now }, { kind, to: account.email, event: userId, ...mail });
}

export { setRetentionStore, retentionStore, type RetentionStore } from "./store";
export type { RetentionAccount } from "./rules";
