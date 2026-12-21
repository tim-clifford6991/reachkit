// src/jobs/draft-generate.ts — BUILD §11
//
// "`draft/generate` · daily · Next opportunity → pipeline → `in_review`,
// veto clock starts, daily email." An hourly tick, gated on each site's
// own due hour, on the same grounds ADR-060 states for the weekly one — a
// single UTC hour is a different time of day in every zone. The due hour
// is the one whose veto window ends at the site's publish time on the date
// the page is for (issue 1337, `site-clock.ts`), so a page nobody touches
// publishes on its calendar day.
//
// In the kill switch's scope: `runJob()` stops it before this body's first
// spend and first write, and again before each site's own run.
//
// **One run per site.** The tick selects and sends; each due site is an
// event keyed `draft:{site}:{date}` and a run of its own, bounded to one at
// a time per site and five in all, so one zone's due hour is never one
// invocation's work. A site whose due hour passed with no day recorded — a
// tick the platform missed, a run killed before it wrote — is sent on the
// next tick while its window is still open, under the same key. A site in
// its first week with no dated page yet is sent its first page on the next tick.
//
// It is also where the customer's Regenerate is carried out (#788): the
// restart only moves the page back into `generating`, and every tick —
// not only a site's due hour — writes one restarted page a site again. A
// row a run saved and then stopped on is written again the same way, once.
//
// **What makes a second delivery of one tick harmless** (issue 886). The
// key: a second delivery of one is refused by the per-site run's
// idempotency. And behind it, two things in the engine:
//
//   * **The day's page.** `generateDayPage()` asks first whether the site
//     already holds a draft for the date, before the cost context is opened
//     and before the first model call, and answers `already_drafted` — read
//     here as a day already done, not a degraded tick. That is exact for a
//     redelivery arriving after the first run wrote its row, and it is what
//     keeps the second delivery free. Two deliveries running *together*
//     both pass it, and `drafts_one_per_site_per_date` is what decides
//     them: one row is written, the loser answers `already_drafted` too.
//   * **The restarted pages.** `restartedDrafts()` returns rows whose last
//     recorded move is the customer's restart, and `regenerateRestarted()`
//     rewrites the row it was given — it writes no row of its own, and it
//     refuses a row that has left `generating`, which the first run's own
//     ending moves it out of. So a redelivery rewrites nothing, and two
//     deliveries running together rewrite one row rather than writing two.
import {
  activeSites,
  alertSiteDay,
  generateDraft,
  noticeBrokenDestination,
  recordDraftDay,
  regenerateDraft,
  restartedDrafts,
  missedDays,
  schedulePublish,
} from "@/jobs/engine";
import { JOB_SUBJECT_CONCURRENCY, LLM_RUN_THROTTLE } from "@/lib/config/constants";
import { fanOut, sendSubjects, settle } from "./fan-out";
import { isDraftDue, nextPublishDate, openDraftDays, tickHour } from "./site-clock";
import type { JobDefinition, JobInput, Outcome } from "./types";

/** Hourly at :03, off the minute the other hourly jobs read in; due-ness is
 *  per site, decided from the tick's hour, so the minute changes no draft. */
export const DRAFT_TICK_CRON = "3 * * * *";

type Site = Awaited<ReturnType<typeof activeSites>>["sites"][number];

/** One site's due hour, as its run reads it from the event, and its clock where the event carries it. */
function siteDay(data: JobInput["data"]): { siteId: string; publishDate: string; hour: Date; site: Site | null; again: boolean } {
  const { siteId, publishDate, hour, timeZone, publishTime, vetoHours, again } = data;
  if (typeof siteId !== "string" || typeof publishDate !== "string" || typeof hour !== "string") {
    throw new TypeError("draft/generate: a site run needs siteId, publishDate and hour");
  }
  const clocked = typeof timeZone === "string" && typeof publishTime === "string" && typeof vetoHours === "number";
  return { siteId, publishDate, hour: new Date(hour), site: clocked ? { siteId, timeZone, publishTime, vetoHours } : null, again: again === true };
}

