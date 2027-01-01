// BUILD §9 — a broken address is a state (its record to set, the queue holds), not an error loop: this check finds that
// state, in one conclusion and one write.
// It never writes to the customer's site. `health_changed_at` moves only on a change (`breakage-mail.ts` counts from it).
import { siteEdgeOf, syncHostname, type HostnameCheck } from "../hosted/hostname";
import { checkPublicDns, type PublicDns } from "../hosted/dns-check";
import { httpsRead } from "@/lib/egress";
import { isBareName } from "@/lib/market/homepage";
import type { DestinationHealth, HealthReason } from "../../types";
import { alertStillSecuring } from "./securing";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { readDestination, writeHealth, type DestinationRecord } from "../store";

export interface HealthCheck {
  health: DestinationHealth;
  reason: HealthReason | null;
  checkedAt: Date;
}

/** What a check or a customer's press learned about a host never live yet. */
interface Learned {
  asked: boolean;
  hold?: Extract<HostnameCheck, { outcome: "asked" }>["hold"];
  dns: PublicDns;
  /** The reason stored before. */
  stood: HealthReason | null;
}

/** Why a waiting host waits. A challenge counts only once the first record is right, as the press says it. A right record
 *  waits on us alone, unless the refusal that stood was not asked about again; a silent resolver changes nothing. */
function waitingReason({ asked, hold, dns, stood }: Learned): HealthReason | null {
  if (hold?.why === "securing") return "unreachable";
  const missed = dns.state === "not_yet" ? "dns_unset" : dns.state === "points_elsewhere" || dns.state === "proxied" ? "dns_elsewhere" : null;
  if (hold?.why === "in_use" || (hold !== undefined && missed === null)) return "destination_rejected";
  if (missed !== null) return missed;
  return dns.state === "unknown" || (!asked && stood === "destination_rejected") ? stood : "unreachable";
}

/** A once-live host keeps serving (SPEC §5) and is `ok` while HTTPS answers; a record gone or elsewhere, or two missed
 *  reads, hold new pages. A host never live waits on its record, a refusal or HTTPS. What could not be asked stands. A
 *  waiting host is attached again here, throttled by `syncHostname`, so a save made while the vendor was down is
 *  repaired; a live one is judged by one DNS and one HTTPS read, and the vendor is not asked. */
async function hostedHealth(row: DestinationRecord): Promise<{ health: DestinationHealth; reason: HealthReason | null }> {
  const host = row.hostname;
  // No host is no address to check (SPEC §5).
  if (host === null) return { health: "expired", reason: "never_connected" };
  // Public DNS never holds a test address; one not live yet still goes through `syncHostname`, which answers it the same.
  if (row.hostname_state === "live" && isTestCustomer(host)) return { health: "ok", reason: null };
  const stood = { health: row.health, reason: row.health_reason };
  const reason = (r: HealthReason) => ({ health: "expired" as const, reason: r });
  const synced = row.hostname_state === "live" ? null : await syncHostname({ destinationId: row.id, hostname: host });
  // A fresh live answer has just read DNS and HTTPS.
  if (synced?.asked === true && synced.state === "live") return { health: "ok", reason: null };
  // A bought name has no record of the customer's, so its own answer decides.
  const dns: PublicDns = synced?.dns ?? (isBareName(host) ? { state: "unknown" } : await checkPublicDns({ hostname: host, edge: await siteEdgeOf(row.site_id) }));
  if (synced === null || synced.state === "live") {
    if (dns.state === "not_yet" || dns.state === "points_elsewhere") return reason(dns.state === "not_yet" ? "dns_unset" : "dns_elsewhere");
    const https = await httpsRead(host);
    return https === "unknown" ? stood : https === "pass" ? { health: "ok", reason: null } : reason("unreachable");
  }
  const waits = waitingReason({ ...synced, dns, stood: stood.reason });
  return waits === null ? stood : reason(waits);
}

/** Stores what a customer's own press found, so every screen and mail says what its answer says. A host once live is left
 *  to the hourly check, since its miss holds pages. An unasked press moves no date, or pressing would put that check off. */
export async function storePress(destinationId: string, found: Omit<Learned, "stood">): Promise<void> {
  const row = await readDestination(destinationId);
  if (row === null || row.hostname_state === "live") return;
  const reason = waitingReason({ ...found, stood: row.health_reason });
  if (reason === null || (!found.asked && reason === row.health_reason)) return;
  const now = new Date();
  await writeHealth({ destinationId, health: "expired", reason, checkedAt: found.asked ? now : new Date(row.last_checked_at), changed: row.health !== "expired", beganNotLive: true });
  // The owner's alert never costs the customer their answer.
  await alertStillSecuring(row, reason, now).catch((error: unknown) => console.error(JSON.stringify({ event: "address_securing_unread", destinationId, detail: String(error) })));
}

/** Checks one destination and records it. */
export async function checkHealth(destinationId: string): Promise<HealthCheck> {
  const checkedAt = new Date();
  const row = await readDestination(destinationId);
  if (row === null) {
    return { health: "error", reason: "destination_rejected", checkedAt };
  }
  const found = await hostedHealth(row);
  await writeHealth({ destinationId, health: found.health, reason: found.reason, checkedAt, changed: found.health !== row.health, beganNotLive: row.hostname_state !== "live" });
  await alertStillSecuring(row, found.reason, checkedAt);
  return { health: found.health, reason: found.reason, checkedAt };
}
