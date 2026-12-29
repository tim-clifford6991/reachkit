// SPEC §8, Retention — the sequence the maintenance tick runs: two triggers, each touch stopped when its condition resolves.
// Due at send time, never queued: each send re-reads the row and re-asks `rules.ts`, so a resume leaves nothing to cancel.
// Each stamp is claimed directly before the send and given back when the mail did not leave. The hosting-end notice is `account/billing`'s.
import { accessEndedAt, endedUnpaid, pagesOfflineOn, planOfUser } from "@/lib/account/billing";
import { euros } from "@/lib/account/offer/launch";
import { siteZone } from "@/lib/scan/weekly/week";
import { formatMailDate } from "../blocks/format";
import { sendOnce } from "../once";
import { sendEmail, type SendResult } from "../send";
import { mailWaits, noteUnsent } from "../unsent";
import { buildHostingEnd } from "../templates/account";
import { buildCancellation } from "../templates/cancellation";
import { buildWinback } from "../templates/win-back";
import { cancellationDue, winbackDue } from "./rules";
import { retentionStore, type AccountStamp } from "./store";

export type RetentionKind = "cancellation" | "win-back";

type Unsent = "hosting-unread" | "reason-unread" | Extract<SendResult, { sent: false }>["reason"];

export type RetentionOutcome =
  | { sent: true; kind: RetentionKind }
  | { sent: false; kind: RetentionKind; reason: "not-due" | "stopped" | Unsent };

function logTouch(a: { kind: RetentionKind; subjectId: string; outcome: string }): void {
  console.log(JSON.stringify({ event: "retention_touch", ...a }));
}

function notDue(kind: RetentionKind, subjectId: string): RetentionOutcome {
  logTouch({ kind, subjectId, outcome: "not-due" });
  return { sent: false, kind, reason: "not-due" };
}

/** A due touch that did not go: its reason is stored as one of its tries. `event` names the occasion, so a later one has its own. */
async function withheld(kind: RetentionKind, subjectId: string, event: string, reason: Unsent): Promise<RetentionOutcome> {
  logTouch({ kind, subjectId, outcome: reason });
  await noteUnsent(`${kind}/${event}`, reason);
  return { sent: false, kind, reason };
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
  return result.reason === "taken" ? notDue(kind, userId) : withheld(kind, userId, mail.event, result.reason);
}

// ── Due queries: one per trigger, each returning subject ids ─────────────

export async function accountsDueCancellation(): Promise<readonly string[]> {
  return (await retentionStore().cancelledAccounts()).filter(cancellationDue).map((a) => a.id);
}

export async function accountsDueWinback(now: Date = new Date()): Promise<readonly string[]> {
  return (await retentionStore().cancelledAccounts())
    .filter((account) => winbackDue({ account, now }))
    .map((account) => account.id);
}

// ── Senders: re-read, re-decide, claim, send ───────────────────────

export async function sendCancellation(userId: string, now: Date = new Date()): Promise<RetentionOutcome> {
  const kind = "cancellation";
  const store = retentionStore();
  const account = await store.account(userId);
  if (account === null || account.cancelledAt === null || !cancellationDue(account)) return notDue(kind, userId);
  // Due again after a later cancellation, so the claim takes a stamp older than this one too.
  const at = account.cancelledAt;
  const event = `${userId}/${at.toISOString()}`;
  if ((await mailWaits(`${kind}/${event}`)) !== null) return { sent: false, kind, reason: "stopped" };
  // Hosted pages are never mailed without their offline date: an unread one sends nothing, so the next run sends it.
  const offline = await pagesOfflineOn(userId);
  if (offline === undefined) return withheld(kind, userId, event, "hosting-unread");
  const touch = { kind, userId, column: "cancellation_mailed_at", now, before: at } as const;
  if (accessEndedAt(account.access, now) !== null) {
    // Until Stripe ends the plan a payment can still restore access, its date stored after its status, so this mail stays due.
    if (account.access.plan_status !== "canceled") return notDue(kind, userId);
    // With pages hosted, the hosting notice is this moment's one mail: the stamp is taken and nothing is sent.
    if (offline !== null) {
      await store.claimAccount(userId, touch.column, now, at);
      return notDue(kind, userId);
    }
    const unpaid = await endedUnpaid(userId);
    if (unpaid === null) return withheld(kind, userId, event, "reason-unread");
    return sendTouch(touch, { kind, to: account.email, event, ...buildHostingEnd({ occasion: "access_ended", stopsOn: null, unpaid }) });
  }
  const zone = siteZone((await store.siteOf(userId))?.timezone);
  // A price that cannot be read costs the loss line, never the mail: some never can be.
  const plan = await planOfUser(userId);
  const mail = buildCancellation({
    accessEndsOn: formatMailDate(account.paidThrough, zone),
    pagesOfflineOn: offline === null ? null : formatMailDate(offline, zone),
    launchPrice: plan?.launch ? euros(plan.cents) : null,
  });
  return sendTouch(touch, { kind, to: account.email, event, ...mail });
}

export async function sendWinback(userId: string, now: Date = new Date()): Promise<RetentionOutcome> {
  const kind = "win-back";
  const store = retentionStore();
  const account = await store.account(userId);
  if (account === null || !winbackDue({ account, now })) return notDue(kind, userId);
  if ((await mailWaits(`${kind}/${userId}`)) !== null) return { sent: false, kind, reason: "stopped" };

  // Besides a resume, the address-wide opt-out stops the win-back: `sendEmail` asks the suppression store for this kind.
  // A page that cannot be read costs the frame, never the mail.
  const page = await store.lastPage(userId, now).catch(() => null);
  const mail = buildWinback({ email: account.email, at: now, page });
  return sendTouch({ kind, userId, column: "winback_sent_at", now }, { kind, to: account.email, event: userId, ...mail });
}
