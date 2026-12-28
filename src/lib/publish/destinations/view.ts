// BUILD §9 — the read model: all a surface may see about a destination. Pure, so Settings, Overview
// and the calendar share one mapping. The state selects the band; the reason selects the line:
// `health` stays §10's three words, and a new breakage is a new reason, never a fourth state.
import type { CopyKey } from "@/lib/presentation/copy";
import type {
  DestinationHealth,
  DestinationKind,
  DestinationView,
  HealthReason,
} from "../types";

/** Settings' own keys, never re-minted under `publish.*`, so one state has one name. */
export const STATE_KEY = {
  ok: "settings.destination.health.ok",
  expired: "settings.destination.health.expired",
  error: "settings.destination.health.error",
} as const satisfies Record<DestinationHealth, CopyKey>;

/** One line per reason, total over the union. */
export const LINE_KEY = {
  never_connected: "publish.destination.line.never-connected",
  dns_unset: "publish.destination.line.dns-unset",
  dns_elsewhere: "publish.destination.line.dns-elsewhere",
  unreachable: "publish.destination.line.hosted-securing",
  destination_rejected: "publish.destination.line.hosted-refused",
} as const satisfies Record<HealthReason, CopyKey>;

/** Once live, one sentence whatever the reason (SPEC §5). */
export const BROKEN_LINE_KEY = "publish.destination.line.broken" satisfies CopyKey;

export function lineFor(hostnameState: DestinationFacts["hostnameState"], reason: HealthReason): NonNullable<DestinationView["copy"]["line"]> {
  return hostnameState === "live" ? BROKEN_LINE_KEY : LINE_KEY[reason];
}

/** The record is right and only our HTTPS is still being made: nothing is asked of the customer, so no record is drawn. */
export const addressSecuring = (state: string | null | undefined, reason: string | null): boolean => state !== "live" && reason === "unreachable";

/** Whether the customer's record is already there, so it is checked and not added: live once, pointing elsewhere, right, or right and asked for a second one. */
export const recordAdded = (state: DestinationFacts["hostnameState"], reason: HealthReason | null): boolean => state === "live" || reason === "dns_elsewhere" || reason === "destination_rejected" || addressSecuring(state, reason);

/** Whether the stored line asks for the press that says more, so it goes once that press has answered. */
export const asksForPress = (state: string | null | undefined, reason: string | null): boolean => state !== "live" && (reason === "dns_elsewhere" || reason === "destination_rejected");

/** Stored or derived facts only; no message, status or payload, as `DestinationView` has nowhere for one. */
export interface DestinationFacts {
  id: string;
  kind: DestinationKind;
  health: DestinationHealth;
  reason: HealthReason | null;
  lastCheckedAt: Date;
  heldPages: number;
  /** The host the pages are served at, where the destination has its own (SPEC §5). */
  hostname?: string | null;
  /** What the project's domain list says about it. */
  hostnameState?: "pending_dns" | "live" | null;
}

/** A working destination carries no line; every other state one, by reason. Not `ok` with no reason still renders its
 *  band with no line, never hidden or guessed. */
export function destinationView(facts: DestinationFacts): DestinationView {
  const hostname = facts.hostname ?? null;
  const hostnameState = hostname === null ? null : (facts.hostnameState ?? "pending_dns");
  return {
    id: facts.id,
    kind: facts.kind,
    health: facts.health,
    reason: facts.reason,
    lastCheckedAt: facts.lastCheckedAt,
    heldPages: facts.heldPages,
    hostname,
    // No state recorded means nobody has pointed it yet: "waiting for DNS", never a blank.
    hostnameState,
    copy: {
      state: STATE_KEY[facts.health],
      line: facts.health === "ok" || facts.reason === null ? null : lineFor(facts.hostnameState, facts.reason),
    },
  };
}
