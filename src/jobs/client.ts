// src/jobs/client.ts — BUILD §11
//
// **The platform choice, and the only file that names it.**
//
// `BUILD.md` §1's stack table: "Jobs | **Inngest** (or Vercel cron +
// queue)". Inngest is taken, on §1's own bolding and on what the seven jobs
// need that a bare cron does not: at-least-once delivery with durable
// retry, an idempotency key per delivery, a per-function concurrency bound,
// and a scheduled delay (`publish/verify`'s +24h) that is not a table of
// pending rows this product would otherwise have to grow and sweep itself.
// It adds no dependency — `inngest` is already pinned in `package.json` —
// so the alternative's only advantage does not apply.
//
// Everything platform-shaped lives here: the client, the mapping from a
// neutral `JobDefinition` to a platform function, and the HTTP handler set.
// No other file under `src/jobs/`, and no file under `src/lib/`, names the
// platform — `tests/jobs/registry.test.ts` asserts it. Swapping the
// platform is therefore this file plus the one route that mounts it.
//
// **The two bindings** — `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` —
// are members of `src/lib/config/env.ts` since issue #315, reversing the
// 2026-09-05 ruling that kept them out as "the SDK's own bindings". They
// still *are* the SDK's own bindings: it reads both from `process.env` by
// those names, and nothing in this file passes them. What changed is that
// the deployment contract now declares them — `BUILD.md` §15 always named
// them — and `assertJobsBindings()` refuses the boot of a real deployment
// that carries neither. Before that, such a deployment started, served
// every screen, and ran no job at all, with nothing saying so.
//
// This file does not import `env`, deliberately. Both bindings are
// server-only, so reading one at module load would throw wherever this
// module is loaded in a browser-like environment — and it is: the setup
// store imports `sendJobEvent`, and that store is reached from a rendered
// screen. `tests/jobs/client-bindings.test.ts` is what keeps the two names
// honest instead: it asserts the client resolves exactly the names the
// schema declares, so a rename in one place cannot silently miss the other.
import { Inngest, Middleware } from "inngest";
import { serve as serveFunctions } from "inngest/next";
import { reportDeadLettered, runJob } from "./run";
import type { JobDefinition, JobEvent, SubjectEvent } from "./types";

/** The application id, stable across deployments — renaming it orphans
 *  every function's history, so it is written once, here. */
export const APP_ID = "reachkit";

const SUBJECT_SUFFIX = "/subject";

/** Every invocation of every function is measured into `job_days`; a per-subject
 *  run counts under its job, beside that job's own tick. */
class JobDaysMiddleware extends Middleware.BaseMiddleware {
  readonly id = "job-days";
  private site: unknown = null;

  override transformFunctionInput(arg: Middleware.TransformFunctionInputArgs) {
    this.site = arg.ctx.event?.data;
    return arg;
  }

  override async wrapRequest({ fn, next }: Middleware.WrapRequestArgs) {
    if (fn === null) return next();
    const { measureInvocation, siteOf } = await import("./job-days");
    const jobId = fn.name.endsWith(SUBJECT_SUFFIX) ? fn.name.slice(0, -SUBJECT_SUFFIX.length) : fn.name;
    return measureInvocation(jobId, () => siteOf(this.site), next);
  }
}

export const client = new Inngest({ id: APP_ID, middleware: [JobDaysMiddleware] });

type PlatformFunction = ReturnType<typeof client.createFunction>;

/** The neutral idempotency key (`["draftId", "destinationId"]`) as the
 *  platform's own expression. A job file states field names; only this
 *  function knows what the platform does with them. */
function idempotencyExpression(fields: readonly string[]): string | undefined {
  if (fields.length === 0) return undefined;
  return fields.map((field) => `event.data.${field}`).join(' + "/" + ');
}

function triggerOf(definition: JobDefinition): { event: string } | { cron: string } {
  return definition.trigger.kind === "cron"
    ? { cron: definition.trigger.cron }
    : { event: definition.trigger.event };
}

/** The event a tick sends for each of its subjects. */
export function subjectEventName(jobId: JobDefinition["id"]): string {
  return `${jobId}${SUBJECT_SUFFIX}`;
}

/** A tick's subjects as platform events: the key is the event's id, so a
 *  second send of it inside the platform's window is dropped. */
export function subjectEvents(jobId: JobDefinition["id"], events: readonly SubjectEvent[]) {
  return events.map((event) => ({ id: event.key, name: subjectEventName(jobId), data: { ...event.data, key: event.key }, ...(event.at === undefined ? {} : { ts: event.at.getTime() }) }));
}

/** The neutral bounds as the platform's options. The platform takes at
 *  most two concurrency bounds. */
