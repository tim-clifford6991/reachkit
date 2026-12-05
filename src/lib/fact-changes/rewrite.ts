// SPEC §7 *Refreshes of our own pages* (owner ruling 2, 2026-12-04): a corrected page whose title, H1 or table stated
// the changed figure is rewritten around the new one, beside the seven days and never in place of one. At most one a
// site-local week and one a set, written by the update writer inside the date's one draft cap, after its own page.
import { dbAdmin } from "@/lib/db";
import { generateStore } from "@/lib/generate/store";
import { claimForDraft, opportunityById } from "@/lib/opportunities";
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import { persist } from "@/lib/opportunities/derive/persist";
import { addressKey, refreshOfPage, stoppedRefreshes } from "@/lib/opportunities/refresh";
import { opportunityStore } from "@/lib/opportunities/store";
import { weekStartFor, weekStartInstant } from "@/lib/scan/weekly/week";
import { appliedSets, storePages } from "./store";

/** Whether the site already holds a rewrite made since its week began: the lane's one a week, and a retry's guard. */
async function rewroteThisWeek(siteId: string, zone: string, at: Date): Promise<boolean> {
  const since = weekStartInstant({ weekStart: weekStartFor({ at, zone }), zone });
  const { data, error } = await dbAdmin().from("drafts").select("id, rewrite:meta->factRewrite").eq("site_id", siteId).gte("created_at", since.toISOString());
  if (error) throw new Error(`fact-changes: could not read the week's rewrites: ${error.message}`);
  return (data ?? []).some((row) => (row as { rewrite?: unknown }).rewrite != null);
}

/** The refresh row this lane holds at the address with no version yet (a retried step's), else why the page waits. */
async function heldRow(siteId: string, url: string): Promise<string | "planned" | null> {
  const { data } = await dbAdmin().from("opportunities").select("id, status").eq("site_id", siteId).eq("type", "refresh_page").eq("target_ref", url).in("status", ["open", "queued"]);
  const row = (data ?? [])[0];
  if (row === undefined) return null;
  if (row.status === "open") return "planned";
  const { data: drafts } = await dbAdmin().from("drafts").select("id").eq("opportunity_id", row.id).limit(1);
  return (drafts ?? []).length === 0 ? row.id : null;
}

/** The week's one rewrite, if a page is due and the date has room: never throws, so the day it follows stands. */
export async function rewriteChangedFact(a: { siteId: string; hour: Date; now: Date }): Promise<string> {
  try {
    const store = generateStore();
    const [site, report] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId)]);
    if (site === null || report === null) return "no_site";
    if (await rewroteThisWeek(a.siteId, site.timeZone ?? "UTC", a.now)) return "this_week";
    const sets = (await appliedSets(a.siteId)).filter((set) => set.pages.some((page) => page.about !== undefined && page.rewrite === undefined));
    if (sets.length === 0) return "none";
    const [own, stopped] = await Promise.all([opportunityStore().refreshPages(a.siteId), stoppedRefreshes(a.siteId)]);
    const ranked = [];
    for (const set of sets) {
      for (const page of set.pages) {
        const live = own.find((each) => addressKey(each.url) === addressKey(page.url));
        if (page.about === undefined || page.rewrite !== undefined || live === undefined || live.edited === true || live.takenDown === true || stopped.has(addressKey(page.url))) continue;
        const version = await store.liveVersionAt(a.siteId, page.url);
        const meta = (version?.draft.meta ?? {}) as { correction?: { sets?: unknown }; datedAs?: unknown };
        // Only once its correction is live, and past §6's floor from the date the page carries.
        if (version === null || !Array.isArray(meta.correction?.sets) || !meta.correction.sets.includes(set.key)) continue;
        if (!pastRefreshFloor(new Date(typeof meta.datedAs === "string" ? meta.datedAs : version.publishedAt), a.now)) continue;
        // Search Console's 28 days times the mentions; a page not measured ranks on its mentions, and one measured at 0 is left corrected.
        const shown = live.shown?.impressions;
        if (shown !== 0) ranked.push({ set, page, live, from: version.draft.id, rank: (shown ?? 1) * page.about });
      }
    }
    const pick = ranked.sort((x, y) => y.rank - x.rank)[0];
    if (pick === undefined) return "none";
    const done = async (rewrite: string) => storePages(a.siteId, pick.set.key, pick.set.pages.map((page) => (page.url === pick.page.url ? { ...page, rewrite } : page)), null);
    const { created } = await persist({ candidates: [{ ...refreshOfPage(pick.live, "newer_fact", a.now), title: pick.live.title || null }] });
    const id = created[0]?.id ?? (await heldRow(a.siteId, pick.live.url));
    if (id === null || id === "planned") return (await done("planned"), "planned");
    if (!(await claimForDraft(id)).save) return "stopped";
    const opportunity = await opportunityById(id);
    if (opportunity === null) return "no_row";
    const { COLLECT, askDayResearch } = await import("@/lib/generate/research-queue");
    if ((await askDayResearch({ siteId: a.siteId, opportunityId: id, writeAs: opportunity.writeAs, now: a.now, since: a.hour, waitMs: COLLECT.askMs })) > 0) return "research_pending";
    const { writeFallback } = await import("@/lib/generate");
    const outcome = await writeFallback({ siteId: a.siteId, site, report, opportunity, publishDate: null }, a.now, undefined, a.hour);
    const draftId = outcome.ok ? outcome.draftId : "draftId" in outcome ? outcome.draftId : null;
    // No row is no spend: the day had no room, and the pick waits for a later tick.
    if (draftId === null) return "no_room";
    const row = await store.draftById(draftId);
    await store.patchDraft(draftId, { meta: { ...((row?.meta ?? {}) as object), factRewrite: { set: pick.set.key, from: pick.from, now: pick.set.now } } });
    await done(draftId);
    const { addsOverLive } = await import("@/lib/generate/day-refresh");
    const { enterReview } = await import("@/lib/publish/attempt/window");
    if (outcome.ok && (await addsOverLive(draftId, { ok: true, since: a.hour, marks: {} })) && (await enterReview({ draftId, at: a.now })).kind === "entered") return "in_review";
    // A rewrite that did not pass leaves its row done, so no week plans it again.
    await opportunityStore().markDone(id);
    return "not_passed";
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_rewrite_failed", siteId: a.siteId, error: error instanceof Error ? error.message : String(error) }));
    return "error";
  }
}
