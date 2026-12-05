// SPEC §7 *Refreshes of our own pages* (owner ruling 2, 2026-12-04): a corrected page whose title, H1 or table stated
// the changed figure is rewritten around the new one, beside the seven days and never in place of one. At most one a
// site-local week and one a set, written by the update writer inside the date's one draft cap, after its own page.
import { CAPS } from "@/lib/config/constants";
import { DAY_PAGE_C, dayOpensAt, openDayCost } from "@/lib/generate/cost";
import { generateStore } from "@/lib/generate/store";
import { claimForDraft, opportunityById } from "@/lib/opportunities";
import { pastRefreshFloor } from "@/lib/opportunities/derive/known";
import { persist } from "@/lib/opportunities/derive/persist";
import { addressKey, refreshOfPage, stoppedRefreshes } from "@/lib/opportunities/refresh";
import { opportunityStore } from "@/lib/opportunities/store";
import { weekStartFor, weekStartInstant } from "@/lib/scan/weekly/week";
import { appliedSets, storePages, type SetPage } from "./store";

/** The week's one rewrite, if a page is due and the date has room: never throws, so the day it follows stands. */
export async function rewriteChangedFact(a: { siteId: string; hour: Date; now: Date }): Promise<string> {
  try {
    const store = generateStore();
    const [site, report] = await Promise.all([store.siteFacts(a.siteId), store.latestReport(a.siteId)]);
    if (site === null || report === null) return "no_site";
    const sets = await appliedSets(a.siteId);
    // A write is stamped on its page before any spend, so a retried or second tick this week finds it and buys nothing.
    const zone = site.timeZone ?? "UTC", since = weekStartInstant({ weekStart: weekStartFor({ at: a.now, zone }), zone }).toISOString();
    if (sets.some((set) => set.pages.some((page) => (page.rewroteAt ?? "") >= since))) return "this_week";
    // Room is a whole attempt: the date's context holds one page below its cap, so less left than that waits, unclaimed.
    const opened = await dayOpensAt(a.siteId, a.hour);
    if (opened === null || opened >= CAPS.DRAFT_C - DAY_PAGE_C) return "no_room";
    const [own, stopped] = await Promise.all([opportunityStore().refreshPages(a.siteId), stoppedRefreshes(a.siteId)]);
    const ranked = [];
    // One a set: a set any of whose pages was taken by the lane, or planned by Monday, is not offered again.
    for (const set of sets.filter((one) => one.pages.every((page) => page.rewrite === undefined))) {
      for (const page of set.pages) {
        const live = own.find((each) => addressKey(each.url) === addressKey(page.url));
        if (page.about === undefined) continue;
        if (live === undefined || live.edited === true || live.takenDown === true || stopped.has(addressKey(page.url))) {
          // A row this lane claimed for a page that is no longer its to rewrite is closed, never left queued without a draft.
          if (page.row !== undefined && (await opportunityStore().byId(page.row))?.status === "queued") await opportunityStore().markDone(page.row);
          continue;
        }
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
    const mark = (patch: Partial<SetPage>) => (Object.assign(pick.page, patch), storePages(a.siteId, pick.set.key, pick.set.pages, null));
    // Its own refresh row, kept on the page so a later tick writes from it; a row already open there is Monday's.
    const id = pick.page.row ?? (await persist({ candidates: [{ ...refreshOfPage(pick.live, "newer_fact", a.now), title: pick.live.title || null }] })).created[0]?.id;
    if (id === undefined) return (await mark({ rewrite: "planned" }), "planned");
    await mark({ row: id });
    if (!(await claimForDraft(id)).save) return "stopped";
    const opportunity = await opportunityById(id);
    if (opportunity === null) return "no_row";
    const { COLLECT, askDayResearch } = await import("@/lib/generate/research-queue");
    if ((await askDayResearch({ siteId: a.siteId, opportunityId: id, writeAs: opportunity.writeAs, now: a.now, since: a.hour, waitMs: COLLECT.askMs })) > 0) return "research_pending";
    await mark({ rewroteAt: a.now.toISOString() });
    const { writeFallback } = await import("@/lib/generate");
    // The date's one draft context, after its own page: the lane spends only what the date left.
    const { outcome, spent } = await openDayCost({ scanId: report.scanId, siteId: a.siteId, since: a.hour }, async (cost) => {
      const before = cost.spentCents();
      const outcome = await writeFallback({ siteId: a.siteId, site, report, opportunity, publishDate: null }, a.now, cost);
      return { outcome, spent: cost.spentCents() > before };
    });
    const draftId = outcome.ok ? outcome.draftId : "draftId" in outcome ? outcome.draftId : null;
    // Nothing bought is no write: the day had no room, and the page waits for a later tick, silently.
    if (draftId === null && !spent) return (await mark({ rewroteAt: undefined }), "no_room");
    await mark({ rewrite: draftId ?? "unwritten" });
    if (draftId !== null) {
      const row = await store.draftById(draftId);
      await store.patchDraft(draftId, { meta: { ...((row?.meta ?? {}) as object), factRewrite: { set: pick.set.key, from: pick.from, now: pick.set.now } } });
      const [{ addsOverLive }, { enterReview }] = await Promise.all([import("@/lib/generate/day-refresh"), import("@/lib/publish/attempt/window")]);
      if (outcome.ok && (await addsOverLive(draftId, { ok: true, since: a.hour, marks: {} })) && (await enterReview({ draftId, at: a.now })).kind === "entered") return "in_review";
    }
    // A rewrite that did not pass leaves its row done, so no week plans it again.
    await opportunityStore().markDone(id);
    return "not_passed";
  } catch (error) {
    console.warn(JSON.stringify({ event: "fact_rewrite_failed", siteId: a.siteId, error: error instanceof Error ? error.message : String(error) }));
    return "error";
  }
}