export function boundsOf(definition: JobDefinition) {
  const [first, second] = (definition.concurrency ?? []).map((bound) => ({
    limit: bound.limit,
    ...(bound.key === undefined ? {} : { key: `event.data.${bound.key}` }),
    ...(bound.shared === true ? { scope: "env" as const } : {}),
  }));
  return {
    ...(first === undefined ? {} : { concurrency: second === undefined ? first : ([first, second] as [typeof first, typeof first]) }),
    ...(definition.throttle === undefined
      ? {}
      : { throttle: { limit: definition.throttle.limit, period: `${definition.throttle.periodSeconds}s` as const } }),
    // The platform's largest lead: a run so marked starts before any queued up to ten minutes earlier.
    ...(definition.ahead === undefined ? {} : { priority: { run: `event.data.${definition.ahead} == true ? 600 : 0` } }),
  };
}

/** Maps one `JobDefinition` onto the platform: one function, and a second
 *  for a tick that sends each subject to a run of its own. The body is
 *  always `runJob()`, so the kill-switch guard and the one log line are
 *  applied to every run by construction rather than by each definition
 *  remembering. */
export function defineJobs(definition: JobDefinition): PlatformFunction[] {
  const afterHours =
    definition.trigger.kind === "event" ? definition.trigger.afterHours : undefined;
  // Issue 330: every retry failed — the platform's dead-letter. The owner is
  // told the job and the error's class, never the event.
  const onFailure = async ({ error }: { error: unknown }) => {
    await reportDeadLettered(definition.id, error);
  };
  const perSubject = definition.perSubject;
  const idempotency = idempotencyExpression(definition.idempotencyKey);

  const job = client.createFunction(
    {
      id: definition.id.replace("/", "-"),
      name: definition.id,
      triggers: [triggerOf(definition)],
      ...(idempotency === undefined ? {} : { idempotency }),
      ...(perSubject === undefined ? boundsOf(definition) : {}),
      // Each step its own invocation, so no step is cut at the platform's 10 s checkpoint budget.
      checkpointing: false,
      onFailure,
    },
    async ({ event, step, attempt }) => {
      if (afterHours !== undefined) {
        await step.sleep("declared-delay", `${afterHours}h`);
      }
      // The body runs outside any one step, and a job that splits its work
      // names its steps through `input.step` (issue 798): a step cannot
      // hold another, so wrapping the whole body in one would forbid the
      // split and keep a long job inside a single invocation. The
      // kill-switch guard in `runJob` is read again on every invocation, so
      // a switch engaged between steps stops the steps still to come.
      return runJob(definition, {
        data: (event?.data ?? {}) as Readonly<Record<string, unknown>>,
        now: new Date(),
        attempt,
        step: (name, body) => step.run(name, body) as Promise<Awaited<ReturnType<typeof body>>>,
        waitUntil: async (name, at) => step.sleepUntil(name, at),
        // A step, so a tick re-entered after the send does not send again.
        send: async (events) => {
          if (events.length > 0) await step.sendEvent("send-subjects", subjectEvents(definition.id, events));
        },
      });
    }
  );
  if (perSubject === undefined) return [job];

  const subject = client.createFunction(
    {
      id: `${definition.id.replace("/", "-")}-subject`,
      name: subjectEventName(definition.id),
      triggers: [{ event: subjectEventName(definition.id) }],
      idempotency: idempotencyExpression(["key"]) as string,
      ...boundsOf(definition),
      // Each step its own invocation, so a long stage keeps the whole time budget.
      checkpointing: false,
      onFailure,
    },
    async ({ event, step, attempt }) =>
      runJob(
        { ...definition, run: perSubject },
        {
          data: (event?.data ?? {}) as Readonly<Record<string, unknown>>,
          now: new Date(),
          attempt,
          step: (name, body) => step.run(name, body) as Promise<Awaited<ReturnType<typeof body>>>,
        }
      )
  );
  return [job, subject];
}

/**
 * Sends one event onto the queue.
 *
 * The platform's own `send`, kept here for the reason everything else
 * platform-shaped is: this is the only file that names the platform, so a
 * caller that wants work queued asks for an event by its `JobEvent` name
 * and learns nothing about what carries it. The name is typed, so an event
 * no registered job listens for does not compile.
 *
 * At-least-once: the receiving job's `idempotencyKey` is what makes a
 * second delivery harmless, and every event sent here carries the fields
 * that key names.
 *
 * `at` delays the run to a moment rather than by a job-wide number of hours
 * (issue #790): `publish/execute` goes out at the page's own publish time.
 * The platform holds an event stamped in the future until that moment.
 */
export async function sendJobEvent(
  event: JobEvent,
  data: Readonly<Record<string, unknown>>,
  options: { readonly at?: Date } = {}
): Promise<void> {
  await client.send({
    name: event,
    data,
    ...(options.at === undefined ? {} : { ts: options.at.getTime() }),
  });
}

/** Sends a tick's subjects from outside the tick, under the same keys, so
 *  the platform drops one the tick or another caller already sent. */
export async function sendSubjectEvents(jobId: JobDefinition["id"], events: readonly SubjectEvent[]): Promise<void> {
  if (events.length > 0) await client.send(subjectEvents(jobId, events));
}

/** The HTTP handler set the `/api/jobs` route mounts. It serves exactly the
 *  definitions it is given — an unregistered job is unreachable. */
export function serveJobs(definitions: readonly JobDefinition[]) {
  return serveFunctions({ client, functions: definitions.flatMap(defineJobs) });
}
