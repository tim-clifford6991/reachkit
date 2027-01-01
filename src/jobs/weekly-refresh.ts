// src/jobs/weekly-refresh.ts — BUILD §11
//
// The tick is hourly, and due-ness is each site's own local Monday at its own local hour. `Mon
// 06:00 UTC` is not the trigger, and this file schedules on no UTC hour at all.
//
// One tick asks the engine which sites are due — the site's own local
// Monday at its own due hour, active access, a stated zone, and no
// measurement stamped for the week it is in — and sends each on as an
// event keyed `weekly:{site}:{week}:{hour}` to a run of its own, one at a time per
// site and five in all, so a slow site never starves the rest of Monday and
// no zone-hour is one invocation's step budget. The selection is the engine's and not this file's: three of its
// four predicates are database questions, and a job body reaches no
// database. The `(site_id, week_start)` key is likewise computed and
// enforced behind that call; this file never writes one.
//
// The due list is a step of its own, and each site's pass, its late answers and its plan are steps
// of that site's run. The same tick sends each measured week's Monday mail to a run of its own,
// once that pass has ended.
//
// Not in the kill switch's scope directly; the scan each due site starts
// is stopped at its own door, inside `claimWeekly`, before any spend.
//
// A site's first pass is a subject event too, sent once by setup with `first: true` under `first:{site}`: it measures as onboarding needs,
// plans the first week and releases the founder, and sends no Monday mail. A changed market sends it once more with `again: true`.
import { isTestCustomer } from "@/lib/test-customer/mark";
import { JOB_SUBJECT_CONCURRENCY, LLM_RUN_THROTTLE, RESEARCH_COLLECT, TIMING, WEEK_RESEARCH } from "@/lib/config/constants";
import { withDbLane } from "@/lib/db/rest";
import type { OwedMail } from "@/lib/mail/weekly/owed";
import { parseDomain } from "@/lib/scan/domain";
import { claimWeekly, dueSites, finishWeekly, measureWeekly, refreshWeeklyKnowledge, watchedSteps, type DueSite, type WeeklyOutcome } from "@/lib/scan/weekly";
import { runFirstPass } from "@/lib/scan/weekly/first";
import { activeSites, generateDraft } from "./engine";
import { killSwitchEngaged } from "./kill-switch";
import { sendSubjects, settle } from "./fan-out";
import { requiredString } from "./payload";
import { firstDate, tickHour } from "./site-clock";
import { CRONS } from "./schedule";
import type { EngineResult, JobDefinition, JobInput, Outcome, StepRunner } from "./types";

/** A pass's admin database requests in flight at once: the database API's pool is small and people share it. */
const PASS_DB_LANES = 4;

/** One site's pass, its body and each step in a bounded database lane: a step body may run outside the body's context. */
function weeklySite(input: JobInput): Promise<Outcome> {
  const step = input.step;
  const laned = step === undefined ? input : { ...input, step: <T>(name: string, body: () => Promise<T>) => step(name, () => withDbLane(PASS_DB_LANES, body)) };
  return withDbLane(PASS_DB_LANES, () => sitePass(laned));
}

/** One site's week, measured and planned in its own steps, or its mail sent. */
async function sitePass(input: JobInput): Promise<Outcome> {
  const { siteId, domain, zone, weekStart, at } = input.data;
  if (input.data.first === true) return firstPass(input);
  if (input.data.tell === true) return tellWeek(input);
  if (input.data.read === true) return readAgain(input);
  if ([siteId, domain, zone, weekStart, at].some((field) => typeof field !== "string")) {
    throw new TypeError("weekly/refresh: a site run needs siteId, domain, zone, weekStart and at");
  }
  const result = await startWeeklyScan({
    siteId: siteId as string,
    domain: domain as string,
    zone: zone as string,
    weekStart: weekStart as string,
    now: new Date(at as string),
    early: input.data.early === true,
    ...(input.step === undefined ? {} : { step: input.step }),
    ...(input.attempt === undefined ? {} : { attempt: input.attempt }),
  });
  return "degraded" in result ? { outcome: "degraded", subjectId: siteId as string, step: result.degraded } : { outcome: "ran", subjectId: siteId as string };
}

