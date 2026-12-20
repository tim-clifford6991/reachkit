// SPEC §5 — the first step of "check connection": what public DNS says about the founder's record. It needs no vendor
// credential, so it runs on every deployment, and the domain list (the certificate) stays the second step.
// Five answers: points here, points elsewhere (and where), Cloudflare's proxy, not yet, and a resolver that did not
// answer, never read as "not yet". A proxy answers addresses and no CNAME; only the zone's nameservers tell it apart.
import { nameserversOf, publicRecordOf, type PublicRecord } from "@/lib/egress";
import { dnsWhereFrom, dnsZoneOf } from "./dns-provider";

export type PublicDns =
  | { state: "points_here" }
  | { state: "points_elsewhere"; target: string }
  | { state: "proxied" }
  | { state: "not_yet" }
  | { state: "unknown" };

function bare(name: string): string {
  return name.trim().toLowerCase().replace(/\.+$/, "");
}

/** What the founder is told about `record`, the answer for their host, when
 *  it should point at `edge`; `nameservers` are its zone's, where asked. */
export function judgePublicRecord(record: PublicRecord | null, edge: string, nameservers: readonly string[] | null = null): PublicDns {
  if (record === null) return { state: "unknown" };
  switch (record.kind) {
    case "none":
      return { state: "not_yet" };
    case "addresses": {
      const where = dnsWhereFrom(nameservers);
      return where.kind === "provider" && where.guide === "cloudflare"
        ? { state: "proxied" }
        : { state: "points_elsewhere", target: record.address };
    }
    case "cname":
      return bare(record.target) === bare(edge)
        ? { state: "points_here" }
        : { state: "points_elsewhere", target: record.target };
  }
}

/** Asks public DNS about `hostname` now. Never throws. */
export async function checkPublicDns(a: { hostname: string; edge: string }): Promise<PublicDns> {
  const record = await publicRecordOf(a.hostname);
  const zone = record?.kind === "addresses" ? dnsZoneOf(a.hostname) : null;
  const nameservers = zone === null ? null : await nameserversOf(zone).catch(() => null);
  return judgePublicRecord(record, a.edge, nameservers);
}
