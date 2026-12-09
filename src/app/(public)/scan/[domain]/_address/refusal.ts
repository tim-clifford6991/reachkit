// BUILD §4.1 — one refusal, one written line, one place it is composed
//
// The same refusal reaches a visitor two ways: on its own screen when
// there is no stored report to show (`view.tsx`'s `refused` arm), and as
// the one notice beside a report when there is (`report-view.tsx`'s
// `NoticeLine`). Both said the same thing in two copies of the same
// three-line helper until this file; a reason added to `AddressRefusal`
// now needs a word in exactly one map, and the two surfaces cannot drift
// into telling one visitor a different sentence than the other.
//
// No sentence is written here: every string is the copy registry's, and
// the unit word around the wait figure is the owner's too.
import { MAINTENANCE_TICK_MINUTES } from "@/lib/config/constants";
import { copy, type CopyKey } from "@/lib/presentation/copy";
import { admitFreeScan, type Admission, type NetworkKey } from "@/lib/scan/admission";
import type { CanonicalDomain } from "@/lib/scan/domain";
import { RUNNING_ROW_BOUND_S } from "@/lib/scan/stuck";
import type { AddressRefusal, AddressState } from "./state";

/** What a refused press answers: a refusal with its line, or the failed scan's cooldown, which has its own card and retry. */
export type PressRefusal = AddressRefusal | { reason: "cooldown" };

/** One key per reason. `satisfies` over the union means a reason added to
 *  `AddressRefusal` fails this file's build until it has a word. */
export const REFUSAL_KEY = {
  "network-limit": "notice.refused.network-limit",
  "network-day-limit": "notice.refused.network-day-limit",
  "domain-day-limit": "notice.refused.domain-day-limit",
  "scan-running": "notice.refused.scan-running",
  stopped: "notice.refused.stopped",
  unavailable: "notice.refused.unavailable",
} as const satisfies Record<AddressRefusal["reason"], CopyKey>;

/** One heading per reason, the same shape and the same totality guarantee
 *  as `REFUSAL_KEY` above: a reason added to `AddressRefusal` fails this
 *  file's build until it has a heading as well as a line. */
const REFUSAL_HEAD = {
  "network-limit": "quiet.refused.head.network-limit",
  "network-day-limit": "quiet.refused.head.network-day-limit",
  "domain-day-limit": "quiet.refused.head.domain-day-limit",
  "scan-running": "quiet.refused.head.scan-running",
  stopped: "quiet.refused.head.stopped",
  unavailable: "quiet.refused.head.unavailable",
} as const satisfies Record<AddressRefusal["reason"], CopyKey>;

const SECONDS_PER_MINUTE = 60;

/** The refusing half of `Admission`, as the sentence shown beside a report or alone; `null` where nothing should be said.
 *  `in_flight` names "your network" only for another domain's scan: this domain's is joined. The counters name the network or this
 *  address; ReachKit's own stop says so in its own line (ADR-011). `cooldown` and `current` are no notice: the report's control already says it. */
export function refusalOf(admission: Exclude<Admission, { admit: true }>, now: Date): AddressRefusal | null {
  switch (admission.refuse) {
    case "hourly":
    case "daily":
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

/** What the press tells the visitor it refused; `null` for a join or a current report, where the press goes on to a scan or the report. */
export function pressRefusalOf(admission: Admission, now: Date): PressRefusal | null {
  if ("admit" in admission) return null;
  return admission.refuse === "cooldown" ? { reason: "cooldown" } : refusalOf(admission, now);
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
  removalClear?: boolean;
}): Promise<Extract<AddressState, { kind: "starting" | "scanning" | "cooldown" | "refused" }>> {
  const domain = a.domain;
  const admission = await admitFreeScan({ domain, network: a.network, removalClear: a.removalClear });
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
  if (admission.refuse === "cooldown") return { kind: "cooldown", domain };

  // Any other refusal, with no stored report to put it beside.
  const refusal = refusalOf(admission, a.now);
  if (refusal !== null) return { kind: "refused", domain, refusal };

  // Nothing here yet, and nothing in the way.
  return { kind: "starting", domain };
}

/** The `{wait}` every refusal but `stopped` carries: the refusal's own
 *  `retryAfterSeconds`, rounded up to whole minutes, with the unit word
 *  around it read from the registry and never composed here. */
function formatWait(retryAfterSeconds: number): string {
  return copy("report.wait.minutes", {
    minutes: String(Math.ceil(retryAfterSeconds / SECONDS_PER_MINUTE)),
  });
}

/** The one written line for a refusal. ReachKit's own stop names no wait —
 *  nobody can say when we start again — so its line takes no slot and
 *  there is no figure to invent for it (ADR-011). */
export function refusalLine(refusal: AddressRefusal): string {
  if (!("retryAfterSeconds" in refusal)) return copy(REFUSAL_KEY[refusal.reason]);
  return copy(REFUSAL_KEY[refusal.reason], { wait: formatWait(refusal.retryAfterSeconds) });
}

/**
 * The refusal's heading on its own screen (#936).
 *
 * **What happened, never when** (owner, 2026-09-21). The first draft put
 * the wait here, over an approved sentence that ends with the same clause,
 * and the card said one thing twice. The time belongs to the line, which
 * already carries it and is unchanged; the heading carries the other half
 * of the message.
 *
 * So this takes no `{wait}` and does no formatting: there is one heading
 * per reason and nothing to compose. `formatWait` stays the line's alone,
 * which is also why the two can no longer disagree about a figure — only
 * one of them states one.
 */
export function refusalHeading(refusal: AddressRefusal): string {
  return copy(REFUSAL_HEAD[refusal.reason]);
}