/** A measured week's Monday mail, in one step. */
async function tellWeek(input: JobInput): Promise<Outcome> {
  const [siteId, scanId, weekStart, zone, at] = ["siteId", "scanId", "weekStart", "zone", "at"].map((field) => requiredString(input, field)) as [string, string, string, string, string];
  const tell = () => sendWeeklyMail({ siteId, scanId, weekStart, zone, now: new Date(at) });
  const result = await (input.step === undefined ? tell() : input.step(`tell-${siteId}`, tell));
  return "degraded" in result ? { outcome: "degraded", subjectId: siteId, step: result.degraded } : { outcome: "ran", subjectId: siteId };
}

/** The customer's re-read of their website: the day's facts refresh, and nothing of the week. */
async function readAgain(input: JobInput): Promise<Outcome> {
  const siteId = requiredString(input, "siteId");
  if (killSwitchEngaged()) return { outcome: "stopped", subjectId: siteId, by: "kill-switch" };
  const read = async () => (await import("@/lib/generate/day-refresh")).refreshDayFacts(siteId);
  await (input.step === undefined ? read() : input.step(`read-again-${siteId}`, read));
  return { outcome: "ran", subjectId: siteId };
}

/** A site's first pass. This run is outside the kill switch's scope, so the switch is read here before any spend. */
async function firstPass(input: JobInput): Promise<Outcome> {
  const { siteId, domain } = input.data;
  if (typeof siteId !== "string" || typeof domain !== "string") throw new TypeError("weekly/refresh: a first pass needs siteId and domain");
  if (killSwitchEngaged()) return { outcome: "stopped", subjectId: siteId, by: "kill-switch" };
  // A retry reads the same public-suffix list, so an unlisted domain stops here once instead of dead-lettering.
  if (!parseDomain(domain).ok) return { outcome: "stopped", subjectId: siteId, by: "domain_unlisted" };
  const result = await startFirstPass({ siteId, domain, remeasure: input.data.again === true, ...(input.step === undefined ? {} : { step: input.step }) });
  return "degraded" in result ? { outcome: "degraded", subjectId: siteId, step: result.degraded } : { outcome: "ran", subjectId: siteId };
}

/** Setup's send of a site's first pass, keyed on the site, its address and its newest pass: a second send is dropped or finds the pass ended,
 *  and an address given after another address's pass, even one given before, is sent anew. */
export async function sendFirstPass(a: { siteId: string; domain: string }): Promise<void> {
  const [{ sendSubjectEvents }, { latestPass }] = await Promise.all([import("./client"), import("@/lib/scan/deep/remeasure")]);
  const after = (await latestPass(a.siteId))?.id ?? "none";
  await sendSubjectEvents("weekly/refresh", [{ key: `first:${a.siteId}:${a.domain}:${after}`, data: { siteId: a.siteId, domain: a.domain, first: true } }]);
}

/** A changed market's check: the first pass once more, on the row its request claimed, under that row's key, so each allowed press starts exactly one pass. */
export async function sendAgain(a: { scanId: string; siteId: string; domain: string }): Promise<void> {
  const { sendSubjectEvents } = await import("./client");
  await sendSubjectEvents("weekly/refresh", [{ key: `again:${a.siteId}:${a.scanId}`, data: { siteId: a.siteId, domain: a.domain, first: true, again: true } }]);
}

/** *Read My Site Again Now*, keyed on the UTC day its limit counts. */
export async function sendReadAgain(siteId: string, now: Date): Promise<void> {
  const { sendSubjectEvents } = await import("./client");
  await sendSubjectEvents("weekly/refresh", [{ key: `read-again:${siteId}:${now.toISOString().slice(0, 10)}`, data: { siteId, read: true } }]);
}

/** A due site's event: the tick's hour is in the key, so a week released by a failed pass is taken again on the next tick
 *  rather than dropped as a seen id; the claim, not the key, keeps one measurement a week. */
export function weekEvent(site: DueSite, now: Date) {
  return { key: `weekly:${site.siteId}:${site.weekStart}:${tickHour(now).toISOString()}`, data: { ...site, at: now.toISOString() } };
}

/** An owed mail's event, keyed on the hour too, so one that did not go is tried again on the next tick; the row's stamp keeps it to one. */
function mailEvent(mail: OwedMail, now: Date) {
  return { key: `monday-mail:${mail.scanId}:${tickHour(now).toISOString()}`, data: { ...mail, at: now.toISOString(), tell: true } };
}

