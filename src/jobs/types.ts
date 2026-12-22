// src/jobs/types.ts — BUILD §11, ARCHITECTURE `src/jobs/**`
//
// The job-id union, closed, and the
// platform-neutral shapes the registry is built from. Adding an id is a
// change to this file and to `tests/jobs/registry.test.ts`, which asserts
// the set — a tenth id cannot arrive by accident.
//
// `BUILD.md` §11's table names six jobs. `account/maintenance` is the
// seventh: the clock-triggered obligations no read path can serve (a
// payment awaiting sign-in, a payment with no account, a hosting-end
// notice, a hosting stop, an account due for purge) have no other trigger,
// and each is owned by the module that holds its rule — this tick only
// hands the subject back.
//
// `publish/retry` is the eighth (issue #200). §9's "retry x3" needs a
// trigger of its own: a retry's moment is derived from the failed row and
// re-read each hour, which a chained event cannot do. It could
// not ride an existing tick either — `draft/generate`'s is gated to the
// site's own due hour, and `account/maintenance` is deliberately outside
// the kill switch, which a job that publishes may not be.
//
// `scan/rescore` is the ninth (issue 1433): the re-score of every stored
// scan runs where the data is, asked for with a `rescore_runs` row.
//
// `scan/finish-reads` is the tenth (issue 1440): a free pass that stored a
// report with searches it chose and did not read sends it, and it reads
// them once in the background, inside the same 12¢.
//
// `lead/first-page` writes a captured lead's free page when it asks; the
// `lead/nurture` tick stays its retry.
//
// Nothing here names the job platform. `client.ts` is the one file that
// does, so replacing the platform is that file plus one route.

/** Every job, with its trigger. */
export type JobId =
  | "draft/generate" // hourly tick, due a veto window before the site's own publish time
  | "publish/execute" // sent on approval and on window open, delivered at the page's due moment
  | "publish/verify" // +24h after a publish
  | "publish/retry" // hourly tick; the retries and the veto windows whose moment has come round
  | "weekly/refresh" // hourly tick, due per site-local Monday (ADR-060)
  | "lead/nurture" // hourly tick; the free first page, then each nurture mail when it is due
  | "account/maintenance" // every MAINTENANCE_TICK_MINUTES; the obligations due at any minute
  | "account/daily" // once a UTC day; the obligations due once a day
  | "scan/rescore" // every 15 minutes; answers a re-score the master session asked for (issue 1433)
  | "scan/finish-reads" // sent by a free pass that left searches unread (issue 1440)
  | "lead/first-page"; // sent by a captured lead

/** The same ids as a value, so the registry's closure is assertable. The
 *  `satisfies` pins it to the union: a member missing here or an id not in
 *  the union is a type error, not a test failure discovered later. */
export const JOB_IDS = Object.freeze([
  "draft/generate",
  "publish/execute",
  "publish/verify",
  "publish/retry",
  "weekly/refresh",
  "lead/nurture",
  "account/maintenance",
  "account/daily",
  "scan/rescore",
  "scan/finish-reads",
  "lead/first-page",
] as const) satisfies readonly JobId[];

/** The event names the product sends. One per event-triggered job; the
 *  clock-triggered jobs have none. */
export type JobEvent = Extract<
  JobId,
  "publish/execute" | "publish/verify" | "lead/nurture" | "scan/finish-reads" | "lead/first-page"
>;

/** A trigger, stated without the platform's vocabulary.
 *
 *  `afterHours` on an event trigger is the delay between the event and the
 *  run — `publish/verify`'s "+24h". The platform's own sleep implements
 *  it in `client.ts`; no job body sleeps. */
export type JobTrigger =
  | { readonly kind: "event"; readonly event: JobEvent; readonly afterHours?: number }
  | { readonly kind: "cron"; readonly cron: string };

/** The subject a run is about — a scan, a site, a draft, a lead. `null`
 *  where an invocation has no single subject (a tick that fans out). */
export type SubjectId = string | null;

/** Why a run did nothing. Never a silent skip: every arm is recorded. */
export type SkipReason =
  /** A clock tick that is not this subject's due hour. */
  | "not-due"
  /** A tick whose due-work query returned nothing. */
  | "no-subject";

