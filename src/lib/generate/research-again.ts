// SPEC §7 *A live page changes in these ways only*: a live article whose research predates the present source rules
// (`SOURCE_RULES_FROM`) is researched and written again, once, on its own topic and at its own address. Only one Google
// does not hold and has not shown, so there is nothing to lose, the fewest sources first. A page still waiting to go live
// on such research is written again on its date (`waitsOnOldResearch`). Closed unless `RESEARCH_AGAIN_SITES` names the site.
import { env } from "@/lib/config/env";
import { CAPS, DAILY_PRODUCT_CEILING, MAX_AUTOMATIC_ATTEMPTS, SOURCE_RULES_FROM, WRITE_AGAIN_MS } from "@/lib/config/constants";
import { readDayCeilingCents, readDaySpendCents, readSiteDaySpendCents } from "@/lib/costs/daily";
import { setsHeld } from "@/lib/fact-changes/store";
import { googleRead } from "@/lib/measure/page-reading";
import { opportunityById, type Opportunity } from "@/lib/opportunities";
import { isNewPage } from "@/lib/opportunities/derive/same-question";
import type { WrittenType } from "@/lib/opportunities/content-type";
import type { OwnLivePage } from "@/lib/opportunities/refresh";
import { plannedTopic } from "@/lib/opportunities/plan";
import { eligible } from "@/lib/opportunities/readiness";
import { opportunityStore } from "@/lib/opportunities/store";
import { opsEvents, replaceOpsEvent } from "@/lib/ops/events";
import type { DailySite } from "@/lib/publish/daily/sites";
import { publishTimeOn } from "@/lib/publish/settings/clock";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { DAY_PAGE_C } from "./cost";
import { waitingVersion } from "./edit-live";
import { readPack } from "./pipeline/pack";
import type { LiveArticle } from "./research-queue";
import { ownTypeOf } from "./standard";
import { generateStore, type DraftRow } from "./store";
import { TEMPLATES } from "./templates";
import { waitingFrom } from "./unlink-gone";

export interface Picked { live: LiveArticle; day: string; tries: number }

/** Whether any site is open to it, asked before anything is read. */
export const researchAgainOpen = (): boolean => env.RESEARCH_AGAIN_SITES !== undefined;

/** Read as not in Google's index, and no impression read, wherever it is published: an unread page may have something to lose. */
const nothingToLose = ({ reading }: OwnLivePage): boolean => reading?.google?.indexed === false && (googleRead(reading.google)?.impressions ?? 0) === 0;

/** Room for this article with a new page's still left after it: in the site's day, and in the product's for every paying
 *  site. A day that cannot be read has none. */
async function room(siteId: string, now: Date): Promise<boolean> {
  const [site, day, ceiling] = await Promise.all([readSiteDaySpendCents(siteId, now), readDaySpendCents(now), readDayCeilingCents(now)]);
  return site !== null && day !== null && site + 2 * DAY_PAGE_C <= CAPS.DAILY_SITE_C && day + DAY_PAGE_C + Math.max(CAPS.DRAFT_C, ceiling - DAILY_PRODUCT_CEILING.baseC) <= ceiling;
}

/** A date whose due hour has passed and whose publish time is to come, as the tick's `missedDays` is asked of it. */
export interface OpenDay { readonly siteId: string; readonly publishDate: string; readonly hour: Date; readonly site: DailySite }

/** Whether a waiting page stands on research from before the present rules and its date will be written again on the same
 *  topic once it ends: time and money for it, the date's one re-send unused, and the topic still the date's first choice. */
export async function waitsOnOldResearch(draft: DraftRow, topic: Opportunity, days: readonly OpenDay[], now: Date): Promise<boolean> {
  const pack = readPack(draft.meta), domain = (await generateStore().siteFacts(draft.site_id))?.domain.toLowerCase() ?? "";
  if (env.RESEARCH_AGAIN_SITES?.includes(domain) !== true || pack === null || typeAgain(draft.meta, topic) === null || !(pack.builtAt < SOURCE_RULES_FROM)) return false;
  const kept = await keptBecause(draft, topic, days, now);
  if (kept !== null) console.log(JSON.stringify({ event: "old_research_kept", draftId: draft.id, because: kept }));
  return kept === null;
}

