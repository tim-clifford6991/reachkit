// SPEC §7 — the number in the note on how a published page was made, read off its row; the sentences are `./made.ts`'s.
// It imports only the host reading because the middleware reaches the hosted store, which reads these, and no copy or renderer may join that graph.
import { hostOf } from "@/lib/host";

export interface MadeCounts {
  /** Facts the page states or links that were read from the site itself. */
  facts: number;
}

/** Whether `url` is an address on `domain` or on a host under it. */
function onSite(url: unknown, domain: string): boolean {
  if (typeof url !== "string") return false;
  const host = hostOf(url);
  const site = hostOf(domain);
  return host === site || host.endsWith(`.${site}`);
}

/** The note's number off `drafts.meta`, or `null` where the row has no fact from the site, so the page says nothing. */
export function madeCounts(meta: Readonly<Record<string, unknown>> | null, domain: string): MadeCounts | null {
  const used = meta?.factsUsed;
  if (!Array.isArray(used)) return null;
  const facts = used.filter(
    (fact) => typeof fact === "object" && fact !== null && onSite((fact as { url?: unknown }).url, domain)
  ).length;
  return facts === 0 ? null : { facts };
}
