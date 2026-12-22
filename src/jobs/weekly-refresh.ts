// src/jobs/weekly-refresh.ts — BUILD §11
//
// "`weekly/refresh` · Mon 06:00 UTC" as ADR-060 rules it: the tick is
// hourly and due-ness is each site's own local Monday at its own local
// hour. `Mon 06:00 UTC` is not the trigger, and this file schedules on no
// UTC hour at all.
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
// The due list is a step of its own (#1160), and each site's pass, its
// late answers and its plan are steps of that site's run. The same tick sends each
// measured week's Monday mail to a run of its own, once that pass has ended.
//
// Not in the kill switch's scope directly; the scan each due site starts
// is stopped at its own door, inside `claimWeekly`, before any spend.
//
// A site's first pass is a subject event too, sent once by setup with `first: true` under `first:{site}`: it measures as onboarding needs,
// plans the first week and releases the founder, and sends no Monday mail. *Measure again* sends it once more with `again: true`.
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
import { nextPublishDate, tickHour } from "./site-clock";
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
  if ([siteId, domain, zone, weekStart, at].some((field) => typeof field !== "string")) {
    throw new TypeError("weekly/refresh: a site run needs siteId, domain, zone, weekStart and at");
  }
  // A re-run is one run per key the owner sends, so it needs its own.
  if (input.data.rerun === true && typeof input.data.key !== "string") throw new TypeError("weekly/refresh: a re-run needs its own key");
  const result = await startWeeklyScan({
    siteId: siteId as string,
    domain: domain as string,
    zone: zone as string,
    weekStart: weekStart as string,
    now: new Date(at as string),
    early: input.data.early === true,
    ...(input.data.rerun === true && typeof input.data.key === "string" ? { rerun: { key: input.data.key, mail: input.data.mail === true } } : {}),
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

/** Setup's send of a site's first pass, keyed on the site: a second send inside the platform's window is dropped, and one after it finds the pass ended. */
export async function sendFirstPass(a: { siteId: string; domain: string }): Promise<void> {
  const { sendSubjectEvents } = await import("./client");
  await sendSubjectEvents("weekly/refresh", [{ key: `first:${a.siteId}`, data: { siteId: a.siteId, domain: a.domain, first: true } }]);
}

/** *Measure again*: the first pass once more, on the row its request claimed, under that row's key, so each allowed press starts exactly one pass. */
export async function sendAgain(a: { scanId: string; siteId: string; domain: string; at?: Date }): Promise<void> {
  const { sendSubjectEvents } = await import("./client");
  await sendSubjectEvents("weekly/refresh", [{ key: `again:${a.siteId}:${a.scanId}`, data: { siteId: a.siteId, domain: a.domain, first: true, again: true }, ...(a.at === undefined ? {} : { at: a.at }) }]);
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
 *  **Each obligation is a step of its own**: the pass records what it measured, its late answers are read
 *  in up to `TIMING.weeklyCollectRounds` steps, the week is judged, and its best rows researched and committed. The judgement
 *  is once per `(publication_id, week_start)` and the week's record once per site and week, so a re-delivery adds nothing. */
export async function startWeeklyScan(
  a: DueSite & { readonly now: Date; readonly step?: StepRunner; readonly attempt?: number; readonly early?: boolean; readonly rerun?: Rerun }
): Promise<EngineResult> {
  const { siteId, domain, zone, now, weekStart } = a, watch = watchedSteps(a.step ?? ((_name, body) => body()), { siteId, attempt: a.attempt ?? 0 }), step = watch.step;
  const pass = { siteId, domain, zone, now, ...(a.early === true ? { early: true, weekStart } : {}), ...(a.rerun === undefined ? {} : { rerun: { mail: a.rerun.mail }, weekStart }) };
  // The claim, the scan and its supply are steps of their own: a retried step measures on the row its first attempt claimed, and each fits the function limit.
  const claim = await step(`claim-${siteId}`, () => claimWeekly(pass));
  const scanned = "ran" in claim ? claim : { claim, measured: await step(`scan-${siteId}`, () => measureWeekly(pass, claim)) };
  let outcome: WeeklyOutcome = "ran" in scanned ? scanned : await step(`supply-${siteId}`, () => finishWeekly(pass, scanned.claim, scanned.measured));
  // A refused re-run touches nothing further; every re-run records what it cost.
  const recorded = (rerun: Rerun) => step(`rerun-${siteId}`, async () => (await import("@/lib/scan/weekly/rerun")).recordRerun({ siteId, weekStart, key: rerun.key, outcome }));
  if (a.rerun !== undefined && !outcome.ran) { const { because } = outcome; return recorded(a.rerun).then(() => ({ degraded: because })); }

  try {
    if (outcome.ran && outcome.status !== "failed") {
      const scanId = outcome.scanId;
      // The knowledge read keeps its own clock, so it never shares the pass's invocation.
      await step(`knowledge-${a.siteId}`, () => refreshWeeklyKnowledge({ scanId, siteId: a.siteId, domain: a.domain }));
      // The searches and the tracked prompts whose paid tasks outlived the pass, each read in its own step, since both rewrite the report.
      for (let round = 1, until = () => Date.now() + TIMING.paidPassCeilingS * 1000; round <= TIMING.weeklyCollectRounds; round += 1) {
        const serps = await step(`late-serps-${a.siteId}-${round}`, async () => (await import("@/lib/scan/finish-reads")).finishLateSerps({ scanId, now: a.now, untilMs: until() }));
        if (serps.done === true) outcome = { ran: true, scanId, status: "done" };
        const { left } = await step(`late-answers-${a.siteId}-${round}`, async () => (await import("@/lib/scan/weekly/collect")).collectLateAnswers({ scanId, siteId: a.siteId, domain: a.domain, untilMs: until() }));
        if (left + serps.left === 0) break;
      }
      await step(`market-changes-${a.siteId}`, async () => (await import("@/lib/scan/weekly/market-changes")).recordMarketChanges({ scanId, siteId: a.siteId, weekStart: a.weekStart, now: a.now, ...(a.rerun === undefined ? {} : { again: true as const }) }));
    }

    // Search Console and the stored rows, per page, before the week is judged, since `seen` reads URL Inspection. Never throws.
    await step(`search-${a.siteId}`, async () => {
      const { readSearchEngines } = await import("@/lib/publish/destinations/hosted/search-engines");
      await readSearchEngines({ siteId: a.siteId, now: a.now, again: a.rerun !== undefined });
    });

    // SPEC §7: the week judged, its best rows' own SERPs bought and their research checked, then committed before it is told.
    if (outcome.ran && outcome.status !== "failed") {
      const [{ askWeekResearch, checkWeekResearch }, { commitWeek, judgeWeekRows }] = await Promise.all([import("@/lib/generate/research-queue"), import("@/lib/scan/weekly/commit")]);
      const week = { siteId: a.siteId, scanId: outcome.scanId, weekStart: a.weekStart, now: a.now };
      const rows = await step(`judge-${a.siteId}`, () => judgeWeekRows(week)), at = (n: number) => rows.slice(n * WEEK_RESEARCH.batch, (n + 1) * WEEK_RESEARCH.batch);
      let left = await step(`research-post-${a.siteId}`, () => askWeekResearch({ ...week, rows, waitMs: RESEARCH_COLLECT.askMs }));
      for (let n = 1; left > 0 && n <= TIMING.weeklyCollectRounds; n++) left = await step(`research-collect-${a.siteId}-${n}`, () => askWeekResearch({ ...week, rows, waitMs: RESEARCH_COLLECT.stepMs }));
      const checks: Awaited<ReturnType<typeof checkWeekResearch>> = [];
      for (let n = 0; at(n).length > 0; n++) checks.push(...(await step(`research-check-${a.siteId}-${n}`, () => checkWeekResearch({ ...week, rows: at(n) }))));
      await step(`commit-${a.siteId}`, () => commitWeek({ ...week, rows, checks, again: a.rerun !== undefined }));
      for (let n = 1, left = 1; left > 0 && n <= TIMING.weeklyCollectRounds; n++) left = (await step(`facts-${a.siteId}-${n}`, async () => (await import("@/lib/fact-changes")).correctChangedFacts({ siteId: a.siteId, domain: a.domain, scanId: week.scanId, now: a.now, untilMs: Date.now() + TIMING.paidPassCeilingS * 1000 }))).left;
      await step(`links-${a.siteId}`, async () => (await import("@/lib/generate/unlink-gone")).unlinkGonePages({ siteId: a.siteId, domain: a.domain, since: a.now }));
    }
  } finally {
    // Also where a step above died for good: the week is measured, so its mail is owed whatever became of its plan.
    if (outcome.ran && outcome.status !== "failed") {
      const scanId = outcome.scanId;
      await step(`mail-owed-${siteId}`, async () => (await import("@/lib/mail/weekly/owed")).mailOwed({ siteId, scanId, asked: a.rerun?.mail === true }));
    }
  }
  const hot = await import("@/lib/hot/offer"), scanId = outcome.ran ? outcome.scanId : null, unstored = await step(`hot-${siteId}`, () => hot.topicUnstored(siteId, scanId));
  if (a.rerun !== undefined) await recorded(a.rerun);
  if (outcome.ran && outcome.status === "degraded") return { degraded: outcome.unmeasured.join(",") };
  // A week the vendor refused for credit is still due.
  if (outcome.ran && outcome.status === "failed" && outcome.because !== undefined) return { degraded: outcome.because };
  if (unstored) return { degraded: hot.HOT_FAILED };
  return watch.died() ? { degraded: "step-retried" } : { done: true };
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

/** The owner's re-run of a test site's week: its own idempotency key, and whether the Monday mail goes again. */
type Rerun = { readonly key: string; readonly mail: boolean };

/** A site's first pass (`weekly/refresh` with `first: true`): setup's, and each *Measure again* on the row its request claimed. */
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
    beforeRelease: async () => {
      const first = await kickOffFirstDraft({ siteId, now: new Date() });
      console.log(JSON.stringify({ event: "first_draft", siteId, outcome: first }));
    },
  });
  return pass.status === "degraded" ? { degraded: "deep-pass" } : { done: true };
}

/**
 * The first draft, started when onboarding's pass ends.
 *
 * The draft tick's own selection, for one site, without waiting for the
 * site's due hour: a site the tick would not draft for (no zone, not
 * paying, no destination a page could reach) is not drafted for here
 * either. The draft is for the first date whose publish time is at least
 * the veto window away, and `generateDayPage` refuses a date
 * that already has one, so this and a later tick never write two.
 *
 * Never a throw: the onboarding pass already ran and released its founder,
 * and a job that re-ran it because a first page could not be written would
 * spend a second paid pass.
 */
async function kickOffFirstDraft(a: { readonly siteId: string; readonly now: Date }): Promise<EngineResult> {
  try {
    const selection = await activeSites();
    if (selection.held !== null) return { degraded: `first-draft:held:${selection.held}` };
    const site = selection.sites.find((row) => row.siteId === a.siteId);
    if (site === undefined) return { degraded: "first-draft:not-selected" };
    const outcome = await generateDraft({
      siteId: a.siteId,
      publishDate: nextPublishDate(a.now, site),
      now: a.now,
    });
    return "degraded" in outcome ? { degraded: `first-draft:${outcome.degraded}` } : outcome;
  } catch (error) {
    console.log(JSON.stringify({ event: "first_draft_not_started", siteId: a.siteId, detail: String(error) }));
    return { degraded: "first-draft:error" };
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
