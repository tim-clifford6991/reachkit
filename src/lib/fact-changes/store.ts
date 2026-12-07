// The stored sets: one row per site and changed fact, claimed before any page is corrected, with each page's outcome.
import { dbAdmin } from "@/lib/db";
import type { FactChange } from "./detect";

/** One page that states a set's old figure: the version that corrects it, or why it was left, and how often it was tried. */
export interface SetPage {
  url: string;
  draftId: string | null;
  outcome: string;
  cents: number;
  tries: number;
  /** The pass that last tried it: a page left is tried again only at a later pass. */
  scan: string;
  /** The live version a page left for the customer stands as, so the mail can link it. */
  live?: string;
  /** On a corrected page whose title, H1 or a table cell stated the old figure: the mentions corrected, its rank's weight. */
  about?: number;
  /** The version that rewrote the page around the new figure, `unwritten` where a paid write saved none, or `planned`
   *  where Monday's refresh holds the page; and when its write began, the lane's one a week. */
  rewrite?: string;
  rewroteAt?: string;
  /** The rewrite's own refresh row, once made. */
  row?: string;
}

/** The applied sets, newest first, with the sentence each now reads and its pages. */
export async function appliedSets(siteId: string): Promise<{ key: string; now: string; pages: SetPage[] }[]> {
  const { data, error } = await dbAdmin().from("fact_changes").select("set_key, now, pages, applied_at").eq("site_id", siteId).not("applied_at", "is", null).order("applied_at", { ascending: false });
  if (error) throw new Error(`fact-changes: could not read the applied sets: ${error.message}`);
  return (data ?? []).map((row) => ({ key: row.set_key, now: row.now, pages: Array.isArray(row.pages) ? (row.pages as unknown as SetPage[]) : [] }));
}

/** Claims each set once; a set already stored is left as it is. */
export async function claimSets(siteId: string, scanId: string, changes: readonly FactChange[]): Promise<void> {
  const rows = changes.map((change) => ({ site_id: siteId, set_key: change.key, kind: change.kind, unit: change.unit, old: change.old, was: change.was, now: change.now, source_url: change.url, read_at: change.readAt, scan_id: scanId }));
  const { error } = await dbAdmin().from("fact_changes").upsert(rows, { onConflict: "site_id,set_key", ignoreDuplicates: true });
  if (error) throw new Error(`fact-changes: could not claim the sets: ${error.message}`);
}

/** Each stored set's pages, by key. */
export async function setPages(siteId: string, keys: readonly string[]): Promise<Map<string, SetPage[]>> {
  const { data, error } = await dbAdmin().from("fact_changes").select("set_key, pages").eq("site_id", siteId).in("set_key", [...keys]);
  if (error) throw new Error(`fact-changes: could not read the sets: ${error.message}`);
  return new Map((data ?? []).map((row) => [row.set_key, Array.isArray(row.pages) ? (row.pages as unknown as SetPage[]) : []]));
}

export async function storePages(siteId: string, key: string, pages: readonly SetPage[], appliedAt: Date | null): Promise<void> {
  const { error } = await dbAdmin().from("fact_changes").update({ pages: JSON.parse(JSON.stringify(pages)), ...(appliedAt === null ? {} : { applied_at: appliedAt.toISOString() }) }).eq("site_id", siteId).eq("set_key", key);
  if (error) throw new Error(`fact-changes: could not store a set's pages: ${error.message}`);
}

/** The sets a version at this page's topic already holds, in any state but set aside (a stopped one is the customer's no),
 *  and whether such a version is still on its way out: a set raised again under a new key never makes a second one. */
export async function setsHeld(siteId: string, opportunityId: string): Promise<{ keys: Set<string>; open: boolean }> {
  const { data, error } = await dbAdmin().from("drafts").select("state, correction:meta->correction").eq("site_id", siteId).eq("opportunity_id", opportunityId);
  if (error) throw new Error(`fact-changes: could not read the page's versions: ${error.message}`);
  const held = new Set<string>();
  let open = false;
  for (const row of (data ?? []) as unknown as { state: string; correction: { sets?: unknown } | null }[]) {
    const sets: unknown = row.correction?.sets;
    if (row.state === "needs_attention" || !Array.isArray(sets)) continue;
    for (const key of sets) if (typeof key === "string") held.add(key);
    open ||= ["generating", "in_review", "approved", "publishing"].includes(row.state);
  }
  return { keys: held, open };
}
