// src/jobs/scan-rescore.ts
//
// Every stored scan and site rival set scored again by the deployed code, where the data is (SPEC §2). The box's
// deployer sends the event once a production build is live, and a person sends it after inserting a `rescore_runs` row
// (`src/lib/ops/trigger.ts`). The run answers the oldest waiting row, or asks one apply itself where the deployed
// fingerprint has none, its guard decided in memory before any write (`src/lib/scan/derivation.ts`). One settled run a
// fingerprint, so a second event changes nothing.
//
// A held re-score — the guard stopped the apply, a scan written since the read still moves, or a run failed — is
// `degraded` on every run until a deploy or a person's apply moves it on.
//
// The claim and the answer are steps of their own, so a retried answer is the same request.
//
// Not in the kill switch's scope: it buys nothing and asks no model, and the network is refused while a scan is scored.
//
// The same run re-commits each paying site's week once per planner deploy (SPEC §7, `src/lib/scan/replan.ts`), after a
// dry run it logs; a held week is `replan-held`, a week with no day `replan-empty`, each on the run that claims it.
import type { RescoreRequest } from "@/lib/scan/rescore-port";
import { activeSites } from "./engine";
import type { EngineResult, JobDefinition, JobInput, Outcome } from "./types";

export const scanRescore: JobDefinition = {
  id: "scan/rescore",
  trigger: { kind: "event", event: "scan/rescore" },
  // None: a person may ask again the same day, and `rescore_runs` settles each fingerprint once.
  idempotencyKey: [],
  // One run at a time, so two cannot re-commit one site's week together.
  concurrency: [{ limit: 1 }],
  async run(input): Promise<Outcome> {
    const replanned = await replanWeeks(input);
    const rescored = await rescore(input);
    if (replanned.outcome !== "degraded") return rescored.outcome === "skipped" ? replanned : rescored;
    return rescored.outcome === "degraded" ? { ...rescored, step: `${rescored.step},${replanned.step}` } : replanned;
  },
};

const rescoreModules = () => Promise.all([import("@/lib/scan/rescore-run"), import("@/lib/scan/derivation")]);

/** Read-only: whether a re-score waits. */
async function rescoreDue(): Promise<boolean> {
  const [{ databaseRescore }, { deployedDerivation, rescoreWaits }] = await Promise.all([import("@/lib/scan/rescore-db"), import("@/lib/scan/derivation")]);
  return rescoreWaits(await databaseRescore().runs(), deployedDerivation());
}

/** The oldest re-score asked for, now marked started, or the tick's own; `held` where the guard stopped it. */
async function claimRescore(now: Date): Promise<RescoreRequest | { held: string } | null> {
  const [{ claimRequest }, { deployedDerivation }] = await rescoreModules();
  return claimRequest(now, deployedDerivation());
}

/** Answers it with the deployed code: `rescoredBy` is the deployed commit,
 *  and the run records the deployed derivation. */
async function answerRescore(a: { readonly request: RescoreRequest; readonly now: Date }): Promise<EngineResult> {
  const [{ answerRequest }, { deployedDerivation }] = await rescoreModules();
  await answerRequest(a.request, {
    version: (process.env.VERCEL_GIT_COMMIT_SHA ?? "unknown").slice(0, 7),
    derivation: deployedDerivation(),
    at: a.now,
  });
  return { done: true };
}

async function rescore(input: JobInput): Promise<Outcome> {
  const step = input.step;
  // A step, so a replay after the claim keeps the first answer and records `ran`.
  if (!(await (step === undefined ? rescoreDue() : step("due", rescoreDue)))) return { outcome: "skipped", subjectId: null, reason: "no-subject" };
  const request = step === undefined ? await claimRescore(input.now) : await step("claim", () => claimRescore(input.now));
  if (request === null) return { outcome: "skipped", subjectId: null, reason: "no-subject" };
  if ("held" in request) return { outcome: "degraded", subjectId: null, step: "rescore-held" };
  const answer = () => answerRescore({ request, now: input.now });
  const result = step === undefined ? await answer() : await step(`answer-${request.id}`, answer);
  return "degraded" in result
    ? { outcome: "degraded", subjectId: request.id, step: result.degraded }
    : { outcome: "ran", subjectId: request.id };
}

/** SPEC §7: each paying site's week re-committed once per planner deploy, after its dry run; 0¢. */
async function replanWeeks(input: JobInput): Promise<Outcome> {
  const { replanSites } = await import("@/lib/scan/replan");
  let result: Awaited<ReturnType<typeof replanSites>>;
  try {
    result = await replanSites(async () => (await activeSites()).sites, { now: input.now, ...(input.step === undefined ? {} : { step: input.step }) });
  } catch (error) {
    // A failed re-plan never stops the re-score.
    console.warn(JSON.stringify({ event: "week_replan_failed", errorClass: error instanceof Error ? error.name : "unknown" }));
    return { outcome: "degraded", subjectId: null, step: "replan-failed" };
  }
  if (result === null) return { outcome: "skipped", subjectId: null, reason: "no-subject" };
  const stood = [result.held.length > 0 ? "replan-held" : "", result.empty.length > 0 ? "replan-empty" : ""].filter(Boolean).join(",");
  return stood === "" ? { outcome: "ran", subjectId: null } : { outcome: "degraded", subjectId: null, step: stood };
}

