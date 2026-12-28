// src/jobs/scan-rescore.ts
//
// The stored scans and rival sets of paying and test sites scored again by the deployed code, where the data is (SPEC §2). The box's
// deployer sends the event once a production build is live, and a person sends it after inserting a `rescore_runs` row
// (`src/lib/ops/trigger.ts`). The run answers the oldest waiting row, or asks one apply itself where the deployed
// fingerprint has none, its guard decided in memory before any write (`src/lib/scan/derivation.ts`). One settled run a
// fingerprint, so a second event changes nothing.
//
// A held re-score — the guard stopped the apply, a scan written since the read still moves, or a run failed — is
// `degraded` on every run until a deploy or a person's apply moves it on.
//
// The claim is a step, and the answer is many: each scores what fits well inside a step's time, is retried alone, and runs
// only on the code the request was claimed by. A run a new release overtakes is closed and asked again by that release.
//
// Not in the kill switch's scope: it buys nothing and asks no model, and the network is refused while a scan is scored.
//
// The same run re-commits each paying site's week once per planner deploy (SPEC §7, `src/lib/scan/replan.ts`), after a
// dry run it logs; a held week is `replan-held`, a week with no day `replan-empty`, each on the run that claims it.
import { activeSites } from "./engine";
import type { JobDefinition, JobInput, Outcome, StepRunner } from "./types";

export const scanRescore: JobDefinition = {
  id: "scan/rescore",
  trigger: { kind: "event", event: "scan/rescore" },
  // None: a person may ask again the same day, and `rescore_runs` settles each fingerprint once.
  idempotencyKey: [],
  // One run at a time, so two cannot re-commit one site's week together.
  concurrency: [{ limit: 1 }],
  async gaveUp(error) {
    const [{ databaseRescore }, { deployedDerivation }] = await storeModules();
    await databaseRescore().failed(error instanceof Error ? error.message : String(error), deployedDerivation());
  },
  async run(input): Promise<Outcome> {
    const replanned = await replanWeeks(input);
    const rescored = await rescore(input);
    if (replanned.outcome !== "degraded") return rescored.outcome === "skipped" ? replanned : rescored;
    return rescored.outcome === "degraded" ? { ...rescored, step: `${rescored.step},${replanned.step}` } : replanned;
  },
};

const storeModules = () => Promise.all([import("@/lib/scan/rescore-db"), import("@/lib/scan/derivation")]);

/** Read-only: whether a re-score waits. */
async function rescoreDue(): Promise<boolean> {
  const [{ databaseRescore }, { deployedDerivation, rescoreWaits }] = await storeModules();
  return rescoreWaits(await databaseRescore().runs(), deployedDerivation());
}

/** The oldest re-score asked for, now marked started, or the tick's own, with the code and moment every step of it answers for;
 *  `held` where the guard stopped it. */
async function claimRescore(now: Date) {
  const [{ claimRequest }, { deployedDerivation }] = await Promise.all([import("@/lib/scan/rescore-run"), import("@/lib/scan/derivation")]);
  const derivation = deployedDerivation();
  return { request: await claimRequest(now, derivation), derivation, version: (process.env.VERCEL_GIT_COMMIT_SHA ?? "unknown").slice(0, 7), at: now.toISOString() };
}

/** A step of this run found another release's scoring code deployed. */
class Overtaken extends Error {}

async function rescore(input: JobInput, turn = 1): Promise<Outcome> {
  const step: StepRunner = input.step ?? ((_name, body) => body());
  const named = (name: string) => (turn === 1 ? name : `${name}-${turn}`);
  // A step, so a replay after the claim keeps the first answer and records `ran`.
  if (!(await step(named("due"), rescoreDue))) return { outcome: "skipped", subjectId: null, reason: "no-subject" };
  const { request, at, derivation, version } = await step(named("claim"), () => claimRescore(input.now));
  if (request === null) return { outcome: "skipped", subjectId: null, reason: "no-subject" };
  if ("held" in request) return { outcome: "degraded", subjectId: null, step: "rescore-held" };
  const [[{ databaseRescore }, { deployedDerivation }], { answerRequest }] = await Promise.all([storeModules(), import("@/lib/scan/rescore-run")]);
  const pinned: StepRunner = async (name, body) => {
    const ran = await step(`${name}-${request.id}`, async () => (deployedDerivation() === derivation ? { did: await body() } : null));
    if (ran === null) throw new Overtaken();
    return ran.did;
  };
  try {
    await answerRequest(request, { version, derivation, at: new Date(at) }, databaseRescore(), pinned);
  } catch (error) {
    if (!(error instanceof Overtaken)) throw error;
    await step(`overtaken-${request.id}`, () => databaseRescore().failed("a new release went live before it was done", derivation));
    return rescore(input, turn + 1);
  }
  return { outcome: "ran", subjectId: request.id };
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

