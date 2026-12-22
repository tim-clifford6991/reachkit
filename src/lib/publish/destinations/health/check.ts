// BUILD §9 — a broken address is a state (its record to set, the queue holds), not an error loop: this check finds that
// state, in one conclusion and one write.
// It never writes to the customer's site. `health_changed_at` moves only on a change (`breakage-mail.ts` counts from it).
import { hostFor } from "../hosted/label";
import { siteEdgeOf, syncHostname } from "../hosted/hostname";
import { checkPublicDns } from "../hosted/dns-check";
import { httpsRead } from "@/lib/egress";
import { publishDb } from "../../db";
import type { DestinationHealth, HealthReason } from "../../types";
import { readDestination, writeHealth, type DestinationRecord } from "../store";

export interface HealthCheck {
  health: DestinationHealth;
  reason: HealthReason | null;
  checkedAt: Date;
}

async function siteDomain(siteId: string): Promise<string | null> {
  const { data, error } = await publishDb()
    .from<{ domain: string | null }>("sites")
    .select("domain")
    .eq("id", siteId)
    .single();
  if (error !== null || data === null) return null;
  return data.domain;
}

/** A once-live host keeps serving (SPEC §5) and is `ok` while HTTPS answers; a record gone or elsewhere, or two missed
 *  reads, hold new pages. A host never live waits on its record, a refusal or HTTPS. What could not be asked stands. The
 *  host is attached again here, throttled by `syncHostname`, so a save made while the vendor was down is repaired. */
async function hostedHealth(row: DestinationRecord): Promise<{ health: DestinationHealth; reason: HealthReason | null }> {
  const domain = await siteDomain(row.site_id);
  if (domain === null || domain.trim() === "") {
    return { health: "expired", reason: "never_connected" };
  }
  const host = row.hostname ?? hostFor({ label: null, domain });
  const stood = { health: row.health, reason: row.health_reason };
  const reason = (r: HealthReason) => ({ health: "expired" as const, reason: r });
  const synced = await syncHostname({ destinationId: row.id, hostname: host });
  const dns = await checkPublicDns({ hostname: host, edge: await siteEdgeOf(row.site_id) });
  // Once live is judged by DNS and HTTPS only, so a proxied record that a fresh vendor ask calls waiting is no break.
  if (synced.state === "live" || row.hostname_state === "live") {
    if (dns.state === "not_yet" || dns.state === "points_elsewhere") return reason(dns.state === "not_yet" ? "dns_unset" : "dns_elsewhere");
    // A fresh vendor ask has just read HTTPS: live passed, `securing` missed.
    const https = synced.asked && synced.state === "live" ? "pass" : synced.hold?.why === "securing" ? "miss" : await httpsRead(host);
    return https === "unknown" ? stood : https === "pass" ? { health: "ok", reason: null } : reason("unreachable");
  }
  if (synced.hold !== undefined) return reason(synced.hold.why === "securing" ? "unreachable" : "destination_rejected");
  // An hour's throttle is not a fresh answer: the last stands until the vendor is asked again.
  if (!synced.asked && dns.state === "points_here") return stood;
  return reason(dns.state === "points_elsewhere" || dns.state === "proxied" ? "dns_elsewhere" : "dns_unset");
}

/** Checks one destination and records it. */
export async function checkHealth(destinationId: string): Promise<HealthCheck> {
  const checkedAt = new Date();
  const row = await readDestination(destinationId);
  if (row === null) {
    return { health: "error", reason: "destination_rejected", checkedAt };
  }
  const found = await hostedHealth(row);
  await writeHealth({ destinationId, health: found.health, reason: found.reason, checkedAt, changed: found.health !== row.health });
  return { health: found.health, reason: found.reason, checkedAt };
}
