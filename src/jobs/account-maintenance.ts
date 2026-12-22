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
import {
  accountsDueCancellation,
  accountsDueForPurge,
  noticeCancellation,
  backstopProvision,
  chaseSignIn,
  finishScanLeftRunning,
  destinationsDueHealth,
  noticeHostingEnd,
  paymentsAwaitingSignIn,
  paymentsWithoutAccounts,
  purgeAccount,
  refreshDestinationHealth,
  remindSetup,
  scansLeftRunning,
  sitesDueHostingEndNotice,
  sitesDueHostingStop,
  sitesDueSetupReminder,
  stopHosting,
  type EngineResult,
} from "@/jobs/engine";
import { MAINTENANCE_TICK_MINUTES } from "@/lib/config/constants";
import { fanOut, settle } from "./fan-out";
import type { JobDefinition, JobInput, Outcome } from "./types";

/** Every `MAINTENANCE_TICK_MINUTES`, derived from the pin rather than
 *  written twice, so the mail lands inside the first tick after the promise
 *  falls due. */
export const MAINTENANCE_CRON = `*/${MAINTENANCE_TICK_MINUTES} * * * *`;

/** A query and the hand-off that owns its rule. */
export interface Obligation {
  /** Its step's name on the platform: a renamed one is asked again by a run in flight. */
  readonly name: string;
  readonly due: () => Promise<readonly string[]>;
  readonly handOff: (subjectId: string) => Promise<EngineResult>;
  /** Asked again, each time in a step of its own, until nothing is due or this many times. Absent, once. */
  readonly batches?: number;
  /** The run waits for this moment first, and so does every obligation listed after it. */
  readonly after?: Date;
}

const OBLIGATIONS: readonly Obligation[] = Object.freeze([
  { name: "sign-in-chase", due: paymentsAwaitingSignIn, handOff: chaseSignIn },
  { name: "provision", due: paymentsWithoutAccounts, handOff: backstopProvision },
  { name: "hosting-end", due: sitesDueHostingEndNotice, handOff: noticeHostingEnd },
  { name: "hosting-stop", due: sitesDueHostingStop, handOff: stopHosting },
  { name: "purge", due: accountsDueForPurge, handOff: purgeAccount },
  // §4.3's setup reminders (REQ-025 c6). The tick asks who is due *now*
  // rather than scheduling three mails per founder in advance, which is
  // what makes "stopped at send time" true by construction: a founder who
  // finishes at hour 71 is simply not returned by the query at hour 72,
  // and there is no queue entry anywhere to cancel.
  { name: "setup-reminder", due: sitesDueSetupReminder, handOff: remindSetup },
  // §6.4's in-flight bound, kept honest. A free pass runs
  // inside the request that started it, and an invocation the platform
  // froze at its own ceiling leaves the claimed row `running` — which is
  // the column the in-flight refusal reads, so the frozen pass goes on
  // refusing that network's next visitor until something finishes the row.
  // The tick asks which rows those are rather than the route guessing on
  // the way in: staleness is a fact about a clock, and the sweep is the
  // one place in the product allowed to decide a pass is not coming back.
  { name: "stuck-scans", due: scansLeftRunning, handOff: finishScanLeftRunning },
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
          const subjects = await due();
          const settled = settle(await fanOut(subjects, handOff), null);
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
  trigger: { kind: "cron", cron: MAINTENANCE_CRON },
  idempotencyKey: [],
  concurrency: [{ limit: 1 }],
  async run(input): Promise<Outcome> {
    // One step asks for all of them, so a tick with nothing due does not cost an invocation per obligation.
    const names = await (input.step === undefined ? dueNames() : input.step("due", dueNames));
    return runObligations(OBLIGATIONS.filter(({ name }) => names.includes(name)), input);
  },
};
