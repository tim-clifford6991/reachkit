// SPEC §8, Retention — the sequence the maintenance tick runs: three triggers, each touch stopped when its condition resolves.
// Due at send time, never queued: each send re-reads the row and re-asks `rules.ts`, so a payment or resume leaves nothing to cancel.
// Stamped only after the mail left; a touch that did not send keeps its stamp unset and logs why. The hosting-end notice is `account/billing`'s.
import { pagesOfflineOn, planOfUser } from "@/lib/account/billing";
import { euros } from "@/lib/account/offer/launch";
import { formatMailDate } from "../blocks/format";
import { sendEmail, type SendResult } from "../send";
import { buildCancellation } from "../templates/cancellation";
import { buildPaymentFailed } from "../templates/payment-failed";
import { buildWinback } from "../templates/win-back";
import { cancellationDue, paymentFailedDue, winbackDue } from "./rules";
import { retentionStore } from "./store";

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

function sentTouch(kind: RetentionKind, subjectId: string): RetentionOutcome {
  logTouch({ kind, subjectId, outcome: "sent" });
  return { sent: true, kind };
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

// ── Senders: re-read, re-decide, send, then stamp ───────────────────────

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
  const result = await sendEmail({ kind, to: account.email, event: `${userId}/${account.paidThrough.toISOString()}`, ...mail });
  if (!result.sent) return withheld(kind, userId, result);
  await store.stampAccount(userId, "payment_failed_mailed_at", now);
  return sentTouch(kind, userId);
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
  const result = await sendEmail({ kind, to: account.email, event: `${userId}/${account.cancelledAt.toISOString()}`, ...mail });
  if (!result.sent) return withheld(kind, userId, result);
  await store.stampAccount(userId, "cancellation_mailed_at", now);
  return sentTouch(kind, userId);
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
  const result = await sendEmail({ kind, to: account.email, event: userId, ...mail });
  if (!result.sent) return withheld(kind, userId, result);
  await store.stampAccount(userId, "winback_sent_at", now);
  return sentTouch(kind, userId);
}

export { setRetentionStore, retentionStore, type RetentionStore } from "./store";
export type { RetentionAccount } from "./rules";
