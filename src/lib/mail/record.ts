// SPEC §5 — the record a mail carries, with this site's own value and the company its domain's nameservers name: one free
// lookup, never a vendor call, and a failed one names no company.
import { nameserversOf } from "@/lib/egress";
import { guideView, type GuideView } from "@/lib/publish/destinations/hosted/dns-guide";
import { dnsWhereFrom, dnsZoneOf } from "@/lib/publish/destinations/hosted/dns-provider";
import { hostedHostFor, siteEdgeOf } from "@/lib/publish/destinations/hosted/hostname";
import { recordAdded } from "@/lib/publish/destinations/view";
import { recordForHost } from "@/lib/publish/setup/cards";

/** `null` for a host the record would not name exactly. */
export async function recordGuide(a: { siteId: string; host: string }): Promise<GuideView | null> {
  const record = recordForHost({ hostname: a.host, siteEdge: await siteEdgeOf(a.siteId) });
  if (record === null) return null;
  const zone = dnsZoneOf(a.host) ?? a.host.slice(a.host.indexOf(".") + 1);
  const [nameservers, stored] = await Promise.all([nameserversOf(zone), hostedHostFor(a.siteId).catch(() => null)]);
  // A mail's words for a line already there say it is wrong; where a second one is asked for, it is not.
  const added = stored !== null && stored.reason !== "destination_rejected" && recordAdded(stored.state, stored.reason);
  return guideView({ record, where: dnsWhereFrom(nameservers), zone, added });
}
