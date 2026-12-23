// The re-score's facts of stored reads, kept in `fetch_facts` at one facts version: read for the ids asked; where none exists at that version,
// the payload is downloaded once, its facts derived (`page-facts.ts`) and kept. A read whose html was pruned keeps the facts it had at any version. Each id is asked once per run.
import type { dbAdmin, TablesInsert } from "@/lib/db";
import { offline } from "@/lib/egress/offline";
import { holdsHtml } from "@/lib/measure/own-fetch";
import { onceById } from "./own-reads";
import { pageFactsOf, type PageFacts } from "./page-facts";

interface Read<T> {
  data: T | null;
  error: { message: string } | null;
}

export function checked<T>(result: Read<T>): T {
  if (result.error !== null) throw new Error(result.error.message);
  return result.data as T;
}

// Ids per `in` filter, so a long read history never outgrows a request's address.
const IDS = 100;

/** The loader one run shares. `version` null keeps nothing: every read's
 *  facts come from its payload. `got` counts what a request downloaded,
 *  `refresh` set where it was payloads. */
export function factsLoader(client: () => Promise<ReturnType<typeof dbAdmin>>, version: string | null, got: <T>(result: Read<T>, refresh?: boolean) => T) {
  const batch = async (ids: readonly string[]): Promise<Map<string, PageFacts>> => {
    const db = await client();
    const out = new Map<string, PageFacts>();
    const older = new Map<string, PageFacts>();
    if (version !== null) {
      const kept = got(await db.from("fetch_facts").select("fetch_id, facts_version, facts").in("fetch_id", ids));
      for (const row of kept ?? []) (row.facts_version === version ? out : older).set(row.fetch_id, row.facts as unknown as PageFacts);
    }
    const missing = ids.filter((id) => !out.has(id));
    if (missing.length === 0) return out;
    const rows = got(await db.from("fetches").select("id, scan_id, cache_key, payload").in("id", missing), true) ?? [];
    const at = new Date().toISOString();
    const pruned = (r: { id: string; payload: unknown }) => older.has(r.id) && !holdsHtml(r.payload);
    for (const r of rows) if (pruned(r)) out.set(r.id, older.get(r.id)!);
    const derived = offline("scan/rescore", "A page's facts are read from its stored payload.", () =>
      rows.filter((r) => !pruned(r)).map((r) => ({ fetch_id: r.id, scan_id: r.scan_id, facts_version: version, facts: pageFactsOf(r.cache_key, r.payload), computed_at: at }))
    );
    for (const row of derived) out.set(row.fetch_id, row.facts);
    if (version !== null && derived.length > 0) checked(await db.from("fetch_facts").upsert(derived as unknown as TablesInsert<"fetch_facts">[], { onConflict: "fetch_id" }));
    return out;
  };
  return onceById<PageFacts>(async (all) => {
    const out = new Map<string, PageFacts>();
    for (let i = 0; i < all.length; i += IDS) for (const [id, facts] of await batch(all.slice(i, i + IDS))) out.set(id, facts);
    return out;
  });
}
