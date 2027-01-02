// SPEC §5 — the customer's own subdomain, from a typed label to a served host: "on save the app adds the hostname to the
// project's domain list through the Vercel Domains API with our server-only token, the certificate is automatic once the
// CNAME resolves, and settings shows 'live' or 'waiting for DNS'." Stored, attached, and its word written back, in order.
// Idempotent by asking, not remembering: the vendor answers a held host the same way, so submit, health check and retry
// converge on one entry. Only when it was last asked is remembered, to bound the scheduled pass.
// Off the edge's path: only setup, the health check and "check connection" import it, so no middleware-reachable file
// reaches the vendor seam. No sentence and no vendor payload: a two-word state, and whether anything was asked.
import {
  DESTINATION_HOSTNAME_CHECK_FLOOR_S,
  DESTINATION_HOSTNAME_RECHECK_H,
} from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { dbAdmin } from "@/lib/db";
import type { DestinationHealth } from "../../types";
import { dateOrNull } from "../../verify/stored";
import { hostedHostFor, STILL_NOT_LIVE, writeHealth } from "../store";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { invalidateHosted } from "./cache";
import { isOwnHost } from "./label";
import { addProjectDomain, domainPointsHere, type TxtChallenge } from "@/lib/vendors/vercel/domains";
import { isBareName } from "@/lib/market/homepage";
import { readHomepage } from "@/lib/market/homepage-store";
import { edgeForSite } from "../../setup/cards";
import { checkPublicDns, usedElsewhere, type PublicDns } from "./dns-check";
import { dnsZoneOf } from "./dns-provider";
import { httpsRead } from "@/lib/egress";

export { hostedHostFor };

const HOUR_MS = 3_600_000;

/** The domain list's word for a host: SPEC §5's two, "waiting for DNS" then "live". */
export type HostnameState = "pending_dns" | "live";

/** Why an answered host waits: another project holds it, the vendor wants its TXT proof, or HTTPS does not answer yet. */
type HostHold = { why: "in_use"; host: string } | { why: "challenge"; record: TxtChallenge; zone: string } | { why: "securing" };

/** What the domain list last said, and when it was asked. */
interface HostnameCheckRow {
  id: string;
  site_id: string;
  created_at: string | null;
  health: DestinationHealth;
  hostname_state: HostnameState | null;
  hostname_checked_at: string | null;
}

/** Whether another site serves at this host, or the customer already uses it for something else: §5's "already-taken
 *  label", asked before the press; `destinations_one_live_hostname` is the guarantee between sites. The host
 *  `exceptSiteId` already holds is never taken, and DNS is not asked about it.
 *  A read that errors throws, so a collision is met before any row is written. */
export async function hostnameTaken(a: {
  hostname: string;
  exceptSiteId?: string;
}): Promise<boolean> {
  const host = a.hostname.trim().toLowerCase();
  if (host === "") return false;
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select("id, site_id, hostname")
    .eq("hostname", host)
    .is("deleted_at", null)
    .limit(2);
  if (error !== null) throw new Error(`hostnameTaken: ${error.message}`);
  if (data === null) throw new Error("hostnameTaken: the read returned no rows array");
  if (data.length > 0) return data.some((row) => row.site_id !== a.exceptSiteId);
  // ReachKit's own addresses are taken for every site but one that already holds the host.
  return isOwnHost(host) || usedElsewhere({ hostname: host, edge: env.HOSTED_EDGE_CNAME_TARGET });
}

/** A homepage nobody has put live: whoever asks, its name is not put on the domain list, so it can never be served. */
const waitsForCustomer = async (siteId: string, hostname: string): Promise<boolean> => isBareName(hostname) && (await readHomepage(siteId))?.homepage.approved !== true;

/** Attaches the host and records the domain list's word: attached and verified, and (`askVendor`) the record names this
 *  site, is "live", else "waiting for DNS".
 *  A host already live is not asked about. A pass that could not ask leaves the word standing. At most one call per
 *  host per `DESTINATION_HOSTNAME_RECHECK_H`, gated on `hostname_checked_at`. No vendor message reaches a screen. */
