// The press's own answer for a domain with no report to show: admission's refusal as a line, and the no-report arm.
// Apart from `refusal.ts` because it reads the database, which the report's rendering modules must not load.
import { MAINTENANCE_TICK_MINUTES } from "@/lib/config/constants";
import { admitFreeScan, networkAdmits, type Admission, type NetworkKey } from "@/lib/scan/admission";
import type { CanonicalDomain } from "@/lib/scan/domain";
import { RUNNING_ROW_BOUND_S } from "@/lib/scan/stuck";
import type { PressRefusal } from "../[domain]/_address/refusal";
import type { AddressRefusal, AddressState } from "../[domain]/_address/state";

const SECONDS_PER_MINUTE = 60;

/** The refusing half of `Admission`, as the sentence the press answers; `null` where nothing should be said.
 *  `in_flight` names "your network" only for another domain's scan: this domain's is joined. The counters name the network or this
 *  address; ReachKit's own day and its own stop each say so in their own line (ADR-011). `cooldown` and `current` are no notice: the report's control already says it. */
export function refusalOf(admission: Exclude<Admission, { admit: true }>, now: Date): AddressRefusal | null {
  switch (admission.refuse) {
    case "daily":
      return { reason: "day-limit", retryAfterSeconds: admission.retryAfterSeconds };
    case "hourly":
      return { reason: "network-limit", retryAfterSeconds: admission.retryAfterSeconds };
    // Issue 885's two bounds, each with its own sentence: one names the
    // network's day, the other names this address's day and no network at
    // all. Both promise a wait, and both waits are real — a counted row
    // ages out of its window whatever anyone does.
    case "network_daily":
      return { reason: "network-day-limit", retryAfterSeconds: admission.retryAfterSeconds };
    case "domain_daily":
      return { reason: "domain-day-limit", retryAfterSeconds: admission.retryAfterSeconds };
    // A running scan of this same domain is joined by Scan Again, so it is no refusal; only another domain's holds the network.
    case "in_flight":
      return admission.sameDomain ? null : { reason: "scan-running", retryAfterSeconds: inFlightWaitSeconds(admission.runningSince, now) };
    case "switched_off":
      return { reason: "stopped" };
    // Admission fails closed on a read it cannot answer; row 2 already asked the removal table directly, so here it is an unread database, never a removal or a pause.
    case "removed":
    case "unreadable":
      return { reason: "unavailable" };
    case "cooldown":
    case "current":
      return null;
  }
}

/** What the press tells the visitor it refused; `null` for a join, a current report or a removal, where the press goes on to the scan or the address. */
export function pressRefusalOf(admission: Admission, now: Date): PressRefusal | null {
  // A removed domain's address says so itself (RemovedView); the press goes there, as for a current report.
  if ("admit" in admission || admission.refuse === "removed") return null;
  if (admission.refuse === "cooldown") return { reason: "cooldown", retryAfterSeconds: admission.retryAfterSeconds };
  return refusalOf(admission, now);
}

/** Why a correction or a part retry may not start, as the press says it; `null` where it may. */
export async function rerunRefusalOf(network: NetworkKey): Promise<PressRefusal | null> {
  const admission = await networkAdmits(network);
  return "refuse" in admission ? (refusalOf(admission, new Date()) ?? { reason: "unavailable" }) : null;
}

/** How long until the network holding a scan in flight is certainly free
 *  (issue #510). Not the pass's own ceiling: a pass the platform froze
 *  leaves its row `running` until the sweep clears it, and the sweep keys
 *  on `RUNNING_ROW_BOUND_S` (platform ceiling + sweep margin) from the
 *  row's `created_at`. A wait shorter than that would send the visitor
 *  back to be refused again. So the wait is the time left until that
 *  bound. At or past it the row is waiting on the next maintenance sweep,
 *  which runs every `MAINTENANCE_TICK_MINUTES`, so the wait is that
 *  interval, never 0 (review on PR #520). A refusal whose running
 *  row could not be re-read carries no clock, and the whole bound is the
 *  only figure that is still an upper bound. Whole seconds, rounded up,
 *  like admission's own waits. */
function inFlightWaitSeconds(runningSince: Date | undefined, now: Date): number {
  if (runningSince === undefined) return RUNNING_ROW_BOUND_S;
  const clearsAtMs = runningSince.getTime() + RUNNING_ROW_BOUND_S * 1000;
  const leftS = Math.ceil((clearsAtMs - now.getTime()) / 1000);
  return leftS > 0 ? leftS : MAINTENANCE_TICK_MINUTES * SECONDS_PER_MINUTE;
}

/** The arm of a domain with no report to show, asked of admission (check only, nothing claimed). */
export async function noReportArm(a: {
  domain: CanonicalDomain;
  network: NetworkKey;
  now: Date;
}): Promise<Extract<AddressState, { kind: "starting" | "scanning" | "cooldown" | "refused" }>> {
  const domain = a.domain;
  const admission = await admitFreeScan({ domain, network: a.network });
  if ("admit" in admission) return { kind: "starting", domain };

  // A scan for *this* domain is already running: join it rather than
  // starting a second (REQ-003 c7).
  if (admission.refuse === "in_flight" && admission.sameDomain) {
    const scanId = admission.runningScanId;
    if (scanId !== undefined) return { kind: "scanning", domain, scanId };
    return { kind: "starting", domain };
  }

  // A scan here failed inside the cooldown window: one line, one manual
  // retry, nothing automatic (REQ-001 c16).
  if (admission.refuse === "cooldown") return { kind: "cooldown", domain, retryAfterSeconds: admission.retryAfterSeconds };

  // Any other refusal, with no stored report to put it beside.
  const refusal = refusalOf(admission, a.now);
  if (refusal !== null) return { kind: "refused", domain, refusal };

  // Nothing here yet, and nothing in the way.
  return { kind: "starting", domain };
}