export type Outcome =
  | { readonly outcome: "ran"; readonly subjectId: SubjectId }
  /** The kill switch stopped it before any spend and before any write.
   *  Recorded, so §14's "we stopped" line has a fact to read. */
  | { readonly outcome: "stopped"; readonly subjectId: SubjectId; readonly by: "kill-switch" | "domain_unlisted" }
  | { readonly outcome: "skipped"; readonly subjectId: SubjectId; readonly reason: SkipReason }
  /** The run exceeded its own budget and stopped. Carries which step
   *  degraded — never a vendor payload. */
  | { readonly outcome: "degraded"; readonly subjectId: SubjectId; readonly step: string };

/** What an invocation is handed. `data` is the event's payload for an
 *  event trigger and empty for a clock tick; `now` is the instant the run
 *  reads its clock from, injected so due-ness is testable without
 *  travelling in time. */
export interface JobInput {
  readonly data: Readonly<Record<string, unknown>>;
  readonly now: Date;
  /** Which delivery of this event this is, zero-indexed — `0` the first,
   *  higher on a retry. Absent where the caller does not know. */
  readonly attempt?: number;
  /** Runs one named piece of the body as a durable step of its own (issue
   *  798): its own invocation, retried alone, and not run again once it
   *  has answered. Absent where the caller has no platform — a test, a
   *  direct call — and the piece then runs inline. */
  readonly step?: StepRunner;
  /** Holds the run until a moment, at no cost while it waits. Absent where the caller has no platform: nothing waits. */
  readonly waitUntil?: (name: string, at: Date) => Promise<void>;
  /** Queues one run per subject (`JobDefinition.perSubject`), each keyed so
   *  a second send of the same key starts nothing. Absent where the caller
   *  has no platform, and the subjects then run inline. */
  readonly send?: (events: readonly SubjectEvent[]) => Promise<void>;
}

/** One subject a tick hands to its own run: `key` names the subject and its
 *  period (`draft:{site}:{date}`), and is the event's id and the run's
 *  idempotency key. */
export interface SubjectEvent {
  readonly key: string;
  readonly data: Readonly<Record<string, unknown>>;
  /** When the run starts, where it waits for a moment; absent, now. */
  readonly at?: Date;
}

/** At most `limit` runs at once, per value of the `key` field where one is
 *  named; `shared` counts runs of every job keyed the same way together. */
export interface JobConcurrency {
  readonly limit: number;
  readonly key?: string;
  readonly shared?: true;
}

/** At most `limit` run starts per `periodSeconds`; later starts wait. */
export interface JobThrottle {
  readonly limit: number;
  readonly periodSeconds: number;
}

/** A named, durable piece of a job body, stated without the platform's
 *  vocabulary. The answer must be plain data: it is stored between
 *  invocations and handed back on the next. */
export type StepRunner = <T>(name: string, body: () => Promise<T>) => Promise<T>;

/** A job definition: a trigger, an idempotency key and one call into the
 *  engine. It holds no engine logic — `run` reads its subject out of
 *  `input`, calls `@/jobs/engine`, and maps the result to an `Outcome`. */
export interface JobDefinition {
  readonly id: JobId;
  readonly trigger: JobTrigger;
  /** The natural key an at-least-once delivery is deduplicated by, named
   *  as fields of `JobInput["data"]`. The platform expression is built
   *  from these in `client.ts`; a job file never writes one. Empty for a
   *  clock tick, whose idempotency is a database constraint owned by the
   *  engine, not by the trigger. */
  readonly idempotencyKey: readonly string[];
  readonly run: (input: JobInput) => Promise<Outcome>;
  /** One subject's run, for a tick that sends its subjects on (`input.send`)
   *  rather than running them in its own invocation. Keyed by the event's
   *  `key`; `concurrency` and `throttle` bound it. */
  readonly perSubject?: (input: JobInput) => Promise<Outcome>;
  /** On the function that carries event data: `perSubject` where there is
   *  one, the job itself otherwise. */
  readonly concurrency?: readonly JobConcurrency[];
  readonly throttle?: JobThrottle;
  /** A subject whose event sets this field to `true` runs ahead of the others queued under the bounds above. */
  readonly ahead?: string;
}