/** Starts one site's weekly pass. The hourly tick mails what it found (`src/lib/mail/weekly/owed.ts`), once the pass has ended.
 *
 *  `weekStart` is the site-local Monday the run belongs to; the `unique (site_id, week_start)
 *  where tier = 'weekly'` constraint makes a second delivery of the same key start nothing.
 *  **Each obligation is a step of its own**: the pass is measured, its knowledge refreshed, its late answers read
 *  in up to `TIMING.weeklyCollectRounds` steps, its topics derived, the week judged, and its best rows researched and committed. The judgement
 *  is once per `(publication_id, week_start)` and the week's record once per site and week, so a re-delivery adds nothing. */
export async function startWeeklyScan(
  a: DueSite & { readonly now: Date; readonly step?: StepRunner; readonly attempt?: number; readonly early?: boolean }
): Promise<EngineResult> {
  const { siteId, domain, zone, now, weekStart } = a, watch = watchedSteps(a.step ?? ((_name, body) => body()), { siteId, attempt: a.attempt ?? 0 }), step = watch.step;
  const pass = { siteId, domain, zone, now, ...(a.early === true ? { early: true, weekStart } : {}) };
  // Each a step of its own: a retried step measures on the row its first attempt claimed, and each fits the function limit.
  const claim = await step(`claim-${siteId}`, () => claimWeekly(pass));
  // Before the week is measured, so its proof and its topics stand on this week's reading. A step that dies for good costs its reading, never the week.
  const google = await import("@/lib/google/connection");
  if (!("ran" in claim) && google.connectionsPossible("search_console")) {
    await step(`google-${siteId}`, () => google.readConnection({ siteId, domain, now })).catch((error) => google.log("google_connection_failed", { siteId, message: String(error) }));
  }
  const scanned = "ran" in claim ? claim : { claim, measured: await step(`scan-${siteId}`, () => measureWeekly(pass, claim)) };
  // What the week says about the business is stored before its topics are judged on it; a week about to be released reads nothing more.
  // A read that died for good costs itself, never the week's topics.
  let readsDied = false;
  try {
    if (!("ran" in scanned) && scanned.measured.status !== "failed" && (await step(`knowledge-${siteId}`, () => refreshWeeklyKnowledge(pass, scanned.claim)))) {
      const { scanId } = scanned.claim;
      // The searches and the tracked prompts whose paid tasks outlived the pass, each read in its own step, since both rewrite the report.
      for (let round = 1, until = () => Date.now() + TIMING.paidPassCeilingS * 1000; round <= TIMING.weeklyCollectRounds; round += 1) {
        const serps = await step(`late-serps-${siteId}-${round}`, async () => (await import("@/lib/scan/finish-reads")).finishLateSerps({ scanId, now, untilMs: until() }));
        const { left } = await step(`late-answers-${siteId}-${round}`, async () => (await import("@/lib/scan/weekly/collect")).collectLateAnswers({ scanId, siteId, domain, untilMs: until() }));
        if (left + serps.left === 0) break;
      }
    }
  } catch (error) {
    readsDied = true;
    console.warn(JSON.stringify({ event: "weekly_reads_died", siteId, detail: String(error) }));
  }
  const scanId = "ran" in scanned ? undefined : scanned.claim.scanId;
  let outcome: WeeklyOutcome | undefined;
  try {
    // Search Console and this week's rows, per page, before topics are derived and the week judged, since `seen` reads URL Inspection. Never throws.
    await step(`search-${a.siteId}`, async () => {
      const { readSearchEngines } = await import("@/lib/publish/destinations/hosted/search-engines");
      await readSearchEngines({ siteId: a.siteId, now: a.now, ...(scanId === undefined ? {} : { scanId }) });
    });
    outcome = "ran" in scanned ? scanned : await step(`supply-${siteId}`, () => finishWeekly(pass, scanned.claim, scanned.measured));

    if (scanId !== undefined && outcome.ran && outcome.status !== "failed") {
      await step(`market-changes-${a.siteId}`, async () => (await import("@/lib/scan/weekly/market-changes")).recordMarketChanges({ scanId, siteId: a.siteId, weekStart: a.weekStart, now: a.now }));
    }

    // SPEC §7: the week judged, its best rows' own SERPs bought and their research checked, then committed before it is told.
    if (outcome.ran && outcome.status !== "failed") {
      const [{ askWeekResearch, checkWeekResearch, findWeekSources }, { commitWeek, judgedWeekRows, judgeWeekTopics }] = await Promise.all([import("@/lib/generate/research-queue"), import("@/lib/scan/weekly/commit")]);
      const week = { siteId: a.siteId, scanId: outcome.scanId, weekStart: a.weekStart, now: a.now };
      // With no scan named it is offered no news, whose outcome would reach the owner's digest as a customer's.
      const judged = await step(`judge-${a.siteId}`, () => judgeWeekTopics(isTestCustomer(domain) ? { siteId, weekStart, now } : week));
      const rows = await step(`judged-${a.siteId}`, () => judgedWeekRows({ siteId, now, judged })), at = (n: number) => rows.slice(n * WEEK_RESEARCH.batch, (n + 1) * WEEK_RESEARCH.batch);
      let left = await step(`research-post-${a.siteId}`, () => askWeekResearch({ ...week, rows, waitMs: RESEARCH_COLLECT.askMs }));
      for (let n = 1; left > 0 && n <= TIMING.weeklyCollectRounds; n++) left = await step(`research-collect-${a.siteId}-${n}`, () => askWeekResearch({ ...week, rows, waitMs: RESEARCH_COLLECT.stepMs }));
      const checks: Awaited<ReturnType<typeof checkWeekResearch>> = [];
      for (let n = 0; at(n).length > 0; n++) checks.push(...(await step(`research-check-${a.siteId}-${n}`, () => checkWeekResearch({ ...week, rows: at(n) }))));
      await step(`commit-${a.siteId}`, () => commitWeek({ ...week, rows, checks }));
      for (let n = 1, left = 1; left > 0 && n <= TIMING.weeklyCollectRounds; n++) left = (await step(`facts-${a.siteId}-${n}`, async () => (await import("@/lib/fact-changes")).correctChangedFacts({ siteId: a.siteId, pass: { domain: a.domain, scanId: week.scanId }, now: a.now, untilMs: Date.now() + TIMING.paidPassCeilingS * 1000 }))).left;
      await step(`links-${a.siteId}`, async () => (await import("@/lib/generate/unlink-gone")).unlinkGonePages({ siteId: a.siteId, domain: a.domain, since: a.now }));
      // Last, on what the week's sum has left: a topic it does not reach has its sources found on its day.
      for (let n = 1, still = 1; still > 0 && n <= TIMING.weeklyCollectRounds; n++) still = await step(`sources-${a.siteId}-${n}`, () => findWeekSources({ ...week, waitMs: n === 1 ? RESEARCH_COLLECT.askMs : RESEARCH_COLLECT.stepMs }));
    }
  } finally {
    // Also where a step above died for good, supply too: the week is measured, so its mail is owed whatever became of its plan.
    const failed = outcome === undefined ? "ran" in scanned || scanned.measured.status === "failed" : !outcome.ran || outcome.status === "failed";
    if (scanId !== undefined && !failed) {
      await step(`mail-owed-${siteId}`, async () => (await import("@/lib/mail/weekly/owed")).mailOwed({ siteId, scanId }));
    }
  }
  const hot = await import("@/lib/hot/offer"), unstored = await step(`hot-${siteId}`, () => hot.topicUnstored(siteId, scanId ?? null));
  if (outcome.ran && outcome.status === "degraded") return { degraded: outcome.unmeasured.join(",") };
  // A week the vendor refused for credit is still due.
  if (outcome.ran && outcome.status === "failed" && outcome.because !== undefined) return { degraded: outcome.because };
  if (unstored) return { degraded: hot.HOT_FAILED };
  return watch.died() || readsDied ? { degraded: "step-retried" } : { done: true };
}

