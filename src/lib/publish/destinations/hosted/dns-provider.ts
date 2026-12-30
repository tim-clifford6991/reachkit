// SPEC §5 — where a founder adds their CNAME, named from their domain's nameservers by a small closed suffix table.
// Any other nameserver is `unknown`, never mapped to a plausible brand that would send the founder to the wrong
// dashboard; a suffix several companies' customers share (`nsone.net`, `googledomains.com`) is left out for the same reason.
// Each provider carries its guide (eight of their own, `generic` for the rest). Names are brands, data for `{provider}`, never a sentence.
import { parse as pslParse } from "psl";

/** What the founder can be told about where their DNS is. */
export type DnsWhere =
  | { kind: "provider"; provider: string; guide: DnsGuideId }
  | { kind: "unknown" };

/** The providers with steps of their own; `generic` is everyone else's. */
export type DnsGuideId = "cloudflare" | "godaddy" | "namecheap" | "squarespace" | "route53" | "vercel" | "strato" | "ionos" | "generic";

/** Suffix → provider. A nameserver matches a suffix when it is that name
 *  or ends in `.` + it; Route 53's names carry a numbered label
 *  (`ns-1.awsdns-01.org`), so its row is a pattern. */
const PROVIDERS: readonly (readonly [RegExp, string, DnsGuideId])[] = [
  [/(^|\.)ns\.cloudflare\.com$/, "Cloudflare", "cloudflare"],
  [/(^|\.)domaincontrol\.com$/, "GoDaddy", "godaddy"],
  [/(^|\.)awsdns-\d+\.[a-z.]+$/, "Amazon Route 53", "route53"],
  [/(^|\.)registrar-servers\.com$/, "Namecheap", "namecheap"],
  [/(^|\.)squarespacedns\.com$/, "Squarespace", "squarespace"],
  [/(^|\.)vercel-dns\.com$/, "Vercel", "vercel"],
  [/(^|\.)digitalocean\.com$/, "DigitalOcean", "generic"],
  [/(^|\.)ovh\.net$/, "OVHcloud", "generic"],
  [/(^|\.)gandi\.net$/, "Gandi", "generic"],
  [/(^|\.)porkbun\.com$/, "Porkbun", "generic"],
  [/(^|\.)dnsimple(-edge)?\.(com|net|io|org)$/, "DNSimple", "generic"],
  [/(^|\.)hover\.com$/, "Hover", "generic"],
  // Strato's own names sit on its parent's `ui-dns`, as other brands' do, so each is matched by its first label.
  [/(^|\.)(ns-strato\.ui-dns\.(com|de|org|biz)|rzone\.de)$/, "Strato", "strato"],
  [/(^|\.)ns(\d+|-1and1)\.ui-dns\.(com|de|org|biz)$/, "IONOS", "ionos"],
  [/(^|\.)wixdns\.net$/, "Wix", "generic"],
];

function providerOf(nameserver: string): (typeof PROVIDERS)[number] | null {
  for (const row of PROVIDERS) if (row[0].test(nameserver)) return row;
  return null;
}

/** The zone a founder's records live in: the registrable domain of their
 *  site's address (`blog.acme.co.uk` → `acme.co.uk`), or `null` where the
 *  address has none. The address was held to a listed suffix when it was
 *  accepted (`parseDomain`); this only finds where its zone starts. */
export function dnsZoneOf(domain: string): string | null {
  const parsed = pslParse(domain.trim().toLowerCase().replace(/\.+$/, ""));
  return "error" in parsed ? null : parsed.domain;
}

/** Where the DNS is, from what the lookup answered. `null` — no answer —
 *  is `unknown`, and so is a zone split across two providers. Squarespace
 *  runs its own nameservers beside NS1's, so there NS1's are passed over. */
export function dnsWhereFrom(nameservers: readonly string[] | null): DnsWhere {
  if (nameservers === null || nameservers.length === 0) return { kind: "unknown" };
  const rows = nameservers.map(providerOf);
  const squarespace = rows.some((row) => row?.[2] === "squarespace");
  const providers = new Set(rows.filter((row, i) => row !== null || !squarespace || !/\.nsone\.net$/.test(nameservers[i]!)));
  const [only] = providers;
  if (providers.size === 1 && only !== null && only !== undefined) {
    return { kind: "provider", provider: only[1], guide: only[2] };
  }
  return { kind: "unknown" };
}
