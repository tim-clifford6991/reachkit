// A price is about to end and pages would go on giving it: the owner is told once, since nobody else would notice.
import type { OpsIncident } from "@/lib/mail/templates/ops";

type Told = Omit<Extract<OpsIncident, { occasion: "price-ending" }>, "occasion">;

/** One mail per site, cause and `day`: the price's last day, or the day its own page could not be read or was unclear; `true` where this one went out. Never throws: a mail not sent never undoes a correction. */
export async function tellEnding({ siteId, ...told }: Told & { siteId: string }, now: Date): Promise<boolean> {
  try {
    // Imported at the call, so a step with nothing to tell loads no mail.
    const { claimOwnerMail, releaseOwnerMail, reportIncident } = await import("@/lib/mail/ops");
    const key = { jobId: `facts/price-${told.cause}`, errorName: siteId, day: told.day };
    if (!(await claimOwnerMail(key, now))) return false;
    const sent = await reportIncident({ occasion: "price-ending", ...told });
    if (!sent) await releaseOwnerMail(key);
    return sent;
  } catch (error) {
    console.warn(JSON.stringify({ event: "price_ending_not_told", siteId, error: error instanceof Error ? error.message : String(error) }));
    return false;
  }
}
