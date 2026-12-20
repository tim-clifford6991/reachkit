// BUILD §9 — "expired credential is a state (reconnect prompt, queue holds), not an error loop": this check finds that
// state, in one conclusion and one write.
// It never writes to the customer's site: every arm is a read, so it cannot interfere with a delivery, and a credential
// is never proved by creating something. `health_changed_at` moves only on a change (`breakage-mail.ts` counts from it).
import { hostFor } from "../hosted/label";
import { siteEdgeOf, syncHostname } from "../hosted/hostname";
import { checkPublicDns } from "../hosted/dns-check";
import { httpsRead } from "../hosted/https-read";
import { publishDb } from "../../db";
import type { DestinationHealth, HealthReason } from "../../types";
import { NoConfigError, withConfig } from "../config";
import { adapterFor } from "../registry";
import {
  readDestination,
  writeHealth,
  writePublishCapable,
  writeStampCapable,
  type DestinationRecord,
} from "../store";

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

/** The hosted destination's state. A live host keeps serving (SPEC §5) and is `ok` while its page answers over HTTPS; a
 *  record gone or pointing elsewhere, or two missed reads, hold new pages. A host never live waits on its record, on the
 *  vendor's refusal (`destination_rejected`), or on a secure page not answering yet (`unreachable`). What could not be
 *  asked leaves the health as it stood. No domain yet is `never_connected`, nobody's DNS failure. The host is attached
 *  again here, throttled by `syncHostname`, so a save made while the vendor was down is repaired. */
async function hostedHealth(row: DestinationRecord): Promise<{ health: DestinationHealth; reason: HealthReason | null }> {
  const domain = await siteDomain(row.site_id);
  if (domain === null || domain.trim() === "") {
    return { health: "expired", reason: "never_connected" };
  }
  const host = row.hostname ?? hostFor({ label: null, domain });
  const stood = { health: row.health, reason: row.health_reason };
  const synced = await syncHostname({ destinationId: row.id, hostname: host });
  const dns = await checkPublicDns({ hostname: host, edge: await siteEdgeOf(row.site_id) });
  // Once live stays live (SPEC §5): a fresh "waiting" for a proxied record is DNS and HTTPS's to judge here, not a break.
  if (synced.state === "live" || row.hostname_state === "live") {
    if (dns.state === "not_yet" || dns.state === "points_elsewhere") {
      return { health: "expired", reason: dns.state === "not_yet" ? "dns_unset" : "dns_elsewhere" };
    }
    const https = synced.https ?? (await httpsRead(host));
    return https === "unknown" ? stood : https === "pass" ? { health: "ok", reason: null } : { health: "expired", reason: "unreachable" };
  }
  if (synced.hold !== undefined) return { health: "expired", reason: synced.hold.why === "securing" ? "unreachable" : "destination_rejected" };
  // An hour's throttle is not a fresh refusal or a fresh miss: the last answer stands until the vendor is asked again.
  if (!synced.asked && dns.state === "points_here") return stood;
  return { health: "expired", reason: dns.state === "points_elsewhere" || dns.state === "proxied" ? "dns_elsewhere" : "dns_unset" };
}

/** A credential-bearing destination's state. No credential is `never_connected`, `expired` not `error`, since the
 *  customer's next move is to connect it and the waiting pages go out. */
async function credentialHealth(row: DestinationRecord): Promise<{ health: DestinationHealth; reason: HealthReason | null }> {
  const adapter = adapterFor(row.kind);
  if (adapter === null) {
    // No adapter for the kind: not a destination this build can serve.
    return { health: "error", reason: "destination_rejected" };
  }
  try {
    return await withConfig(row.id, (cfg) => adapter.health(cfg as Record<string, unknown>));
  } catch (cause) {
    if (cause instanceof NoConfigError) return { health: "expired", reason: "never_connected" };
    // The destination failed to answer; the cause is not carried, since a vendor payload never reaches a person (§9).
    return { health: "error", reason: "unreachable" };
  }
}

/** What the credential may do; `null` where no probe exists or it could not be asked, and neither writes, so the last
 *  answer stands. Asked beside `health`, never inside it (ADR-086), or re-entering the credential would clear it. */
async function publishCapable(row: DestinationRecord): Promise<boolean | null> {
  const adapter = adapterFor(row.kind);
  if (adapter?.canPublish === undefined) return null;
  const probe = adapter.canPublish.bind(adapter);
  try {
    return await withConfig(row.id, (cfg) => probe(cfg as Record<string, unknown>));
  } catch {
    // "We could not ask" is not "no"; the cause is not carried.
    return null;
  }
}

/** Whether the site will carry the findability stamp (ADR-083 decision 4): a separate call, as a site can publish and
 *  refuse the term or the reverse. `null` is not asked or could not be, and neither writes. */
async function stampCapable(row: DestinationRecord): Promise<boolean | null> {
  const adapter = adapterFor(row.kind);
  if (adapter?.canStamp === undefined) return null;
  const probe = adapter.canStamp.bind(adapter);
  try {
    return await withConfig(row.id, (cfg) => probe(cfg as Record<string, unknown>));
  } catch {
    // "We could not ask" is not "no"; the cause is not carried.
    return null;
  }
}

/** Checks one destination and records it. `publish_capable === false` outranks every answer (ADR-086), with its own
 *  line and an action to another account; read here, so reconnecting the same credential cannot clear it. */
export async function checkHealth(destinationId: string): Promise<HealthCheck> {
  const checkedAt = new Date();
  const row = await readDestination(destinationId);
  if (row === null) {
    return { health: "error", reason: "destination_rejected", checkedAt };
  }

  const answered = row.kind === "hosted" ? await hostedHealth(row) : await credentialHealth(row);

  // The fresh answer decides; unasked, the last stands, so only a probe that finds otherwise clears `cannot_publish`.
  const capable = await publishCapable(row);
  if (capable !== null) await writePublishCapable(destinationId, capable);
  const stands = capable ?? row.publish_capable;

  // The stamp probe is recorded and read by nothing below (ADR-083 decision 4): refusing a `post_tag` term is not a
  // breakage, so `stands` never sees it.
  const stampable = await stampCapable(row);
  if (stampable !== null) await writeStampCapable(destinationId, stampable);

  const found =
    stands === false
      ? { health: "error" as const, reason: "cannot_publish" as const }
      : answered;

  const changed = found.health !== row.health;
  await writeHealth({
    destinationId,
    health: found.health,
    reason: found.reason,
    checkedAt,
    changed,
  });
  // A healthy WordPress site is connected; a hosted one is told when its host goes live.
  if (row.kind !== "hosted" && found.health === "ok") {
    const { sendOnboardingMails } = await import("@/lib/mail/onboarding");
    await sendOnboardingMails(row.site_id);
  }
  return { health: found.health, reason: found.reason, checkedAt };
}