/** Why its date would not be written again on its topic, so the page stays as it is; `null` where it will be. */
async function keptBecause(draft: DraftRow, topic: Opportunity, days: readonly OpenDay[], now: Date): Promise<string | null> {
  const day = days.find((each) => each.siteId === draft.site_id && each.publishDate === draft.scheduled_for);
  if (day === undefined || publishTimeOn(day.publishDate, { ...day.site, timezone: day.site.timeZone }).getTime() - now.getTime() < WRITE_AGAIN_MS) return "no_time";
  const { sendsAgain, startDay } = await import("@/lib/publish/daily");
  if (!(await sendsAgain(day))) return "sent_again_before";
  if (eligible(topic, now) !== null || (await plannedTopic(day.siteId, day.publishDate, [], topic.id))?.id !== topic.id) return "another_topic";
  return (await room(day.siteId, now)) ? startDay(day.siteId, day.publishDate) : "no_room";
}

/** The type a page is written again as: the one it was written as, or its topic's own where that was documentation; `null`
 *  where it is not stored, or is written from no public source and gains nothing from new research. */
function typeAgain(meta: unknown, topic: Opportunity): WrittenType | null {
  const stored = readPack(meta)?.type ?? (meta as { contentType?: unknown } | null)?.contentType;
  const type = stored === "documentation" ? ownTypeOf(topic, null) : typeof stored === "string" && Object.hasOwn(TEMPLATES, stored) ? (stored as WrittenType) : null;
  return type !== null && TEMPLATES[type].research ? type : null;
}

const otherWaits = async (siteId: string, draft: { id: string; opportunity_id: string }): Promise<boolean> =>
  (await waitingVersion(siteId, draft.id)) !== null || (await setsHeld(siteId, draft.opportunity_id)).open;

/** Asked again before the write is paid for, as the research took minutes: the page was taken down, or another version of it
 *  came first; `null` where it is still to be written. */
export async function overtaken(siteId: string, live: LiveArticle): Promise<"customer_stop" | "already_drafted" | null> {
  const now = await generateStore().liveVersionAt(siteId, live.url);
  if (now === null) return "customer_stop";
  return now.draft.id !== live.from || (await waitingFrom(siteId)).has(live.from) || (await otherWaits(siteId, now.draft)) ? "already_drafted" : null;
}

/** The site's next article to research again, marked as tried today before anything is bought, or `null`. */
export async function nextArticle(siteId: string, now: Date, open: readonly string[] = env.RESEARCH_AGAIN_SITES ?? []): Promise<Picked | null> {
  const store = generateStore(), domain = (await store.siteFacts(siteId))?.domain ?? "";
  if (isTestCustomer(domain) || !open.includes(domain.toLowerCase())) return null;
  const day = now.toISOString().slice(0, 10), tried = await opsEvents("article_researched", { siteId }, { whole: true });
  if (tried.some((row) => row.read?.day === day) || !(await room(siteId, now))) return null;
  const before = new Map(tried.map((row) => [row.code, row.read?.ended === true ? MAX_AUTOMATIC_ATTEMPTS : (row.read?.tries ?? 0)]));
  const [pages, versioned] = await Promise.all([opportunityStore().refreshPages(siteId), waitingFrom(siteId)]);
  const due = pages
    .filter((page) => page.held === null && nothingToLose(page) && (page.researchedAt ?? "") < SOURCE_RULES_FROM && (before.get(page.topicId ?? "") ?? 0) < MAX_AUTOMATIC_ATTEMPTS)
    // No stored count goes before any count.
    .sort((x, y) => (x.sources ?? -1) - (y.sources ?? -1) || (x.researchedAt ?? "").localeCompare(y.researchedAt ?? ""));
  for (const { url, topicId } of due) {
    const [topic, version] = await Promise.all([topicId === undefined ? null : opportunityById(topicId), store.liveVersionAt(siteId, url)]);
    if (topic === null || version === null || !isNewPage(topic) || topic.status === "dismissed") continue;
    const { draft } = version;
    // Another version of it still on its way goes first.
    if (versioned.has(draft.id) || (await otherWaits(siteId, draft))) continue;
    const type = typeAgain(draft.meta, topic), tries = (before.get(topic.id) ?? 0) + 1;
    if (type === null) continue;
    await replaceOpsEvent("article_researched", siteId, topic.id, { url, day, tries, outcome: "started" });
    return { live: { opportunityId: topic.id, url, from: draft.id, title: draft.title, type }, day, tries };
  }
  return null;
}

/** Keeps how it ended. Once a page was written from it, strong sources were not found, or the customer stopped it, it is never tried again; an
 *  answer that did not come leaves it one more try. */
export async function settleArticle(siteId: string, { live, day, tries }: Picked, why: string, draftId: string | null): Promise<void> {
  const weak = why === "step_failed:pack", ended = weak || draftId !== null || why === "customer_stop";
  await replaceOpsEvent("article_researched", siteId, live.opportunityId, { url: live.url, day, tries, outcome: weak ? "no_strong_sources" : why, ...(draftId === null ? {} : { draftId }), ...(ended ? { ended: true as const } : {}) });
}
