// src/jobs/engine.ts — BUILD §11. The day's page: its sites, and the page written, reviewed, published and checked.
// This module reaches no database and no vendor of its own: every rule is the called module's.
import { isTestCustomer } from "@/lib/test-customer/mark";
import { RESEARCH_COLLECT } from "@/lib/config/constants";
import { fanOut, type FanOutResult } from "./fan-out";
import type { DailySelection } from "@/lib/publish/daily";
import type { Actor } from "@/lib/publish/types";
import type { DayPageOutcome, LeftPage } from "@/lib/generate";
import type { OpenDay } from "@/lib/generate/research-again";
import type { EngineResult, StepRunner } from "./types";

// ── The site list
//
// One call into `src/lib/publish/daily/`, which owns the four predicates: a zone,
// `publishing_enabled`, a live destination that can publish, and active access through the gate the
// weekly tick asks (one rule, one reader). It is not the weekly tick's list — `dueSites()` selects
// on four predicates this one does not carry — and it is not the hour either: the gate is
// `isDraftDue(tick, site)` in `src/jobs/site-clock.ts`, applied by `draft/generate` to every row
// this returns, where the tick's own `now` lives.
//
// Imported at the call: the module reaches `@/lib/db`, which parses the
// environment the moment it is imported, and a static import here would
// put a database client in every module graph this seam appears in.

/** What one draft tick found: every site ReachKit is still working for
 *  that a page could actually reach and whose owner is paying, with its
 *  own time zone, publish time and veto window. Read by
 *  `draft/generate`'s fan-out, which gates each row on the site's own due
 *  hour. */
export async function activeSites(): Promise<DailySelection> {
  const { sitesForDailyTick } = await import("@/lib/publish/daily");
  return sitesForDailyTick();
}

/** Keeps how one site's due hour ended, under the date its page was for.
 *  Throws when the write fails, so the job's step retries it. */
export async function recordDraftDay(a: {
  readonly siteId: string;
  readonly publishDate: string;
  readonly outcome: "drafted" | "no_page" | "failed";
  readonly reason: string | null;
  readonly at: Date;
}): Promise<void> {
  const { recordDraftDay: record } = await import("@/lib/publish/daily");
  await record({ ...a });
}

/** At the end of a site's run, tells the owner at most once when nothing
 *  of the site's is going out: a publish time passed with no page, or a
 *  stall. Never throws. */
export async function alertSiteDay(a: {
  readonly site: DailySelection["sites"][number];
  readonly hour: Date;
}): Promise<number> {
  const { alertSiteDay: alert } = await import("@/lib/publish/daily");
  return alert(a);
}

// ── Generation — BUILD §8. `src/lib/generate/` owns the pipeline; a day with no page is `degraded`, never a throw (§7), and a
// passing page enters review in the same call (`publish/attempt/window.ts`); a telling that could not leave holds it there.

/** The endings every topic would meet the same, so they end the attempt; any other ends its topic alone. */
const ENDS_ATTEMPT = /^generate:(?:no_site|no_scan|vendor_funds|research_pending)\b/;

/** Asks a topic's research in its own steps until it is in, or the last round; how much is still out. */
async function sourcesLeft(topic: Omit<Parameters<typeof import("@/lib/generate/research-queue").askDayResearch>[0], "waitMs" | "last">, step: StepRunner, named: (name: string) => string, waits = true): Promise<number> {
  const { askDayResearch } = await import("@/lib/generate/research-queue");
  let left = await step(named("research-post"), () => askDayResearch({ ...topic, waitMs: RESEARCH_COLLECT.askMs, last: !waits }));
  for (let round = 1; waits && left > 0 && round <= RESEARCH_COLLECT.rounds; round++) left = await step(named(`research-collect-${round}`), () => askDayResearch({ ...topic, waitMs: RESEARCH_COLLECT.stepMs, last: round === RESEARCH_COLLECT.rounds }));
  return left;
}

/** SPEC §7: after the day's new page, one live article on old research is researched and written again, and enters the
 *  customer's review as any page does. Never throws: the day is already kept. */
