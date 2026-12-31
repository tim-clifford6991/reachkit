// The stored sets: one row per site and changed fact, claimed before any page is corrected, with each page's outcome.
import { dbAdmin } from "@/lib/db";
import { isWritingStop } from "@/lib/publish/record/needs-you";
import { FACT_CHANGE_SPANS_KEPT, FACT_CHANGE_TRIES } from "@/lib/config/constants";
import type { PageOutcome, Span } from "./correct";
import { daysNear } from "@/lib/generate/pipeline/dated";
import { addDays, DAY_MS } from "@/lib/scan/weekly/week";
import { opsEvents, replaceOpsEvent } from "@/lib/ops/events";
import { endingKey, type CitedFact, type Compared, type FactChange, type Judged } from "./detect";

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

/** A page's row in a set after one more try. */
export function pageRow(at: { url: string; scanId: string; key: string }, outcome: PageOutcome & { live?: string }, before: SetPage | undefined): SetPage {
  const { spans, ...rest } = outcome, own = (spans ?? []).filter((span) => span.set === at.key);
  return { url: at.url, ...rest, cents: (before?.cents ?? 0) + outcome.cents, tries: (before?.tries ?? 0) + (outcome.draftId === null ? 0 : 1), scan: at.scanId, ...(spans === undefined ? {} : { spans: (own.length > 0 ? own : spans).slice(0, FACT_CHANGE_SPANS_KEPT) }) };
}

/** Whether a page has had its tries: a pass, named here, tries a page once, and a day's step between passes takes the next try. */
export const spentOn = (page: SetPage | undefined, scanId?: string): boolean => page?.draftId != null && page.outcome.startsWith("left:") && (page.tries >= FACT_CHANGE_TRIES || page.scan === scanId);

/** The pages left because they are the customer's, as `holdOf` names them: each listed as still stating the old fact. */
export const LEFT_THEIRS = ["left:edited", "left:stopped", "left:taken_down"];

/** A page left because the site does not say which price follows its old one, once the owner has been told. */
export const LEFT_UNCLEAR = "left:unclear";

/** Who set a version aside, by its last move; `undefined` where it was not. The customer's stop and ReachKit's own drop leave its page under one outcome. */
export const setAsideBy = (version: { state: string; transitions: unknown } | undefined): unknown =>
  version?.state === "skipped" && Array.isArray(version.transitions) ? (version.transitions.at(-1) as { actor?: { kind?: unknown } } | undefined)?.actor?.kind : undefined;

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

/** How many live pages a pass has corrected for a competitor's changed value, in all its rounds. */
export async function rivalPagesCorrected(siteId: string, scanId: string): Promise<number> {
  const { data, error } = await dbAdmin().from("fact_changes").select("pages").eq("site_id", siteId).eq("kind", "rival").neq("now", "");
  if (error) throw new Error(`fact-changes: could not count the pass's competitor corrections: ${error.message}`);
  return new Set((data ?? []).flatMap((row) => (Array.isArray(row.pages) ? (row.pages as unknown as SetPage[]) : []).filter((page) => page.scan === scanId && page.outcome === "corrected").map((page) => page.url))).size;
}

/** The site's stored price sets read since `since`, each with its pages. */
export async function priceSets(siteId: string, since = new Date(0)): Promise<(FactChange & { scan: string; pages: SetPage[] })[]> {
  const { data, error } = await dbAdmin().from("fact_changes").select("set_key, unit, old, was, now, source_url, read_at, scan_id, pages").eq("site_id", siteId).eq("kind", "price").gte("read_at", since.toISOString());
  if (error) throw new Error(`fact-changes: could not read the price sets: ${error.message}`);
  return (data ?? []).map((row) => ({ key: row.set_key, kind: "price" as const, unit: row.unit, old: row.old as string[], was: row.was, now: row.now, url: row.source_url, readAt: row.read_at, scan: row.scan_id, pages: Array.isArray(row.pages) ? (row.pages as unknown as SetPage[]) : [] }));
}

/** The prices the site's pages gave a last day for, each with that day, read since `since`. */
export async function datedPrices(siteId: string, since?: Date): Promise<(FactChange & { until: string; scan: string })[]> {
  return (await priceSets(siteId, since)).flatMap((set) => {
    // Its words give the last day or the day after, and its key says which.
    const until = daysNear(set.now, new Date(set.readAt)).flatMap((day) => [day, addDays(day, -1)]).find((day) => set.key === endingKey(siteId, { ...set, until: day }));
    return until === undefined ? [] : [{ ...set, until }];
  });
}

/** The prices this week's pass read as ending before the next one, until that next pass reads the site again. */
export const endingPrices = (siteId: string, now: Date) => datedPrices(siteId, new Date(now.getTime() - 8 * DAY_MS));

/** The business's own passages this site's live pages were written from, each with its page. One the customer already had a
 *  change of and kept (their edit, their stop) is not raised again; one ReachKit dropped itself is. */