/** The event a due day is sent as: the site's clock rides along, so its run can check the publish time. */
export function dayEvent(site: Site, day: { publishDate: string; hour: Date; again?: true; rewrite?: string; first?: true; pending?: true }, tick: Date = day.hour) {
  // A day decided again, a first page sent again, or a day asked again each tick while its research is queued, is a delivery
  // of its own: the earlier key is still held by the platform.
  const sent = day.again ? `:again${day.rewrite === undefined ? "" : `:${day.rewrite}`}` : day.first ? ":first" : day.pending ? `:pending:${tick.toISOString()}` : "";
  return {
    key: `draft:${site.siteId}:${day.publishDate}${sent}`,
    data: { siteId: site.siteId, publishDate: day.publishDate, hour: day.hour.toISOString(), timeZone: site.timeZone, publishTime: site.publishTime, vetoHours: site.vetoHours, ...(day.again ? { again: true } : {}) },
  };
}

/** SPEC §7: each newer page linked from its older neighbours; a failure here never costs the site its day. */
async function addLinks(a: { siteId: string; now: Date }): Promise<void> {
  try {
    const { addLinkBacks } = await import("@/lib/generate/link-back");
    for (const draftId of await addLinkBacks(a)) await schedulePublish({ draftId });
  } catch (error) {
    console.log(JSON.stringify({ event: "links_failed", siteId: a.siteId, error: error instanceof Error ? error.message : "unknown" }));
  }
}

/** One site's page for one date: the breakage notice, the page in its own
 *  steps, and how the day ended. The window is counted from the due hour
 *  the event names, so a queued or caught-up run still ends it at or
 *  before the publish time. */
async function draftSite(input: JobInput): Promise<Outcome> {
  const { siteId, publishDate, hour, site, again } = siteDay(input.data);
  const step = input.step ?? ((_name, body) => body());
  // The owner's test write for a listed site (temporary): one run per key, and nothing the date's own run reads.
  if (input.data.test === true) {
    if (typeof input.data.key !== "string") throw new TypeError("draft/generate: a test write needs its own key");
    const { writeTestDraft } = await import("@/lib/generate/test-draft");
    const { outcome } = await writeTestDraft({ siteId, publishDate, key: input.data.key, now: hour, step });
    return outcome === "in_review" ? { outcome: "ran", subjectId: siteId } : { outcome: "degraded", subjectId: siteId, step: `test:${outcome}` };
  }
  // Decided again, the day keeps the moment it was, so the same weekly commit never asks for it a third time: held in a
  // step, since every step and retry is an invocation with a `now` of its own.
  const at = again ? new Date(await step("since", async () => input.now.toISOString())) : hour;
  try {
    // BUILD §9's one mail per breakage, before the page this site's broken
    // destination would be holding is prepared. First, and not last: a
    // generation that falls over must not also cost the customer the only
    // telling they get that their pages are going nowhere.
    await step("notice", () => noticeBrokenDestination({ siteId, now: input.now }));
    // Before the write, so the day's own row is still open and a title planned by older rules is asked again.
    await step("titles", async () => (await import("@/lib/scan/weekly/titles")).titleWeek(siteId));
    // Every delivery of a date, a rewrite's too, spends what is left of the date's one cap, counted from its due hour.
    const result = await generateDraft({ siteId, publishDate, now: hour, clock: input.now, ...(input.step === undefined ? {} : { step: input.step }) });
    // Its own step, so a failed write is retried without running the paid steps again.
    await step("day", () =>
      recordDraftDay(
        "degraded" in result
          ? { siteId, publishDate, outcome: "no_page", reason: result.degraded, at }
          : { siteId, publishDate, outcome: "drafted", reason: result.instead ?? null, at }
      )
    );
    await step("links", () => addLinks({ siteId, now: input.now }));
    // Last, so a page the review let through is seen and nothing it covered is mailed.
    if (site !== null) await step("alert", () => alertSiteDay({ site, hour }));
    return "degraded" in result ? { outcome: "degraded", subjectId: siteId, step: result.degraded } : { outcome: "ran", subjectId: siteId };
  } catch (error) {
    const reason = error instanceof Error ? error.name : "unknown";
    // The run's own error is the one rethrown; a failed record still fails the run, so it is not silent.
    await step("day-failed", () => recordDraftDay({ siteId, publishDate, outcome: "failed", reason, at })).catch(() => undefined);
    throw error;
  }
}

