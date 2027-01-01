// A right record whose secure connection never finishes: the customer has nothing to do and is told so, so the owner is told instead.
import { ADDRESS_SECURING_ALERT_H } from "@/lib/config/constants";
import { isBareName } from "@/lib/market/homepage";
import { readHomepage } from "@/lib/market/homepage-store";
import { dropOpsEvents, opsEvents, writeOpsEvents } from "@/lib/ops/events";
import type { HealthReason } from "../../types";
import type { DestinationRecord } from "../store";
import { addressSecuring } from "../view";

const HOUR_MS = 3_600_000;

/** One alert per case: a case starts at the first check that finds the address waiting only on us, and any other finding ends it.
 *  `row` is the destination as it stood before the check, `found` what the check answered. */
export async function alertStillSecuring(row: DestinationRecord, found: HealthReason | null, now: Date): Promise<void> {
  if (row.hostname === null) return;
  const own = isBareName(row.hostname);
  // Everything about a bought name is ours to mend, live or not; before a person has read the homepage it waits on purpose.
  const waits = (reason: HealthReason | null): boolean => (own ? reason !== null : addressSecuring(row.hostname_state, reason));
  if (!waits(found) || (own && (await readHomepage(row.site_id))?.homepage.approved !== true)) return;
  if (!waits(row.health_reason)) await dropOpsEvents("address_securing", row.hostname);
  const [first] = await opsEvents("address_securing", { read: row.hostname }, { limit: 1 });
  if (first === undefined) return writeOpsEvents("address_securing", { read: row.hostname, code: row.id, siteId: row.site_id, at: now.toISOString() });
  if (now.getTime() - Date.parse(first.at) < ADDRESS_SECURING_ALERT_H * HOUR_MS) return;

  // Imported at the call, so a check with nothing to tell loads no mail.
  const { boxMayRun } = await import("@/lib/ops/test-site");
  if (await boxMayRun(row.site_id)) return;
  const { claimOwnerMail, releaseOwnerMail, reportIncident } = await import("@/lib/mail/ops");
  const key = { jobId: "address/securing", errorName: row.id, day: first.at.slice(0, 10) };
  if (!(await claimOwnerMail(key, now))) return;
  if (!(await reportIncident({ occasion: "address-securing", host: row.hostname }))) await releaseOwnerMail(key);
}
