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
 *  reads, hold new pages. A host never live waits on its record, a refusal or HTTPS. What could not be asked stands. A
 *  waiting host is attached again here, throttled by `syncHostname`, so a save made while the vendor was down is
 *  repaired; a live one is judged by one DNS and one HTTPS read, and the vendor is not asked. */
async function hostedHealth(row: DestinationRecord): Promise<{ health: DestinationHealth; reason: HealthReason | null }> {
  const domain = await siteDomain(row.site_id);
  if (domain === null || domain.trim() === "") {
    return { health: "expired", reason: "never_connected" };
  }
  const host = row.hostname ?? hostFor({ label: null, domain });
  const stood = { health: row.health, reason: row.health_reason };
  const reason = (r: HealthReason) => ({ health: "expired" as const, reason: r });
  const synced = row.hostname_state === "live" ? null : await syncHostname({ destinationId: row.id, hostname: host });
  // A fresh live answer has just read DNS and HTTPS.
  if (synced?.asked === true && synced.state === "live") return { health: "ok", reason: null };
  if (synced?.hold !== undefined) return reason(synced.hold.why === "securing" ? "unreachable" : "destination_rejected");
  const dns = synced?.dns ?? (await checkPublicDns({ hostname: host, edge: await siteEdgeOf(row.site_id) }));
  if (synced === null || synced.state === "live") {
    if (dns.state === "not_yet" || dns.state === "points_elsewhere") return reason(dns.state === "not_yet" ? "dns_unset" : "dns_elsewhere");
    const https = await httpsRead(host);
    return https === "unknown" ? stood : https === "pass" ? { health: "ok", reason: null } : reason("unreachable");
  }
  // An hour's throttle or a silent resolver is not a fresh answer: the last stands until one is had.
  if (!synced.asked && (dns.state === "points_here" || dns.state === "unknown")) return stood;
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
