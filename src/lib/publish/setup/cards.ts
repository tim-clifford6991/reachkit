// SPEC §5 — the hosted address's one DNS record, as setup, Settings, Overview and the mails state
// it. Pure: the edge hostname is passed in.
import { HOSTED_SITE_EDGE_FROM } from "@/lib/config/constants/publish";
import { isBareName } from "@/lib/market/homepage";
import { hostFor } from "../destinations/hosted/label";

/** The one record a founder points at the hosted blog: `name` is their host, `value` what it points at. */
export interface DnsRecord {
  type: "CNAME";
  name: string;
  value: string;
}

/** Whether a hosted host connected at `since` keeps the shared edge. `null`, not connected yet, is read as connecting
 *  now, so a site sees one value before and after its row is written. */
export function keepsSharedEdge(since: Date | null, now: Date = new Date()): boolean {
  return (since ?? now).getTime() < Date.parse(HOSTED_SITE_EDGE_FROM);
}

/** The value a site's record names: the site's own name under the edge, so the record itself says which site set it. */
export function edgeForSite(a: { edge: string; siteId: string; since: Date | null }): string {
  return keepsSharedEdge(a.since) ? a.edge : `${a.siteId.replaceAll("-", "").toLowerCase()}.${a.edge}`;
}

/** The record a host waiting for DNS still needs, composed from the host, so setup, Settings, Overview and the mails
 *  state one record. A host the record would not name exactly gets none rather than a different one. */
export function recordForHost(a: {
  hostname: string;
  /** `edgeForSite`'s value for the host's site, never the bare edge. */
  siteEdge: string;
}): DnsRecord | null {
  const dot = a.hostname.indexOf(".");
  // A bought name is ours to connect, so its customer is never shown a record.
  if (dot === -1 || isBareName(a.hostname)) return null;
  const name = hostFor({ label: a.hostname.slice(0, dot), domain: a.hostname.slice(dot + 1) });
  return name === a.hostname ? { type: "CNAME", name, value: a.siteEdge } : null;
}
