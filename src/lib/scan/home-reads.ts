// The stored reads of a site's home page a stored scan is scored with.
import type { PageFacts } from "./page-facts";

/** A stored read of a site's home page (`fetches`), as its facts. */
export interface StoredRead {
  source: "egress.safeFetch" | "on_page/instant_pages";
  created_at: string;
  facts: PageFacts;
}

function readAt(read: StoredRead): number {
  const at: unknown = read.facts.readAt;
  return typeof at === "string" ? Date.parse(at) : Number.NaN;
}

/** The home read a report's on-page facts came from: the newest read at or
 *  before `onPageAt`. */
export function homeOf(onPageAt: number, reads: readonly StoredRead[]): { created_at: string; facts: PageFacts } | null {
  let best: StoredRead | null = null;
  for (const read of reads) {
    if (read.source !== "egress.safeFetch" || !(readAt(read) <= onPageAt)) continue;
    if (best === null || readAt(read) > readAt(best)) best = read;
  }
  return best === null ? null : { created_at: best.created_at, facts: best.facts };
}
