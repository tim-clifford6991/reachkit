// The stored sets: one row per site and changed fact, claimed before any page is corrected, with each page's outcome.
import { dbAdmin, type Json } from "@/lib/db";
import { isWritingStop } from "@/lib/publish/record/needs-you";
import { registrableDomain } from "@/lib/market/rivals/domains";
import type { Span } from "./correct";
import { daysNear } from "@/lib/generate/pipeline/dated";
import { addDays, DAY_MS } from "@/lib/scan/weekly/week";
import type { FactChange } from "./detect";
import type { CitedClaim, CitedPage, Reading } from "./rivals";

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
  /** When the customer pressed this set's own stop; absent where another change's stop took the page. */
  pressed?: string;
  /** The first places corrected, for the mail and the stop page. */
  spans?: readonly Span[];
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

/** Whether a set's source is another company's page, never the site's own or Settings. */
export const isTheirs = (source: string, domain: string): boolean => !source.startsWith("/") && registrableDomain(source) !== registrableDomain(domain);

/** The prices this week's pass read as ending before the next one, each with its last day, until that next pass reads the site again. */
export async function endingPrices(siteId: string, domain: string, now: Date): Promise<FactChange[]> {
  const { data, error } = await dbAdmin().from("fact_changes").select("set_key, unit, old, was, now, source_url, read_at").eq("site_id", siteId).eq("kind", "price").gte("read_at", new Date(now.getTime() - 8 * DAY_MS).toISOString());
  if (error) throw new Error(`fact-changes: could not read the ending prices: ${error.message}`);
  return (data ?? []).filter((row) => !isTheirs(row.source_url, domain)).flatMap((row): FactChange[] => {
    const read = row.read_at.slice(0, 10), until = daysNear(row.now, new Date(row.read_at)).find((day) => day >= read && day <= addDays(read, 8));
    return until === undefined ? [] : [{ key: row.set_key, kind: "price", unit: row.unit, old: row.old as string[], was: row.was, now: row.now, url: row.source_url, readAt: row.read_at, until }];
  });
}

/** The business's own passages this site's live pages were written from. */
export async function citedPassages(siteId: string): Promise<string[]> {
  const { data, error } = await dbAdmin().from("publications").select("drafts(factsUsed:meta->factsUsed)").eq("site_id", siteId).not("published_at", "is", null).is("unpublished_at", null);
  if (error) throw new Error(`fact-changes: could not read what the pages cite: ${error.message}`);
  const facts = ((data ?? []) as unknown as { drafts: { factsUsed?: unknown } | null }[]).flatMap((row) => (Array.isArray(row.drafts?.factsUsed) ? (row.drafts.factsUsed as { passage?: unknown }[]) : []));
  return [...new Set(facts.flatMap((fact) => (typeof fact?.passage === "string" ? [fact.passage] : [])))];
}

/** What each live page's served version took from a rival's own page, and the first readings it holds. */
export async function citedRivals(siteId: string): Promise<CitedPage[]> {
  const { data, error } = await dbAdmin().from("publications").select("live_url, drafts(id, claims:meta->pack->claims, kept:meta->marketFacts, seen:meta->rivalReadings)").eq("site_id", siteId).not("published_at", "is", null).is("unpublished_at", null).order("published_at", { ascending: false });
  if (error) throw new Error(`fact-changes: could not read what the pages cite of rivals: ${error.message}`);
  type Row = { live_url: string | null; drafts: { id: string; claims?: unknown; kept?: unknown; seen?: unknown } | null };
  const served = new Map<string | null, Row["drafts"]>();
  for (const row of (data ?? []) as unknown as Row[]) if (!served.has(row.live_url)) served.set(row.live_url, row.drafts);
  return [...served.values()].flatMap((draft) => {
    const claims = ((Array.isArray(draft?.claims) ? draft.claims : Array.isArray(draft?.kept) ? draft.kept : []) as Partial<CitedClaim>[]).flatMap((claim) =>
      typeof claim?.product === "string" && typeof claim.passage === "string" && typeof claim.readAt === "string" && URL.canParse(claim.url ?? "") ? [{ url: claim.url!, passage: claim.passage, readAt: claim.readAt, product: claim.product, plan: claim.plan || null }] : []
    );
    return draft === null || claims.length === 0 ? [] : [{ draftId: draft.id, claims, seen: Array.isArray(draft.seen) ? (draft.seen as Reading[]) : [] }];
  });
}

/** Keeps a page's first readings beside the facts it was written from; the row is read again just before, and only this key changes. */
export async function keepReadings(draftId: string, seen: readonly Reading[]): Promise<void> {
  const { data, error } = await dbAdmin().from("drafts").select("meta").eq("id", draftId).single();
  if (error) throw new Error(`fact-changes: could not read a page's readings: ${error.message}`);
  const written = await dbAdmin().from("drafts").update({ meta: { ...(data.meta as Record<string, Json> | null), rivalReadings: seen as unknown as Json } }).eq("id", draftId);
  if (written.error) throw new Error(`fact-changes: could not keep a page's readings: ${written.error.message}`);
}

/** `scanId` moves a Settings set, stored between passes, to the pass that first tries it. */
export async function storePages(siteId: string, key: string, pages: readonly SetPage[], appliedAt: Date | null, scanId?: string): Promise<void> {
  const { error } = await dbAdmin().from("fact_changes").update({ pages: JSON.parse(JSON.stringify(pages)), ...(appliedAt === null ? {} : { applied_at: appliedAt.toISOString() }), ...(scanId === undefined ? {} : { scan_id: scanId }) }).eq("site_id", siteId).eq("set_key", key);
  if (error) throw new Error(`fact-changes: could not store a set's pages: ${error.message}`);
}

/** The sets a version at this page's topic already holds, in any state but set aside by the system (a stopped one is the customer's no),
 *  and whether such a version is still on its way out: a set raised again under a new key never makes a second one. */
export async function setsHeld(siteId: string, opportunityId: string): Promise<{ keys: Set<string>; open: boolean }> {
  const { data, error } = await dbAdmin().from("drafts").select("state, transitions, correction:meta->correction").eq("site_id", siteId).eq("opportunity_id", opportunityId);
  if (error) throw new Error(`fact-changes: could not read the page's versions: ${error.message}`);
  const held = new Set<string>();
  let open = false;
  for (const row of (data ?? []) as unknown as { state: string; transitions: unknown; correction: { sets?: unknown } | null }[]) {
    const sets: unknown = row.correction?.sets;
    if (row.state === "needs_attention" || (Array.isArray(row.transitions) && isWritingStop(row.transitions.at(-1))) || !Array.isArray(sets)) continue;
    for (const key of sets) if (typeof key === "string") held.add(key);
    open ||= ["generating", "in_review", "approved", "publishing"].includes(row.state);
  }
  return { keys: held, open };
}