export async function syncHostname(a: {
  destinationId: string;
  hostname: string;
  /** The clock, passed in so the throttle is decidable without waiting. */
  now?: Date;
}): Promise<{ state: HostnameState; asked: boolean; hold?: HostHold; dns?: PublicDns }> {
  const now = a.now ?? new Date();
  const row = await readHostnameCheck(a.destinationId);
  const recorded: HostnameState = row?.hostname_state ?? "pending_dns";
  if (recorded === "live" || askedRecently(row?.hostname_checked_at ?? null, now)) return { state: recorded, asked: false };

  if (row !== null && (await waitsForCustomer(row.site_id, a.hostname))) return { state: recorded, asked: false, hold: { why: "securing" }, dns: { state: "unknown" } };

  // A `/setup` press that verified this host is already the vendor's answer, kept rather than lost to a second ask.
  const proof = { siteId: row?.site_id ?? "", since: dateOrNull(row?.created_at) };
  // No row is no site to prove the host for, so nothing is asked.
  const answer: VendorAnswer =
    proof.siteId === ""
      ? { asked: false }
      : (takeVerifiedAtSetup(proof.siteId, a.hostname, now) ?? (await askVendor(a.hostname, proof, false)));
  await writeHostnameState({
    destinationId: a.destinationId,
    state: answer.asked ? answer.state : null,
    at: now,
  });
  return answer.asked ? answer : { state: recorded, ...answer };
}

/** "Nothing was asked" kept apart from "waiting for DNS": a scheduled pass folds it, a founder's press reports it.
 *  `dns` is what public DNS said on the way, so no caller reads it twice. */
type VendorAnswer = { asked: true; state: HostnameState; hold?: HostHold; dns?: PublicDns } | { asked: false; dns?: PublicDns };

/** Attaches the host (idempotent, per `addProjectDomain`) and judges every host one way: attached and verified, public
 *  DNS names `edgeForSite(...)`, then its page answers over HTTPS. `verified` is ownership only, never the record. */
async function askVendor(hostname: string, proof: { siteId: string; since: Date | null }, onceLive: boolean): Promise<VendorAnswer> {
  // Its pages answer on the app's own host, so there is no domain to attach and no record to read.
  if (isTestCustomer(hostname)) return { asked: true, state: "live" };
  const vendor = await addProjectDomain(hostname);
  if (!vendor.ok) return vendor.because === "elsewhere" ? { asked: true, state: "pending_dns", hold: { why: "in_use", host: hostname } } : { asked: false };
  // Only a challenge the customer can answer is a refusal; with no record to show, the record decides as before.
  if (!vendor.verified) return { asked: true, state: "pending_dns", ...(vendor.challenge === null ? {} : { hold: { why: "challenge", record: vendor.challenge, zone: dnsZoneOf(hostname) ?? "" } }) };
  if (isBareName(hostname)) return bareName(hostname);
  const dns = await checkPublicDns({ hostname, edge: edgeForSite({ edge: env.HOSTED_EDGE_CNAME_TARGET, ...proof }) });
  if (dns.state === "unknown") return { asked: false, dns };
  // Behind Cloudflare's proxy a once-live host is still up while its page answers.
  if (dns.state !== "points_here" && !(onceLive && dns.state === "proxied")) return { asked: true, state: "pending_dns", dns };
  const https = await httpsRead(hostname);
  if (https === "unknown") return { asked: false, dns };
  return https === "pass" ? { asked: true, state: "live" } : { asked: true, state: "pending_dns", hold: { why: "securing" } };
}

/** A bought name has no record of the customer's to read: the vendor says whether it points here, and its `www` leads to it.
 *  Whatever is missing is ours to finish, so it is never told as theirs. */