/** The measured weeks whose Monday mail is due this hour. */
async function weeklyMailsOwed(now: Date): Promise<readonly OwedMail[]> {
  return (await import("@/lib/mail/weekly/owed")).owedMails(now);
}

/** Sends one, or stores why not; only one that could not be written or sent degrades the run. */
async function sendWeeklyMail(a: OwedMail & { readonly now: Date }): Promise<EngineResult> {
  const unsent = await (await import("@/lib/mail/weekly/owed")).sendOwedMail(a);
  return unsent === "not-composable" || unsent === "mail-failed" ? { degraded: `digest:${unsent}` } : { done: true };
}

/** A site's first pass (`weekly/refresh` with `first: true`): setup's, and each changed market's on the row its request claimed. */
async function startFirstPass(a: {
  readonly siteId: string;
  readonly domain: string;
  readonly step?: StepRunner;
  readonly remeasure?: boolean;
}): Promise<EngineResult> {
  const { siteId } = a;
  const pass = await runFirstPass({
    ...a,
    // SPEC §5: setup reaches `/app` with a first draft, started before the release; its outcome is logged, since a site not yet draftable is no degraded pass.
    beforeRelease: (step) => kickOffFirstDraft({ siteId, step }),
  });
  return pass.status === "degraded" ? { degraded: "deep-pass" } : { done: true };
}