export async function researchLiveArticle(siteId: string, step: StepRunner = (_name, body) => body()): Promise<void> {
  const again = await import("@/lib/generate/research-again");
  if (!again.researchAgainOpen()) return;
  const named = (name: string) => `again-${name}`;
  try {
    const picked = await step(named("select"), () => again.nextArticle(siteId, new Date()));
    if (picked === null) return;
    const { rewriteLivePage, stopPage } = await import("@/lib/generate"), { live } = picked;
    const left = await sourcesLeft({ siteId, opportunityId: live.opportunityId, publishDate: null, live }, step, named);
    const outcome: DayPageOutcome = left > 0 ? { ok: false, because: "research_pending" } : await step(named("write"), async () => {
      const because = await again.overtaken(siteId, live);
      return because === null ? rewriteLivePage({ siteId, live }) : { ok: false, because };
    });
    const reviewed = await step(named("review"), () => reviewWritten(outcome, { now: new Date() }));
    await step(named("end"), async () => {
      const now = new Date(), draftId = "draftId" in outcome ? outcome.draftId : null;
      const why = "degraded" in reviewed ? reviewed.degraded.replace(/^generate:/, "") : "written";
      await again.settleArticle(siteId, picked, draftId === null || why === "written" ? why : await stopPage(draftId, why, now), draftId);
    });
  } catch (error) {
    console.warn(JSON.stringify({ event: "article_not_researched", siteId, error: error instanceof Error ? error.message : String(error) }));
  }
}

/** SPEC §7 *Every day has a new page*: the date's topic, then the next spare, then the next ranked new topic, each in its own steps. */
export async function generateDraft(a: {
  readonly siteId: string;
  readonly publishDate: string;
  readonly now: Date; readonly clock?: Date | (() => Date); // `now` is the date's due hour on every delivery; review is entered at `clock`, the run's own time, or one read as review begins
  /** The per-site run's durable steps, a topic's named by its turn. */
  readonly step?: StepRunner;
  /** False for the first draft: a founder is waiting, so research still on the queue is left to the next tick. */
  readonly waits?: boolean;
}): Promise<EngineResult> {
  const step: StepRunner = a.step ?? ((_name, body) => body());
  const [{ decideDayPage, generateDayPage, stopPage }, { startDay }] = await Promise.all([import("@/lib/generate"), import("@/lib/publish/daily")]);
  // Before the plan is read: deciding a day's page writes the week's plan.
  const held = await step("hold", () => startDay(a.siteId, a.publishDate));
  if (held !== null) return { degraded: held };
  // The ceiling reached, "" where there is room, `null` where the day's spend cannot be read, which buys no further topic.
  const ceiling = async () => { const daily = await import("@/lib/costs/daily"), at = new Date(), [site, product, cents] = await Promise.all([daily.readSiteDaySpendCents(a.siteId, at), daily.readDaySpendCents(at), daily.readDayCeilingCents(at)]); return site !== null && daily.siteCeilingReached(site) ? ";ceiling:site" : product !== null && daily.ceilingReached(product, cents) ? ";ceiling:product" : site === null || product === null ? null : ""; };
  const tried: string[] = [], trail: string[] = [], told = () => (trail.length === 0 ? [] : [`tried:${trail.join(",")}`]);
  const written = (): EngineResult => ({ done: true, ...(trail.length === 0 ? {} : { instead: `next:${told()[0]}` }) });
  // A day with no page ends with why, each topic tried, and whether a spend ceiling was reached.
  const ended = async (why: string, topic = ""): Promise<EngineResult> => ({ degraded: `${[why, ...told()].join(";")}${topic}${(await step("ceiling", ceiling)) ?? ""}` });
  for (let turn = 1, factsRead = a.waits === false; ; turn++) { // `factsRead`: the site's facts are today's, as a first draft's are
    const named = (name: string) => (turn === 1 ? name : `${name}-${turn}`);
    const day = { siteId: a.siteId, publishDate: a.publishDate, now: a.now };
    const decided = await step(named("select"), () => decideDayPage({ ...day, tried }));
    if (!decided.ok) return decided.because === "already_drafted" ? written() : ended(`generate:${decided.because}`);
    // Research SERPs are queued before the write, which reads them at 0¢; a page already written needs none.
    const topic = { ...day, opportunityId: decided.opportunityId };
    const left = decided.stored === true ? 0 : await sourcesLeft(topic, step, named, a.waits !== false);
    // The write never waits on the queue: research still out is no page today and no rest, and the next tick asks again.
    if (left > 0) return ended("generate:research_pending", `;topic:${topic.opportunityId}`);
    // Last before the write, once a run: a page kept as written needs no facts.
    if (!factsRead && decided.stored !== true) {
      factsRead = true;
      await step("facts", async () => (await import("@/lib/generate/day-refresh")).refreshDayFacts(a.siteId));
    }
    const outcome = await step(named("write"), () => generateDayPage(topic));
    if (!outcome.ok && outcome.because === "already_drafted") return written();
    // Read in a step of its own, so a retried review keeps the window it opened.
    const { clock: read } = a, clock = typeof read === "function" ? new Date(await step(named("review-at"), async () => read().toISOString())) : read;
    const reviewed = await step(named("review"), () => reviewWritten(outcome, { ...day, clock }));
    if (!("degraded" in reviewed)) return { ...reviewed, ...written() };
    const draftId = "draftId" in outcome ? outcome.draftId : null, stop = (why: string) => step(named("stop"), () => stopPage(draftId!, why, a.now));
    // A passing page review refused is ended here, and the day with it: the next topic would meet the same.
    if (!reviewed.degraded.startsWith("generate:")) return (draftId !== null && (await stop(reviewed.degraded)), reviewed);
    if (ENDS_ATTEMPT.test(reviewed.degraded)) return ended(reviewed.degraded, `;topic:${topic.opportunityId}`);
    const why = reviewed.degraded.slice("generate:".length);
    tried.push(topic.opportunityId);
    trail.push(`${topic.opportunityId}=${draftId === null ? why.replaceAll(",", "+") : `${await stop(why)};draft:${draftId}`}`);
    if (!(await step(named("room"), async () => (await ceiling()) === ""))) return ended("generate:no_room");
  }
}

