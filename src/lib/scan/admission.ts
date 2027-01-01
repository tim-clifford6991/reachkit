// Who is asking, as a key: every per-network bound counts by it.
import { isIP } from "node:net";
import { rootMac } from "@/lib/crypto/keys";

/** Opaque, salted, non-reversible: no raw address is stored or logged anywhere. */
export type NetworkKey = string & { readonly __networkKey: unique symbol };

const UNKNOWN_NETWORK_SEED = "unknown";

/** The platform's client address, for a check that never stores it. On Vercel a
 *  client writes the first `x-forwarded-for` entry itself, so it is never read there. */
export function clientAddressOf(headers: Pick<Headers, "get">): string | null {
  const platform = firstEntry(headers.get("x-vercel-forwarded-for")) ?? firstEntry(headers.get("x-real-ip"));
  return platform ?? (process.env.VERCEL === "1" ? null : firstEntry(headers.get("x-forwarded-for")));
}

/** Truncates IPv6 to its /64 and HMACs with the root secret; a missing or unparseable address yields one shared key, so a malformed header is still counted. Never throws. */
export function networkKeyOf(headers: Pick<Headers, "get">): NetworkKey {
  try {
    const entry = clientAddressOf(headers);
    const seed = entry === null ? UNKNOWN_NETWORK_SEED : addressSeed(entry);
    return hashSeed(seed);
  } catch {
    return hashSeed(UNKNOWN_NETWORK_SEED);
  }
}

function firstEntry(header: string | null): string | null {
  const first = header?.split(",")[0]?.trim() ?? "";
  return first.length > 0 ? first : null;
}

function addressSeed(candidate: string): string {
  const stripped = stripBrackets(candidate.split("%")[0] ?? candidate);
  const kind = isIP(stripped);
  if (kind === 4) return stripped;
  if (kind === 6) return ipv6Prefix64(stripped) ?? UNKNOWN_NETWORK_SEED;
  return UNKNOWN_NETWORK_SEED;
}

function stripBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

/** The first four of eight expanded groups; `null` if it does not expand to eight. */
function ipv6Prefix64(address: string): string | null {
  const groups = expandIPv6Groups(address);
  if (!groups || groups.length !== 8) return null;
  return groups.slice(0, 4).join(":");
}

function expandIPv6Groups(address: string): string[] | null {
  const halves = address.split("::");
  if (halves.length > 2) return null;
  if (halves.length === 2) {
    const head = halves[0] ? halves[0].split(":") : [];
    const tail = halves[1] ? halves[1].split(":") : [];
    const missing = 8 - head.length - tail.length;
    if (missing < 0) return null;
    return [...head, ...Array(missing).fill("0"), ...tail];
  }
  const groups = address.split(":");
  return groups.length === 8 ? groups : null;
}

function hashSeed(seed: string): NetworkKey {
  return rootMac(seed).toString("hex") as NetworkKey;
}
