// The public report's and the /scans listing's cache tags, and the one call every writer of them makes after its write.
// Named here because the writers are in `src/lib/`, which may not import `src/app/` (ARCHITECTURE rule 6).
// `{ expire: 0 }`, as the hosted surface clears: a removed or rewritten report is never served stale.
import { revalidateTag } from "next/cache";

export const tags = Object.freeze({
  /** One domain's report page and its share image. */
  report: (domain: string): string => `report:${domain}`,
  /** The /scans listing, which any report's change may reorder or empty. */
  gallery: "gallery",
});

/** Clears each domain's report and the listing once. Never throws: outside a request there is no cache to reach, and a
 *  stored report must not read as failed because of it. */
export function invalidateReport(domains: string | readonly string[]): void {
  const each = [...new Set(typeof domains === "string" ? [domains] : domains)];
  let outcome: "cleared" | "no_scope" = "cleared";
  for (const tag of [...each.map(tags.report), tags.gallery]) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      outcome = "no_scope";
    }
  }
  console.log(JSON.stringify({ event: "report_cache", outcome, domains: each.length }));
}