export async function citedFacts(siteId: string): Promise<CitedFact[]> {
  const [{ data, error }, sets, skipped] = await Promise.all([
    dbAdmin().from("publications").select("drafts(factsUsed:meta->factsUsed)").eq("site_id", siteId).not("published_at", "is", null).is("unpublished_at", null),
    dbAdmin().from("fact_changes").select("was, pages").eq("site_id", siteId),
    dbAdmin().from("drafts").select("id, state, transitions").eq("site_id", siteId).eq("state", "skipped"),
  ]);
  if (error) throw new Error(`fact-changes: could not read what the pages cite: ${error.message}`);
  if (sets.error) throw new Error(`fact-changes: could not read the sets: ${sets.error.message}`);
  if (skipped.error) throw new Error(`fact-changes: could not read the versions set aside: ${skipped.error.message}`);
  const dropped = new Set((skipped.data ?? []).filter((version) => setAsideBy(version) === "system").map((version) => version.id));
  const kept = (sets.data ?? []).filter((row) => Array.isArray(row.pages) && (row.pages as unknown as SetPage[]).some((page) => LEFT_THEIRS.includes(page.outcome) && !dropped.has(page.draftId ?? ""))).map((row) => row.was);
  const facts = ((data ?? []) as unknown as { drafts: { factsUsed?: unknown } | null }[]).flatMap((row) => (Array.isArray(row.drafts?.factsUsed) ? (row.drafts.factsUsed as { passage?: unknown; url?: unknown }[]) : []));
  return facts.flatMap((fact) => (typeof fact?.passage === "string" && typeof fact.url === "string" && !kept.some((was) => was.includes(fact.passage as string)) ? [{ passage: fact.passage, url: fact.url }] : []));
}

/** The changed-fact calls this pass has bought, in every round and retry of its step. */
export async function callsBought(scanId: string): Promise<number> {
  const { data, error } = await dbAdmin().from("fetches").select("id").eq("scan_id", scanId).eq("source", "generate.fact_change");
  if (error) throw new Error(`fact-changes: could not count the pass's calls: ${error.message}`);
  return (data ?? []).length;
}

/** How far the site's last pass before this one judged; `null` where none has said. */
export async function lastJudged(siteId: string, scanId: string): Promise<Judged | null> {
  const read = (await opsEvents("facts_judged", { siteId, notCode: scanId }, { newest: true, limit: 1 }))[0]?.read;
  return read?.at === undefined ? null : { at: read.at, left: read.left ?? {} };
}

/** Records how far this pass judged. A page not judged stays where the last pass left it, or at the read it was compared from where none
 *  has said; one that failed also keeps when it was asked, so it waits behind the pages not asked since. */
export async function storeJudged(siteId: string, scanId: string, a: { last: readonly Compared[]; stands: Judged | null; unjudged: readonly string[]; failed: readonly string[] }): Promise<void> {
  if (a.last.length === 0) return;
  const at = new Date(Math.max(...a.last.map((page) => page.after.at.getTime()))).toISOString();
  const left = Object.fromEntries(a.unjudged.map((url) => {
    const held = a.stands?.left[url], from = Math.min(...a.last.filter((page) => page.after.url === url).map((page) => page.before.at.getTime()));
    const asked = a.failed.includes(url) ? at : held?.asked;
    return [url, { to: held?.to ?? a.stands?.at ?? new Date(from).toISOString(), ...(asked === undefined ? {} : { asked }) }];
  }));
  await replaceOpsEvent("facts_judged", siteId, scanId, { at, left });
}

/** `scanId` moves a Settings set, stored between passes, to the pass that first tries it. */
export async function storePages(siteId: string, key: string, pages: readonly SetPage[], appliedAt: Date | null, scanId?: string): Promise<void> {
  const { error } = await dbAdmin().from("fact_changes").update({ pages: JSON.parse(JSON.stringify(pages)), ...(appliedAt === null ? {} : { applied_at: appliedAt.toISOString() }), ...(scanId === undefined ? {} : { scan_id: scanId }) }).eq("site_id", siteId).eq("set_key", key);
  if (error) throw new Error(`fact-changes: could not store a set's pages: ${error.message}`);
}

/** The sets a version at this page's topic already holds, in any state but set aside by the system (a stopped one is the customer's no),
 *  those whose version the customer stopped, the sets of one still on its way out, and whether there is one: a set raised again under a new key never makes a second one. */
export async function setsHeld(siteId: string, opportunityId: string): Promise<{ keys: Set<string>; stopped: Set<string>; waiting: Set<string>; open: boolean }> {
  const { data, error } = await dbAdmin().from("drafts").select("state, transitions, correction:meta->correction").eq("site_id", siteId).eq("opportunity_id", opportunityId);
  if (error) throw new Error(`fact-changes: could not read the page's versions: ${error.message}`);
  const held = new Set<string>(), stopped = new Set<string>(), waiting = new Set<string>();
  let open = false;
  for (const row of (data ?? []) as unknown as { state: string; transitions: unknown; correction: { sets?: unknown } | null }[]) {
    const sets: unknown = row.correction?.sets;
    if (row.state === "needs_attention" || (Array.isArray(row.transitions) && isWritingStop(row.transitions.at(-1))) || !Array.isArray(sets)) continue;
    const theirs = setAsideBy(row) === "customer";
    const out = ["generating", "in_review", "approved", "publishing"].includes(row.state);
    for (const key of sets as string[]) for (const into of [held, ...(theirs ? [stopped] : []), ...(out ? [waiting] : [])]) into.add(key);
    open ||= out;
  }
  return { keys: held, stopped, waiting, open };
}
