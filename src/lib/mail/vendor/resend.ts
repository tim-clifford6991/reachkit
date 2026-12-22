// BUILD §12 · §15 — the one Resend request, carrying both bodies, so the text alternative cannot be a forgotten second send.
// Nothing here throws: every failure becomes a `VendorResult`, so an unsendable mail never takes down its job.
// Not `safeFetch()`: that guards customer-supplied URLs, and the SDK's host is fixed.
// Logs carry no address or body; a truncated digest correlates sends without reaching anyone.
import { createHash } from "node:crypto";
import { Resend, type CreateEmailResponse } from "resend";
import { env } from "@/lib/config/env";
import { copy } from "@/lib/presentation/copy";
import type { VendorResult, VendorSend } from "./types";

/** Long enough for a transactional mail API, short enough that no job is held by one send. */
const SEND_TIMEOUT_MS = 10_000;

/** Short, because a person is waiting on the sign-in screen while it runs. */
const SUPPRESSION_READ_MS = 3_000;

/** Whether the vendor refuses this address (a hard bounce or a complaint). A failed, slow or rate-limited read answers no, so the mail is still tried. */
export async function onVendorSuppressionList(address: string): Promise<boolean> {
  try {
    const read = await new Resend(env.RESEND_API_KEY).suppressions.get(address, { signal: AbortSignal.timeout(SUPPRESSION_READ_MS) });
    return read.data !== null;
  } catch {
    return false;
  }
}

/** Enough of a recipient to correlate sends, never enough to reach one. */
export function recipientDigest(address: string): string {
  return createHash("sha256").update(address.trim().toLowerCase()).digest("hex").slice(0, 12);
}

/** `{kind}/{digest of recipient and event}`: what the mail is about, never its text, so a retry after a wording change is the same key.
 *  The vendor keeps a key 24 hours and sends one mail per key. */
export function idempotencyKeyOf(v: VendorSend): string {
  const about = createHash("sha256").update(`${v.to.trim().toLowerCase()}\n${v.event}`).digest("hex").slice(0, 32);
  return `${v.kind}/${about}`;
}

/** A non-rate-limit 4xx is a permanent refusal (bad address, blocked domain); everything else is worth another attempt. */
function isRetriable(status: number | null): boolean {
  if (status === null || status === 429 || status === 409) return true;
  return status < 400 || status >= 500;
}

function retryUntilFrom(headers: Record<string, string> | null, now: Date): Date | undefined {
  const seconds = Number(headers?.["retry-after"]);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return new Date(now.getTime() + seconds * 1000);
}

/** RFC 8058's two headers. `List-Unsubscribe-Post` promises the URL unsubscribes on a POST alone, as `src/app/api/opt-out/[token]/route.ts` does;
 *  Gmail and Yahoo ask it of bulk senders, and the body link is a second way in, never a substitute. URIs are angle-bracketed by the grammar. */
function unsubscribeHeaders(url: string | undefined): Record<string, string> {
  if (url === undefined) return {};
  return {
    "List-Unsubscribe": `<${url}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

/** One request, both bodies, never a throw. */
export async function sendViaVendor(v: VendorSend): Promise<VendorResult> {
  const recipient = recipientDigest(v.to);
  const { subject, html, text } = v;
  const headers = unsubscribeHeaders(v.listUnsubscribe);
  // §15's `MAIL_FROM`, read at the send. The From carries the shell's wordmark, since a bare address reads as a stranger; replies go
  // to the caller's person or else the same read mailbox (RUNBOOK §6). `headers` is omitted with no stop control, so an unstoppable kind never claims one.
  // A mail with the founder block is from him by name, at the same address.
  const payload = {
    from: `${copy(v.founder === true ? "mail.founder.sender" : "mail.shell.wordmark")} <${env.MAIL_FROM}>`,
    replyTo: v.replyTo ?? env.MAIL_FROM,
    to: [v.to],
    subject,
    html,
    text,
    ...(Object.keys(headers).length === 0 ? {} : { headers }),
  };

  const idempotencyKey = idempotencyKeyOf(v);
  // Two lines with the same `key` are one mail: the vendor answers a repeated key with the first send's id and sends nothing.
  const key = createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 12);
  const logSend = (outcome: string, status: number | null, vendorId: string | null): void =>
    console.log(JSON.stringify({ event: "mail_send", kind: v.kind, recipient, key, outcome, status, vendorId }));

  let answer: CreateEmailResponse;
  try {
    answer = await new Resend(env.RESEND_API_KEY).emails.send(payload, { idempotencyKey, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
  } catch {
    logSend("transport", null, null);
    return { ok: false, retriable: true };
  }

  if (answer.error === null) {
    const id: unknown = answer.data?.id;
    if (typeof id !== "string" || id === "") {
      // Accepted but unnamed: re-sending would duplicate it, so it is permanent, not retried.
      logSend("unreadable_ack", 200, null);
      return { ok: false, retriable: false };
    }
    logSend("sent", 200, id);
    return { ok: true, id };
  }

  // The vendor's answer to a known key with a changed body: this event's mail already went, so it is not sent again.
  if (answer.error.name === "invalid_idempotent_request") {
    logSend("already_sent", answer.error.statusCode, null);
    return { ok: true, id: `already-sent:${key}` };
  }

  // No headers means no answer was read (socket, DNS, timeout, unreadable body): nothing is known wrong with the address, so retry.
  const status = answer.error.statusCode ?? null;
  const retriable = isRetriable(status);
  const retryUntil = retriable ? retryUntilFrom(answer.headers, new Date()) : undefined;
  logSend(answer.headers === null ? "transport" : retriable ? "retriable" : "rejected", status, null);
  return retryUntil === undefined ? { ok: false, retriable } : { ok: false, retriable, retryUntil };
}