export const draftGenerate: JobDefinition = {
  id: "draft/generate",
  trigger: { kind: "cron", cron: DRAFT_TICK_CRON },
  idempotencyKey: [],
  perSubject: draftSite,
  concurrency: [{ key: "siteId", shared: true, limit: 1 }, { limit: JOB_SUBJECT_CONCURRENCY }],
  throttle: LLM_RUN_THROTTLE,
  async run(input): Promise<Outcome> {
    const selection = await activeSites();
    // A tick that could not decide who is paying prepares no page and says
    // so (#201). It is not a skip: a quiet hour and an unanswerable one
    // must not look alike in the run record, because one of them needs an
    // operator. Nothing is moved and the next tick asks again.
    if (selection.held !== null) {
      return { outcome: "degraded", subjectId: null, step: `held:${selection.held}` };
    }

    const restarted = await restartedDrafts(selection.sites.map((site) => site.siteId), input.now);
    const regenerated = await fanOut(restarted, (draft) =>
      regenerateDraft({ siteId: draft.siteId, draftId: draft.draftId, now: input.now })
    );

    // The window a due page opens is counted from the tick's own hour, so
    // it ends at or before the publish time however late the tick arrived.
    const hour = tickHour(input.now);
    const dueNow = selection.sites
      .filter((site) => isDraftDue(hour, site))
      .map((site) => ({ site, siteId: site.siteId, publishDate: nextPublishDate(hour, site), hour }));
    // An unreadable store finds no owed day, but the due-now sends still go out and the next tick asks again.
    const missed = await missedDays(
      selection.sites.flatMap((site) => openDraftDays(hour, site).map((day) => ({ site, siteId: site.siteId, ...day })))
    ).catch(() => null);
    const sending = new Set([...dueNow, ...(missed ?? [])].map((day) => day.siteId));
    const { firstDays } = await import("@/lib/publish/daily");
    const first = await firstDays(
      selection.sites.filter((site) => !sending.has(site.siteId)).map((site) => ({ site, siteId: site.siteId, publishDate: nextPublishDate(hour, site), hour, first: true as const })),
      input.now
    ).catch(() => null);
    const unreadable = missed === null || first === null;
    const due = [...dueNow, ...(missed ?? []), ...(first ?? [])];
    // A quiet hour and one that could not read its days must not look alike in the run record.
    if (due.length === 0 && restarted.length === 0) {
      return unreadable ? { outcome: "degraded", subjectId: null, step: "days-unreadable" } : { outcome: "skipped", subjectId: null, reason: "not-due" };
    }

    const sent = due.length === 0 ? [] : await sendSubjects(input, due.map((day) => dayEvent(day.site, day, hour)), draftSite);
    const settled = settle([...regenerated, ...sent], null);
    return unreadable && settled.outcome === "ran" ? { outcome: "degraded", subjectId: null, step: "days-unreadable" } : settled;
  },
};

/** The site's first page as the draft tick's own per-site event, for the
 *  date `nextPublishDate` gives now. A site the tick would not select is
 *  sent nothing here; the tick sends its first page once it is selected. */
export async function sendFirstDraft(a: { siteId: string; now?: Date }): Promise<void> {
  const selection = await activeSites();
  const site = selection.held === null ? selection.sites.find((row) => row.siteId === a.siteId) : undefined;
  if (site === undefined) {
    console.log(JSON.stringify({ event: "first_draft_not_selected", siteId: a.siteId, reason: selection.held ?? "not-selected" }));
    return;
  }
  const now = a.now ?? new Date();
  const { sendSubjectEvents } = await import("./client");
  await sendSubjectEvents("draft/generate", [dayEvent(site, { publishDate: nextPublishDate(now, site), hour: now })]);
}
