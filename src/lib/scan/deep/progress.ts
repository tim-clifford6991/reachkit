// BUILD §4.3: what the waiting screen is told. The running arm carries each stage's recorded start instant and the screen subtracts consecutive entries in `_setup/stages.ts`,
// so no duration is composed from a tab's clock. No arm carries a forecast.
// `stage` is read from `sites.setup_stage` (see `runFirstPass`); the ended arm carries only `degraded`, and why the wait ended is `releaseNotice()`'s to state.
import { TIMING } from "@/lib/config/constants";
import { dbAdmin } from "@/lib/db";
import { STAGES, type StageName } from "../stages";
import { DAY_MS } from "../weekly/week";
import { isReleased } from "./release";

/** The first draft, written before the founder is released, so "the pass is running" covers the first page. Not one of the engine's six handles, so its own value. */
export const FIRST_DRAFT_STAGE = "writing_first_draft" as const;
export type OnboardingStage = StageName | typeof FIRST_DRAFT_STAGE;

/** `sites.setup_step` once setup is over: the pass is done and its page is still to be written, the page is written, or the customer closed the steps. */
const STEPS = { waiting: "first_page_waiting", finished: "first_page_finished", closed: "first_page_closed" } as const;

export type DeepPassProgress = (
  | {
      running: true;
      stage: OnboardingStage;
      /** When each stage began (`sites.setup_stage_times`); a finished stage's time is the gap to the next entry, the running one is drawn as a dash. Empty where none recorded. */
      enteredAt: Readonly<Partial<Record<StageName, string>>>;
      /** The pass is over and only the first page is still to come, from an hourly run. */
      waiting?: true;
      /** A pass measured again after release, as opposed to the onboarding pass; the side panel heads them differently. */
      remeasure?: boolean;
    }
  | { running: false; degraded: boolean }
) & {
  /** Set once the first pass completed. How its steps stand: all done, no page within a day of the release, or closed by the customer. */
  steps?: "finished" | "unwritten" | "closed";
};

interface StageRow {
  setup_stage: string | null;
  setup_step?: string | null;
  setup_stage_times: Record<string, string> | null;
}

function isStage(value: string | null): value is OnboardingStage {
  return value === FIRST_DRAFT_STAGE || (value !== null && (STAGES as readonly string[]).includes(value));
}

/** One founder's pass as the waiting screen sees it. Reading it latches the release deadline (`isReleased`), so no scheduled job exists in this path.
 *  A released pass that recorded no stage answers with the first stage: a bare spinner is not allowed. */
export async function passProgressFor(
  siteId: string,
  now: Date = new Date()
): Promise<DeepPassProgress> {
  const release = await isReleased(siteId, now);
  if (release.released) {
    const stage = await readStage(siteId);
    // The first page is still being written, so its steps stand.
    if (stage.setup_step === STEPS.waiting && now.getTime() - release.at.getTime() < DAY_MS) return { ...running({ ...stage, setup_stage: FIRST_DRAFT_STAGE }), waiting: true };
    const steps = stepsOf(stage);
    // Released by the deadline alone, the first pass is under way until it ends or is past the bound every pass ends within.
    if (release.reason === "deadline" && stage.setup_stage !== null && firstStillRuns(stage, release.at, now)) return { ...running(stage), ...steps };
    // A released founder whose market is being measured again is shown that pass's steps until it ends.
    const { remeasureUnderWay } = await import("./remeasure");
    if ((stage.setup_stage ?? null) === null || !(await remeasureUnderWay(siteId, release.at, now))) {
      return { running: false, degraded: release.reason !== "completed", ...steps };
    }
    return { ...running(stage), remeasure: true, ...steps };
  }
  return running(await readStage(siteId));
}

async function readStage(siteId: string): Promise<StageRow> {
  const { data, error } = await dbAdmin()
    .from("sites")
    .select("setup_stage, setup_step, setup_stage_times")
    .eq("id", siteId)
    .limit(1);
  if (error) throw new Error(`passProgressFor: ${error.message}`);
  return (data?.[0] ?? { setup_stage: null, setup_stage_times: null }) as StageRow;
}

/** A re-check begins after the release, so a pass that began before it is the first. */
function firstStillRuns(row: StageRow, releasedAt: Date, now: Date): boolean {
  const began = Date.parse(Object.values(row.setup_stage_times ?? {}).sort()[0] ?? "");
  return began <= releasedAt.getTime() && now.getTime() - began < TIMING.weeklyPassEndsWithinS * 1000;
}

function stepsOf(row: StageRow): Pick<DeepPassProgress, "steps"> {
  if (row.setup_step === STEPS.finished) return { steps: "finished" };
  if (row.setup_step === STEPS.closed) return { steps: "closed" };
  return row.setup_step === STEPS.waiting ? { steps: "unwritten" } : {};
}

/** How the first pass left its page: written, or waiting for the hourly run that writes it. Said once a site, so a re-check never opens closed steps again. */
export async function markSteps(a: { siteId: string; as: "finished" | "waiting"; remeasure: boolean }): Promise<void> {
  const mark = dbAdmin().from("sites").update({ setup_step: STEPS[a.as] }).eq("id", a.siteId).is("setup_step", null);
  const { error } = await (a.remeasure ? mark.is("setup_released_at", null) : mark);
  if (error) throw new Error(`markSteps: ${error.message}`);
}

/** A page was written: a site still waiting for its first one has it. Throws, so its step is tried again. */
export async function firstPageWritten(siteId: string): Promise<void> {
  const { error } = await dbAdmin().from("sites").update({ setup_step: STEPS.finished }).eq("id", siteId).eq("setup_step", STEPS.waiting);
  if (error) throw new Error(`firstPageWritten: ${error.message}`);
}

/** The customer closed the ended steps, for good. */
export async function closeSteps(siteId: string): Promise<void> {
  const { error } = await dbAdmin().from("sites").update({ setup_step: STEPS.closed }).eq("id", siteId).in("setup_step", [STEPS.waiting, STEPS.finished]);
  if (error) throw new Error(`closeSteps: ${error.message}`);
}

function running(row: StageRow): Extract<DeepPassProgress, { running: true }> {
  const recorded = row.setup_stage ?? null;
  return {
    running: true,
    stage: isStage(recorded) ? recorded : STAGES[0]!,
    // Only the handles this engine knows: a key the column carries that
    // `STAGES` does not name is a stage from an older shape, and a screen
    // that timed it would draw a row it has no name for.
    enteredAt: knownEntries(row.setup_stage_times ?? null),
  };
}

/** The recorded entries, filtered to the stages this engine names. */
function knownEntries(
  raw: Record<string, string> | null
): Readonly<Partial<Record<StageName, string>>> {
  if (raw === null) return {};
  const out: Partial<Record<StageName, string>> = {};
  for (const stage of STAGES) {
    const at = raw[stage];
    if (typeof at === "string" && at.length > 0) out[stage] = at;
  }
  return out;
}