/** Of these site days, the ones owed and no due hour recorded an ending for, and those to decide `again`. */
export async function missedDays<T extends { readonly siteId: string; readonly publishDate: string; readonly hour?: Date }>(
  days: readonly T[]
): Promise<readonly (T & { again?: true; rewrite?: string })[]> {
  const { missedDays: missed } = await import("@/lib/publish/daily");
  return missed(days);
}

/** The rows on these sites no run will finish: a write cut off, or one an earlier build left stopped. */
export async function leftPages(siteIds: readonly string[], now: Date): Promise<readonly LeftPage[]> {
  return (await import("@/lib/generate")).leftPages(siteIds, now);
}

/** Ends one of them at 0¢. */
export async function stopLeftPage(page: LeftPage, now: Date): Promise<EngineResult> {
  await (await import("@/lib/generate")).stopLeftPage(page, now);
  return { done: true };
}

/** Asks of each page waiting in review whether a live page already answers it, or its research is old, and ends it while
 *  its date, one of `days`, can be written again; the ones ended or not answered come back. A list that cannot be read ends nothing. */
export async function settleRepeats(siteIds: readonly string[], now: Date, days: readonly OpenDay[] = []): Promise<readonly FanOutResult<EngineResult>[]> {
  const { settleRepeat, waitingPages } = await import("@/lib/publish/attempt/repeat");
  const startedAt = Date.now(), waiting = await waitingPages(siteIds).catch((error: unknown) => (console.warn(JSON.stringify({ event: "waiting_pages_unread", detail: String(error) })), []));
  const settled = await fanOut(waiting, (draftId) => settleRepeat(draftId, now, startedAt, days));
  return settled.flatMap((one): FanOutResult<EngineResult>[] => (!one.ok ? [{ ok: true, value: { degraded: "repeat:failed" } }] : one.value === "apart" ? [] : [{ ok: true, value: one.value === "unread" ? { degraded: "repeat:unread" } : { done: true } }]));
}

async function reviewWritten(outcome: DayPageOutcome, a: { now: Date; clock?: Date | undefined }): Promise<EngineResult> {
  // A step names itself, and a short pack what it lacked, so the day's kept reason says which stage left it without a page.
  if (!outcome.ok) return { degraded: outcome.because === "step_failed" ? `generate:${outcome.because}:${outcome.step}` : `generate:${outcome.because}` };
  const { enterReview } = await import("@/lib/publish/attempt/window");
  const entry = await enterReview({ draftId: outcome.draftId, at: a.clock ?? a.now });
  if (entry.kind === "not_entered") return { degraded: `review:${entry.reason}` };
  await schedulePublish({ draftId: outcome.draftId });
  return { done: true, ...(entry.day === undefined ? {} : { day: entry.day }) };
}

