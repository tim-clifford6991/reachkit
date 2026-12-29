// SPEC §6 *Read my site again*: the customer's own re-read of their website, once a UTC day, which buys no search.
// How it stands is worked out from two stored instants, the press and the last read, so it survives a reload.
import type { AccessCause } from "@/lib/account/billing";
import { READ_AGAIN } from "@/lib/config/constants";
import { opsEvents, writeOpsEvents } from "@/lib/ops/events";
import { DAY_MS } from "@/lib/scan/weekly/week";
import { isTestCustomer } from "@/lib/test-customer/mark";

export type ReadAgain =
  | { started: true }
  | { started: false; because: "no_access"; cause: Exclude<AccessCause, "active"> }
  | { started: false; because: "read_today"; nextAt: Date };

/** `unread` is a press whose read never came; past its UTC day every press is `ready` again. */
export interface ReadStands {
  state: "ready" | "reading" | "read" | "unread";
  nextAt: Date;
}

const utcDay = (at: Date): number => Math.floor(at.getTime() / DAY_MS);

function standsAt(askedAt: Date | null, readAt: Date | null, now: Date): ReadStands {
  const nextAt = new Date((utcDay(now) + 1) * DAY_MS);
  if (askedAt === null) return { state: "ready", nextAt };
  const read = readAt !== null && readAt >= askedAt;
  if (!read && now.getTime() - askedAt.getTime() < READ_AGAIN.waitMs) return { state: "reading", nextAt };
  return { state: utcDay(askedAt) !== utcDay(now) ? "ready" : read ? "read" : "unread", nextAt };
}

export async function readStands(siteId: string, readAt: Date | null, now: Date = new Date()): Promise<ReadStands> {
  const [press] = await opsEvents("read_again", { siteId }, { newest: true, limit: 1 });
  return standsAt(press === undefined ? null : new Date(press.at), readAt, now);
}

/** What the card draws: `null`, and no button, where a press would read nothing. */
export async function readAgainOffer(a: { siteId: string; domain: string; readAt: Date | null }): Promise<ReadStands | null> {
  if (isTestCustomer(a.domain)) return null;
  const { heldForReread } = await import("./knowledge/refresh");
  return (await heldForReread(a)) === null ? null : readStands(a.siteId, a.readAt);
}

/** Queues today's one re-read. The press is stored after the send, so a send that failed can be pressed again; the event's key keeps two presses at once to one read. */
export async function readSiteAgain(a: { siteId: string; domain: string }): Promise<ReadAgain> {
  const { accessCause } = await import("@/lib/account/billing");
  const cause = await accessCause(a.siteId);
  if (cause !== "active") return { started: false, because: "no_access", cause };
  const now = new Date(), { state, nextAt } = await readStands(a.siteId, null, now);
  if (state !== "ready") return { started: false, because: "read_today", nextAt };
  const { sendReadAgain } = await import("@/jobs/weekly-refresh");
  await sendReadAgain(a.siteId, now);
  await writeOpsEvents("read_again", { siteId: a.siteId, code: now.toISOString().slice(0, 10), read: a.domain, at: now.toISOString() });
  return { started: true };
}
