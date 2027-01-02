// SPEC §5 — a business with no website of its own, whose homepage we keep on a domain in its name. Stored on `sites.market`
// beside the market its kind decides, so a pass that rewrites the market keeps it.
//
// Pure, so the session store and the browser may read it.
import { isBusinessKind, type BusinessKind } from "./kinds";

export interface Homepage {
  /** The kind the business gave at setup; absent until then. No pass concludes another. */
  readonly kind?: BusinessKind;
  /** Its one colour, `#rrggbb`. */
  readonly colour?: string;
  /** Its customer, or we on their word, put it live: until then its name is not served. */
  readonly approved?: true;
}

/** The kinds setup offers: software and creators already have a website. */
export const HOMEPAGE_KINDS = ["local-service", "shop", "hospitality", "professional-services"] as const satisfies readonly BusinessKind[];

const record = (value: unknown): Record<string, unknown> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

/** `sites.market`'s own member, read defensively; `null` for a business with a website. */
export function homepageOf(market: unknown): Homepage | null {
  const held = record(record(market)?.homepage);
  if (held === null) return null;
  return {
    ...(isBusinessKind(held.kind) ? { kind: held.kind } : {}),
    ...(typeof held.colour === "string" && /^#[0-9a-f]{6}$/i.test(held.colour) ? { colour: held.colour } : {}),
    ...(held.approved === true ? { approved: true } : {}),
  };
}

/** Whether a host is a bare name, which only a homepage has: an article host always has a label before its domain. */
export const isBareName = (host: string): boolean => host.split(".").length === 2;