// ── Publishing
//
// One call into `src/lib/publish/attempt/deliver.ts`, which owns the edge.
// The delivery writes `verify_due_at`, which `runDueChecks` reads each hour.
//
// **Neither a hold nor a failure throws.** A held page is §9 working — the switch is off, a ceiling is reached, the
// claim needs re-checking — and the page keeps its state and resumes in the order it was held. A failure has already
// been written as it happened and passed through the retry policy inside the leaf. Both are reported as the step they
// stopped at, so an operator sees a page that did not go out rather than a run that claims it did. A page another
// attempt already took is that attempt's to finish, so it is done here and never a hold.
//
// Imported at the call, for the same reason as `activeSites()` above.

export async function publishApproved(a: { readonly draftId: string; readonly destinationId: string; readonly by?: Actor; readonly held?: string }): Promise<EngineResult> {
  if (a.held !== undefined) return { degraded: `held:${a.held}` };
  const { deliverApproved } = await import("@/lib/publish/attempt/deliver");
  const outcome = await deliverApproved({ draftId: a.draftId, destinationId: a.destinationId, ...(a.by === undefined ? {} : { by: a.by }) });

  if (outcome.kind === "held") return { degraded: `held:${outcome.heldBy}` };
  if (outcome.kind === "taken") return { done: true, instead: "taken" };
  if (outcome.kind === "failed") return { degraded: `publish:${outcome.reason}` };

  return { done: true };
}

// ── The attempt, sent for its moment.
//
// An approval (the customer's, or the window's end) does not wait for the
// hourly publish tick: `schedulePublish` asks the publishing engine when the
// page first becomes publishable and due and sends one `publish/execute`
// stamped for that moment; `publishDue` is what that event runs — the
// one-page form of the tick's read (approving at window end) and then
// `publishApproved()`, so the event and the tick are one attempt with the
// same guards. The tick stays: an event that was lost, held or sent before
// a setting changed is picked up there.
//
// **A send that fails never fails what occasioned it.** The approval has
// happened and the tick will deliver the page; the miss is logged.

export async function schedulePublish(a: { readonly draftId: string }): Promise<{ readonly scheduled: boolean }> {
  try {
    const { publishDueAt } = await import("@/lib/publish/attempt/window");
    const due = await publishDueAt(a.draftId);
    // The hourly tick or the owner's next step delivers the test customer's page, so deleting it leaves no event waiting.
    if (due === null || isTestCustomer(due.domain)) return { scheduled: false };
    const { sendJobEvent } = await import("./client");
    await sendJobEvent(
      "publish/execute",
      { draftId: due.draftId, destinationId: due.destinationId, dueAt: due.at.toISOString() },
      { at: due.at }
    );
    return { scheduled: true };
  } catch (error) {
    console.log(
      JSON.stringify({
        event: "publish_schedule_failed",
        error: error instanceof Error ? error.name : "unknown",
      })
    );
    return { scheduled: false };
  }
}

export async function publishDue(a: {
  readonly draftId: string;
  readonly now: Date;
}): Promise<EngineResult | { readonly notDue: true }> {
  const { dueApproval } = await import("@/lib/publish/attempt/window");
  const page = await dueApproval(a.draftId, a.now);
  if (page === null) return { notDue: true };
  return publishApproved(page);
}

// ── The retries that have come round — BUILD §9. Built.
//
// One call into `src/lib/publish/attempt/due.ts`, which owns the rule. The
// tick that reads this re-enters every page it returns through
// `publishApproved()` above — the same seam an approval comes through, so
// an attempt occasioned by a retry and one occasioned by a customer are
// the same attempt, with the same guards re-asked at the moment it is
// made.
//
// `now` comes from the tick, which is what makes due-ness testable without
// a scheduler.

