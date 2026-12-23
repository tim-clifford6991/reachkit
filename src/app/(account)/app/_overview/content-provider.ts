// SPEC §4 (owner, 2026-10-15, issue 1457) — the one read of the pages
// published, shared by Overview's Content tile and Plan's *Published* list.
//
// §9's live pages: published and not taken down — the predicate the hosted
// sitemap and Settings' count read. A read that fails is `null`, never an
// empty list: nothing read is not nothing published.
import { cache } from "react";
import { now } from "@/lib/config/now";
import { requireSetUpAccount } from "../_session/account";
import type { PublishedRead } from "@/lib/measure/published";

/** The signed-in account's pages: Overview's read. */
export const readPublished = cache(async function readPublished(): Promise<PublishedRead> {
  const account = await requireSetUpAccount();
  return readPublishedFor(account.siteId);
});

/** One site's pages — the read
 *  Plan makes through its own site seam (`../calendar/provider.ts`). */
export const readPublishedFor = cache(async function readPublishedFor(siteId: string): Promise<PublishedRead> {
  // Imported at the call: `published-store.ts` resolves `@/lib/db`, which
  // parses the deployment's own bindings at module load.
  const { readPublishedPages } = await import("@/lib/measure/published-store");
  const at = now();
  return { pages: await readPublishedPages(siteId, at), now: at };
});