async function bareName(hostname: string): Promise<VendorAnswer> {
  const [www, points] = await Promise.all([addProjectDomain(`www.${hostname}`, hostname), domainPointsHere(hostname)]);
  if (!www.ok || points === null) return { asked: false, dns: { state: "unknown" } };
  return points && (await httpsRead(hostname)) === "pass" ? { asked: true, state: "live" } : { asked: true, state: "pending_dns", hold: { why: "securing" }, dns: { state: "unknown" } };
}

/** The record value this site is shown and judged by, from its hosted row's age; no row is a new connection. */
export async function siteEdgeOf(siteId: string): Promise<string> {
  const host = await hostedHostFor(siteId).catch(() => null);
  return edgeForSite({ edge: env.HOSTED_EDGE_CNAME_TARGET, siteId, since: host?.since ?? null });
}

/**
 * What a founder's own "check connection" press learned, three answers never folded into two:
 *
 *   * `asked` — the domain list answered, and `state` is its word.
 *   * `could_not_ask` — no token is bound, or the vendor did not answer.
 *     Nothing is known about the host, and nothing is claimed: this is not
 *     "waiting for DNS".
 *   * `too_soon` — this site's last press was inside
 *     `DESTINATION_HOSTNAME_CHECK_FLOOR_S`, so nothing was asked now. It
 *     carries when the founder may ask again, and the recorded word with when
 *     it was asked, so an old answer is shown as old rather than not at all.
 */
export type HostnameCheck =
  | { outcome: "asked"; state: HostnameState; hold?: HostHold }
  | { outcome: "could_not_ask" }
  | {
      outcome: "too_soon";
      askAgainAt: string;
      askAgainInS: number;
      /** The row's word, or `null` where no destination holds the host yet or it was never answered. */
      state: HostnameState | null;
      checkedAt: string;
    };

/** When each site's founder last pressed, per instance, keyed by site since cycling labels is one founder asking; the
 *  row's `hostname_checked_at` is read beside it. */
const lastPressed = new Map<string, number>();

/** Hosts a `/setup` press verified before any destination held them, per instance and keyed by site, since the proof is
 *  that site's; read once by the submit's `syncHostname` and good for `DESTINATION_HOSTNAME_RECHECK_H`. */
const verifiedAtSetup = new Map<string, number>();

function takeVerifiedAtSetup(siteId: string, hostname: string, now: Date): VendorAnswer | null {
  const key = `${siteId} ${hostname}`;
  const at = verifiedAtSetup.get(key);
  if (at === undefined) return null;
  verifiedAtSetup.delete(key);
  const age = now.getTime() - at;
  return age >= 0 && age < DESTINATION_HOSTNAME_RECHECK_H * HOUR_MS
    ? { asked: true, state: "live" }
    : null;
}

/** Asks the vendor now, on a founder's press at setup or in Settings, recording on a destination that holds the host.
 *  Keyed on the hostname, since at setup no destination exists; the caller derives it from the session's own site.
 *  It bypasses the hourly window with a floor of its own: a press inside the floor asks nothing and says so. */
