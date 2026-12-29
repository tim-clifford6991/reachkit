// src/jobs/account-maintenance.ts — BUILD §11
//
// The obligations that fall due on a clock and that no read path can serve. This tick is their trigger and nothing
// more: each returned subject goes straight back to the module that owns its rule, so no predicate over a timestamp,
// no threshold and no domain logic lives here. What falls due once a day is `account-daily.ts`'s.
//
// Not in the kill switch's scope: halting it would hold a purge, withhold a hosting notice and strand a paid customer
// waiting for a sign-in link, none of which is spend.
//
// **What makes a second delivery harmless.** Each obligation asks what is due and hands it off inside one step, and at
// most one step of this job runs at a time, so a second tick asks after the first has stamped its row. A step that is
// retried asks again and finds only what is still due.
import { sendSetupReminder, sitesDueSetupReminder } from "@/lib/mail/setup/reminders";
import { fanOut, settle } from "./fan-out";
import { CRONS } from "./schedule";
import type { EngineResult, JobDefinition, JobInput, Outcome } from "./types";

/** A query and the hand-off that owns its rule. */
export interface Obligation {
  /** Its step's name on the platform: a renamed one is asked again by a run in flight. */
  readonly name: string;
  readonly due: () => Promise<readonly string[]>;
  /** `startedMs` is when the step all its subjects share began. */
  readonly handOff: (subjectId: string, startedMs: number) => Promise<EngineResult>;
  /** Asked again, each time in a step of its own, until nothing is due or this many times. Absent, once. */
  readonly batches?: number;
  /** The run waits for this moment first, and so does every obligation listed after it. */
  readonly after?: Date;
}

// Each call imports its module when it is made: a static import would put a database client in every graph this file is in.

async function paymentsAwaitingSignIn(): Promise<readonly string[]> {
  const { paymentsAwaitingSignIn: due } = await import("@/lib/account/provisioning/due-work");
  return due(new Date());
}

/** The answers that leave nothing owed; any other is a mail that failed and is tried again until its tries are used (SPEC §8). */
const NOTHING_OWED: ReadonlySet<string> = new Set(["no_account", "already_chased", "signed_in", "not_due", "not-due", "live", "cancelled", "suppressed", "stopped"]);

export const mailResult = (mail: string, because: string): EngineResult => (NOTHING_OWED.has(because) ? { done: true } : { degraded: `${mail}:${because}` });

async function chaseSignIn(paymentId: string): Promise<EngineResult> {
  const { chaseSignIn: chase } = await import("@/lib/account/provisioning/chase");
  const outcome = await chase(paymentId);
  return outcome.chased ? { done: true } : mailResult("chase", outcome.because);
}

async function paymentsWithoutAccounts(): Promise<readonly string[]> {
  const { paymentsWithoutAccounts: due } = await import("@/lib/account/provisioning/due-work");
  return due(new Date());
}

async function backstopProvision(paymentId: string): Promise<EngineResult> {
  const { backstopProvision: backstop } = await import("@/lib/account/provisioning/backstop");
  const outcome = await backstop(paymentId);
  return outcome.provisioned ? { done: true } : { degraded: `backstop:${outcome.because}` };
}

async function renewalsAwaited(): Promise<readonly string[]> {
  const { renewalsAwaited: due } = await import("@/lib/account/billing");
  return due(new Date());
}

async function renewFromStripe(userId: string): Promise<EngineResult> {
  await (await import("@/lib/account/billing")).renewFromStripe(userId);
  return { done: true };
}

async function sitesDueHostingEndNotice(): Promise<readonly string[]> {
  const { sitesDueHostingEndNotice: due } = await import("@/lib/account/billing");
  return due(new Date());
}

async function noticeHostingEnd(siteId: string): Promise<EngineResult> {
  const { sendHostingEndNotice } = await import("@/lib/account/billing");
  const outcome = await sendHostingEndNotice(siteId);
  return outcome.sent ? { done: true } : mailResult("hosting-end", outcome.because);
}

async function accountsDueForPurge(): Promise<readonly string[]> {
  const { accountsDueForPurge: due } = await import("@/lib/account/lifecycle");
  return due(new Date());
}

async function purgeAccount(accountId: string): Promise<EngineResult> {
  const { purgeAccount: purge } = await import("@/lib/account/lifecycle");
  // A purge that cannot clear a row throws, and the tick lets it: it means
  // data promised gone at thirty days is still present, which is not a
  // degraded run to record and carry on from.
  await purge(accountId);
  return { done: true };
}

