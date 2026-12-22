// SPEC §7 (2026-09-20, #928) — "Known content", as the rest of the product
// reaches it.
//
// One façade over the four parts: the index's rows (`store.ts`), what the
// two sources say (`refresh.ts`), how close two topics are
// (`similarity.ts`) and whether one is already covered (`match.ts`).
//
// **Every import below the façade is made at the call.** The store reaches
// `@/lib/db`, which parses environment bindings the moment it is evaluated, and the derivation and
// the screens that read this index must not need it to be reachable in
// order to be rendered or tested.
import type { InventoryRow } from "@/lib/site-profile/types";
import type { KnownPage } from "./types";
import type { KnownRefresh } from "./refresh";

export { type KnownMatch, type KnownPage, type KnownSource } from "./types";
export { type KnownRefresh } from "./refresh";
export { type LinkMap } from "./link-map";

/** The site's whole index. */
export async function knownContentFor(siteId: string): Promise<KnownPage[]> {
  const { readKnownContent } = await import("./store");
  return readKnownContent(siteId);
}

/** The rows worth scoring against one planned topic — the database's own
 *  narrowing (full text, then trigram). */
export async function knownContentNear(a: { siteId: string; query: string }): Promise<KnownPage[]> {
  const { nearKnownContent } = await import("./store");
  return nearKnownContent(a);
}

/**
 * Re-reads both sources and writes what they say, every Monday before the pass
 * derives (SPEC §7). Never throws — a source that could not be read leaves
 * that source's rows as they were.
 */
export async function refreshKnownContentFor(a: { siteId: string; inventory: readonly InventoryRow[] }): Promise<KnownRefresh> {
  const { refreshKnownContent } = await import("./refresh");
  return refreshKnownContent(a);
}