/** Runs every live check that is due; one that throws records nothing, so its row stays due for the next tick. */
export async function runDueChecks(now: Date): Promise<readonly FanOutResult<EngineResult>[]> {
  const { dueNow } = await import("@/lib/publish/verify/due");
  return fanOut(await dueNow(now), (publicationId) => verifyLive({ publicationId }));
}

/** Settles the pages a dead attempt left in `publishing`, before the retries are read so a failed one is due this tick. */
export async function settleStaleClaims(now: Date): Promise<number> {
  const { settleStaleClaims: settle } = await import("@/lib/publish/attempt/stale");
  return settle(now);
}

export async function duePublishRetries(now: Date): Promise<readonly { readonly draftId: string; readonly destinationId: string }[]> {
  const { dueRetries } = await import("@/lib/publish/attempt/due");
  return dueRetries(now);
}

/** The due pages as one list a site, oldest date first. */
export async function duePagesBySite<T extends { readonly draftId: string }>(pages: readonly T[]): Promise<readonly (readonly T[])[]> {
  const { inDateOrder } = await import("@/lib/publish/attempt/due");
  return inDateOrder(pages);
}

// ── The windows that have run out — SPEC §7. Built.
//
// One call into `src/lib/publish/attempt/window.ts`, which owns the rule:
// a page in review whose window has run out, told on the pair in force and
// publishable and due, is approved there, and every approved page that is
// due comes back addressed for `publishApproved()` — the same seam a retry
// and a customer's approval come through. The hourly publish tick reads
// it beside the retries; it writes (the approval), so it is only ever
// called from inside the kill switch's scope.

export async function duePublishApprovals(now: Date): Promise<readonly { readonly draftId: string; readonly destinationId: string; readonly held?: string }[]> {
  const { dueApprovals } = await import("@/lib/publish/attempt/window");
  return dueApprovals(now);
}

// ── The 24-hour check — BUILD §9. Built.
//
// **Two calls, and the second is the point.** The check records what ReachKit saw and stops; the
// `published` mail (§12) is a separate obligation of the same tick, and it is sent **on the same
// occasion in all three arms** — a failed check, an absent page and an unconfirmed check are none
// of them a reason to send nothing. Putting the send inside `verifyLive` would hide that behind the
// check and would make the publishing subsystem import the mail seam; keeping it here leaves both
// obligations visible in the one place the tick is described.
//
// A run that recorded nothing — the check is not due, has already run, or
// never will — sends nothing and is not a degradation: those are the
// dispositions doing their job, and `dueNow` will not offer the row again
// once an outcome is recorded, whichever of the three it was.

export async function verifyLive(a: {
  readonly publicationId: string;
}): Promise<EngineResult> {
  const { verifyLive: runCheck } = await import("@/lib/publish/verify");
  const run = await runCheck(a.publicationId);
  if (!run.recorded) return { done: true };

  const { sendPublishedMail } = await import("@/lib/mail/published");
  const told = await sendPublishedMail(a.publicationId);
  // The outcome the check recorded is never a degradation — all three are
  // recorded facts about the page. A telling that could not go out is: the
  // customer was not told about a page ReachKit did look at.
  // A later page is told on Monday, so not telling it here is not a gap.
  return told.sent || told.reason === "not-first-page" ? { done: true } : { degraded: `published-mail:${told.reason}` };
}

// ── Destinations — BUILD §9
//
// An obligation of `draft/generate`'s daily per-site tick: a
// destination that has needed reconnecting for 24 hours whose customer has
// not signed in since it broke. It rides this job because the occasion is
// one where the customer has *not* come to a screen, so no read path can
// supply it — and because this is the same per-site loop that would
// otherwise be preparing the page that is now being held.
//
// The predicate, the once-per-breakage guard and the send are all
// `src/lib/publish/destinations/health/`'s; this wrapper holds no
// threshold and no condition of its own.

export async function noticeBrokenDestination(a: {
  readonly siteId: string;
  readonly now: Date;
}): Promise<EngineResult> {
  const { sendBreakageMail } = await import("@/lib/publish/destinations/health");
  // Not sending is a decided outcome, never a degradation: `not-due` is
  // the ordinary answer for a site whose destination is working, has
  // already been written about, or whose customer has been back since.
  await sendBreakageMail(a.siteId, a.now);
  return { done: true };
}
