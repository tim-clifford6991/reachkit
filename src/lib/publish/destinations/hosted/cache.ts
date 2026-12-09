// BUILD §9 — the hosted edge's cache tags and the one call that clears them: every answer on a customer's host is cached
// (`src/app/(hosted)/hosted-live/[host]/[hour]/[slug]`), so every writer that changes what an address answers clears it.
// Tags go on with `unstable_cache` because the page reads through Supabase, not `fetch`, and `cacheTag` needs the
// app-wide `cacheComponents` switch; its value is `null`, it is called for the tags.
// `{ expire: 0 }`, never the deprecated one-argument form nor `"max"`: stale content is never served after a takedown.
import { revalidateTag, unstable_cache } from "next/cache";

/** The tags the hosted surface reads under, named here because their callers are in `src/lib/`, which may not
 *  import `src/app/` (ARCHITECTURE rule 6). */
export const tags = Object.freeze({
  /** Everything served for one site: its pages and its sitemap. */
  site: (siteId: string): string => `hosted:site:${siteId}`,
  /** One published page. */
  page: (publicationId: string): string => `hosted:page:${publicationId}`,
  host: (host: string): string => `hosted:host:${host}`,
  /** ReachKit's own articles, as the public footer and landing list them: any publish or takedown may be one of them. */
  ownArticles: "hosted:own-articles",
});

type Scope = { host?: string | null | undefined; siteId?: string | undefined; publicationId?: string | null | undefined };
const tagsOf = (a: Scope): string[] => [a.host && tags.host(a.host), a.siteId && tags.site(a.siteId), a.publicationId && tags.page(a.publicationId)].filter((tag): tag is string => Boolean(tag));

/** Puts one answer's tags on the render that awaits this, so `invalidateHosted` clears it. */
export async function taggedForHosted(a: Scope): Promise<void> {
  await unstable_cache(async () => null, ["hosted-tags", ...tagsOf(a)], { tags: tagsOf(a) })();
}

/** Clears what the edge holds for a site, a page or a host. Never throws, so a delivered publish never reads as failed;
 *  a clear outside a request scope (a render, a script) is logged for a person: that copy waits out its hour. */
export function invalidateHosted(a: Scope): void {
  let outcome: "cleared" | "no_scope" = "cleared";
  for (const tag of [...tagsOf(a), tags.ownArticles]) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      outcome = "no_scope";
    }
  }
  console[outcome === "cleared" ? "log" : "error"](JSON.stringify({ event: "hosted_cache", outcome, ...(outcome === "cleared" ? {} : { needsPerson: true }) }));
}
