// SPEC §5 — the rival set and the refusals a rival is added with, as Settings changes it. A value, not a store: total
// functions, no I/O. Every domain here is canonical already (`registrableDomain`, on the server), and whether it resolves
// is an argument.
import { BATTERY } from "@/lib/config/constants";

/** Where a rival in the set came from. */
export type RivalOrigin = "suggested" | "typed";

export interface Rival {
  /** The registrable domain, canonicalised by the caller before it got here — so "already in the
   * set however it is typed" is a plain equality on this field. */
  readonly domain: string;
  readonly origin: RivalOrigin;
}

export type RivalSet = readonly Rival[];

/** Every reason a value is not added, and the closed list of them. Each
 *  one "consumes none of the five" — refusal never mutates the set. */
export type RivalRefusal =
  | "not_a_domain"
  | "does_not_resolve"
  | "own_domain"
  | "already_present"
  | "set_full";

export type AddRivalResult = { ok: true; set: RivalSet } | { ok: false; because: RivalRefusal };

/**
 * Every refusal as one function.
 *
 * `domain` is the caller's canonical form, or `null` where what the
 * founder typed is not a domain name at all. `ownDomain` is canonical for
 * the same reason, so `own_domain` is one equality and covers `www.` and
 * the `content.` publishing subdomain without special-casing either.
 *
 * Refusal order is deliberate and asserted: what the value *is* outranks
 * how full the set is, so a founder who types their own address into a
 * full set is told it is their own address — the true reason — rather
 * than being told the set is full and left believing a different domain
 * would have fitted.
 *
 * `resolves` is supplied by the caller (the adapter awaits
 * `resolvesInDns`). A caller that cannot check passes `false`: an
 * unverified domain is refused, never admitted on trust.
 */
export function addRival(
  set: RivalSet,
  a: {
    domain: string | null;
    origin: RivalOrigin;
    ownDomain: string | null;
    resolves: boolean;
  }
): AddRivalResult {
  const domain = a.domain;
  if (domain === null) return { ok: false, because: "not_a_domain" };
  if (a.ownDomain !== null && domain === a.ownDomain) {
    return { ok: false, because: "own_domain" };
  }
  if (set.some((rival) => rival.domain === domain)) {
    return { ok: false, because: "already_present" };
  }
  if (!a.resolves) return { ok: false, because: "does_not_resolve" };
  if (set.length >= BATTERY.COMPETITORS_MAX) return { ok: false, because: "set_full" };

  return { ok: true, set: Object.freeze([...set, Object.freeze({ domain, origin: a.origin })]) };
}

/** Removes one rival by its canonical domain. A domain that is not in the
 *  set returns the set unchanged — rejecting a suggestion twice is not an
 *  error the founder can make, and neither is rejecting one that was
 *  already dropped by a domain change. */
export function removeRival(set: RivalSet, domain: string): RivalSet {
  return Object.freeze(set.filter((rival) => rival.domain !== domain));
}
