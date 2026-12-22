// The one door to `take_rate_limits`: every abuse limit is counted in Postgres, so it holds across instances
// and cold starts. Keys are HMACs, so no raw email, address or id is stored. A dead limiter allows unless the caller says otherwise.
import { FREE_BOUNDS } from "@/lib/config/constants";
import { macFor } from "@/lib/crypto/keys";
import { dbAdmin } from "@/lib/db";
import type { NetworkKey } from "@/lib/scan/admission";

type KeyName = "network" | "email" | "scanId" | "site" | "domain" | "product";

interface Limit {
  readonly key: KeyName;
  readonly windowS: number;
  readonly max: number;
}

const MINUTE_S = 60;
const HOUR_S = 60 * MINUTE_S;
const DAY_S = 24 * HOUR_S;

const RULES = {
  sign_in: [
    { key: "email", windowS: 15 * MINUTE_S, max: 3 },
    { key: "email", windowS: DAY_S, max: 10 },
    { key: "network", windowS: HOUR_S, max: 20 },
  ],
  lead: [
    { key: "email", windowS: DAY_S, max: 3 },
    { key: "network", windowS: HOUR_S, max: 10 },
    { key: "scanId", windowS: DAY_S, max: 5 },
  ],
  tool_check: [{ key: "network", windowS: HOUR_S, max: 30 }],
  checkout: [{ key: "network", windowS: HOUR_S, max: 10 }],
  web_person: [{ key: "site", windowS: DAY_S, max: 3 }],
  free_scan: [
    { key: "product", windowS: DAY_S, max: FREE_BOUNDS.scansPerDay },
    { key: "network", windowS: HOUR_S, max: FREE_BOUNDS.scansPerIpPerHour },
    { key: "network", windowS: DAY_S, max: FREE_BOUNDS.scansPerIpPerDay },
    { key: "domain", windowS: DAY_S, max: FREE_BOUNDS.scansPerDomainPerDay },
  ],
} as const satisfies Record<string, readonly Limit[]>;

export type LimitRule = keyof typeof RULES;

export interface LimitKeys {
  readonly network?: NetworkKey;
  readonly email?: string;
  readonly scanId?: string;
  readonly site?: string;
  readonly domain?: string;
}

interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

/** Its own HKDF label, so a count key is never a key any other feature derives. */
const HKDF_INFO = "rate-limit-v1";

function hashOf(name: KeyName, value: string): string {
  const normal = name === "email" ? value.trim().toLowerCase() : value;
  return macFor(HKDF_INFO, `${name}:${normal}`).toString("hex");
}

/** `rule`'s limits the request has a key for, each with its scope and hashed key; the product's own limit has one key for everyone. */
function limitsFor(rule: LimitRule, keys: LimitKeys) {
  return RULES[rule].flatMap((limit) => {
    const value = limit.key === "product" ? "all" : keys[limit.key];
    return value === undefined ? [] : [{ ...limit, scope: `${rule}.${limit.key}.${limit.windowS}`, hash: hashOf(limit.key, value) }];
  });
}

export interface Allowance {
  readonly left: number;
  /** Seconds until the window ends and the count starts again. */
  readonly waitS: number;
}

/** What is left under each of `rule`'s limits, by scope, counting nothing: a page render asks without spending. Throws where the counts cannot be read. */
export async function readAllowances(rule: LimitRule, keys: LimitKeys): Promise<ReadonlyMap<string, Allowance>> {
  const nowS = Date.now() / 1000;
  const limits = limitsFor(rule, keys).map((l) => ({ ...l, startS: Math.floor(nowS / l.windowS) * l.windowS }));
  const { data, error } = await dbAdmin()
    .from("rate_limits")
    .select("scope, window_start, hits")
    .in("scope", limits.map((l) => l.scope))
    .in("key", limits.map((l) => l.hash))
    .gte("window_start", new Date(Math.min(...limits.map((l) => l.startS)) * 1000).toISOString());
  if (error) throw new Error(`readAllowances: ${error.message}`);
  return new Map(
    limits.map((l) => {
      const row = data.find((r) => r.scope === l.scope && Date.parse(r.window_start) === l.startS * 1000);
      return [l.scope, { left: l.max - (row?.hits ?? 0), waitS: Math.ceil(l.startS + l.windowS - nowS) }];
    })
  );
}

/** Counts this attempt against every limit of `rule` the request has a key for; `false` once any is over.
 *  `whenDown` is the answer while the database cannot be read: an open door unless the caller's cap must hold. */
export async function takeLimits<D = true>(rule: LimitRule, keys: LimitKeys, whenDown: D = true as D): Promise<boolean | D> {
  const limits = limitsFor(rule, keys);
  try {
    const { data, error } = await (dbAdmin() as unknown as RpcClient).rpc("take_rate_limits", {
      p_scopes: limits.map((l) => l.scope),
      p_keys: limits.map((l) => l.hash),
      p_window_s: limits.map((l) => l.windowS),
      p_max: limits.map((l) => l.max),
    });
    if (error === null && typeof data === "boolean") return data;
  } catch {
    // Falls through to the log line below; the cause can carry request detail.
  }
  console.warn(JSON.stringify({ event: "rate_limit_unavailable", rule }));
  return whenDown;
}

/** How long a hashed network address or limit count is kept; the privacy page promises it. */
export const HASHES_KEPT_DAYS = 2;

interface Prune {
  from(table: string): {
    delete(): { lt(column: string, value: string): PromiseLike<{ error: { message: string } | null }> };
    update(row: Record<string, null>): {
      not(column: string, op: "is", value: null): { lt(column: string, value: string): PromiseLike<{ error: { message: string } | null }> };
    };
  };
}

/** Forgets every hash that would pass the window before tomorrow's run; no limit counts further back than a day. A second
 *  run writes nothing. A failure throws, so the caller's step tries again. */
export async function forgetOldHashes(now: Date = new Date()): Promise<void> {
  const cutoff = new Date(now.getTime() - (HASHES_KEPT_DAYS - 1) * DAY_S * 1000).toISOString();
  const db = dbAdmin() as unknown as Prune;
  const scans = await db.from("scans").update({ network_hash: null }).not("network_hash", "is", null).lt("created_at", cutoff);
  const counts = await db.from("rate_limits").delete().lt("window_start", cutoff);
  const error = scans.error ?? counts.error;
  if (error !== null) throw new Error(`forgetOldHashes: ${error.message}`);
}
