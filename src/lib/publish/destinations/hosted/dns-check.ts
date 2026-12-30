// SPEC §5 — the first step of "check connection": what public DNS says about the founder's record. It needs no vendor
// credential, so it runs on every deployment, and the domain list (the certificate) stays the second step.
// Five answers: points here, points elsewhere (and where), Cloudflare's proxy, not yet, and a resolver that did not
// answer, never read as "not yet". A proxy answers addresses and no CNAME; only the zone's nameservers tell it apart.
import { nameserversOf, publicRecordOf, type PublicRecord } from "@/lib/egress";
import { nameInZone } from "./dns-guide";
import { dnsWhereFrom, dnsZoneOf } from "./dns-provider";

export type PublicDns =
  | { state: "points_here" }
  | { state: "points_elsewhere"; target: string }
  | { state: "proxied" }
  /** `shortName` is the name to enter, where the line sits at the full address with the domain added again. */
  | { state: "not_yet"; shortName?: string }
  | { state: "unknown" };

function bare(name: string): string {
  return name.trim().toLowerCase().replace(/\.+$/, "");
}

/** What the founder is told about `record`, the answer for their host, when
 *  it should point at `edge`; `cloudflare` is whether its zone's nameservers are Cloudflare's. */
export function judgePublicRecord(record: PublicRecord | null, edge: string, cloudflare = false): PublicDns {
  if (record === null) return { state: "unknown" };
  switch (record.kind) {
    case "none":
      return { state: "not_yet" };
    case "addresses":
      return cloudflare ? { state: "proxied" } : { state: "points_elsewhere", target: record.address };
    case "cname":
      return bare(record.target) === bare(edge)
        ? { state: "points_here" }
        : { state: "points_elsewhere", target: record.target };
  }
}

/** Whether `record` is only the domain's wildcard line, told by asking for a name nobody could have made. A CNAME to a
 *  target of its own is the customer's line; addresses are not compared, since one line may answer a new one each time. */
async function answersForEveryName(hostname: string, record: PublicRecord): Promise<boolean> {
  const made = await publicRecordOf(`reachkit-check-${crypto.randomUUID()}${hostname.slice(hostname.indexOf("."))}`);
  if (made?.kind === "cname" && record.kind === "cname") return bare(made.target) === bare(record.target);
  return made?.kind === record.kind;
}

/** Whether the customer already runs something at `hostname`: it answers, not at `edge` or a site's name under it, and
 *  not by a wildcard. A silent resolver is no use found; a name that answered beside a silent wildcard read is in use. */
export async function usedElsewhere(a: { hostname: string; edge: string }): Promise<boolean> {
  const record = await publicRecordOf(a.hostname);
  if (record === null || record.kind === "none") return false;
  if (record.kind === "cname" && `.${bare(record.target)}`.endsWith(`.${bare(a.edge)}`)) return false;
  return !(await answersForEveryName(a.hostname, record));
}

/** No line at `hostname`, and whether it sits under the doubled name; only `edge` there is the customer's, never a wildcard's. */
async function notYet(a: { hostname: string; edge: string }): Promise<PublicDns> {
  const zone = dnsZoneOf(a.hostname);
  const doubled = zone === null ? null : await publicRecordOf(`${a.hostname}.${zone}`);
  return zone !== null && doubled?.kind === "cname" && bare(doubled.target) === bare(a.edge)
    ? { state: "not_yet", shortName: nameInZone(a.hostname, zone) }
    : { state: "not_yet" };
}

/** Asks public DNS about `hostname` now; a wildcard's answer is no line of the founder's yet. Never throws. */
export async function checkPublicDns(a: { hostname: string; edge: string }): Promise<PublicDns> {
  const record = await publicRecordOf(a.hostname);
  const zone = record?.kind === "addresses" ? dnsZoneOf(a.hostname) : null;
  const where = zone === null ? null : dnsWhereFrom(await nameserversOf(zone).catch(() => null));
  const dns = judgePublicRecord(record, a.edge, where?.kind === "provider" && where.guide === "cloudflare");
  const wildcard = record !== null && dns.state === "points_elsewhere" && (await answersForEveryName(a.hostname, record));
  return wildcard || dns.state === "not_yet" ? notYet(a) : dns;
}