async function remindSetup(siteId: string): Promise<EngineResult> {
  const outcome = await sendSetupReminder(siteId);
  return outcome.sent ? { done: true } : mailResult("setup-reminder", outcome.reason);
}

/** Every free or weekly scan left `running` past the bound its pass ends
 *  within. */
export async function scansLeftRunning(): Promise<readonly string[]> {
  const { scansLeftRunning: due } = await import("@/lib/scan/stuck");
  return due(new Date());
}

/** Finishes one of them. Never a degradation: a row the sweep found and
 *  finished is the sweep doing its whole job, and a row that finished
 *  itself between the query and the write is the guard doing its — the
 *  module's own log line records which of the two it was. */
export async function finishScanLeftRunning(scanId: string): Promise<EngineResult> {
  const { finishScanLeftRunning: finish } = await import("@/lib/scan/stuck");
  await finish(scanId);
  return { done: true };
}

async function correctionsLeftRunning(): Promise<readonly string[]> {
  const { correctionsLeftRunning: due } = await import("@/lib/scan/correction");
  return due();
}

async function freeCorrectionLeftRunning(scanId: string): Promise<EngineResult> {
  const { freeCorrectionLeftRunning: free } = await import("@/lib/scan/correction");
  await free(scanId);
  return { done: true };
}

async function accountsDueCancellation(): Promise<readonly string[]> {
  const { accountsDueCancellation: due } = await import("@/lib/mail/retention");
  return due();
}

async function noticeCancellation(userId: string): Promise<EngineResult> {
  const { sendCancellation } = await import("@/lib/mail/retention");
  const outcome = await sendCancellation(userId);
  return outcome.sent ? { done: true } : mailResult(outcome.kind, outcome.reason);
}

async function destinationsDueHealth(): Promise<readonly string[]> {
  const { destinationsDueHealth: due } = await import("@/lib/publish/destinations/health");
  return due(new Date());
}

async function refreshDestinationHealth(destinationId: string): Promise<EngineResult> {
  const { checkHealth } = await import("@/lib/publish/destinations/health");
  // Whatever state it finds is an answer and is recorded; a broken
  // destination is the founder's to fix, not a degraded tick.
  await checkHealth(destinationId);
  return { done: true };
}

const OBLIGATIONS: readonly Obligation[] = Object.freeze([
  { name: "sign-in-chase", due: paymentsAwaitingSignIn, handOff: chaseSignIn },
  { name: "provision", due: paymentsWithoutAccounts, handOff: backstopProvision },
  // Before the hosting notice, so a charged renewal whose event was lost is applied before access is judged ended.
  { name: "renewal", due: renewalsAwaited, handOff: renewFromStripe },
  { name: "hosting-end", due: sitesDueHostingEndNotice, handOff: noticeHostingEnd },
  { name: "purge", due: accountsDueForPurge, handOff: purgeAccount },
  // §4.3's setup reminders. The tick asks who is due *now* rather than scheduling three mails per
  // founder in advance, which is what makes "stopped at send time" true by construction: a founder
  // who finishes at hour 71 is simply not returned by the query at hour 72, and there is no queue
  // entry anywhere to cancel.
  { name: "setup-reminder", due: () => sitesDueSetupReminder(), handOff: remindSetup },
  // §6.4's in-flight bound, kept honest. A free pass runs
  // inside the request that started it, and an invocation the platform
  // froze at its own ceiling leaves the claimed row `running` — which is
  // the column the in-flight refusal reads, so the frozen pass goes on
  // refusing that network's next visitor until something finishes the row.
  // The tick asks which rows those are rather than the route guessing on
  // the way in: staleness is a fact about a clock, and the sweep is the
  // one place in the product allowed to decide a pass is not coming back.
  { name: "stuck-scans", due: scansLeftRunning, handOff: finishScanLeftRunning },
  // A new site's pass that died, or that the kill switch or the day's spend stopped: ended, and a first pass measured again
  // once. Nothing is started while the switch is on, so a first pass waits for its release.
  {
    name: "passes-owed",
    due: async () => ((await import("./kill-switch")).killSwitchEngaged() ? [] : (await import("@/lib/scan/deep/remeasure")).passesOwed(new Date())),
    handOff: async (scanId) => {
      await (await import("@/lib/scan/deep/remeasure")).pickUpPass(scanId);
      return { done: true as const };
    },
  },
  // A process that died mid-correction left the corrected report's state behind, which offers no retry.
  { name: "stuck-corrections", due: correctionsLeftRunning, handOff: freeCorrectionLeftRunning },
  // SPEC §8: the cancellation mail, re-decided at send time.
  { name: "cancellation", due: accountsDueCancellation, handOff: noticeCancellation },
  // A mail whose own moment passed before it could be sent: the report, the Goodbye, the onboarding and broken-destination mails.
  { name: "owed-mails", due: () => import("@/lib/mail/unsent").then((m) => m.owedMails()), handOff: async (read) => (await import("@/lib/mail/unsent")).sendOwedMail(read) },
  // A destination's health, refreshed once its window has passed: no screen re-checks it.
  { name: "destination-health", due: destinationsDueHealth, handOff: refreshDestinationHealth },
  // A cached report changes when the clock changes what it says: the offer at its price deadline, each report at its age
  // boundaries. On the tick, not once a day: each falls at its own minute.
  {
    name: "report-cache",
    due: () =>
      import("@/lib/scan/report-cache").then(async (c) => {
        const now = new Date();
        if (await c.offerDeadlineCrossed(now)) c.invalidateOffer();
        return c.reportsCrossingBoundary(now);
      }),
    handOff: async (domain) => {
      (await import("@/lib/scan/report-cache")).invalidateReport(domain);
      return { done: true as const };
    },
  },
]);