/**
 * The first draft, started when onboarding's pass ends.
 *
 * The draft tick's own selection, for one site, without waiting for the
 * site's due hour: a site the tick would not draft for (no zone, not
 * paying, no destination a page could reach) is not drafted for here
 * either. The draft is for `firstDate`, and `generateDayPage` refuses a date
 * that already has one, so this and a later tick never write two.
 *
 * Each topic takes the pass's own durable steps, as the daily run's do, so
 * a slow write is one step's time and never the whole draft's.
 *
 * Never a throw: the onboarding pass already ran and released its founder,
 * and a job that re-ran it because a first page could not be written would
 * spend a second paid pass.
 */
export async function kickOffFirstDraft(a: { readonly siteId: string; readonly step: StepRunner }): Promise<EngineResult> {
  try {
    // Held in a step: every step after it is an invocation with a clock of its own.
    const day = await a.step("first-draft-day", async () => {
      const now = new Date(), site = (await activeSites()).sites.find((row) => row.siteId === a.siteId);
      return site === undefined ? null : { publishDate: await firstDate(now, site), now: now.toISOString() };
    });
    if (day === null) return { degraded: "first-draft:not-selected" };
    const step: StepRunner = (name, body) => a.step(`first-draft-${name}`, body);
    // The first judgement may have given no answer, and a first page is chosen only from judged topics.
    await (await import("@/lib/opportunities/judge")).judgeWhereNone(a.siteId, new Date(day.now), step);
    const outcome = await generateDraft({
      siteId: a.siteId,
      publishDate: day.publishDate,
      now: new Date(day.now),
      // The write takes minutes, and the page's window is counted from its end.
      clock: () => new Date(),
      waits: false,
      step,
    });
    return "degraded" in outcome ? { degraded: `first-draft:${outcome.degraded}` } : outcome;
  } catch (error) {
    return { degraded: `first-draft:error:${String(error)}` };
  }
}

export const weeklyRefresh: JobDefinition = {
  id: "weekly/refresh",
  trigger: { kind: "cron", cron: CRONS["weekly/refresh"] },
  idempotencyKey: [],
  perSubject: weeklySite,
  concurrency: [{ key: "siteId", shared: true, limit: 1 }, { limit: JOB_SUBJECT_CONCURRENCY }],
  throttle: LLM_RUN_THROTTLE,
  // A founder waits on the first pass, so it never queues behind a Monday.
  ahead: "first",
  async run(input): Promise<Outcome> {
    const step = input.step;
    // Read once outside any step, so an hour with nothing due costs one invocation.
    const [found, unmailed] = await Promise.all([dueSites(input.now), weeklyMailsOwed(input.now)]);
    const due = step === undefined || found.length === 0 ? found : await step("due", () => dueSites(input.now));
    const owed = step === undefined || unmailed.length === 0 ? unmailed : await step("mails-owed", () => weeklyMailsOwed(input.now));
    if (due.length === 0 && owed.length === 0) return { outcome: "skipped", subjectId: null, reason: "not-due" };

    const results = await sendSubjects(input, [...due.map((site) => weekEvent(site, input.now)), ...owed.map((mail) => mailEvent(mail, input.now))], weeklySite);
    return settle(results, null);
  },
};
