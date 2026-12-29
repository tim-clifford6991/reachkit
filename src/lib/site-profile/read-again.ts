// SPEC §6 *Read my site again*: the customer's own re-read of their website, once a UTC day, which buys no search.
import type { AccessCause } from "@/lib/account/billing";
import { readAllowances, takeLimits } from "@/lib/limits";
import { DAY_MS } from "@/lib/scan/weekly/week";

export type ReadAgain =
  | { started: true }
  | { started: false; because: "no_access"; cause: Exclude<AccessCause, "active"> }
  | { started: false; because: "read_today"; nextAt: Date };

/** When the button works again, or `null` where it does now. */
export async function nextReadAt(siteId: string): Promise<Date | null> {
  const [allowance] = (await readAllowances("read_again", { site: siteId })).values();
  return (allowance?.left ?? 0) > 0 ? null : new Date((Math.floor(Date.now() / DAY_MS) + 1) * DAY_MS);
}

/** Queues today's one re-read. Counted after the send, so a send that failed can be pressed again; the event's key keeps two presses at once to one read. */
export async function readSiteAgain(siteId: string): Promise<ReadAgain> {
  const { accessCause } = await import("@/lib/account/billing");
  const cause = await accessCause(siteId);
  if (cause !== "active") return { started: false, because: "no_access", cause };
  const nextAt = await nextReadAt(siteId);
  if (nextAt !== null) return { started: false, because: "read_today", nextAt };
  const { sendReadAgain } = await import("@/jobs/weekly-refresh");
  await sendReadAgain(siteId);
  await takeLimits("read_again", { site: siteId });
  return { started: true };
}
