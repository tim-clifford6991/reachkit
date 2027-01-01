// SPEC §6 *One URL per question*: a dated page waiting in review is asked, before it goes live, whether a live page
// already answers its topic: once, and again only where a live page changed since. The day's own answer counts.
// The hourly draft tick asks (`settleRepeat`), while the date can still be written again; the publish path only reads the
// answer (`readBesideLive`), at no cost, and a page with none waits. A page no live one answers, but on research from
// before the present source rules, ends the same way and its own topic is written again (`waitsOnOldResearch`).
import { PIPELINE } from "@/lib/config/constants";
import { env } from "@/lib/config/env";
import { dbAdmin } from "@/lib/db";
import { everyRow } from "@/lib/db/rows";
import { GAVE_UP, withDraftCost } from "@/lib/generate/cost";
import type { OpenDay } from "@/lib/generate/research-again";
import { generateStore, ofItsOwn, type DraftRow } from "@/lib/generate/store";
import { giveBackClaim, opportunityById, restTopic, type Opportunity } from "@/lib/opportunities";
import { isNewPage, liveStanding, repeatsLivePage, type LiveAnswer } from "@/lib/opportunities/derive/same-question";
import { localDay } from "@/lib/scan/weekly/week";
import { isTestCustomer } from "@/lib/test-customer/mark";
import { transition } from "../machine";
import { holdOf } from "../take-down/standing";

/** Why a waiting page was ended whose question a live page already answers. */
const REPEATS = "repeats_live_page";
/** Why one was ended whose research predates the present source rules. */
const OLD_RESEARCH = "old_research";

/** The topic a waiting page is asked about, or `null` where it never is: a version of a live page, a page its customer
 *  approved, edited or was shown as their free page, and the test customer's. */
async function askedTopic(draft: DraftRow): Promise<Opportunity | null> {
  if (draft.state !== "in_review" || draft.scheduled_for === null) return null;
  if ((draft.meta as { free_page?: unknown } | null)?.free_page === true || holdOf({ meta: draft.meta, transitions: draft.transitions, url: "" }, new Set()) !== null) return null;
  const topic = await opportunityById(draft.opportunity_id);
  if (topic === null || !isNewPage(topic)) return null;
  return isTestCustomer((await generateStore().siteFacts(draft.site_id))?.domain) ? null : topic;
}

/** Whether a page may go live beside the site's live pages as they stand. What cannot be read keeps it waiting. */
export async function readBesideLive(draftId: string): Promise<boolean> {
  try {
    const draft = await generateStore().draftById(draftId), topic = draft === null ? null : await askedTopic(draft);
    return topic === null || (await liveStanding(topic))?.answer === "apart";
  } catch (error) {
    console.warn(JSON.stringify({ event: "waiting_page_unread", draftId, because: error instanceof Error ? error.message : String(error) }));
    return false;
  }
}

/** The dated pages of these sites in review, soonest first, and any whose ending here was cut off part-way. */
export async function waitingPages(siteIds: readonly string[]): Promise<readonly string[]> {
  if (siteIds.length === 0) return [];
  const dated = () => dbAdmin().from("drafts").select("id, site_id").not("scheduled_for", "is", null);
  const ended = (reason: string) => everyRow(() => dated().eq("state", "skipped").contains("transitions", JSON.stringify([{ reason }])).order("id"));
  const [waiting, cut, old] = await Promise.all([
    everyRow(() => dated().eq("state", "in_review").order("scheduled_for", { ascending: true }).order("id")),
    ended(REPEATS),
    env.RESEARCH_AGAIN_SITES === undefined ? { data: [], error: null } : ended(OLD_RESEARCH),
  ]);
  const error = waiting.error ?? cut.error ?? old.error;
  if (error) throw new Error(`publish/repeat: could not read the pages in review: ${error.message}`);
  const asked = new Set(siteIds);
  return [...(cut.data ?? []), ...(old.data ?? []), ...(waiting.data ?? [])].flatMap((row) => (asked.has(row.site_id) ? [row.id] : []));
}

/** Asks about one waiting page and ends a repeat, or one on old research that one of `days` can still write again. No
 *  answer leaves it waiting for the next hour. `startedAt` is the tick's: past `PIPELINE.askBeforeMs` nothing more is
 *  bought, so the tick stays inside its invocation. */
export async function settleRepeat(draftId: string, now: Date, startedAt: number, days: readonly OpenDay[] = []): Promise<Exclude<LiveAnswer, "repeat"> | "ended"> {
  const draft = await generateStore().draftById(draftId);
  if (draft === null) return "apart";
  let reason = (draft.transitions as { reason?: string }[] | null)?.at(-1)?.reason;
  if (draft.state === "in_review") {
    const topic = await askedTopic(draft);
    if (topic === null) return "apart";
    const answer = await answerFor(draft, topic, startedAt);
    if (answer === "unread") return answer;
    if (answer === "apart" && (env.RESEARCH_AGAIN_SITES === undefined || !(await (await import("@/lib/generate/research-again")).waitsOnOldResearch(draft, topic, days, now)))) return answer;
    reason = answer === "repeat" ? REPEATS : OLD_RESEARCH;
    // The customer's approval or stop that came first wins.
    if (!(await transition(draftId, "skipped", { kind: "system", job: "draft/generate" }, { at: now, reason })).ok) return "apart";
  }
  await freeDate(draft, now, reason ?? REPEATS);
  return "ended";
}

async function answerFor(draft: DraftRow, topic: Opportunity, startedAt: number): Promise<LiveAnswer> {
  const standing = await liveStanding(topic);
  if (standing === null || standing.answer !== undefined) return standing?.answer ?? "unread";
  const report = Date.now() - startedAt > PIPELINE.askBeforeMs ? null : await generateStore().latestReport(draft.site_id);
  return report === null ? "unread" : withDraftCost({ scanId: report.scanId, draftId: draft.id }, (cost) => repeatsLivePage(cost, { report, topic, standing }));
}

/** A repeat's topic rests and one on old research is open again; a date still to come is opened for the day's normal
 *  path. The row gives its date up last, so a run cut off before that is finished by the next tick. */
async function freeDate(draft: DraftRow, now: Date, reason: string): Promise<void> {
  const date = draft.scheduled_for, store = generateStore();
  if (date === null) return;
  const zone = (await store.siteFacts(draft.site_id))?.timeZone ?? "UTC";
  await (reason === OLD_RESEARCH ? giveBackClaim(draft.opportunity_id) : restTopic(draft.opportunity_id, now, { zone }));
  if (date >= localDay(now, zone)) await (await import("../daily")).reopenDraftDay(draft.site_id, date, reason);
  await store.patchDraft(draft.id, { scheduled_for: null, meta: { ...(ofItsOwn(draft.meta ?? {}) as object), [GAVE_UP]: date } });
}