/** Runs each obligation as its own step, one after another. A step that throws is retried alone by the platform, and one
 *  whose retries run out stops none behind it: the run fails with it once the last has had its turn. */
export async function runObligations(obligations: readonly Obligation[], input: JobInput): Promise<Outcome> {
  const step = input.step ?? ((_name, body) => body());
  let handedOff = 0;
  const degraded: string[] = [];
  let failed: { readonly error: unknown } | null = null;
  for (const { name, due, handOff, batches = 1, after } of obligations) {
    if (after !== undefined) await input.waitUntil?.(`${name}-after`, after);
    try {
      for (let batch = 1; batch <= batches; batch += 1) {
        const asked = await step(batch === 1 ? name : `${name}-${batch}`, async () => {
          const startedMs = Date.now(), subjects = await due();
          const settled = settle(await fanOut(subjects, (subject) => handOff(subject, startedMs)), null);
          return { subjects: subjects.length, degraded: settled.outcome === "degraded" ? settled.step : null };
        });
        if (asked.subjects === 0) break;
        handedOff += asked.subjects;
        if (asked.degraded !== null) degraded.push(asked.degraded);
      }
    } catch (error) {
      logFailed(name, error);
      // The last one: the platform does not run the body again for the step failure it saw last.
      failed = { error };
    }
  }
  if (failed !== null) throw failed.error;
  if (degraded.length > 0) return { outcome: "degraded", subjectId: null, step: degraded.join(",") };
  return handedOff === 0
    ? { outcome: "skipped", subjectId: null, reason: "no-subject" }
    : { outcome: "ran", subjectId: null };
}

function logFailed(obligation: string, error: unknown): void {
  console.error(
    JSON.stringify({ event: "maintenance_obligation_failed", obligation, message: error instanceof Error ? error.message : String(error) })
  );
}

/** The names of the obligations with something due. One whose query fails is named too, so its own step asks again. */
async function dueNames(): Promise<readonly string[]> {
  const names: string[] = [];
  for (const { name, due } of OBLIGATIONS) {
    try {
      if ((await due()).length > 0) names.push(name);
    } catch (error) {
      logFailed(name, error);
      names.push(name);
    }
  }
  return names;
}

export const accountMaintenance: JobDefinition = {
  id: "account/maintenance",
  trigger: { kind: "cron", cron: CRONS["account/maintenance"] },
  idempotencyKey: [],
  concurrency: [{ limit: 1 }],
  async run(input): Promise<Outcome> {
    // One step asks for all of them, so a tick with nothing due does not cost an invocation per obligation.
    const names = await (input.step === undefined ? dueNames() : input.step("due", dueNames));
    return runObligations(OBLIGATIONS.filter(({ name }) => names.includes(name)), input);
  },
};