export async function checkHostnameNow(a: {
  siteId: string;
  hostname: string;
  /** The destination holding this host, or `null` before setup creates one. */
  destinationId: string | null;
  now?: Date;
}): Promise<HostnameCheck> {
  if (await waitsForCustomer(a.siteId, a.hostname)) return { outcome: "could_not_ask" };
  const now = a.now ?? new Date();
  const row = a.destinationId === null ? null : await readHostnameCheck(a.destinationId);
  // An absent, unreadable or future stamp never refuses the founder, as in `askedRecently`.
  const stamps = [
    lastPressed.get(a.siteId) ?? Number.NaN,
    row?.hostname_checked_at == null ? Number.NaN : Date.parse(row.hostname_checked_at),
  ].filter((at) => !Number.isNaN(at) && at <= now.getTime());
  const floorMs = DESTINATION_HOSTNAME_CHECK_FLOOR_S * 1000;
  const last = stamps.length === 0 ? null : Math.max(...stamps);
  if (last !== null && now.getTime() - last < floorMs) {
    const at = last + floorMs;
    return {
      outcome: "too_soon",
      askAgainAt: new Date(at).toISOString(),
      askAgainInS: Math.ceil((at - now.getTime()) / 1000),
      state: row?.hostname_state ?? null,
      checkedAt: new Date(last).toISOString(),
    };
  }

  lastPressed.set(a.siteId, now.getTime());
  const answer = await askVendor(a.hostname, { siteId: a.siteId, since: dateOrNull(row?.created_at) }, row?.hostname_state === "live");
  if (a.destinationId !== null) {
    await writeHostnameState({
      destinationId: a.destinationId,
      state: answer.asked ? answer.state : null,
      at: now,
    });
  } else if (answer.asked && answer.state === "live") {
    verifiedAtSetup.set(`${a.siteId} ${a.hostname}`, now.getTime());
  }
  return answer.asked ? { outcome: "asked", state: answer.state, ...(answer.hold === undefined ? {} : { hold: answer.hold }) } : { outcome: "could_not_ask" };
}

/** What the domain list last said about this destination's host, and when. */
async function readHostnameCheck(destinationId: string): Promise<HostnameCheckRow | null> {
  const { data, error } = await dbAdmin()
    .from("destinations")
    .select("id, site_id, created_at, health, hostname_state, hostname_checked_at")
    .eq("id", destinationId)
    .limit(1);
  if (error !== null || data === null) return null;
  return (data[0] ?? null) as HostnameCheckRow | null;
}

/** Asked inside the window? Never asked, or an unreadable stamp, is asked, so the throttle never blocks attaching a host. */
function askedRecently(at: string | null, now: Date): boolean {
  if (at === null) return false;
  const last = Date.parse(at);
  if (Number.isNaN(last)) return false;
  return now.getTime() - last < DESTINATION_HOSTNAME_RECHECK_H * HOUR_MS;
}

/** Records the domain list's word and when; `state: null` stamps the date only. The cache is cleared and the mails asked
 *  for only when the word changes. `live` has just passed DNS and HTTPS, so it is stored healthy before the mail. A host
 *  once proved stays `live` (SPEC §5): a later miss, or an unreadable row, holds new pages through `health/check.ts`,
 *  never a 404 on the live ones. */
export async function writeHostnameState(a: {
  destinationId: string;
  state: HostnameState | null;
  at: Date;
}): Promise<void> {
  const recorded = a.state === null ? null : await readHostnameCheck(a.destinationId);
  const state = a.state === "pending_dns" && (recorded === null || recorded.hostname_state === "live") ? null : a.state;
  const update = dbAdmin()
    .from("destinations")
    .update({ ...(state === null ? {} : { hostname_state: state }), hostname_checked_at: a.at.toISOString() })
    .eq("id", a.destinationId);
  const written = await (state === "pending_dns" ? update.or(STILL_NOT_LIVE) : update).select("site_id, hostname");
  if (state === "live") await writeHealth({ destinationId: a.destinationId, health: "ok", reason: null, checkedAt: a.at, changed: recorded?.health !== "ok" });
  const row = written.data?.[0];
  if (row === undefined || state === null || state === recorded?.hostname_state) return;
  invalidateHosted({ siteId: row.site_id, host: row.hostname });
  if (state !== "live") return;
  // Before the mail, which names the first page's day; a failure holds neither the mail nor the page.
  await import("../../attempt/window").then((window) => window.connectWaitingFirst(row.site_id, a.at)).catch((error: unknown) => console.warn(JSON.stringify({ event: "first_page_not_moved", siteId: row.site_id, error: String(error) })));
  // Live is the "connected" mail's trigger; imported here so no edge-reachable file reaches the mail seam.
  await (await import("@/lib/mail/onboarding")).sendOnboardingMails(row.site_id);
}
