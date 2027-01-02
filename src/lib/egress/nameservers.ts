// src/lib/egress/nameservers.ts — `nameserversOf`, the NS lookup beside `resolvesInDns` (SPEC §5).
//
// Where a founder's DNS is managed is named by their domain's nameservers,
// and those are one DNS question away: no vendor API, no credential, no
// cost. The answer only decorates the guidance beside the CNAME record, so
// this lookup must never be the reason that record is slow or missing:
// bounded by `DNS_TIMEOUT_MS`, the same bound `resolvesInDns` holds, and
// every failure — no such zone, no NS records, a resolver error, a hang —
// is the one `null` a caller reads as "could not look it up". `nameInDns`
// asks the same question where "no such name" must be told from a failure.
//
// Never throws; never opens a socket to the domain itself.
import dns from "node:dns";
import { DNS_TIMEOUT_MS } from "@/lib/config/constants";

/** The NS answer as the resolver gave it: the servers, none for a name that
 *  exists without any, its own "no such name", or `null` where it could not say. */
type NsAnswer = readonly string[] | "no such name" | null;

async function askNs(domain: string): Promise<NsAnswer> {
  const name = domain.trim().toLowerCase().replace(/\.+$/, "");
  if (name === "") return null;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), DNS_TIMEOUT_MS);
  });
  // Started inside a promise, so a resolver that throws before it returns
  // one is a failed lookup like any other.
  const lookup = Promise.resolve()
    .then(() => dns.promises.resolveNs(name))
    .then((records): NsAnswer => records.map((r) => r.trim().toLowerCase().replace(/\.+$/, "")).filter((r) => r !== ""))
    .catch((error: { code?: unknown } | null): NsAnswer => (error?.code === "ENOTFOUND" ? "no such name" : error?.code === "ENODATA" ? [] : null));

  try {
    return await Promise.race([lookup, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The nameservers `domain` is delegated to, lowercased and without the
 *  trailing dot, in the resolver's order — or `null` where there is no
 *  answer to give. `domain` is a bare zone name, never a URL. */
export async function nameserversOf(domain: string): Promise<readonly string[] | null> {
  const servers = await askNs(domain);
  return servers === null || servers === "no such name" || servers.length === 0 ? null : servers;
}

/** Whether public DNS knows `domain` at all, with or without an address; `null` where it could not be asked. */
export async function nameInDns(domain: string): Promise<boolean | null> {
  const servers = await askNs(domain);
  return servers === null ? null : servers !== "no such name";
}
